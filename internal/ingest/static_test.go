package ingest

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"
)

func newTestStatic(t *testing.T, l *testStaticLog, maxLag int64) *Static {
	t.Helper()
	s, err := NewStatic(StaticConfig{
		Name: "test", MonitoringPrefix: l.srv.URL + "/", PublicKey: &l.key.PublicKey,
		UserAgent: "merkle-choir-test (+https://github.com/scottburlovich/merkle-choir)",
		MaxLag:    maxLag, PollInterval: 20 * time.Millisecond, Timeout: time.Second,
		BackoffBase: 10 * time.Millisecond, BackoffMax: 50 * time.Millisecond,
		CAs: CAMapper{{Match: "Test Encrypt", Key: "letsencrypt"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// runSource runs src until stop() and collects everything it sends.
func runSource(t *testing.T, src Source) (got func() []Cert, stop func() error) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	out := make(chan Cert, 64)
	done := make(chan error, 1)
	go func() { done <- src.Run(ctx, out) }()
	var certs []Cert
	collected := make(chan struct{})
	reqs := make(chan chan []Cert)
	go func() {
		defer close(collected)
		for {
			select {
			case c := <-out:
				certs = append(certs, c)
			case r := <-reqs:
				r <- append([]Cert(nil), certs...)
			case <-ctx.Done():
				return
			}
		}
	}()
	got = func() []Cert {
		r := make(chan []Cert)
		select {
		case reqs <- r:
			return <-r
		case <-collected:
			return certs
		}
	}
	stop = func() error {
		cancel()
		select {
		case err := <-done:
			<-collected
			return err
		case <-time.After(5 * time.Second):
			t.Fatal("source did not stop within 5s of cancellation")
			return nil
		}
	}
	return got, stop
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func indexes(cs []Cert) map[int64]bool {
	m := map[int64]bool{}
	for _, c := range cs {
		m[c.Index] = true
	}
	return m
}

// torchwood fetches the trailing partial tile once the full tiles before it are done, so a
// pass delivers everything up to the verified size, and never beyond it.
func TestStaticTailsFromHead(t *testing.T) {
	l := newTestStaticLog(t, 1024, nil)
	l.visible.Store(300)
	s := newTestStatic(t, l, 4096)
	got, stop := runSource(t, s)
	waitFor(t, "first checkpoint", func() bool { return s.Health().TreeSize == 300 })
	time.Sleep(100 * time.Millisecond)
	if n := len(got()); n != 0 {
		t.Fatalf("must tail from the head, not backfill: got %d certs", n)
	}

	l.visible.Store(1000) // ends inside a partial tile
	waitFor(t, "up to the verified size", func() bool { return len(got()) == 1000-300 })
	time.Sleep(100 * time.Millisecond)
	if n := len(got()); n != 1000-300 {
		t.Fatalf("delivered beyond the verified size: %d", n)
	}
	l.visible.Store(1024)
	waitFor(t, "rest", func() bool { return len(got()) == 1024-300 })
	if err := stop(); err != context.Canceled {
		t.Fatalf("Run returned %v", err)
	}

	certs := got()
	for i, c := range certs {
		if c.Index != int64(300+i) {
			t.Fatalf("cert %d has index %d: out of order or gap", i, c.Index)
		}
		if c.CA != "letsencrypt" || c.Source != "test" || len(c.DNSNames) != 1 || !c.IDExact {
			t.Fatalf("bad cert %+v", c)
		}
	}
	// Index 300 is a precert, 301 its final certificate: same issuance ID.
	if certs[0].ID != certs[1].ID || !certs[0].Precert || certs[1].Precert {
		t.Fatal("precert/final pair should share an exact issuance ID")
	}
	h := s.Health()
	if h.EntriesRead != 724 || h.EntriesPrecert != 362 || h.EntriesX509 != 362 || h.Next != 1024 || h.SkippedCatchup != 0 {
		t.Fatalf("health %+v", h)
	}
}

func TestStaticSkipsOnlyUnparseableAuthenticatedCertificate(t *testing.T) {
	l := newTestStaticLog(t, 512, map[int]bool{300: true, 301: true})
	l.visible.Store(256)
	s := newTestStatic(t, l, 4096)
	got, stop := runSource(t, s)
	waitFor(t, "start", func() bool { return s.Health().TreeSize == 256 })
	l.visible.Store(512)
	waitFor(t, "tile", func() bool { return s.Health().Next == 512 })
	stop()
	idx := indexes(got())
	if len(idx) != 254 || idx[300] || idx[301] {
		t.Fatalf("want 254 certs without 300/301, got %d", len(idx))
	}
	if h := s.Health(); h.EntriesRead != 256 || h.ParseFailPrecert != 1 || h.ParseFailX509 != 1 {
		t.Fatalf("entriesRead must include parse failures: %+v", h)
	}
}

// A data tile that always fails (hash mismatch, or a 500 that outlasts the Entries timeout)
// must never be skipped by the cursor; only bounded catch-up may move past it.
func TestStaticPermanentlyFailingTile(t *testing.T) {
	for _, mode := range []string{"hash-mismatch", "http-500"} {
		t.Run(mode, func(t *testing.T) {
			l := newTestStaticLog(t, 3072, nil)
			l.visible.Store(512)
			l.setFault(func(path string) (int, []byte, bool) {
				if strings.HasPrefix(path, "tile/data/002") { // indexes 512..767
					if mode == "http-500" {
						return http.StatusInternalServerError, nil, true
					}
					return http.StatusOK, make([]byte, 64), true // wrong bytes: fails authentication
				}
				return 0, nil, false
			})
			s := newTestStatic(t, l, 2048)
			got, stop := runSource(t, s)
			waitFor(t, "start", func() bool { return s.Health().TreeSize == 512 })

			l.visible.Store(1024)
			waitFor(t, "errors", func() bool { return s.Health().Retries >= 2 })
			if h := s.Health(); h.Next != 512 || h.SkippedCatchup != 0 || len(got()) != 0 {
				t.Fatalf("cursor moved past a failing tile: %+v, %d certs", h, len(got()))
			}

			// Now the head is far enough ahead that bounded catch-up jumps past the bad tile:
			// target = roundUp(3072-2048, 256) = 1024, never beyond the verified size.
			l.visible.Store(3072)
			waitFor(t, "catch-up", func() bool { return s.Health().Next == 3072 })
			stop()
			idx := indexes(got())
			for i := int64(512); i < 1024; i++ {
				if idx[i] {
					t.Fatalf("index %d inside the skipped range was delivered", i)
				}
			}
			h := s.Health()
			if h.SkippedCatchup != 512 || len(idx) != 2048 || h.EntriesRead != 2048 {
				t.Fatalf("skipped %d, delivered %d, read %d", h.SkippedCatchup, len(idx), h.EntriesRead)
			}
			want := map[string]string{"hash-mismatch": "integrity", "http-500": "timeout"}[mode]
			if h.ErrorsByClass[want] == 0 {
				t.Fatalf("errors not classified as %s: %v (%s)", want, h.ErrorsByClass, h.LastError)
			}
		})
	}
}

func TestStaticCheckpointRegression(t *testing.T) {
	l := newTestStaticLog(t, 1024, nil)
	l.visible.Store(512)
	s := newTestStatic(t, l, 4096)
	_, stop := runSource(t, s)
	waitFor(t, "start", func() bool { return s.Health().TreeSize == 512 })
	l.visible.Store(768)
	waitFor(t, "grow", func() bool { return s.Health().Next == 768 })
	l.visible.Store(600)
	waitFor(t, "regression", func() bool { return s.Health().Regressions > 0 })
	h := s.Health()
	stop()
	if h.TreeSize != 768 || h.Next != 768 || h.State != StateDegraded {
		t.Fatalf("regression must keep the old tree and cursor: %+v", h)
	}
}

// A 429 with an enormous Retry-After must stay bounded by our timeouts.
func TestStaticRetryAfterIsBounded(t *testing.T) {
	l := newTestStaticLog(t, 512, nil)
	l.visible.Store(256)
	s := newTestStatic(t, l, 4096)
	_, stop := runSource(t, s)
	waitFor(t, "start", func() bool { return s.Health().TreeSize == 256 })
	l.setFault(func(path string) (int, []byte, bool) {
		return http.StatusTooManyRequests, nil, true
	})
	l.visible.Store(512)
	waitFor(t, "bounded failure", func() bool { return s.Health().Retries >= 2 })
	l.setFault(nil)
	waitFor(t, "recovery", func() bool { return s.Health().Next == 512 })
	stop()
}

func TestStaticCancelWhileBlockedOnChannel(t *testing.T) {
	l := newTestStaticLog(t, 512, nil)
	l.visible.Store(256)
	s := newTestStatic(t, l, 4096)
	ctx, cancel := context.WithCancel(context.Background())
	out := make(chan Cert) // nobody reads: the first send blocks
	done := make(chan error, 1)
	go func() { done <- s.Run(ctx, out) }()
	waitFor(t, "start", func() bool { return s.Health().TreeSize == 256 })
	l.visible.Store(512)
	waitFor(t, "blocked on send", func() bool { return s.Health().EntriesRead == 1 })
	cancel()
	select {
	case err := <-done:
		if err != context.Canceled {
			t.Fatalf("Run returned %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Run did not return after cancellation while blocked on send")
	}
	if h := s.Health(); h.Next != 256 {
		t.Fatalf("cursor advanced past an entry that was never handed off: next=%d", h.Next)
	}
}
