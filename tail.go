package main

import (
	"context"
	"fmt"
	"io"
	"log"
	"math/bits"
	"math/rand/v2"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
	"github.com/scottburlovich/merkle-choir/internal/score"
)

// measureCap bounds the tracer's per-issuance "which logs saw it" map. When it fills, the
// map is cleared and the evictions are counted: unique-contribution figures are then approximate.
const measureCap = 3_000_000

type logStats struct {
	certs int64
	byCA  map[string]int64
	ages  []time.Duration // reservoir sample of (receive time - CT timestamp)
	seenN int64           // ages observed, for reservoir sampling
}

// runPrint is the Phase 1 tracer bullet: tail every selected log concurrently, dedupe and
// score, print flagged names and a 10-second rate line, then a Markdown report.
func runPrint(ctx context.Context, cfg *Config, all bool, dur time.Duration, verbose bool, w io.Writer) error {
	sources, err := cfg.buildSources(all)
	if err != nil {
		return err
	}
	if len(sources) > 16 {
		return fmt.Errorf("tracer supports at most 16 logs")
	}
	scorer := score.New(cfg.Scoring)
	dd := ingest.NewDedupe(cfg.Dedupe.Window, cfg.Dedupe.MaxPerGen)
	out := make(chan ingest.Cert, cfg.Ingest.ChannelSize)

	ctx, cancel := context.WithTimeout(ctx, dur)
	defer cancel()
	var wg sync.WaitGroup
	idx := map[string]int{}
	for i, s := range sources {
		idx[s.Name()] = i
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.Run(ctx, out); err != nil && ctx.Err() == nil {
				log.Printf("%s stopped: %v", s.Name(), err)
			}
		}()
	}

	start := time.Now()
	startHealth := snapshot(sources)
	per := make([]*logStats, len(sources))
	for i := range per {
		per[i] = &logStats{byCA: map[string]int64{}}
	}
	seenBy := map[[16]byte]uint16{}
	var evicted int64
	var tot struct {
		issuances, dups, fallback, flaggedIss, flaggedDom, rejected, truncated, wildcard, sensitive, noNames int64
		byCA                                                                                                 map[string]int64
		reasons                                                                                              map[string]int64
	}
	tot.byCA, tot.reasons = map[string]int64{}, map[string]int64{}

	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	lastIss, lastTick := int64(0), time.Now()
	lastHealth := startHealth

