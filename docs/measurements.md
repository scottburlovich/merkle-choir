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

### Owner review: scenes, motion and sound (in progress, not yet approved)

The page now has four scenes (space, landscape, ocean, classic). Each has its own backdrop, its own name motion and its own sound kit and groove.

**Motion.** Owner feedback: names looked like columns. Each scene now gives a name its own path:
- **Space:** names emerge from a vanishing point.
- **Landscape:** names wander like fireflies.
- **Ocean:** names rise like bubbles.

Placement predicts every live name's path at 8 points over its life and avoids the page's panels. Overlapping pairs were 0 in each scene's steady state.

The ocean scene ran at 44–49 fps until tilted text was removed (−15 fps measured with the tilt on and off). Space ran at 37–40 fps once the pane grew to 1312×1258, against 60 fps at the earlier, smaller pane size; the cause was not isolated.

Owner feedback also noted that space has no shooting stars, so they were replaced with comets and novas.

**Rhythm.** Owner feedback: the beats sounded random, not rhythmic. That was accurate: extra hits were chosen at random per step. The drums now follow composed 16-step patterns (`web/beat.js`). Activity only chooses which of 3 patterns plays, and only at the start of a bar. Fills land on phrase ends. Unit tests cover determinism and bar-only changes.

**Distortion in space.** The bus level before the limiter was low (about −23 dB on the meter), so the bus was not clipping. Tone reported 4 dropped notes in 12 s, from overlapping pad chords; after the fix there were 0 in 36 s across all scenes. Changes:
- Kick and sub bass made less extreme.
- Reverb input high-passed at 250 Hz.
- Audio buffer raised from 5.3 ms to 21.3 ms with `latencyHint: 'playback'`.
- Retired kits disposed rather than left processing.

Chrome's glitch counter (`playoutStats`) is not available in the pane, so crackle could not be measured directly. The owner still heard distortion after the first round, before the buffer and disposal changes; whether those fixed it is not yet confirmed by ear.

**Samples (owner-approved architecture change).** Owner feedback: "instruments sound cheap" and "drums don't hit right". Recorded samples come from two CC0 libraries, pinned to fixed commits: VCSL `c1ea7bc` and VSCO-2-CE `4403009`. `docker compose run --rm samples` fetches 239 files listed in `tools/samples/manifest.json`, trims leading silence, normalises them and encodes them to 3.50 MB of mono MP3. `NOTICE` credits both libraries.

Pitch is measured per sample:
- **VCSL instruments and the VSCO sections and flute:** they measured +12 semitones from their file names (the libraries number octaves one lower), so they were renamed.
- **FM piano and solo violin:** they measured correct.
- **Bells, glockenspiel and contrabass:** they can't be measured (inharmonic or too low), so they take their library's convention from the manifest.

Chrome decodes the drum hits with onsets at 0.1–1.0 ms, so MP3 encoder delay is trimmed. Safari was not checked.

**Melody.** Owner feedback: the melody felt aimless. Notes now follow the scene's chord progression:
- Strong beats land on chord tones.
- Notes between them stay in D major pentatonic.
- Phrases arc over 4 bars and resolve to the root.
- Each voice moves to the octave nearest its previous note.

Unit tests cover chord tones, the cadence, range, and fewer than 20 leaps over a fifth in 400 notes.

Measured in the pane, 12 s per scene after a 6 s settle (pre-limiter level, 20 ms samples):

| Scene | Max | p95 | Median | Lateness |
|---|---|---|---|---|
| Space | −29.9 dB | −32.3 dB | −37.7 dB | 0 |
| Ocean | −27.7 dB | −30.3 dB | −35.8 dB | 0 |
| Landscape | −22.6 dB | −25.2 dB | −34.9 dB | 0 |
| Classic | −22.7 dB | −27.4 dB | −35.8 dB | 0 |

No page errors and no dropped-note warnings.

