# Measurements

These are real runs of `docker compose run --rm tail -all -duration 10m`, from one residential connection, on 2026-12-12. They describe only the logs listed, so every rate is **seen in these selected logs**, never global issuance. Flagged domain names are printed only to the terminal and are not reproduced here.

## Phase 1: tracer run, 10 minutes, all 6 candidate logs at once

The run began at 2026-12-12T07:48:44Z, lasted 600 s, and shared one dedupe across all sources. Config: `maxLag 8192`, `pollInterval 2s`, `channelSize 4096`, dedupe window 10 min.

| Log | Type | Entries/s | x509 / precert entries | Parse OK x509 / precert | Decode fail | Skipped (catch-up) | Retries | Errors | Ingress KB/s | Median entry age | p90 entry age |
|---|---|---|---|---|---|---|---|---|---|---|---|
| willow2027h1 | static | 192.2 | 69,392 / 45,943 | 100% / 100% | 0 | 0 | 0 | none | 122.2 | 10 s | 16 s |
| sycamore2027h1 | static | 202.8 | 70,794 / 50,866 | 100% / 100% | 0 | 0 | 0 | none | 128.6 | 9 s | 15 s |
| parcelyard2027h1 | static | 214.6 | 86,293 / 42,482 | 100% / 100% | 0 | 0 | 0 | none | 321.3 | 4 s | 5 s |
| wyvern2027h1 | rfc6962 | 217.7 | 73,003 / 57,607 | 100% / 100% | 0 | 0 | 0 | none | 584.8 | 3 s | 4 s |
| elephant2027h1 | rfc6962 | 54.6 | 21,763 / 11,005 | 100% / 100% | 0 | 55,585 | 0 | none | 119.0 | 1 min 50 s | 2 min 6 s |
| nimbus2027 | rfc6962 | 13.7 | 3,567 / 4,625 | 100% / 100% | 0 | 928,443 | 0 | none | 34.8 | 16 min 28 s | 16 min 38 s |

"Entry age" is the receive time minus the CT entry timestamp, taken from a reservoir sample. "Ingress" counts wire bytes, TLS included.

### Unique contribution

| Log | Issuances seen | Seen only in this log | CA mix of its entries |
|---|---|---|---|
| willow2027h1 | 101,502 | 2,021 (1.99%) | Let's Encrypt 61.6%, Google 22.8%, other 12.7%, Sectigo 2.6%, DigiCert 0.4% |
| sycamore2027h1 | 106,346 | 2,873 (2.70%) | Let's Encrypt 59.7%, Google 24.7%, other 12.7%, Sectigo 2.6%, DigiCert 0.3% |
| parcelyard2027h1 | 117,284 | 8,778 (7.48%) | Let's Encrypt 48.3%, Google 35.5%, other 14.2%, Sectigo 1.7%, DigiCert 0.4% |
| wyvern2027h1 | 112,645 | 13,293 (11.80%) | Let's Encrypt 51.6%, other 25.2%, Google 20.8%, Sectigo 1.9%, DigiCert 0.5% |
| elephant2027h1 | 28,756 | 506 (1.76%) | Let's Encrypt 65.7%, other 17.4%, Google 15.0%, Sectigo 1.4%, DigiCert 0.6% |
| nimbus2027 | 6,767 | 6,761 (99.91%)* | other 40.6%, Let's Encrypt 30.4%, Google 25.1%, Sectigo 3.2%, DigiCert 0.8% |

The per-issuance bitmask never reached its cap of 3,000,000, so there were no evictions and these figures are exact for the run.

\* Nimbus's entries were about 16 minutes old, so their twins in the other logs had already been seen before the run began. Its "only in this log" figure is an artefact of the time window, not real coverage.

### Overall

| Measure | Value |
|---|---|
| Unique issuances/s (seen in these 6 logs) | 267.1 |
| Duplicates removed | 377,083 (70.2% of certs received) |
| Dedupe IDs using the DN fallback (issuer key unknown) | 0 |
| Issuance CA mix | Let's Encrypt 43.8%, Google 30.8%, other 22.3%, Sectigo 2.6%, DigiCert 0.5% |
| Flagged issuances | 246 (1.54 per 1,000 issuances) |
| Flagged domains | 508 (3.17 per 1,000 issuances) |
| Reasons on flagged representatives | brand 37.8%, random-looking label 37.4%, contains brand 11.4%, deep nesting 5.6%, keyword 4.6%, risky TLD 3.2% |
| Wildcard / sensitive-suffix issuances | 71,089 / 69 |
| Names rejected / truncated past 100 / certs with no usable name | 1,350 / 0 / 1,771 |

The flagging rate is reported as observed. The threshold was not tuned to reach it.

## Findings and the changes they caused

