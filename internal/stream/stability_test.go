//go:build stability

package stream

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"go.yaml.in/yaml/v3"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
	"github.com/scottburlovich/merkle-choir/internal/score"
)

// TestStability: demo feed at config.test.yaml's rate with 200 local clients for
// STABILITY_DURATION (default 5m). Run with:
//
//	docker compose run --rm --build test go test -tags stability -run Stability -timeout 15m -v ./internal/stream/
func TestStability(t *testing.T) {
	dur := 5 * time.Minute
	if v := os.Getenv("STABILITY_DURATION"); v != "" {
		d, err := time.ParseDuration(v)
		if err != nil {
			t.Fatal(err)
		}
		dur = d
	}
	b, err := os.ReadFile("../../config.test.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Fixture struct {
			Seed uint64 `yaml:"seed"`
			Rate int    `yaml:"rate"`
		} `yaml:"fixture"`
		Dedupe struct {
			Window    time.Duration `yaml:"window"`
			MaxPerGen int           `yaml:"maxPerGen"`
		} `yaml:"dedupe"`
		Stream struct {
			MaxEventAge time.Duration `yaml:"maxEventAge"`
			MaxClients  int           `yaml:"maxClients"`
			MaxPerIP    int           `yaml:"maxPerIP"`
		} `yaml:"stream"`
		Ingest struct {
			ChannelSize int `yaml:"channelSize"`
		} `yaml:"ingest"`
		Scoring score.Config `yaml:"scoring"`
	}
	if err := yaml.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	const clients = 200
	var brands []string
	for _, b := range cfg.Scoring.Brands {
		brands = append(brands, b.Name)
	}
	fx, err := ingest.NewFixture(ingest.FixtureConfig{Name: "demo", Seed: cfg.Fixture.Seed, Rate: cfg.Fixture.Rate, Brands: brands})
	if err != nil {
		t.Fatal(err)
	}
	agg := NewAggregator("demo", score.New(cfg.Scoring), ingest.NewDedupe(cfg.Dedupe.Window, cfg.Dedupe.MaxPerGen), cfg.Stream.MaxEventAge, 1)
	hub := NewHub(cfg.Stream.MaxClients, cfg.Stream.MaxPerIP, nil)
	srv := httptest.NewServer(Handler(agg, hub, []ingest.Source{fx}, "demo"))
	defer srv.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	in := make(chan ingest.Cert, cfg.Ingest.ChannelSize)
	go fx.Run(ctx, in)
	go Process(ctx, in, agg, []ingest.Source{fx}, 500*time.Millisecond, hub.Broadcast)
	time.Sleep(2 * time.Second)
	runtime.GC()
	baseline := runtime.NumGoroutine()

	cctx, ccancel := context.WithCancel(context.Background())
	var received, bytes atomic.Int64
	var maxMsg atomic.Int64
	var drops atomic.Int64
	var wg sync.WaitGroup
	url := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws"
	for range clients {
		c, _, err := websocket.Dial(ctx, url, nil)
		if err != nil {
			t.Fatal(err)
		}
		c.SetReadLimit(1 << 20)
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer c.CloseNow()
			for {
				_, m, err := c.Read(cctx)
				if err != nil {
					if cctx.Err() == nil {
						drops.Add(1)
					}
					return
				}
				received.Add(1)
				bytes.Add(int64(len(m)))
				for n := int64(len(m)); ; {
					if cur := maxMsg.Load(); n <= cur || maxMsg.CompareAndSwap(cur, n) {
						break
					}
				}
			}
		}()
	}

	type sample struct {
		at         time.Duration
		goroutines int
		heap       uint64
		dedupe     int64
	}
	var samples []sample
	start := time.Now()
	tick := time.NewTicker(10 * time.Second)
	for time.Since(start) < dur {
		<-tick.C
		runtime.GC()
		var ms runtime.MemStats
		runtime.ReadMemStats(&ms)
		s := sample{time.Since(start).Round(time.Second), runtime.NumGoroutine(), ms.HeapAlloc, agg.Stats.DedupeSize.Load()}
		samples = append(samples, s)
		t.Logf("t=%v goroutines=%d heap=%.1fMiB dedupe=%d clients=%d", s.at, s.goroutines, float64(s.heap)/(1<<20), s.dedupe, func() int { n, _ := hub.Counts(); return n }())
		if s.dedupe > int64(2*cfg.Dedupe.MaxPerGen) {
			t.Errorf("dedupe holds %d IDs, cap is 2x%d", s.dedupe, cfg.Dedupe.MaxPerGen)
		}
	}
	tick.Stop()
	elapsed := time.Since(start)

	// Growth: the final minute against the second minute.
	window := func(from, to time.Duration) (g, h float64) {
		n := 0
		for _, s := range samples {
			if s.at > from && s.at <= to {
				g, h, n = g+float64(s.goroutines), h+float64(s.heap), n+1
			}
		}
		if n == 0 {
			t.Fatalf("no samples in (%v, %v]", from, to)
		}
		return g / float64(n), h / float64(n)
	}
	g2, h2 := window(time.Minute, 2*time.Minute)
	gN, hN := window(elapsed-time.Minute, elapsed)
	st := agg.Stats.Snapshot()
	report := fmt.Sprintf("duration %v, rate %d/s, %d clients\n"+
		"goroutines: minute 2 avg %.0f, final minute avg %.0f (ratio %.3f)\n"+
		"post-GC heap: minute 2 avg %.1f MiB, final minute avg %.1f MiB (ratio %.3f)\n"+
		"issuances %d, duplicates %d, flagged %d, dedupe size at end %d\n"+
		"messages received %d (%.0f/s), avg %.0f B, max %d B, unexpected disconnects %d",
		elapsed.Round(time.Second), cfg.Fixture.Rate, clients, g2, gN, gN/g2, h2/(1<<20), hN/(1<<20), hN/h2,
		st.Issuances, st.Duplicates, st.FlaggedIssuances, st.DedupeSize,
		received.Load(), float64(received.Load())/elapsed.Seconds(), float64(bytes.Load())/float64(received.Load()), maxMsg.Load(), drops.Load())
	t.Log("\n" + report)
	if gN > 1.15*g2 {
		t.Errorf("goroutines grew: %.0f → %.0f", g2, gN)
	}
	if hN > 1.15*h2 {
		t.Errorf("heap grew: %.1f → %.1f MiB", h2/(1<<20), hN/(1<<20))
	}
	if drops.Load() != 0 {
		t.Errorf("%d clients were disconnected", drops.Load())
	}
	if n, _ := hub.Counts(); n != clients {
		t.Errorf("%d clients registered at the end, want %d", n, clients)
	}

	// Disconnect everyone: goroutines return to baseline (±2) within 5 s, slots to 0.
	ccancel()
	wg.Wait()
	deadline := time.Now().Add(5 * time.Second)
	for {
		n, ips := hub.Counts()
		g := runtime.NumGoroutine()
		if n == 0 && ips == 0 && g <= baseline+2 && g >= baseline-2 {
			t.Logf("after disconnect: goroutines %d (baseline %d), slots 0", g, baseline)
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("after 5 s: goroutines %d (baseline %d), clients %d, IPs %d", g, baseline, n, ips)
		}
		time.Sleep(50 * time.Millisecond)
	}
}
