package ingest

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"filippo.io/sunlight"
	"golang.org/x/crypto/cryptobyte"
)

// testRFC6962Log serves get-sth and get-entries for generated entries.
type testRFC6962Log struct {
	srv      *httptest.Server
	key      *ecdsa.PrivateKey
	ca       *testCA
	entries  []*sunlight.LogEntry
	visible  atomic.Int64
	maxBatch atomic.Int64 // server-side cap: responses may be shorter than requested

	mu    sync.Mutex
	fault func(path string, start int64) (status int, body string, ok bool)
	bad   map[int64]bool // indexes served with undecodable leaf_input
}

func newTestRFC6962Log(t *testing.T, n int) *testRFC6962Log {
	t.Helper()
	l := &testRFC6962Log{ca: newTestCA(t, "DigiCert Test"), bad: map[int64]bool{}}
	l.key, _ = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	l.entries = testEntries(t, l.ca, n, nil)
	l.maxBatch.Store(1000)
	l.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start, _ := strconv.ParseInt(r.URL.Query().Get("start"), 10, 64)
		end, _ := strconv.ParseInt(r.URL.Query().Get("end"), 10, 64)
		l.mu.Lock()
		fault := l.fault
		l.mu.Unlock()
		if fault != nil {
			if status, body, ok := fault(r.URL.Path, start); ok {
				w.WriteHeader(status)
				w.Write([]byte(body))
				return
			}
		}
		switch r.URL.Path {
		case "/ct/v1/get-sth":
			n := l.visible.Load()
			root := [32]byte{byte(n), byte(n >> 8)} // not checked by the client; only the signature is
			ts := time.Now().UnixMilli()
			json.NewEncoder(w).Encode(map[string]any{
				"tree_size": n, "timestamp": ts,
				"sha256_root_hash":    base64.StdEncoding.EncodeToString(root[:]),
				"tree_head_signature": base64.StdEncoding.EncodeToString(treeHeadSignature(t, l.key, ts, n, root)),
			})
		case "/ct/v1/get-entries":
			end = min(end, l.visible.Load()-1, start+l.maxBatch.Load()-1)
			var out []map[string]string
			for i := start; i <= end; i++ {
				out = append(out, l.leaf(i))
			}
			json.NewEncoder(w).Encode(map[string]any{"entries": out})
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(l.srv.Close)
	return l
}

func (l *testRFC6962Log) leaf(i int64) map[string]string {
	e := l.entries[i]
	var extra cryptobyte.Builder
	if e.IsPrecert {
		extra.AddUint24LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(e.PreCertificate) })
	}
	extra.AddUint24LengthPrefixed(func(b *cryptobyte.Builder) {
		b.AddUint24LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(l.ca.der) })
	})
	leaf := e.MerkleTreeLeaf()
	l.mu.Lock()
	if l.bad[i] {
		leaf = []byte{0xde, 0xad}
	}
	l.mu.Unlock()
	return map[string]string{
		"leaf_input": base64.StdEncoding.EncodeToString(leaf),
		"extra_data": base64.StdEncoding.EncodeToString(extra.BytesOrPanic()),
	}
}

func (l *testRFC6962Log) setFault(f func(path string, start int64) (int, string, bool)) {
	l.mu.Lock()
	l.fault = f
	l.mu.Unlock()
}