1. **Static CT checkpoints are cached by the CDN for about 15 s.** Polling willow's `/checkpoint` every second returned an unchanged tree with an `age` header counting up to 14 s, then a jump of about 3,900 entries. The original `maxLag 2048` was smaller than a single jump, so a 60 s smoke run catch-up-skipped 4,550 entries on willow and 5,215 on sycamore with no actual lag. `maxLag` is now 8,192. In the 10-minute run the static logs skipped 0 entries. One consequence is that willow and sycamore entries are 9–10 s old at the median. The tracer's 10 s rate lines show their reads arriving in bursts (about 300/s, then 0/s).
2. **Elephant and nimbus are not usable for a live feed from this client.** Their STHs advance rarely and in large jumps, putting median entry age at about 2 min and about 16 min. Bounded catch-up then skips most entries (55,585 and 928,443). Elephant's `get-entries` was fast (about 0.1 s) but returned short batches of 25 to 237 entries for 256 requested. Both stay disabled.
3. **Defaults** (the plan asks for 2–3 logs, with at least one Static CT and one RFC 6962):
   - `parcelyard2027h1` (static): freshest Static CT log (4 s median), with the largest unique contribution among the static logs.
   - `wyvern2027h1` (RFC 6962): freshest overall (3 s median), with the largest unique contribution (11.8%).

   Willow and sycamore are healthy and remain configured as alternates.
4. **Scoring list corrections from live false positives.** A 45 s live sample was dominated by brand-owned infrastructure missing from the owned-domain lists. These changes were made, each with matching negative fixtures:
   - `cloud` added to `ignoreTokens`. It is one edit from the brand `icloud` and is very common in host names.
   - `microsoft-int.com` added to Microsoft's owned domains (MarkMonitor registrar, Azure DNS).
   - `amazonaws.com.cn`, `amazonwebservices.com.cn` and `amazonwebservices.eu` added to Amazon's owned domains (AWS China and European Sovereign Cloud nameservers, service-endpoint host names).

   `microsoft-falcon.net` (Com Laude registrar, Azure DNS) was **not** added, because that evidence is weaker. It produced a burst of 67 flags in the last 30 s of the run. **One registrable can therefore produce dozens of flags in a short time.** Phase 2 and Phase 3 need to account for this when sour notes are placed.
5. **Retry-After from ct-go:** not reachable. `jsonclient.RspError` carries `StatusCode` and `Body` but no headers, so a 429 from an RFC 6962 log waits at least 30 s (`RateLimitWait`). On the Static CT path, torchwood honours `Retry-After` with no upper limit. Our own timeouts bound it instead: the checkpoint fetch is limited to 30 s, and `Entries` stops when an entry takes longer than 30 s to arrive. `TestStaticRetryAfterIsBounded` covers this.
6. **No errors in 10 minutes**: 0 retries, 0 decode failures, and 100% parse success on every log. The failure paths are therefore covered only by the `httptest` suites, not by live observation.

## Limitations of these numbers

- One 10-minute window from one network location and time of day.
- Entry age includes the log's own publication delay (the CDN checkpoint cache, the STH interval), not just this client's processing.
- No 429s or 5xx responses occurred, so live retry behaviour was not observed.

## Phase 2: stream

All runs were on the dev machine (arm64, Docker Desktop) on 2026-12-12.

### WebSocket message size (one client, 60 s, 120 messages each)

| Feed | Median | p95 | Max | Average | Bytes/s per client | Items in 60 s (notes / accents / sus) |
|---|---|---|---|---|---|---|
| Live (parcelyard2027h1 + wyvern2027h1) | 740 B | 1,073 B | 1,246 B | 628 B | 1,257 | 229 / 124 / 19 |
| Demo (seed 20261212, 200/s) | 785 B | 943 B | 1,068 B | 801 B | 1,602 | 478 / 236 / 18 |

At about 1.6 KB/s per client, compression is not justified, so it stays off. The demo's red rate was cut from 41 to 18 per minute by lowering the random typo-lookalike probability from 0.3% to 0.1% per issuance, which brings it in line with live. The scripted lookalike every 4–6 s is unchanged.

### Demo: time to first red

The end-to-end test (fixture → processor → hub → WebSocket client) received its first `sus` item **3.0 s** after connecting in 5 of 5 runs. The timing is the same every run because the seed is fixed and the first scripted lookalike is due after about 2 s of issuances.

### Stability test: 5 minutes, demo at 2,000/s, 200 local clients

Command: `docker compose run --rm test go test -tags stability -run Stability -timeout 15m -v ./internal/stream/`, run offline in the `test` container.

| Measure | Minute 2 | Final minute | Ratio (limit 1.15) |
|---|---|---|---|
| Goroutines | 605 | 605 | 1.000 |
| Post-GC heap | 8.7 MiB | 8.7 MiB | 0.999 |

- 464,556 issuances, with 139,544 duplicates removed and 1,445 flagged.
- 120,000 messages received, exactly 200 clients × 600 ticks, so none were dropped. They averaged 1,096 B (max 1,924 B), and no client was disconnected unexpectedly.
- After all clients disconnected, goroutines went back to the baseline of 5, and every limit slot was released.

`config.test.yaml` uses `dedupe.maxPerGen: 50000` rather than the production 250,000. At 2,000/s, the production setting needs about 5.3 minutes to fill both generations, so a 5-minute growth check would only measure that designed, bounded fill. At 50,000 the dedupe rotates at its size cap every ~30 s and holds between 50k and 100k IDs, so the growth check tests for leaks instead. For reference, a 2-minute dry run at the production cap reached 202,685 IDs with a total post-GC heap of 11.0 MiB.

