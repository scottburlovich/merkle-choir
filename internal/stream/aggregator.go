// Package stream turns Certs into 500 ms events and fans them out to browsers.
package stream

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"math/rand/v2"
	"slices"
	"sort"
	"sync/atomic"
	"time"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
	"github.com/scottburlovich/merkle-choir/internal/score"
)

// Event is the v2 wire message, sent once per tick.
type Event struct {
	V        int               `json:"v"`
	T        int64             `json:"t"`
	Mode     string            `json:"mode"`
	Feed     string            `json:"feed"`
	Counts   Counts            `json:"counts"`
	Notes    []Note            `json:"notes"`
	Accents  []Accent          `json:"accents"`
	Sus      []Sus             `json:"sus"`
	Overflow Overflow          `json:"overflow"`
	Today    Today             `json:"today"`
	Sources  map[string]string `json:"sources"`
}

type Counts struct {
	Entries          int64            `json:"entries"` // source-side, a different interval from the rest
	Issuances        int64            `json:"issuances"`
	FlaggedIssuances int64            `json:"flaggedIssuances"`
	FlaggedDomains   int64            `json:"flaggedDomains"`
	Wildcard         int64            `json:"wildcard"`
	Sensitive        int64            `json:"sensitive"`
	ByCA             map[string]int64 `json:"byCa"`
}

type Note struct {
	D    string `json:"d"`
	U    string `json:"u"`
	CA   string `json:"ca"`
	More int    `json:"more"` // other note-eligible issuances from this CA this tick
	A    int64  `json:"a"`
	I    *Info  `json:"i,omitempty"`
}

type Accent struct {
	D    string `json:"d"`
	CA   string `json:"ca"`
	Kind string `json:"kind"` // wildcard | sensitive
	A    int64  `json:"a"`
	I    *Info  `json:"i,omitempty"`
}

// Info is what the page's hover card shows about a certificate, from its log entry.
type Info struct {
	Issuer    string `json:"iss,omitempty"`
	NotBefore int64  `json:"nb,omitempty"` // unix ms
	NotAfter  int64  `json:"na,omitempty"`
	SHA256    string `json:"fp,omitempty"` // hex, of the logged DER
	Log       string `json:"log,omitempty"`
	Precert   bool   `json:"pre,omitempty"`
}

// infoOf: nil when the source gave no certificate details (the synthetic fixture).
func infoOf(c ingest.Cert) *Info {
	if c.Issuer == "" && c.SHA256 == ([32]byte{}) {
		return nil
	}
	i := &Info{Issuer: c.Issuer, Log: c.Source, Precert: c.Precert}
	if !c.NotBefore.IsZero() {
		i.NotBefore, i.NotAfter = c.NotBefore.UnixMilli(), c.NotAfter.UnixMilli()
	}
	if c.SHA256 != ([32]byte{}) {
		i.SHA256 = hex.EncodeToString(c.SHA256[:])
	}
	return i
}

type Sus struct {
	D     string   `json:"d"`
	U     string   `json:"u"`
	CA    string   `json:"ca"`
	Score int      `json:"score"`
	A     int64    `json:"a"`
	Why   []string `json:"why"`
	I     *Info    `json:"i,omitempty"`
}

type Overflow struct {
	Sus int `json:"sus"`
}

type Today struct {
	FlaggedIssuances int64  `json:"flaggedIssuances"`
	Since            string `json:"since"`
}

// Feed states, computed from source states.
const (
	FeedLive     = "live"
	FeedDegraded = "degraded"
	FeedDown     = "down"
)

const (
	capSus     = 10
	capAccents = 2
	// Notes per tick follow the real volume: one for every notesPer issuances in the tick, between 1 and
	// capNotes (so 4 at about 300 issuances/s, 12 at about 960/s), and the music's density with them.
	capNotes = 12
	notesPer = 40
)

// noteCap is how many notes a tick with this many issuances sends.
func noteCap(issuances int64) int {
	return int(min(capNotes, max(1, (issuances+notesPer/2)/notesPer)))
}

// Stats are processor-level counters, readable from any goroutine.
type Stats struct {
	Issuances, Duplicates, DedupeFallback, FlaggedIssuances, FlaggedDomains,
	SansTruncated, NamesRejected, Stale atomic.Int64
	DedupeSize atomic.Int64 // IDs held by dedupe, sampled each tick
}

type StatsSnapshot struct {
	Issuances        int64 `json:"issuances"`
	Duplicates       int64 `json:"duplicates"`
	DedupeFallback   int64 `json:"dedupeFallback"`
	FlaggedIssuances int64 `json:"flaggedIssuances"`
	FlaggedDomains   int64 `json:"flaggedDomains"`
	SansTruncated    int64 `json:"sansTruncated"`
	NamesRejected    int64 `json:"namesRejected"`
	Stale            int64 `json:"stale"` // counted but too old to be placed in any bucket
	DedupeSize       int64 `json:"dedupeSize"`
}