func newTestRFC6962(t *testing.T, l *testRFC6962Log, maxLag int64) *RFC6962 {
	t.Helper()
	der, _ := x509.MarshalPKIXPublicKey(&l.key.PublicKey)
	r, err := NewRFC6962(RFC6962Config{
		Name: "test6962", URL: l.srv.URL, PublicKeyDER: der, UserAgent: "merkle-choir-test",
		MaxLag: maxLag, PollInterval: 20 * time.Millisecond, BatchSize: 64,
		BackoffBase: 10 * time.Millisecond, BackoffMax: 50 * time.Millisecond, RateLimitWait: 200 * time.Millisecond,
		CAs: CAMapper{{Match: "DigiCert", Key: "digicert"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestRFC6962ShortBatchesAndDedupeIdentity(t *testing.T) {
	l := newTestRFC6962Log(t, 400)
	l.visible.Store(100)
	l.maxBatch.Store(7) // the log returns fewer entries than requested
	r := newTestRFC6962(t, l, 4096)
	got, stop := runSource(t, r)
	waitFor(t, "start", func() bool { return r.Health().TreeSize == 100 })
	l.visible.Store(400)
	waitFor(t, "all", func() bool { return len(got()) == 300 })
	stop()
	certs := got()
	for i, c := range certs {
		if c.Index != int64(100+i) || c.CA != "digicert" || !c.IDExact {
			t.Fatalf("cert %d: %+v", i, c)
		}
	}
	if certs[0].ID != certs[1].ID || !certs[0].Precert || certs[1].Precert {
		t.Fatal("precert and final certificate must share an exact issuance ID")
	}
}

func TestRFC6962EmptyResponseAndRateLimit(t *testing.T) {
	l := newTestRFC6962Log(t, 400)
	l.visible.Store(100)
	r := newTestRFC6962(t, l, 4096)
	got, stop := runSource(t, r)
	waitFor(t, "start", func() bool { return r.Health().TreeSize == 100 })

	var calls atomic.Int64
	l.setFault(func(path string, start int64) (int, string, bool) {
		if path != "/ct/v1/get-entries" {
			return 0, "", false
		}
		switch calls.Add(1) {
		case 1:
			return http.StatusOK, `{"entries":[]}`, true
		case 2:
			return http.StatusTooManyRequests, "slow down", true
		}
		return 0, "", false
	})
	t0 := time.Now()
	l.visible.Store(200)
	waitFor(t, "recovery", func() bool { return len(got()) == 100 })
	stop()
	h := r.Health()
	if h.ErrorsByClass["rate-limit"] != 1 || h.ErrorsByClass["other"] != 1 {
		t.Fatalf("errors %v", h.ErrorsByClass)
	}
	if time.Since(t0) < 200*time.Millisecond {
		t.Fatal("a 429 must wait at least RateLimitWait")
	}
}

func TestRFC6962MalformedLeafIsCountedAndSkipped(t *testing.T) {
	l := newTestRFC6962Log(t, 200)
	l.visible.Store(100)
	l.bad[150] = true
	r := newTestRFC6962(t, l, 4096)
	got, stop := runSource(t, r)
	waitFor(t, "start", func() bool { return r.Health().TreeSize == 100 })
	l.visible.Store(200)
	waitFor(t, "rest", func() bool { return r.Health().Next == 200 })
	stop()
	if idx := indexes(got()); len(idx) != 99 || idx[150] {
		t.Fatalf("want 99 certs without 150, got %d", len(idx))
	}
	if h := r.Health(); h.DecodeFail != 1 || h.EntriesRead != 100 {
		t.Fatalf("health %+v", h)
	}
}

func TestRFC6962BoundedCatchUp(t *testing.T) {
	l := newTestRFC6962Log(t, 600)
	l.visible.Store(10)
	r := newTestRFC6962(t, l, 100)
	got, stop := runSource(t, r)
	waitFor(t, "start", func() bool { return r.Health().TreeSize == 10 })
	l.visible.Store(600)
	waitFor(t, "catch-up", func() bool { return r.Health().Next == 600 })
	stop()
	if h := r.Health(); h.SkippedCatchup != 490 || len(got()) != 100 {
		t.Fatalf("skipped %d delivered %d", h.SkippedCatchup, len(got()))
	}
}

func TestRFC6962BadSignatureIsRejected(t *testing.T) {
	l := newTestRFC6962Log(t, 10)
	l.visible.Store(10)
	other, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKIXPublicKey(&other.PublicKey)
	r, err := NewRFC6962(RFC6962Config{Name: "wrongkey", URL: l.srv.URL, PublicKeyDER: der, UserAgent: "t",
		BackoffBase: 10 * time.Millisecond, BackoffMax: 20 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	_, stop := runSource(t, r)
	waitFor(t, "verification failures", func() bool { return r.Health().Retries >= 2 })
	stop()
	if h := r.Health(); h.TreeSize != 0 || h.ErrorsByClass["integrity"] == 0 {
		t.Fatalf("an STH with a bad signature must not be accepted: %+v", h)
	}
}

func TestRFC6962CancelWhileBlockedOnChannel(t *testing.T) {
	l := newTestRFC6962Log(t, 200)
	l.visible.Store(100)
	r := newTestRFC6962(t, l, 4096)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- r.Run(ctx, make(chan Cert)) }()
	waitFor(t, "start", func() bool { return r.Health().TreeSize == 100 })
	l.visible.Store(200)
	waitFor(t, "blocked", func() bool { return r.Health().EntriesRead == 1 })
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("Run did not return while blocked on send")
	}
	if h := r.Health(); h.Next != 100 {
		t.Fatalf("cursor advanced past an unsent entry: %d", h.Next)
	}
}
