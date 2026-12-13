package stream

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"go.yaml.in/yaml/v3"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
	"github.com/scottburlovich/merkle-choir/internal/score"
)

func demoScoring(t testing.TB) score.Config {
	t.Helper()
	b, err := os.ReadFile("../../config.demo.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var c struct {
		Scoring score.Config `yaml:"scoring"`
	}
	if err := yaml.Unmarshal(b, &c); err != nil {
		t.Fatal(err)
	}
	return c.Scoring
}

func newTestAgg(t testing.TB) *Aggregator {
	return NewAggregator("demo", score.New(demoScoring(t)), ingest.NewDedupe(10*time.Minute, 250000), 120*time.Second, 1)
}

var idSeq int

func cert(ca string, ts time.Time, names ...string) ingest.Cert {
	idSeq++
	var id [16]byte
	copy(id[:], fmt.Sprint(idSeq))
	return ingest.Cert{ID: id, IDExact: true, CA: ca, Timestamp: ts, DNSNames: names}
}

func TestBucketCapsAndOneBucketPerIssuance(t *testing.T) {
	a := newTestAgg(t)
	now := time.Now()
	for i := range 50 {
		a.Add(cert("letsencrypt", now, fmt.Sprintf("acmebank-login-verify-n%d.example", i)), now) // flagged
		a.Add(cert("google", now, fmt.Sprintf("*.fern%d.example", i)), now)                       // wildcard
		for _, ca := range []string{"letsencrypt", "google", "digicert", "sectigo", "other"} {
			a.Add(cert(ca, now, fmt.Sprintf("meadow%d-%s.example", i, ca)), now)
		}
	}
	// A flagged wildcard goes to sus only, with the wildcard as a reason.
	a.Add(cert("sectigo", now, "*.globexpay-secure-account.example"), now)
	ev := a.Tick(now.Add(400*time.Millisecond), nil)

	if len(ev.Sus) != capSus || ev.Overflow.Sus != 51-capSus {
		t.Fatalf("sus %d overflow %d", len(ev.Sus), ev.Overflow.Sus)
	}
	// 351 issuances: 9 notes, so every CA once, then 4 of them twice.
	if len(ev.Accents) != capAccents || len(ev.Notes) != 9 {
		t.Fatalf("accents %d notes %d", len(ev.Accents), len(ev.Notes))
	}
	if ev.Counts.Issuances != 50*7+1 || ev.Counts.FlaggedIssuances != 51 || ev.Counts.Wildcard != 51 {
		t.Fatalf("counts %+v", ev.Counts)
	}
	seen := map[string]bool{}
	for _, d := range append(append(names(ev.Sus, func(s Sus) string { return s.D }),
		names(ev.Accents, func(s Accent) string { return s.D })...), names(ev.Notes, func(s Note) string { return s.D })...) {
		if seen[d] {
			t.Fatalf("%s in two buckets", d)
		}
		seen[d] = true
	}
	for _, s := range ev.Sus {
		if s.A != 400 || len(s.Why) == 0 {
			t.Fatalf("sus item %+v", s)
		}
	}
	for _, acc := range ev.Accents {
		if acc.Kind != "wildcard" || acc.D[:2] != "*." {
			t.Fatalf("accent %+v", acc)
		}
	}
	notesCA := map[string]int{}
	for _, n := range ev.Notes {
		notesCA[n.CA]++
	}
	for _, n := range ev.Notes {
		if len(notesCA) != 5 || notesCA[n.CA] > 2 || n.More != 50-notesCA[n.CA] {
			t.Fatalf("notes must round-robin the CAs with more = the rest: %+v", ev.Notes)
		}
	}
	// The top sus by score: the flagged wildcard scores the same as the others (6), so
	// ties go to the earliest; it arrived last and is in overflow.
	for _, s := range ev.Sus {
		if s.D == "*.globexpay-secure-account.example" {
			t.Fatal("ties must go to the earliest arrival")
		}
	}
	if ev2 := a.Tick(now.Add(time.Second), nil); len(ev2.Notes)+len(ev2.Sus)+len(ev2.Accents) != 0 || ev2.Counts.Issuances != 0 {
		t.Fatal("tick must reset per-interval state")
	}
}