loop:
	for {
		select {
		case <-ctx.Done():
			break loop
		case <-tick.C:
			now := time.Now()
			h := snapshot(sources)
			secs := now.Sub(lastTick).Seconds()
			var parts []string
			for i, s := range sources {
				parts = append(parts, fmt.Sprintf("%s %.0f/s %s", s.Name(),
					float64(h[i].EntriesRead-lastHealth[i].EntriesRead)/secs, h[i].State))
			}
			fmt.Fprintf(w, "[%s] issuances %.0f/s, flagged %d | %s\n", now.Sub(start).Truncate(time.Second),
				float64(tot.issuances-lastIss)/secs, tot.flaggedIss, strings.Join(parts, ", "))
			lastIss, lastTick, lastHealth = tot.issuances, now, h
		case c := <-out:
			now := time.Now()
			li := per[idx[c.Source]]
			li.certs++
			li.byCA[c.CA]++
			li.seenN++
			age := now.Sub(c.Timestamp)
			if len(li.ages) < 20_000 {
				li.ages = append(li.ages, age)
			} else if j := rand.Int64N(li.seenN); j < int64(len(li.ages)) {
				li.ages[j] = age
			}
			if len(seenBy) >= measureCap {
				evicted += int64(len(seenBy))
				clear(seenBy)
			}
			seenBy[c.ID] |= 1 << idx[c.Source]

			if dd.Seen(c.ID, now) {
				tot.dups++
				continue
			}
			tot.issuances++
			tot.byCA[c.CA]++
			if !c.IDExact {
				tot.fallback++
			}
			is := scorer.ScoreIssuance(c.DNSNames)
			tot.rejected += int64(is.Rejected)
			tot.truncated += int64(is.Truncated)
			if !is.Valid() {
				tot.noNames++
				continue
			}
			if is.Wildcard {
				tot.wildcard++
			}
			if is.Sensitive {
				tot.sensitive++
			}
			if is.Flagged > 0 {
				tot.flaggedIss++
				tot.flaggedDom += int64(is.Flagged)
				for _, r := range is.RepResult.Reasons {
					tot.reasons[reasonKind(r)]++
				}
				// Terminal only: these are heuristic matches, never published as claims.
				fmt.Fprintf(w, "  looks suspicious: %s [%s] score %d: %s\n", is.Rep.Display(), c.CA,
					is.RepResult.Score, strings.Join(is.RepResult.Reasons, "; "))
			} else if verbose {
				fmt.Fprintf(w, "  %s [%s] %s\n", is.Rep.Display(), c.CA, c.Source)
			}
		}
	}
	elapsed := time.Since(start).Seconds()
	endHealth := snapshot(sources)
	cancel()
	wg.Wait()

	// --- report ---
	fmt.Fprintf(w, "\n## Tracer run: %s, %.0f s, %d logs concurrently\n\n", start.UTC().Format(time.RFC3339), elapsed, len(sources))
	fmt.Fprintf(w, "| Log | State | Entries/s | x509 / precert entries | Parse OK x509 | Parse OK precert | Decode fail | Skipped (catch-up) | Retries | Errors by class | Ingress KB/s | Median age | p90 age |\n")
	fmt.Fprintf(w, "|---|---|---|---|---|---|---|---|---|---|---|---|---|\n")
	for i, s := range sources {
		a, b := startHealth[i], endHealth[i]
		x509n, pren := b.EntriesX509-a.EntriesX509, b.EntriesPrecert-a.EntriesPrecert
		med, p90 := quantiles(per[i].ages)
		fmt.Fprintf(w, "| %s | %s | %.1f | %d / %d | %s | %s | %d | %d | %d | %s | %.1f | %s | %s |\n",
			s.Name(), b.State, float64(b.EntriesRead-a.EntriesRead)/elapsed, x509n, pren,
			pct(x509n-(b.ParseFailX509-a.ParseFailX509), x509n), pct(pren-(b.ParseFailPrecert-a.ParseFailPrecert), pren),
			b.DecodeFail-a.DecodeFail, b.SkippedCatchup-a.SkippedCatchup, b.Retries-a.Retries, classes(b.ErrorsByClass),
			float64(b.BytesIn-a.BytesIn)/elapsed/1024, med.Round(time.Second), p90.Round(time.Second))
	}

	var only = make([]int64, len(sources))
	var seen = make([]int64, len(sources))
	for _, m := range seenBy {
		for i := range sources {
			if m&(1<<i) != 0 {
				seen[i]++
				if bits.OnesCount16(m) == 1 {
					only[i]++
				}
			}
		}
	}
	fmt.Fprintf(w, "\n| Log | Issuances seen | Seen only in this log | CA mix of its entries |\n|---|---|---|---|\n")
	for i, s := range sources {
		fmt.Fprintf(w, "| %s | %d | %d (%s) | %s |\n", s.Name(), seen[i], only[i], pct(only[i], seen[i]), mix(per[i].byCA))
	}
	if evicted > 0 {
		fmt.Fprintf(w, "\n**Approximate:** the per-issuance map reached its cap of %d and %d entries were evicted, so unique-contribution figures are approximate.\n", measureCap, evicted)
	} else {
		fmt.Fprintf(w, "\nThe per-issuance map never reached its cap (%d); no evictions.\n", measureCap)
	}
	fmt.Fprintf(w, "\n| Overall | Value |\n|---|---|\n")
	fmt.Fprintf(w, "| Unique issuances/s (seen in these logs) | %.1f |\n", float64(tot.issuances)/elapsed)
	fmt.Fprintf(w, "| Duplicates removed | %d (%s of certs received) |\n", tot.dups, pct(tot.dups, tot.dups+tot.issuances))
	fmt.Fprintf(w, "| Dedupe fallback IDs (issuer key unknown) | %d |\n", tot.fallback)
	fmt.Fprintf(w, "| Dedupe generation rotations | %d |\n", dd.Rotations)
	fmt.Fprintf(w, "| Issuance CA mix | %s |\n", mix(tot.byCA))
	fmt.Fprintf(w, "| Flagged issuances | %d (%.2f per 1,000 issuances) |\n", tot.flaggedIss, per1000(tot.flaggedIss, tot.issuances))
	fmt.Fprintf(w, "| Flagged domains | %d (%.2f per 1,000 issuances) |\n", tot.flaggedDom, per1000(tot.flaggedDom, tot.issuances))
	fmt.Fprintf(w, "| Reasons on flagged representatives | %s |\n", mix(tot.reasons))
	fmt.Fprintf(w, "| Wildcard / sensitive-suffix issuances | %d / %d |\n", tot.wildcard, tot.sensitive)
	fmt.Fprintf(w, "| Names rejected / truncated (past %d) / certs with no usable name | %d / %d / %d |\n", score.MaxNames, tot.rejected, tot.truncated, tot.noNames)
	return nil
}

func snapshot(srcs []ingest.Source) []ingest.Health {
	out := make([]ingest.Health, len(srcs))
	for i, s := range srcs {
		out[i] = s.Health()
	}
	return out
}

func reasonKind(r string) string {
	for _, k := range []string{"looks like", "contains brand", "brand", "keyword", "mixed scripts", "risky TLD", "deep nesting", "random-looking"} {
		if strings.HasPrefix(r, k) {
			return k
		}
	}
	return "other"
}

func quantiles(d []time.Duration) (median, p90 time.Duration) {
	if len(d) == 0 {
		return 0, 0
	}
	s := slices.Clone(d)
	slices.Sort(s)
	return s[len(s)/2], s[len(s)*9/10]
}

func pct(a, b int64) string {
	if b == 0 {
		return "n/a"
	}
	return fmt.Sprintf("%.2f%%", 100*float64(a)/float64(b))
}

func per1000(a, b int64) float64 {
	if b == 0 {
		return 0
	}
	return 1000 * float64(a) / float64(b)
}

func mix(m map[string]int64) string {
	var total int64
	keys := make([]string, 0, len(m))
	for k, v := range m {
		keys = append(keys, k)
		total += v
	}
	sort.Slice(keys, func(i, j int) bool { return m[keys[i]] > m[keys[j]] })
	var parts []string
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s %s", k, pct(m[k], total)))
	}
	return strings.Join(parts, ", ")
}

func classes(m map[string]int64) string {
	if len(m) == 0 {
		return "none"
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var parts []string
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s %d", k, m[k]))
	}
	return strings.Join(parts, ", ")
}
