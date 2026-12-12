package ingest

import (
	"context"
	_ "embed"
	"fmt"
	"math/rand/v2"
	"strings"
	"time"
)

//go:embed fixture_words.txt
var fixtureWordsTxt string

// FixtureConfig configures the deterministic offline demo source.
type FixtureConfig struct {
	Name string
	Seed uint64
	Rate int // issuances per second (before ~30% are emitted twice)
	// Brands are fictional brand names (listed as brands in config.demo.yaml only);
	// lookalikes of them are the demo's red domains.
	Brands []string
}

// Fixture emits synthetic certificates on reserved names only (RFC 2606 / RFC 6761).
// The sequence depends only on the seed; timestamps are the emit time.
type Fixture struct {
	cfg FixtureConfig
	st  *stats
	gen *fixtureGen
}

func NewFixture(cfg FixtureConfig) (*Fixture, error) {
	if cfg.Rate <= 0 {
		cfg.Rate = 200
	}
	if len(cfg.Brands) == 0 {
		return nil, fmt.Errorf("fixture %s: at least one fictional brand is required", cfg.Name)
	}
	return &Fixture{cfg: cfg, st: newStats(cfg.Name), gen: newFixtureGen(cfg)}, nil
}

func (f *Fixture) Name() string   { return f.cfg.Name }
func (f *Fixture) Health() Health { return f.st.health() }

func (f *Fixture) Run(ctx context.Context, out chan<- Cert) error {
	const step = 50 * time.Millisecond
	t := time.NewTicker(step)
	defer t.Stop()
	perStep := float64(f.cfg.Rate) * step.Seconds()
	var owed float64
	f.st.ok()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-t.C:
		}
		owed += perStep
		for ; owed >= 1; owed-- {
			c := f.gen.peek()
			c.Timestamp = time.Now()
			if !send(ctx, out, c) {
				return ctx.Err() // cursor stays on the unsent entry
			}
			f.gen.advance()
			f.st.entry(c.Precert)
			f.st.next.Store(f.gen.index)
			f.st.treeSize.Store(f.gen.index)
		}
		f.st.ok()
	}
}

var fixtureTLDs = []string{"example", "test", "example.com", "example.net", "example.org"}

var fixtureCAs = []struct {
	key string
	p   float64
}{{"letsencrypt", 0.45}, {"google", 0.30}, {"other", 0.18}, {"sectigo", 0.04}, {"digicert", 0.03}}

var fixtureLures = []string{"login", "verify", "account", "secure", "update", "billing", "support", "signin"}

type fixtureGen struct {
	cfg     FixtureConfig
	rng     *rand.Rand
	words   []string
	index   int64 // entries emitted
	issued  int64 // distinct issuances generated
	nextRed int64 // issuance number of the next scripted lookalike
	cur     *Cert
	twin    *Cert // final certificate of the current precert, emitted next
}

func newFixtureGen(cfg FixtureConfig) *fixtureGen {
	g := &fixtureGen{cfg: cfg, rng: rand.New(rand.NewPCG(cfg.Seed, cfg.Seed^0x9e3779b97f4a7c15)), words: strings.Fields(fixtureWordsTxt)}
	g.nextRed = int64(cfg.Rate) * 2 // first red after ~2 s, then every 4-6 s
	return g
}

// peek returns the next certificate without consuming it, so a cancelled send loses nothing.
func (g *fixtureGen) peek() Cert {
	if g.cur == nil {
		if g.twin != nil {
			g.cur, g.twin = g.twin, nil
		} else {
			c := g.issuance()
			g.cur = &c
		}
	}
	c := *g.cur
	c.Index = g.index
	return c
}

func (g *fixtureGen) advance() {
	g.cur = nil
	g.index++
}

func (g *fixtureGen) issuance() Cert {
	g.issued++
	c := Cert{Source: g.cfg.Name, IDExact: true, CA: g.ca()}
	for i := range c.ID {
		c.ID[i] = byte(g.rng.UintN(256))
	}
	switch {
	case g.issued >= g.nextRed:
		c.DNSNames = []string{g.scriptedLookalike()}
		g.nextRed = g.issued + int64(float64(g.cfg.Rate)*(4+2*g.rng.Float64()))
	case g.rng.Float64() < 0.001:
		c.DNSNames = []string{g.typoLookalike()}
	default:
		c.DNSNames = g.benignNames()
	}
	// ~30% of issuances appear twice (precert, then final certificate), exercising dedupe.
	if g.rng.Float64() < 0.30 {
		c.Precert = true
		twin := c
		twin.Precert = false
		g.twin = &twin
	}
	return c
}

func (g *fixtureGen) pick(xs []string) string { return xs[g.rng.IntN(len(xs))] }

func (g *fixtureGen) ca() string {
	r := g.rng.Float64()
	for _, c := range fixtureCAs {
		if r < c.p {
			return c.key
		}
		r -= c.p
	}
	return "other"
}

func (g *fixtureGen) benignNames() []string {
	tld := g.pick(fixtureTLDs)
	base := g.pick(g.words)
	switch r := g.rng.Float64(); {
	case r < 0.35:
		base += "-" + g.pick(g.words)
	case r < 0.45:
		base += fmt.Sprintf("%d", g.rng.IntN(100))
	}
	name := base + "." + tld
	switch r := g.rng.Float64(); {
	case r < 0.08:
		return []string{"*." + name, name}
	case r < 0.40:
		return []string{name, "www." + name}
	case r < 0.50:
		return []string{g.pick([]string{"api", "mail", "shop", "blog", "app"}) + "." + name}
	default:
		return []string{name}
	}
}

// scriptedLookalike always scores above the demo threshold: brand + two lure keywords.
func (g *fixtureGen) scriptedLookalike() string {
	a := g.pick(fixtureLures)
	b := g.pick(fixtureLures)
	for b == a {
		b = g.pick(fixtureLures)
	}
	return fmt.Sprintf("%s-%s-%s.%s", g.pick(g.cfg.Brands), a, b, g.pick([]string{"example", "test"}))
}

// typoLookalike: one substituted letter plus a lure, which may or may not reach the threshold.
func (g *fixtureGen) typoLookalike() string {
	b := []byte(g.pick(g.cfg.Brands))
	i := 1 + g.rng.IntN(len(b)-1)
	b[i] = "aeiou01"[g.rng.IntN(7)]
	return fmt.Sprintf("%s-%s.%s", b, g.pick(fixtureLures), g.pick([]string{"example", "test"}))
}
