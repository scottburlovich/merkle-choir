package stream

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
	"github.com/scottburlovich/merkle-choir/internal/score"
)

func wsURL(s *httptest.Server) string { return "ws" + strings.TrimPrefix(s.URL, "http") + "/ws" }

func dial(t *testing.T, s *httptest.Server, hdr http.Header) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return websocket.Dial(ctx, wsURL(s), &websocket.DialOptions{HTTPHeader: hdr})
}

func waitUntil(t *testing.T, what string, d time.Duration, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(d)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestSlowClientIsCancelledWithoutBlocking(t *testing.T) {
	h := NewHub(10, 0, nil)
	c, err := h.register("10.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	for range 100 { // nobody drains c.send
		h.Broadcast([]byte("x"))
	}
	if time.Since(start) > 100*time.Millisecond {
		t.Fatal("Broadcast blocked on a slow client")
	}
	select {
	case <-c.ctx.Done():
	default:
		t.Fatal("slow client was not cancelled")
	}
	h.unregister(c)
	h.unregister(c) // idempotent: slots are released once
	if n, ips := h.Counts(); n != 0 || ips != 0 {
		t.Fatalf("counts %d %d", n, ips)
	}
}

func TestLimits(t *testing.T) {
	h := NewHub(3, 2, nil)
	a, _ := h.register("1.1.1.1")
	h.register("1.1.1.1")
	if _, err := h.register("1.1.1.1"); err == nil {
		t.Fatal("per-IP limit not enforced")
	}
	h.register("2.2.2.2")
	if _, err := h.register("3.3.3.3"); err == nil {
		t.Fatal("client limit not enforced")
	}
	h.unregister(a)
	if _, err := h.register("1.1.1.1"); err != nil {
		t.Fatal("slot not released")
	}
}

func TestRegisterAfterShutdownRefused(t *testing.T) {
	h := NewHub(10, 0, nil)
	h.Shutdown(context.Background())
	if _, err := h.register("1.1.1.1"); err == nil {
		t.Fatal("register after Shutdown succeeded")
	}
	srv := httptest.NewServer(Handler(newTestAgg(t), h, nil, "demo"))
	defer srv.Close()
	_, resp, err := dial(t, srv, nil)
	if err == nil || resp == nil || resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("want a plain 503, got %v %v", resp, err)
	}
}

func TestOriginRejected(t *testing.T) {
	h := NewHub(10, 0, nil)
	srv := httptest.NewServer(Handler(newTestAgg(t), h, nil, "demo"))
	defer srv.Close()
	_, resp, err := dial(t, srv, http.Header{"Origin": {"https://elsewhere.example"}})
	if err == nil || resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("cross-origin upgrade not refused: %v %v", resp, err)
	}
	waitUntil(t, "slot release", time.Second, func() bool { n, _ := h.Counts(); return n == 0 })
	c, _, err := dial(t, srv, http.Header{"Origin": {srv.URL}})
	if err != nil {
		t.Fatalf("same-origin upgrade refused: %v", err)
	}
	c.CloseNow()
}

func TestShutdownClosesEveryConnectionAndReleasesSlots(t *testing.T) {
	h := NewHub(50, 0, nil)
	srv := httptest.NewServer(Handler(newTestAgg(t), h, nil, "demo"))
	defer srv.Close()
	const n = 20
	var conns []*websocket.Conn
	for range n {
		c, _, err := dial(t, srv, nil)
		if err != nil {
			t.Fatal(err)
		}
		conns = append(conns, c)
	}
	waitUntil(t, "registration", time.Second, func() bool { k, _ := h.Counts(); return k == n })
	h.Broadcast([]byte(`{"v":2}`))

	var wg sync.WaitGroup
	codes := make(chan websocket.StatusCode, n)
	for _, c := range conns {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				if _, _, err := c.Read(context.Background()); err != nil {
					codes <- websocket.CloseStatus(err)
					if websocket.CloseStatus(err) == -1 {
						t.Log(err)
					}
					return
				}
			}
		}()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	start := time.Now()
	h.Shutdown(ctx)
	if time.Since(start) > 3*time.Second {
		t.Fatal("Shutdown overran its deadline")
	}
	wg.Wait()
	close(codes)
	for code := range codes {
		if code != websocket.StatusGoingAway {
			t.Fatalf("client saw close status %v, want going away", code)
		}
	}
	if k, ips := h.Counts(); k != 0 || ips != 0 {
		t.Fatalf("slots not released: %d clients, %d IPs", k, ips)
	}
}

// Demo end to end: fixture → processor → hub → WebSocket; a sus item arrives within 6 s.
func TestDemoEndToEndSusWithin6s(t *testing.T) {
	cfg := demoScoring(t)
	var brands []string
	for _, b := range cfg.Brands {
		brands = append(brands, b.Name)
	}
	fx, err := ingest.NewFixture(ingest.FixtureConfig{Name: "demo", Seed: 20261212, Rate: 200, Brands: brands})
	if err != nil {
		t.Fatal(err)
	}
	agg := NewAggregator("demo", score.New(cfg), ingest.NewDedupe(10*time.Minute, 250000), 120*time.Second, 1)
	h := NewHub(10, 0, nil)
	srv := httptest.NewServer(Handler(agg, h, []ingest.Source{fx}, "demo"))
	defer srv.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	in := make(chan ingest.Cert, 4096)
	go fx.Run(ctx, in)
	go Process(ctx, in, agg, []ingest.Source{fx}, 500*time.Millisecond, h.Broadcast)

	start := time.Now()
	c, _, err := dial(t, srv, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	rctx, rcancel := context.WithTimeout(ctx, 6*time.Second)
	defer rcancel()
	for {
		_, b, err := c.Read(rctx)
		if err != nil {
			t.Fatalf("no sus within 6 s: %v", err)
		}
		var ev Event
		if err := json.Unmarshal(b, &ev); err != nil {
			t.Fatal(err)
		}
		if ev.Mode != "demo" || ev.Feed != FeedLive {
			t.Fatalf("mode %s feed %s", ev.Mode, ev.Feed)
		}
		if len(ev.Sus) > 0 {
			t.Logf("first sus after %v: %s %v", time.Since(start).Round(time.Millisecond), ev.Sus[0].D, ev.Sus[0].Why)
			break
		}
	}
	resp, err := http.Get(srv.URL + "/status")
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("/status: %v %v", resp, err)
	}
	if resp, _ := http.Get(srv.URL + "/healthz"); resp.StatusCode != 200 {
		t.Fatal("/healthz not ok while ticking")
	}
}
