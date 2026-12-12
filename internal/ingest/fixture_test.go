package ingest

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"
)

func fixtureCfg(seed uint64) FixtureConfig {
	return FixtureConfig{Name: "demo", Seed: seed, Rate: 200, Brands: []string{"acmebank", "globexpay"}}
}

func firstN(g *fixtureGen, n int) []Cert {
	out := make([]Cert, n)
	for i := range out {
		out[i] = g.peek()
		g.advance()
	}
	return out
}

func TestFixtureDeterministic(t *testing.T) {
	a := firstN(newFixtureGen(fixtureCfg(42)), 200)
	b := firstN(newFixtureGen(fixtureCfg(42)), 200)
	if !reflect.DeepEqual(a, b) {
		t.Fatal("same seed must give the same first 200 events")
	}
	if reflect.DeepEqual(a, firstN(newFixtureGen(fixtureCfg(43)), 200)) {
		t.Fatal("different seeds gave identical sequences")
	}
}

func TestFixtureReservedNamesAndShape(t *testing.T) {
	g := newFixtureGen(fixtureCfg(7))
	cs := firstN(g, 20000)
	reserved := func(n string) bool {
		for _, s := range []string{".example", ".test", ".example.com", ".example.net", ".example.org"} {
			if strings.HasSuffix(n, s) {
				return true
			}
		}
		return false
	}
	ids := map[[16]byte]int{}
	reds, prev := 0, -1
	for i, c := range cs {
		ids[c.ID]++
		if c.Index != int64(i) {
			t.Fatalf("index %d at position %d", c.Index, i)
		}
		for _, n := range c.DNSNames {
			if !reserved(n) {
				t.Fatalf("non-reserved name %q", n)
			}
		}
		if strings.Count(c.DNSNames[0], "-") == 2 && (strings.HasPrefix(c.DNSNames[0], "acmebank-") || strings.HasPrefix(c.DNSNames[0], "globexpay-")) {
			if c.Precert || prev < 0 || ids[c.ID] == 1 { // count each scripted issuance once
				if prev >= 0 && i-prev < 700 {
					t.Fatalf("scripted lookalikes only %d entries apart", i-prev)
				}
				reds++
				prev = i
			}
		}
	}
	twice := 0
	for _, n := range ids {
		if n == 2 {
			twice++
		}
	}
	if f := float64(twice) / float64(len(ids)); f < 0.25 || f > 0.35 {
		t.Fatalf("%.2f of issuances emitted twice, want ~0.30", f)
	}
	if reds < 15 { // 20000 entries ≈ 15,400 issuances ≈ 77 s at 200/s → ~15 at one per 4-6 s
		t.Fatalf("only %d scripted lookalikes", reds)
	}
}

func TestFixtureRunCancelWhileBlocked(t *testing.T) {
	f, err := NewFixture(fixtureCfg(1))
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- f.Run(ctx, make(chan Cert)) }()
	time.Sleep(150 * time.Millisecond)
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("Run did not return")
	}
	if h := f.Health(); h.Next != 0 || h.EntriesRead != 0 {
		t.Fatalf("cursor moved without a handoff: %+v", h)
	}
}