func names[T any](xs []T, f func(T) string) []string {
	var out []string
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

func TestFlaggedWildcardReason(t *testing.T) {
	a := newTestAgg(t)
	now := time.Now()
	a.Add(cert("sectigo", now, "*.globexpay-secure-account.example"), now)
	ev := a.Tick(now, nil)
	if len(ev.Sus) != 1 || ev.Sus[0].Why[len(ev.Sus[0].Why)-1] != "wildcard certificate" || len(ev.Accents) != 0 {
		t.Fatalf("%+v", ev)
	}
}

func TestStaleIssuancesCountedButNeverPlaced(t *testing.T) {
	a := newTestAgg(t)
	now := time.Now()
	old := now.Add(-3 * time.Minute)
	a.Add(cert("letsencrypt", old, "acmebank-login-verify.example"), now)
	a.Add(cert("google", old, "*.fern.example"), now)
	a.Add(cert("digicert", old, "meadow.example"), now)
	ev := a.Tick(now, nil)
	if len(ev.Sus)+len(ev.Accents)+len(ev.Notes) != 0 {
		t.Fatalf("stale issuances placed: %+v", ev)
	}
	if ev.Counts.Issuances != 3 || ev.Counts.FlaggedIssuances != 1 || ev.Counts.Wildcard != 1 || a.Stats.Stale.Load() != 3 {
		t.Fatalf("stale issuances must still be counted: %+v", ev.Counts)
	}
	// Fresh when added, stale by tick time: also never placed.
	edge := now.Add(-119 * time.Second)
	a.Add(cert("digicert", edge, "meadow2.example"), now)
	if ev := a.Tick(now.Add(2*time.Second), nil); len(ev.Notes) != 0 {
		t.Fatal("an issuance that aged past maxEventAge before the tick was placed")
	}
}

func TestDedupeAcrossTicks(t *testing.T) {
	a := newTestAgg(t)
	now := time.Now()
	c := cert("letsencrypt", now, "meadow.example")
	a.Add(c, now)
	a.Tick(now, nil)
	a.Add(c, now)
	if ev := a.Tick(now, nil); ev.Counts.Issuances != 0 || len(ev.Notes) != 0 || a.Stats.Duplicates.Load() != 1 {
		t.Fatal("a duplicate reappeared in a later tick")
	}
}

func TestFeedState(t *testing.T) {
	h := func(states ...string) []ingest.Health {
		var hs []ingest.Health
		for i, s := range states {
			hs = append(hs, ingest.Health{Name: fmt.Sprint(i), State: s})
		}
		return hs
	}
	for _, tc := range []struct {
		hs   []ingest.Health
		want string
	}{
		{h("live", "live"), FeedLive},
		{h("live", "degraded"), FeedLive},
		{h("live", "lagging"), FeedLive},
		{h("live", "down"), FeedDegraded},
		{h("down", "down"), FeedDown},
		{h("starting", "lagging"), FeedDown},
		{nil, FeedDown},
	} {
		if got := feedState(tc.hs); got != tc.want {
			t.Errorf("%v: got %s want %s", tc.hs, got, tc.want)
		}
	}
}

func TestTodayResetsAtUTCMidnight(t *testing.T) {
	a := newTestAgg(t)
	day1 := time.Date(2026, 12, 12, 23, 59, 59, 0, time.UTC)
	a.Add(cert("other", day1, "acmebank-login-verify.example"), day1)
	if ev := a.Tick(day1, nil); ev.Today.FlaggedIssuances != 1 || ev.Today.Since != "2026-12-12T00:00:00Z" {
		t.Fatalf("%+v", ev.Today)
	}
	day2 := day1.Add(2 * time.Second)
	if ev := a.Tick(day2, nil); ev.Today.FlaggedIssuances != 0 || ev.Today.Since != "2026-12-13T00:00:00Z" {
		t.Fatalf("%+v", ev.Today)
	}
}

type downSource struct{}

func (downSource) Name() string { return "dead" }
func (downSource) Run(ctx context.Context, _ chan<- ingest.Cert) error {
	<-ctx.Done()
	return ctx.Err()
}
func (downSource) Health() ingest.Health { return ingest.Health{Name: "dead", State: ingest.StateDown} }

func TestTicksKeepFlowingWhenEverySourceIsDown(t *testing.T) {
	a := newTestAgg(t)
	ctx, cancel := context.WithCancel(context.Background())
	var mu sync.Mutex
	var msgs [][]byte
	done := make(chan struct{})
	go func() {
		Process(ctx, make(chan ingest.Cert), a, []ingest.Source{downSource{}}, 20*time.Millisecond, func(b []byte) {
			mu.Lock()
			msgs = append(msgs, b)
			mu.Unlock()
		})
		close(done)
	}()
	time.Sleep(150 * time.Millisecond)
	cancel()
	<-done
	if len(msgs) < 4 {
		t.Fatalf("only %d ticks", len(msgs))
	}
	var ev Event
	if err := json.Unmarshal(msgs[len(msgs)-1], &ev); err != nil {
		t.Fatal(err)
	}
	if ev.Feed != FeedDown || ev.Sources["dead"] != "down" || ev.V != 2 || a.Feed() != FeedDown {
		t.Fatalf("%+v", ev)
	}
	if time.Since(time.Unix(0, a.LastTick.Load())) > time.Second {
		t.Fatal("LastTick not updated")
	}
}

func TestEntriesAreSourceDeltas(t *testing.T) {
	a := newTestAgg(t)
	now := time.Now()
	a.Tick(now, []ingest.Health{{Name: "x", EntriesRead: 100, State: "live"}})
	if ev := a.Tick(now, []ingest.Health{{Name: "x", EntriesRead: 130, State: "live"}}); ev.Counts.Entries != 30 {
		t.Fatalf("entries %d", ev.Counts.Entries)
	}
}

// The notes a tick sends follow its issuances: one per 40, between 1 and capNotes.
func TestNoteCapFollowsVolume(t *testing.T) {
	for _, c := range []struct {
		n    int64
		want int
	}{{0, 1}, {10, 1}, {60, 2}, {150, 4}, {180, 5}, {480, 12}, {5000, capNotes}} {
		if got := noteCap(c.n); got != c.want {
			t.Errorf("noteCap(%d) = %d, want %d", c.n, got, c.want)
		}
	}
	a := newTestAgg(t)
	now := time.Now()
	for i := range 600 {
		a.Add(cert("letsencrypt", now, fmt.Sprintf("busy%d.example", i)), now)
	}
	if ev := a.Tick(now, nil); len(ev.Notes) != capNotes || ev.Notes[0].More != 600-capNotes {
		t.Fatalf("a busy tick from one CA: %d notes, more %d", len(ev.Notes), ev.Notes[0].More)
	}
	for i := range 20 {
		a.Add(cert("google", now, fmt.Sprintf("quiet%d.example", i)), now)
	}
	if ev := a.Tick(now, nil); len(ev.Notes) != 1 {
		t.Fatalf("a quiet tick: %d notes", len(ev.Notes))
	}
}