func (s *Stats) Snapshot() StatsSnapshot {
	return StatsSnapshot{s.Issuances.Load(), s.Duplicates.Load(), s.DedupeFallback.Load(), s.FlaggedIssuances.Load(),
		s.FlaggedDomains.Load(), s.SansTruncated.Load(), s.NamesRejected.Load(), s.Stale.Load(), s.DedupeSize.Load()}
}

// Aggregator owns dedupe, scoring and per-tick bucket state. It is used by the processor
// goroutine only; Stats, LastTick and Feed are the only fields read elsewhere.
type Aggregator struct {
	Stats    Stats
	LastTick atomic.Int64 // unix nanos of the last tick
	feed     atomic.Value // string

	mode        string
	scorer      *score.Scorer
	dedupe      *ingest.Dedupe
	maxEventAge time.Duration
	rng         *rand.Rand

	counts   Counts
	notes    map[string]*noteSlot
	rr       int
	accents  []pending[Accent]
	accSeen  int
	sus      []pending[Sus] // sorted by score desc, then arrival
	overflow int

	today       int64
	todaySince  time.Time
	lastEntries map[string]int64
}

type pending[T any] struct {
	item T
	ts   time.Time
}

type noteSlot struct {
	notes []pending[Note] // a uniform sample of up to capNotes of this CA's note-eligible issuances
	seen  int
}

// caOrder fixes round-robin order; unknown keys sort after these.
var caOrder = []string{"letsencrypt", "google", "digicert", "sectigo", "other"}

func NewAggregator(mode string, scorer *score.Scorer, dedupe *ingest.Dedupe, maxEventAge time.Duration, seed uint64) *Aggregator {
	a := &Aggregator{mode: mode, scorer: scorer, dedupe: dedupe, maxEventAge: maxEventAge,
		rng: rand.New(rand.NewPCG(seed, seed+1)), lastEntries: map[string]int64{}}
	a.feed.Store(FeedDown)
	a.reset()
	return a
}

func (a *Aggregator) Feed() string { return a.feed.Load().(string) }

func (a *Aggregator) reset() {
	a.counts = Counts{ByCA: map[string]int64{}}
	a.notes = map[string]*noteSlot{}
	a.accents, a.accSeen, a.sus, a.overflow = a.accents[:0], 0, a.sus[:0], 0
}

// Add processes one certificate: dedupe, score, count, and offer it to at most one bucket.
func (a *Aggregator) Add(c ingest.Cert, now time.Time) {
	if a.dedupe.Seen(c.ID, now) {
		a.Stats.Duplicates.Add(1)
		return
	}
	a.Stats.Issuances.Add(1)
	if !c.IDExact {
		a.Stats.DedupeFallback.Add(1)
	}
	is := a.scorer.ScoreIssuance(c.DNSNames)
	a.Stats.SansTruncated.Add(int64(is.Truncated))
	a.Stats.NamesRejected.Add(int64(is.Rejected))
	a.counts.Issuances++
	a.counts.ByCA[c.CA]++
	if !is.Valid() {
		return
	}
	if is.Wildcard {
		a.counts.Wildcard++
	}
	if is.Sensitive {
		a.counts.Sensitive++
	}
	flagged := is.Flagged > 0
	if flagged {
		a.counts.FlaggedIssuances++
		a.counts.FlaggedDomains += int64(is.Flagged)
		a.Stats.FlaggedIssuances.Add(1)
		a.Stats.FlaggedDomains.Add(int64(is.Flagged))
		a.today++
	}
	if now.Sub(c.Timestamp) > a.maxEventAge {
		a.Stats.Stale.Add(1) // counted above, never placed in a bucket
		return
	}
	d, u := is.Rep.Display(), is.Rep.DisplayUnicode()
	if u != "" && is.Rep.Wildcard {
		u = "*." + u
	}
	switch {
	case flagged:
		why := append([]string(nil), is.RepResult.Reasons...)
		if is.Wildcard {
			why = append(why, "wildcard certificate")
		}
		a.offerSus(pending[Sus]{Sus{D: d, U: u, CA: c.CA, Score: is.RepResult.Score, Why: why, I: infoOf(c)}, c.Timestamp})
	case is.Wildcard || is.Sensitive:
		kind := "wildcard"
		if !is.Wildcard {
			kind = "sensitive"
		}
		a.accSeen++ // reservoir sample of capAccents
		p := pending[Accent]{Accent{D: d, CA: c.CA, Kind: kind, I: infoOf(c)}, c.Timestamp}
		if len(a.accents) < capAccents {
			a.accents = append(a.accents, p)
		} else if j := a.rng.IntN(a.accSeen); j < capAccents {
			a.accents[j] = p
		}
	default:
		s := a.notes[c.CA]
		if s == nil {
			s = &noteSlot{}
			a.notes[c.CA] = s
		}
		s.seen++ // reservoir of capNotes per CA
		p := pending[Note]{Note{D: d, U: u, CA: c.CA, I: infoOf(c)}, c.Timestamp}
		if len(s.notes) < capNotes {
			s.notes = append(s.notes, p)
		} else if j := a.rng.IntN(s.seen); j < capNotes {
			s.notes[j] = p
		}
	}
}