### Upstream loss (live config, one or all log URLs pointed at `.invalid` hosts)

| Case | Feed after ~2 min | `/status` | `/healthz` | Restarts |
|---|---|---|---|---|
| wyvern broken | `degraded` (parcelyard `live`, wyvern `down`, errors classed `transport`) | 200 | 200 | 0 |
| both broken | `down` (parcelyard errors classed `timeout`, because torchwood's internal retries outlast the 30 s checkpoint deadline) | 503 | 200 | 0 |

A source becomes `down` only after 2 minutes without a successful pass, so the feed degrades slowly by design. The browser-side fades are Phase 3.

### Demo red cadence, after the Phase 3 fixture fix

The fixture spaced its scripted lookalikes by counting distinct issuances, but `rate` counts entries, and about 30 % of entries are precert twins. "Every 4–6 s" therefore came out as 5.2–7.8 s, and the largest gap between `sus` items on the wire was 7.5 s in a 60 s sample. The fixture now counts entries. Two 40 s samples taken afterwards, from a browser WebSocket client, had a largest gap of 6.0 s in both (16 and 10 `sus` items). Gaps of 0 are extra random typo lookalikes landing in the same tick.

## Phase 3: sound (demo, browser pane, Chromium)

| Check | Result |
|---|---|
| First note after the click | 555 ms (target ≤ 2 s). The drone starts with the click and fades in over 2 s. |
| First red after the click | 7.9 s in one run, before the fixture fix. With `sus` gaps now capped at 6 s, the expected worst case is about 6.5 s (target ≤ 10 s). |
| `window.__choir` while playing | 1 loop, 1 socket, pool ≤ 8, lateness 0 ms, no console errors |
| Pause | AudioContext `suspended`, transport `paused` |
| Resume after 5 s paused | 5 rows in the first 3 s at normal spacing, with no burst of stale notes |
| Server stopped while playing | Unavailable immediately. No note or row after that, pool 0, rows purged after 8 s. The badge went `reconnecting…`, then `disconnected` after 5 refused attempts (about 10 s), with the retry button. |
| Server restarted (down ~17 s) | Reconnected on its own about 5 s after the server was healthy. Playing resumed, still 1 loop and 1 socket. |
| Server stopped for 4 s while paused | Reconnected about 5 s later. Audio stayed `paused`, the context stayed `suspended`, pool 0. |

Only the browser pane was used. It shows state, not sound, so how the fades sound is part of the owner's listening check.

### Owner listening check: changes before approval

| Round | Feedback | Change | Measured (demo, 30 s) |
|---|---|---|---|
| 1 | A second suspicious cert within 4 s was silent | Every fresh `sus` sounds: the full chord at most every 4 s, a short sting otherwise, staggered 150 ms within a tick | 11 of 11 audible |
| 2 | More notes | Density 0.35–1.0 (was 0.15–0.6) | 3.4 notes/s (was about 1.9) |
| 3 | Even more notes | Density 0.5–1.0, strong beats pick a fitting note instead of going silent, optional second note per slot | 6.0 notes/s |
| 4 | Fewer notes, sus too harsh, rain too loud | Density 0.4–1.0 and fewer two-note slots; softer sour tone; rain −6 dB | 5.0 notes/s |
| 5 | Sus doesn't blend; harp | Sus re-voiced in key: a low B minor chord and sting under a dark filter. Harp is now a soft triangle pluck. | no errors; approved |

## Phase 4: visuals and mixer (demo, browser pane, Chromium)

| Demo acceptance criterion | Result |
|---|---|
| First sound after the click (≤ 2 s) | First spark, drawn in sync with its note, 956 ms after the click. The drone starts with the click. |
| First red domain (≤ 10 s) | 6.0 s after the click |
| DEMO badge always visible | Yes, next to the status badge (`connected · 1 log`) |
| Same seed gives the same first 200 events | Go test `TestFixtureDeterministic` |

Other checks:
- **Bounds over 40 s of playback:** sparks at most 15 (cap 120), pool at most 8, 1 socket, 1 loop, lateness 0 ms, no page errors.
- **"Why" panel:** a synthetic mouse sweep over the canvas found a red spark and showed its reasons as plain text, with no markup from server data.
- **Mixer from the keyboard:** arrow keys moved the voices slider to −5 dB (`aria-valuetext` "-5 dB"), and Tab then Space toggled "mute voices".
- **Hidden pane:** the page cleared its sparks while hidden, then refilled them.

**Not verified:** the `prefers-reduced-motion` list mode, because the browser pane cannot emulate that setting. The CSS and code path are in place.

### Owner review: overlapping names

Feedback: the names overlapped and blended together. Placement now tries up to 30 random spots and takes the first whose padded text box touches no other name. If there is none, ordinary names under the chosen spot leave early (nearly faded ones first, red ones never). Older names also fade sooner, and each ordinary name has an outline in the background colour. Measured in a 1168×553 pane over 22 one-second samples: about 17 overlapping pairs on average before, 0 after, with about 26 names on screen instead of about 45.