**Classic: "a loud bell is dominating" (owner).** Cause: samples were peak-normalised, so long-ringing instruments carried far more energy than plucks. Measured over the first second, the vibraphone (classic's "other" voice, bell-like and frequent) was −7.8 dBFS RMS against −20.4 for the harp and −15.6 for the marimba, about 12 dB hotter.

Fix:
- Pitched samples are now loudness-normalised to −20 dBFS RMS over their first second, with peaks capped at −1 dBFS.
- Hits stay peak-normalised.
- Levels are set by role: lead voices −4 dB, secondary voices −12 dB, tubular bell −18 dB through a 3 kHz lowpass, hand chimes −20 dB.

Classic, layers isolated with the suspicious slider down: accents peak at −51.6 dB over 20 s, voices at −34.1 dB over 10 s. An earlier attempt to isolate the accents had left the suspicious layer playing; those readings were discarded.

**Classic: "the bell is harsh, only ever one tone; the beat is too quiet" (owner).**
- **Bell:** the tubular bell (a fixed D4) is removed from the kit and from the sample bundle, now 3.18 MB. Accents of every kind now take a chord tone from the current harmony, picked by the name's hash (unit-tested), and play on hand chimes behind a 4 kHz lowpass in classic.
- **Drums:** all drum hits in all kits are 5 dB louder.

Classic, layers isolated (suspicious layer slider down), 10 s each:

| Layer | Max | p95 | Median |
|---|---|---|---|
| Beat | −21.9 dB | −31.8 dB | −50.3 dB |
| Voices | −31.5 dB | −37.7 dB | −45.9 dB |
| Accents | −54.7 dB | −55.7 dB | −60.8 dB |

No errors.

**"The beat fades out at certain points then comes back" (owner).** There were two causes.
- **Ducking:** the drums ducked to 30% under every suspicious chord and took 2.5 s to recover. With red names every few seconds, the beat kept dipping. The duck is removed.
- **Weak beat 4:** with the beat isolated, the p95 level per beat showed beat 4 (snare and hats only) about 17 dB under the downbeat, so every bar seemed to fade on its last beat. The backbeat came up in every kit (snare, clap, rim, cajon slap), and classic gained a soft pickup kick on the "and" of 4.

Classic, p95 level per beat (1 / 2 / 3 / 4), over 16 s:

| | Beat 1 | Beat 2 | Beat 3 | Beat 4 |
|---|---|---|---|---|
| Before | −22 | −25 | −22 | −41 |
| After | −26.4 | −28.9 | −27.4 | −31.1 |

The "before" row is the loudest level per quarter of each bar over 20 s, not p95, so it is only roughly comparable with "after". After the backbeat change, landscape measured −30.0 / −30.6 / −29.4 / −31.0 and ocean −30.3 / −32.9 / −30.1 / −35.1. Space dips on beats 2 and 4 (−40) by design: its half-time groove has only hats there.

**"The suspicious sound is inaudible, at least in classic" (owner).** Measured in classic with layers isolated, the suspicious layer peaked at −32.9 dB, against −22.4 for the beat (after drums +5 dB and the louder backbeat) and −31.1 for the voices. It was also low (B2–F#3 under a 700 Hz lowpass), where the kick and upright bass sit.

Changes:
- Chord +8 dB and sting +8 dB.
- Lowpass opened to 1.4 kHz.
- The octave B3 added on top of the same B minor chord.
- Polyphony 12, since a 4-note chord rings about 4.1 s and chords can come 4 s apart.

After: suspicious −21.0 dB max (p99 −23.7), beat −22.3, voices −32.8. No dropped-note warnings, no errors.

**"The suspicious sounds are jarring; listen to each scene and fix all the issues" (owner).** The measurements below are meters, not listening: a 4096-point FFT after the mastering EQ, banded and averaged, with each layer isolated.

Before, the problems in every scene were:
- The cert melody sat 7–12 dB under the beat.
- The bass and low-mids sat 10–20 dB over presence (4–8 kHz) and air.
- The drone overlapped the bass line under 150 Hz.
- The suspicious chord fired off the grid, always as B minor (clashing under A and G), with a buzzy, sudden attack.

Changes:
- **Suspicious:**
  - It now enters on the next 8th note.
  - It takes the darker side of the chord being played: the relative minor, or the chord itself if already minor.
  - It is voiced in the mids over one low root, swells in (0.6 s attack) through a 24 dB/oct lowpass at 1.8 kHz, and sits at −8 dB.
  - The sting is a soft fifth from the same chord.
  - Tested: `darkOf` stays in key and in range.
- **Mix:**
  - Fixed trims under the mixer: voices +7 dB, accents +3, beat −2.
  - Master EQ: low −2 dB, high +3 dB.
  - Drone high-passed at 140 Hz.
  - Rain, cricket and wind beds +6 to +8 dB.
- **Space:** reverb decay per scene (landscape 2 s, classic 3.5, ocean 4.5, space 9), so a campfire is not in a cathedral.

After, max levels in dB:

| Scene | Voices | Beat | Suspicious |
|---|---|---|---|
| Classic | −26.8 | −28.5 | −33.2 |
| Space | −32.8 | −33.7 | −35.0 |
| Ocean | −33.6 | −26.3 | — |
| Landscape | −28.2 | −31.9 | — |

- The suspicious layer now sits under the melody but in the mids, where nothing else is.
- Mid band is now the loudest in the full mix in every scene.
- No dropped notes, warnings or errors.

Limitations:
- Presence and air are still about 15–20 dB under the mids. That is the character of these sampled instruments. It was not EQ'd further, to avoid harshness.
- Landscape crickets measure about −74 dB: present only as a faint texture.
- Not checked: Safari, frame rate after these changes, and how a real listener rates any of it.

**"Still issues": all scenes, suspicious sound, melody and instruments, overall mix; worst is "sounds artificial" (owner).** Drums were not flagged.

Sources of the artificial sound found in the code:
- Every scene's drone was a static oscillator pad (fat triangle, saw or sine) that ignored the chord changes.
- The suspicious swell was an oscillator synth.
- Ocean's bass was a triangle synth.
- The melody fell on any 16th with equal chance, with dyads on random 16ths, perfectly on the grid at a flat dynamic.

Changes:
- **String section:** sampled cellos (root and fifth, D2–C#3) and violins (third and fifth above middle C) play each bar's chord in every scene, replacing the four synth drones. The level is set per scene. Tested: `padVoicing`.
- **Suspicious:** the same sampled strings swell into the darker chord. The sting is one low cello note.
- **Ocean bass:** the sampled upright through a 380 Hz lowpass.
- **Melody placement:** notes land on the beat with the full density share, the other 8ths 0.75, the 16ths between 0.35. The last beat of every second bar rests (0.15), so phrases breathe. Dyads come on the beat only, and on-beat notes are played a little stronger. Tested: `placement` and the dyad rule. Two scheduler tests were updated to the new rule, not loosened: the density test now expects density × placement per slot, and the dyad test uses a beat slot.
- **Played feel:** each note lands 0–12 ms behind the grid with ±12% velocity.

After, levels in dB (10 s, layers isolated):

| Scene | Voices p95 | Strings p95 | Suspicious p95 / max |
|---|---|---|---|
| Classic | −36.7 | −44.0 | −35.5 / −31.8 |
| Ocean | −37.1 | −44.0 | −35.4 / −31.7 |
| Landscape | −34.8 | −47.3 | — |

No dropped notes, warnings or errors.

Not verified:
- Whether it now sounds natural to a listener.
- Safari.
- Frame rate.
- The space scene's synth kick, sub bass, pulsar ticks, sonar and bubbles are still synthesised. They were kept as space and underwater sound effects, and drums were not flagged.

**"The voices are still unbalanced" (owner).** Earlier passes set levels from peak meters, which do not track loudness across instrument types. This pass gain-stages the four cert voices in every scene by measured loudness.

Method:
- With the live melody silenced and only the voices bus open, each voice played the same 12-note D-pentatonic phrase in its register (B3–F#4 for letsencrypt and other, B4–F#5 for google, A2–E3 for the strings voice) at velocity 0.7, 0.35 s apart.
- The measurement integrates K-weighted energy over 6.5 s at the master analyser: notes, tails, effects and reverb included. K-weighting is approximated as a 60 Hz 2nd-order highpass plus a +4 dB shelf above 1.5 kHz.
- Repeatability: within 0.2 dB across runs.
- Every voice was set to the same −51 dB on this probe, so scenes also match one another.

| Scene | Voice | Before (dB) | Volume before → after | After (dB) |
|---|---|---|---|---|
| Classic | marimba (letsencrypt) | −49.9 | −4 → −5 | −51.2 |
| Classic | harp (google) | −47.7 | −4 → −7.5 | −50.8 |
| Classic | violins (digicert, sectigo) | −58.5 | −12 → −4.5 | −50.9 |
| Classic | vibes (other) | −59.6 | −12 → −3.5 | −51.3 |
| Space | vibes / glass / cellos / glock | −53.5 / −51.8 / −50.1 / −55.6 | −6 / −8 / −12 / −16 → −3.5 / −7 / −13 / −11.5 | −50.5 / −50.4 / −50.7 / −51.4 |
| Ocean | epiano / kalimba / cellos / vibes | −54.3 / −49.9 / −49.1 / −59.2 | −4 / −4 / −12 / −12 → −0.5 / −5 / −14 / −4 | −51.0 / −52.3 / −51.3 / −50.9 |
| Landscape | strum / harp / fiddle / flute | −48.7 / −48.1 / −64.2 / −60.9 | −4 / −4 / −12 / −12 → −6.5 / −7 / +1 / −2 | −51.4 / −51.4 / −51.1 / −51.2 |

Spread between the loudest and quietest voice:

| Scene | Before | After |
|---|---|---|
| Classic | 11.9 dB | 0.5 dB |
| Space | 5.5 dB | 1.0 dB |
| Ocean | 10.1 dB | 1.4 dB |
| Landscape | 16.1 dB | 0.3 dB |

The probe hooks onto `window.__choir.engine`, which is exposed for these checks.

Limitations:
- The approximated K-weighting is not a certified LUFS meter.
- Equal loudness is the reference starting point. Any deliberate lead/support balance is a choice still open to the owner.

## After the MVP: the real volume in the music and the campfire (2026-12-13, live, Chrome at 1440×900)

The owner asked for the real certificate volume to be heard (details and decisions: `docs/easter-eggs.md`, "The music carries the real volume" and "The campfire follows the certificate feed").

**The live feed, as the page sees it** (2 default logs, 70 s): 140 ticks, of which 68 carried no issuances; the busiest tick carried 523. The logs publish in batches, which is why each tick's grains and the music's level are smoothed (2 s and about 25 s).

| Measure | Before | After |
|---|---|---|
| Notes played per second | 3–4.5 (server cap of 4 per tick) | 5.6 (one note per 40 issuances, 1 to 12 per tick) |
| Certificates heard as a grain | none | all: 234 grains/s over 123 s, when the counter read 336 certs/s at the end (a first 70 s run: 229/s) |
| Music level over a steady 2 minutes | fixed scale, always intensity 0.69–0.78 | moved at most about 0.2 per 5 s (first try, without the 25 s average: 0 to 1 from one second to the next) |
| Worst frame | 18 ms | 18 ms |

The counter is a smoothed rate read once at the end, the grains an average over the whole run, so the two are not directly comparable; the gap was not investigated further.

**Demo after the rebuild** (port 8081, 20 s): 153 grains/s against the demo counter's 157 certs/s, 4 notes/s, 37 names on screen. The demo feed is steady, so its level and campfire stay near the middle.

**Campfire:** checked side by side on a test canvas (quiet, mid, busy) and in the scene at night; worst frame 18 ms. Ember counts are covered by a unit test.

Limitations:
- The grains' level and character were judged by the owner's ear on studio monitors, not measured.
- Not checked in Safari.

