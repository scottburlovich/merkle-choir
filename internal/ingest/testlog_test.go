package ingest

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"filippo.io/sunlight"
	"filippo.io/torchwood"
	"golang.org/x/crypto/cryptobyte"
	"golang.org/x/mod/sumdb/note"
	"golang.org/x/mod/sumdb/tlog"
)

// testCA issues small certificates for generated logs.
type testCA struct {
	key  *ecdsa.PrivateKey
	cert *x509.Certificate
	der  []byte
}

func newTestCA(t testing.TB, org string) *testCA {
	t.Helper()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: org + " CA", Organization: []string{org}},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(24 * time.Hour),
		IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert, _ := x509.ParseCertificate(der)
	return &testCA{key: key, cert: cert, der: der}
}

func (ca *testCA) keyHash() [32]byte { return sha256.Sum256(ca.cert.RawSubjectPublicKeyInfo) }

func (ca *testCA) issue(t testing.TB, serial int64, names ...string) *x509.Certificate {
	t.Helper()
	leafKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(serial), Subject: pkix.Name{CommonName: names[0]}, DNSNames: names,
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(24 * time.Hour),
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, ca.cert, &leafKey.PublicKey, ca.key)
	if err != nil {
		t.Fatal(err)
	}
	c, _ := x509.ParseCertificate(der)
	return c
}

// testEntries builds n entries alternating precert / final certificate; the pair 2k, 2k+1
// shares serial k, so they must dedupe to one issuance. bad lists indexes whose
// certificate bytes are garbage (still authenticated by the tree).
func testEntries(t testing.TB, ca *testCA, n int, bad map[int]bool) []*sunlight.LogEntry {
	t.Helper()
	es := make([]*sunlight.LogEntry, n)
	for i := range n {
		serial := int64(i/2 + 1)
		c := ca.issue(t, serial, fmt.Sprintf("host%d.example", i/2))
		e := &sunlight.LogEntry{LeafIndex: int64(i), Timestamp: time.Now().UnixMilli()}
		if i%2 == 0 {
			e.IsPrecert, e.IssuerKeyHash = true, ca.keyHash()
			e.Certificate, e.PreCertificate = c.RawTBSCertificate, c.Raw
		} else {
			e.Certificate = c.Raw
			e.ChainFingerprints = [][32]byte{sha256.Sum256(ca.der)}
		}
		if bad[i] {
			if e.IsPrecert {
				e.PreCertificate = []byte("not a certificate")
			} else {
				e.Certificate = []byte("not a certificate")
			}
		}
		es[i] = e
	}
	return es
}

// testStaticLog serves a c2sp.org/static-ct-api log over httptest. visible is the tree
// size advertised by /checkpoint; fault can override any request.
type testStaticLog struct {
	t       testing.TB
	srv     *httptest.Server
	key     *ecdsa.PrivateKey
	ca      *testCA
	entries []*sunlight.LogEntry
	hashes  []tlog.Hash
	visible atomic.Int64

	mu    sync.Mutex
	fault func(path string) (status int, body []byte, ok bool)
}

const testOrigin = "log.example.test/2027h1"

func newTestStaticLog(t testing.TB, n int, bad map[int]bool) *testStaticLog {
	t.Helper()
	l := &testStaticLog{t: t, ca: newTestCA(t, "Test Encrypt")}
	l.key, _ = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	l.entries = testEntries(t, l.ca, n, bad)
	hr := tlog.HashReaderFunc(func(idx []int64) ([]tlog.Hash, error) {
		out := make([]tlog.Hash, len(idx))
		for i, x := range idx {
			out[i] = l.hashes[x]
		}
		return out, nil
	})
	for i, e := range l.entries {
		hs, err := tlog.StoredHashesForRecordHash(int64(i), tlog.RecordHash(e.MerkleTreeLeaf()), hr)
		if err != nil {
			t.Fatal(err)
		}
		l.hashes = append(l.hashes, hs...)
	}
	l.srv = httptest.NewServer(http.HandlerFunc(l.serve))
	t.Cleanup(l.srv.Close)
	return l
}

func (l *testStaticLog) setFault(f func(path string) (int, []byte, bool)) {
	l.mu.Lock()
	l.fault = f
	l.mu.Unlock()
}

func (l *testStaticLog) hashReader() tlog.HashReader {
	return tlog.HashReaderFunc(func(idx []int64) ([]tlog.Hash, error) {
		out := make([]tlog.Hash, len(idx))
		for i, x := range idx {
			out[i] = l.hashes[x]
		}
		return out, nil
	})
}

func (l *testStaticLog) serve(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/")
	l.mu.Lock()
	fault := l.fault
	l.mu.Unlock()
	if fault != nil {
		if status, body, ok := fault(path); ok {
			w.WriteHeader(status)
			w.Write(body)
			return
		}
	}
	switch {
	case path == "checkpoint":
		w.Write(l.checkpoint(l.visible.Load()))
	case strings.HasPrefix(path, "issuer/"):
		fp := sha256.Sum256(l.ca.der)
		if path != "issuer/"+hex.EncodeToString(fp[:]) {
			http.NotFound(w, r)
			return
		}
		w.Write(l.ca.der)
	case strings.HasPrefix(path, "tile/"):
		tile, err := torchwood.ParseTilePath(path)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if tile.L == -1 {
			var data []byte
			for i := tile.N * 256; i < tile.N*256+int64(tile.W); i++ {
				data = sunlight.AppendTileLeaf(data, l.entries[i])
			}
			w.Write(data)
			return
		}
		data, err := tlog.ReadTileData(tile, l.hashReader())
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Write(data)
	default:
		http.NotFound(w, r)
	}
}

// checkpoint returns a validly signed static-ct-api checkpoint for tree size n.
func (l *testStaticLog) checkpoint(n int64) []byte {
	t := l.t
	root, err := tlog.TreeHash(n, l.hashReader())
	if err != nil {
		t.Fatal(err)
	}
	ts := time.Now().UnixMilli()
	sig := treeHeadSignature(t, l.key, ts, n, root)
	signer, err := sunlight.NewRFC6962InjectedSigner(testOrigin, &l.key.PublicKey, sig, ts)
	if err != nil {
		t.Fatal(err)
	}
	text := torchwood.Checkpoint{Origin: testOrigin, Tree: tlog.Tree{N: n, Hash: root}}.String()
	signed, err := note.Sign(&note.Note{Text: text}, signer)
	if err != nil {
		t.Fatal(err)
	}
	return signed
}

// treeHeadSignature returns an RFC 6962 DigitallySigned TreeHeadSignature (SHA-256, ECDSA).
func treeHeadSignature(t testing.TB, key *ecdsa.PrivateKey, ts, n int64, root [32]byte) []byte {
	var b cryptobyte.Builder
	b.AddUint8(0)
	b.AddUint8(1)
	b.AddUint64(uint64(ts))
	b.AddUint64(uint64(n))
	b.AddBytes(root[:])
	digest := sha256.Sum256(b.BytesOrPanic())
	s, err := ecdsa.SignASN1(rand.Reader, key, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	var ds cryptobyte.Builder
	ds.AddUint8(4) // sha256
	ds.AddUint8(3) // ecdsa
	ds.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(s) })
	return ds.BytesOrPanic()
}