// offerSus keeps the top capSus by score, ties to the earliest; the rest are overflow.
func (a *Aggregator) offerSus(p pending[Sus]) {
	i := sort.Search(len(a.sus), func(i int) bool { return a.sus[i].item.Score < p.item.Score })
	if i >= capSus {
		a.overflow++
		return
	}
	a.sus = append(a.sus, pending[Sus]{})
	copy(a.sus[i+1:], a.sus[i:])
	a.sus[i] = p
	if len(a.sus) > capSus {
		a.sus = a.sus[:capSus]
		a.overflow++
	}
}

// Tick closes the current interval and returns its event.
func (a *Aggregator) Tick(now time.Time, hs []ingest.Health) Event {
	ev := Event{V: 2, T: now.UnixMilli(), Mode: a.mode, Counts: a.counts,
		Notes: []Note{}, Accents: []Accent{}, Sus: []Sus{}, Sources: map[string]string{}}

	for _, h := range hs {
		ev.Counts.Entries += h.EntriesRead - a.lastEntries[h.Name]
		a.lastEntries[h.Name] = h.EntriesRead
		ev.Sources[h.Name] = h.State
	}
	ev.Feed = feedState(hs)
	a.feed.Store(ev.Feed)

	age := func(ts time.Time) int64 { return max(0, now.Sub(ts).Milliseconds()) }
	fresh := func(ts time.Time) bool { return now.Sub(ts) <= a.maxEventAge }
	for _, p := range a.sus {
		if fresh(p.ts) {
			p.item.A = age(p.ts)
			ev.Sus = append(ev.Sus, p.item)
		}
	}
	ev.Overflow.Sus = a.overflow
	for _, p := range a.accents {
		if fresh(p.ts) {
			p.item.A = age(p.ts)
			ev.Accents = append(ev.Accents, p.item)
		}
	}
	// Notes round-robin over the CAs from a rotating start, one from each per round, so every CA gets turns
	// under the cap and the mix of CAs is kept; the cap follows this tick's issuances.
	var cas []string
	for _, k := range caOrder {
		if a.notes[k] != nil {
			cas = append(cas, k)
		}
	}
	var extra []string
	for k := range a.notes {
		if !slices.Contains(caOrder, k) {
			extra = append(extra, k)
		}
	}
	sort.Strings(extra)
	cas = append(cas, extra...)
	want := noteCap(ev.Counts.Issuances)
	sent := map[string]int{}
	for round := 0; len(ev.Notes) < want; round++ {
		more := false
		for i := range cas {
			if len(ev.Notes) == want {
				break
			}
			ca := cas[(a.rr+i)%len(cas)]
			s := a.notes[ca]
			if round >= len(s.notes) {
				continue
			}
			more = true
			if p := s.notes[round]; fresh(p.ts) {
				n := p.item
				n.A = age(p.ts)
				ev.Notes = append(ev.Notes, n)
				sent[ca]++
			}
		}
		if !more {
			break
		}
	}
	for i := range ev.Notes {
		ca := ev.Notes[i].CA
		ev.Notes[i].More = a.notes[ca].seen - sent[ca] // the CA's note-eligible issuances not sent
	}
	a.rr++

	day := now.UTC().Truncate(24 * time.Hour)
	if !day.Equal(a.todaySince) {
		if !a.todaySince.IsZero() {
			a.today = ev.Counts.FlaggedIssuances // this tick's flags belong to the new day
		}
		a.todaySince = day
	}
	ev.Today = Today{FlaggedIssuances: a.today, Since: a.todaySince.Format(time.RFC3339)}

	a.reset()
	a.Stats.DedupeSize.Store(int64(a.dedupe.Len()))
	a.LastTick.Store(now.UnixNano())
	return ev
}

// feedState: live = some source live and none down; degraded = some live, some down;
// down = none live. A source in "degraded" state (recent regression) is still serving.
func feedState(hs []ingest.Health) string {
	live, down := 0, 0
	for _, h := range hs {
		switch h.State {
		case ingest.StateLive, ingest.StateDegraded:
			live++
		case ingest.StateDown:
			down++
		}
	}
	switch {
	case live == 0:
		return FeedDown
	case down > 0:
		return FeedDegraded
	default:
		return FeedLive
	}
}

// Process runs the processor loop: it owns the aggregator, ticks every interval, and
// hands each marshalled event to publish (which must not block).
func Process(ctx context.Context, in <-chan ingest.Cert, agg *Aggregator, sources []ingest.Source,
	interval time.Duration, publish func([]byte)) {
	t := time.NewTicker(interval)
	defer t.Stop()
	hs := make([]ingest.Health, len(sources))
	for {
		select {
		case <-ctx.Done():
			return
		case c := <-in:
			agg.Add(c, time.Now())
		case now := <-t.C:
			for i, s := range sources {
				hs[i] = s.Health()
			}
			msg, err := json.Marshal(agg.Tick(now, hs))
			if err != nil {
				panic(err) // only plain types: unreachable
			}
			publish(msg)
		}
	}
}
