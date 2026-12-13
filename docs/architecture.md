# Architecture

merkle-choir reads TLS certificates from a few public Certificate Transparency (CT) logs and plays them in a browser as ambient music and visuals. This document describes what the code does today. Where it differs from the original design plan, the difference is noted.

Everything here covers **only the logs selected in the configuration**. No figure is a count of global certificate issuance.

## Overview

One Go binary does all the work. It tails the logs, removes duplicates, scores domain names, and sends one small JSON event every 500 ms over a WebSocket. The frontend (HTML, CSS, JavaScript and audio samples) is embedded in the same binary.

```
 Static CT source ─┐
 RFC 6962 source  ─┼─► chan Cert ─► processor goroutine ──────────────────► hub ─► WebSocket clients
 demo fixture     ─┘   (bounded)    dedupe → score → aggregate               (one marshalled
                                    tick every 500 ms → one Event            []byte per tick)
```

- **Sources** (`internal/ingest`) each run in their own goroutine. Each one turns log entries into `Cert` values and sends them on one shared channel.
- **The channel** holds `ingest.channelSize` certificates (4,096 in both shipped configs, and the default when unset). Every send also watches the context, so shutdown never blocks on a full channel. A full channel makes sources wait; they fall behind, and the catch-up rule below bounds how far.
- **The processor** (`stream.Process`) is a single goroutine. It owns dedupe, the scorer and the per-tick buckets, so the hot path takes no locks. Every 500 ms (fixed in `main.go`) it closes the tick, marshals the event once, and hands the bytes to the hub.
- **The hub** (`internal/stream/hub.go`) copies the same bytes to every client without blocking.

## Sources

All sources implement `ingest.Source`: `Name()`, `Run(ctx, out)` and `Health()`. A source starts at the log's current head. There is no backfill.

The adapter in each source parses the certificate with Go's `crypto/x509` (always a full DER, never a bare TBS) and fills in a `Cert`:

- the CT timestamp, the DNS names (the subject common name is used if there are no SANs), and whether it is a precertificate;
- the issuance ID (see [Dedupe](#dedupe));
- a CA key, from the `cas` list in the config: the first rule whose `match` is a substring of the issuer Organization wins, otherwise `other`;
- details for the page's hover card: issuer name, validity dates, and the SHA-256 of the logged DER. For a precertificate this is the hash of the precertificate, which differs from the final certificate's.

### Static CT (tiled logs)

`internal/ingest/static.go`, using `filippo.io/sunlight`.

- Each pass fetches a fresh checkpoint. The sunlight client verifies its signature against the log's key from the config. The checkpoint is the only source of tree size.
- Entries are read with sunlight's `Entries` iterator from the cursor up to that checkpoint's size. The client checks tiles against the verified checkpoint, so an entry that comes out of the iterator is treated as authenticated.
- For a precertificate, the issuer key hash comes from the entry itself. For a final certificate, the source fetches the issuer certificate named by the first chain fingerprint and hashes its SubjectPublicKeyInfo. These results are cached (up to 1,024 entries; the cache is cleared when full). A failed fetch is cached for 5 minutes, counted in `issuerFetchFail`, and that certificate gets a fallback ID.
- Timeouts: 30 s for the checkpoint fetch and for each entry yielded by `Entries`; 15 s per HTTP request; at most 4 concurrent fetches.

### RFC 6962 (get-entries logs)

`internal/ingest/rfc6962.go`, using `github.com/google/certificate-transparency-go`.

- Each pass fetches the signed tree head (STH). The client is built with the log's public key and refuses to start without one, so **the STH signature is checked**.
- Entries are fetched with `get-entries` in batches of up to 256. A short response is normal: the source takes what came back and asks again from there.
- **Only the STH signature is verified. There are no inclusion proofs and no consistency proofs.** The entries themselves are not checked against the tree.
- The issuer key for a final certificate comes from the first certificate in the entry's chain (`extra_data`). For a precertificate it comes from the entry's issuer key hash, which names the final issuer even when a precertificate signing certificate was used. Issuer keys are cached as in the static source.
- HTTP request timeout: 30 s.

### Demo fixture

`internal/ingest/fixture.go`. See [Demo mode](#demo-mode).

## Recovery policy

`static.go` refers to this section. The policy does not depend on telling one kind of error from another. Error classes (`transport`, `http`, `rate-limit`, `integrity`, `decode`, `timeout`, `other`) are best-effort labels for `/status` and logs. They never move a cursor.

**Cursor rule.** A source's cursor (`next`) moves past an entry only when the entry was handed to the processor or was deliberately skipped under the rules below.

### Static CT

- **The only per-entry skip** is a certificate that fails x509 parsing on an authenticated leaf. It is counted in `parseFailX509` or `parseFailPrecert`, and the cursor moves on.
- **Any iterator error** (fetch, decode, hash mismatch, timeout, anything else) leaves the cursor where it is. The source records the error, waits with backoff, and starts again with a fresh checkpoint. Nothing is skipped because of it.
- **Checkpoint errors** (fetch or signature): keep the old tree and cursor, back off, retry.
- **Tree regression** (a checkpoint smaller than the last one): ignored, counted in `regressions`. The old tree and the cursor are kept, and the source reports `degraded` for 5 minutes.
- **Bounded catch-up is the only way past a permanently bad tile.** See below.

### RFC 6962

- A `get-entries` error, or an empty response, leaves the cursor where it is. The source backs off and starts a new pass with a fresh STH.
- A leaf whose structure cannot be decoded is counted in `decodeFail` and skipped; the cursor advances. A certificate that fails x509 parsing is counted in `parseFailX509` or `parseFailPrecert` and skipped. These entries are not authenticated in this path, so skipping them is the only option that does not stall the source.
- STH errors and regressions are handled as for Static CT.

### Bounded catch-up

At the start of every pass, after a fresh checkpoint or STH, `catchUp` (in `cert.go`) checks how far behind the cursor is:

- If `size - next` is more than `ingest.maxLag`, the cursor jumps forward to `size - maxLag`.
- For Static CT the target is rounded **up** to the next tile boundary (sunlight's tile width), and it is never past the verified size. RFC 6962 uses no rounding.
- The number of entries jumped over is added to `skippedCatchup`. It is never counted as entries read or processed.
- If `maxLag` is 0 or unset, catch-up is off. `config.go` sets no default, so the value in the config file matters. The live config uses 8,192.

A permanently bad tile is therefore passed only when the log has grown more than `maxLag` entries beyond the cursor. On a busy log that is quick; on a quiet log it can take a long time. The jump skips everything between the old cursor and the target, not just the bad tile.

### Retries and backoff

- Backoff is exponential with full jitter: a uniform wait up to `min(60 s, 2 s × 2^n)`. It resets after a successful pass. Every recorded error adds 1 to `retries`.
- RFC 6962: after an HTTP 429 the wait is at least 30 s, because the ct-go client does not expose the `Retry-After` header (see `docs/measurements.md`, finding 5).
- Static CT: the underlying client (torchwood, via sunlight) retries on its own and honours `Retry-After`. Our 30 s timeouts bound how long that can take.
- Between successful passes each source waits `ingest.pollInterval` (2 s in the live config, and the default).

### Source state

Computed in `Health()`:

| State | Meaning |
|---|---|
| `starting` | no successful pass yet, within 2 minutes of start |
| `live` | a successful pass within the last 30 s |
| `degraded` | live, but a tree regression in the last 5 minutes |
| `lagging` | last successful pass between 30 s and 2 minutes ago |
| `down` | no successful pass for more than 2 minutes (or none since start, after 2 minutes) |

The event's `feed` field combines these: `down` if no source is `live` or `degraded`; `degraded` if some are and at least one is `down`; otherwise `live`.

## Dedupe

The same issuance usually appears more than once: as a precertificate and as a final certificate, and in several logs. In the measured six-log run, 70.2% of received certificates were duplicates (`docs/measurements.md`).

**Identity.** `issuanceID` in `cert.go` is the first 16 bytes of `SHA-256(issuer key hash || serial number)`, where the issuer key hash is the SHA-256 of the issuer's SubjectPublicKeyInfo. A precertificate and its final certificate share an issuer key and serial, so they collapse into one issuance. So do copies of one certificate in different logs.

**Fallback.** When the issuer key is unknown (for example, an issuer fetch failed), the ID is built from the issuer's distinguished name instead and counted in `dedupeFallback`. A fallback ID never matches an exact ID, so that issuance may be counted twice.

**Memory.** `internal/ingest/dedupe.go` keeps two generations of IDs. A generation rotates when it is `dedupe.window` old or holds `dedupe.maxPerGen` IDs, whichever comes first. Both settings are required; the shipped configs use 10 minutes and 250,000. At most `2 × maxPerGen` IDs are held.

**Dedupe is approximate.** A precertificate and final certificate (or two log copies) seen further apart than the remembered window are counted twice. Under heavy load the size cap shortens the effective window.

## Scoring

`internal/score` normalises each certificate's names, removes duplicates (`*.a.example` and `a.example` count as one name, with the wildcard flag kept), and scores each name against the `scoring` section of the config: brands and their owned domains, keywords, risky TLDs, mixed scripts, lookalike characters and structure. A name at or above `threshold` is flagged. The page shows a flagged name as one that "looks suspicious". These are heuristics: a flag is not a finding about the domain or its owner.

- **Only the first 100 distinct names of a certificate are examined** (`score.MaxNames = 100`). The rest are counted in `sansTruncated` and never scored, so a suspicious-looking name past the cap goes unseen.
- Names that fail normalisation, or are public suffixes, are counted in `namesRejected`.
- The certificate's representative name is its highest-scoring name, or its first valid name if none scores.
- An issuance is **wildcard** if any examined name is a wildcard, and **sensitive** if any examined name matches `sensitiveTLDs` or `sensitiveLabels`.

## The event

The processor sends one event (version 2) per 500 ms tick. All buckets are built from issuances that arrived during that tick.

```json
{ "v": 2, "t": 1765500000500, "mode": "live", "feed": "live",
  "counts": { "entries": 610, "issuances": 205, "flaggedIssuances": 1, "flaggedDomains": 2,
              "wildcard": 31, "sensitive": 0, "byCa": { "letsencrypt": 160, "other": 45 } },
  "notes":   [ { "d": "bakery.example", "u": "", "ca": "letsencrypt", "more": 40, "a": 1800 } ],
  "accents": [ { "d": "*.shop.example", "ca": "sectigo", "kind": "wildcard", "a": 2400 } ],
  "sus":     [ { "d": "acmebank-login-verify.example", "u": "", "ca": "letsencrypt", "score": 9, "a": 900,
                 "why": ["..."] } ],
  "overflow": { "sus": 0 },
  "today": { "flaggedIssuances": 12, "since": "2026-12-12T00:00:00Z" },
  "sources": { "parcelyard2027h1": "live", "wyvern2027h1": "live" } }
```

The values above are illustrative, not measured. Items from live sources also carry an `i` object for the hover card (issuer, validity, SHA-256, log name, precert flag). `d` is the ASCII name and `u` the Unicode form when it differs. `a` is the issuance's age in ms at tick time (tick time minus the CT timestamp).

### Counts

- `counts.entries` is the sum, over sources, of how many entries each source read since the last tick. It is a **source-level** figure.
- Every other count is a **processor-level** total of deduplicated issuances in this tick. `byCa` is per CA key.
- `today.flaggedIssuances` counts flagged issuances since UTC midnight. It is held in memory only and restarts at zero when the process restarts.

### Buckets and precedence

Each issuance goes into **at most one** bucket, in this order:

1. **`sus`**: the issuance has at least one flagged name. If it is also a wildcard, "wildcard certificate" is added to its reasons.
2. **`accents`**: not flagged, but wildcard or sensitive. `kind` is `wildcard` if both apply.
3. **`notes`**: everything else with at least one usable name.

| Bucket | Cap per tick | Selection |
|---|---|---|
| `sus` | 10 | Highest score first; ties go to the earliest arrival. Anything beyond the cap is counted in `overflow.sus`. |
| `accents` | 2 | Uniform random sample (reservoir). |
| `notes` | 1 to 12, proportional to volume | See below. |

**Notes.** For each CA the processor keeps a uniform random sample of up to 12 note-eligible issuances. At tick time the number to send is `noteCap(issuances)`: one per 40 issuances in the tick, rounded to nearest, at least 1 and at most 12 (`aggregator.go`). Notes are taken round-robin over the CAs, one per CA per round, starting from a CA that rotates every tick, so every CA gets turns and the CA mix is kept. Each note's `more` field is how many of that CA's note-eligible issuances in the tick were not sent.

**Freshness.** An issuance older than `stream.maxEventAge` (120 s in both configs, and the default) is still deduplicated and counted, including in the flagged counts and `today`, but it is **never placed in any bucket**. It is counted in the processor's `stale` counter. Items are checked again at tick time. This keeps old entries, for example after a slow log or a catch-up, from playing as if they were new.

### Why the counters do not reconcile

Source counters (`/status` → `sources`) and processor counters (`/status` → `processor`, and the event's issuance counts) cover **different intervals**. Up to `channelSize` certificates sit in the channel between them, and the processor also removes duplicates. On any given tick, `counts.entries` and `counts.issuances` are not expected to match, and neither should be derived from the other. `/status` carries a note saying so.

## Endpoints

All served by one `http.Server` (default `:8080`, `-addr` flag). Every response gets a Content-Security-Policy (`default-src 'self'` plus `blob:` for Tone.js's worker and worklet), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

| Path | What it does |
|---|---|
| `GET /ws` | WebSocket. The server only sends; it never reads client messages. |
| `GET /status` | JSON: mode, feed, each source's `Health` (state, counters, error classes, last error, tree size, cursor), processor counters, client and client-IP counts. Returns 503 when `feed` is `down`. Not cached. |
| `GET /healthz` | 200 if the processor ticked within the last 5 s, else 503. Upstream logs are deliberately not part of it, so a dead log cannot cause a restart loop. |
| `GET /weather` | Current weather for a coarse location, fetched by the server from Open-Meteo so visitors' IPs never reach it. 404 in demo mode or when `weather.url` is empty. |
| `GET /` | Static files from the embedded frontend (`web/embed.go`). |

### WebSocket hub and limits

- **`maxClients`** (default 150): total connections.
- **`maxPerIP`** (8 in both configs): connections per client IP. **The IP is taken from `RemoteAddr`.** Behind a reverse proxy every client would share the proxy's address. A trusted-proxy setting is needed before any public deployment; it does not exist yet. If `maxPerIP` is 0 or unset there is no per-IP limit: the code has no default for it.
- **`allowedOrigins`**: empty means same origin only. A bad origin gets 403.
- A refused connection gets a plain 503 before any WebSocket handshake.
- Each client has a send buffer of 4 messages. `Broadcast` never blocks: a client whose buffer is full is disconnected. Writes have a 5 s deadline; a ping is sent every 30 s with a 10 s timeout.
- On SIGTERM the sources and processor stop, then the HTTP server and the hub shut down concurrently with a 10 s deadline. The hub sends WebSocket clients a "going away" close, and force-closes any that remain at the deadline.

## The browser

`web/main.js` opens `/ws` on the page's own host. Each event goes to the scheduler in `web/sched.js`:

- `counts.issuances` drives the activity level, which sets the music's density.
- `notes` and `accents` go into a pool and are played on a 16th-note grid at 84 BPM. Nothing is drawn unless it plays.
- Each fresh `sus` item plays a sour chord, at most one every 4 s, or a shorter sting in between.
- Items are dropped in the browser once they are too old. The browser's limit mirrors the server's default `maxEventAge` (120 s) as a constant; it does not read the server's setting.
- The pool is cleared on resume, on tab return, on reconnect and on feed recovery, so no backlog of stale notes plays.

## Demo mode

`mode: demo` (`config.demo.yaml`, the `demo` compose service on port 8081) replaces all log sources with a synthetic fixture. It needs no network; the weather endpoint is off.

- **Deterministic.** The sequence depends only on `fixture.seed`. Timestamps are the emit time.
- **Rate.** `fixture.rate` entries per second (200 in the shipped config). About 30% of issuances are emitted twice, as a precertificate and then a final certificate, so dedupe is exercised.
- **Reserved names only.** Every name ends in `.example`, `.test`, `example.com`, `example.net` or `example.org` (RFC 2606 / RFC 6761).
- **Fictional brands.** The red domains imitate the brands listed in `config.demo.yaml` (`acmebank`, `globexpay`), which exist only there. The fixture refuses to start without at least one. A scripted lookalike (brand plus two keywords) appears every 4 to 6 seconds, starting about 2 seconds in, and a random one-letter lookalike appears with probability 0.1% per issuance.
- **Labelled.** Every event carries `"mode": "demo"`, as does `/status`.
- Fixture items carry no hover-card details.

## Build and run

The project uses Docker only; nothing else needs to be installed on the host.

- **One binary.** The `Dockerfile` installs pinned frontend dependencies with `npm ci`, copies Tone.js into `web/vendor/` (generated, never committed), then builds a static Go binary with the frontend embedded via `go:embed`. The final image is distroless and runs as non-root, with `config.yaml` and `config.demo.yaml` at `/`.
- **`docker compose up --build`** starts only the live app on port 8080. Its healthcheck runs `/choir -healthcheck`, which probes the local `/healthz`.
- Other services sit behind profiles: `demo` (offline demo on 8081), `test` (Go tests with `-race`, no network), `webtest` (frontend tests with `node --test`, no network), `tail` (the tracer, below), and tools and dev containers.
- **Tracer.** `docker compose run --rm tail` runs `-print` mode (`tail.go`): it tails the selected logs (or all configured logs with `-all`), dedupes and scores, prints flagged names to the terminal only, and ends with a Markdown report of per-log rates, failures, catch-up skips, entry age and unique contribution. `docs/measurements.md` was produced this way.

## Configuration

`config.yaml` (live) and `config.demo.yaml` (demo). Settings with defaults in `config.go`:

| Setting | Default if unset | Shipped live value |
|---|---|---|
| `mode` | `live` | `live` |
| `ingest.channelSize` | 4,096 | 4,096 |
| `ingest.pollInterval` | 2 s (in the source) | 2 s |
| `ingest.maxLag` | none: catch-up off | 8,192 |
| `stream.maxEventAge` | 120 s | 120 s |
| `stream.maxClients` | 150 | 150 |
| `stream.maxPerIP` | none: unlimited | 8 |
| `dedupe.window`, `dedupe.maxPerGen` | required | 10 min, 250,000 |

Each log entry has a name, type (`static` or `rfc6962`), URL, base64 DER public key, the end of its expiry range, and `enabled`. The binary logs a warning when a log's expiry range ends within 45 days. Live mode refuses to start if no log is enabled.

## Limits

- **Coverage.** Only the selected logs are read (two by default). Every rate is "seen in these logs", not global issuance. A certificate logged only elsewhere is never seen.
- **Verification.** Static CT entries are checked against a verified checkpoint. RFC 6962 sources verify only the STH signature: no inclusion or consistency proofs.
- **Gaps.** Bounded catch-up skips entries on purpose; they are counted in `skippedCatchup`. Parse and decode failures are skipped and counted. Sources start at the head, with no backfill.
- **Dedupe is approximate.** Duplicates further apart than the window, or with a fallback ID, are counted twice.
- **Scoring is heuristic.** Only the first 100 distinct names per certificate are examined. A flag means a name looks suspicious, nothing more. Flagged names are shown, not stored.
- **Demo data is synthetic** and labelled as demo. It uses reserved names and fictional brands.
- **Client IP.** `maxPerIP` uses `RemoteAddr`. A trusted-proxy setting is needed before public deployment.
- **No persistence.** Counters, dedupe state and `today` live in memory and reset on restart.

## Differences from the design plan

- **Notes per tick are proportional.** The plan had a fixed cap of 4 notes, with one sample per CA. The code keeps up to 12 per CA and sends one note per 40 issuances, between 1 and 12. The browser's comment about "up to 4 notes per tick" in `sched.js` predates this.
- **`maxLag`** was 2,048 in the plan. It is 8,192 in the live config, because Static CT checkpoints are cached by the CDN for about 15 s and a single refresh can exceed 2,048 entries (`docs/measurements.md`, finding 1).
- **RFC 6962 decode failures** go to a separate `decodeFail` counter, not `parseFail` as the plan said.
- **RFC 6962 rate limits.** The plan said to use `Retry-After` when reachable; it is not reachable through ct-go, so the code always waits at least 30 s after a 429.
- **Byte counting** (`bytesIn`) counts wire bytes at the connection, TLS included, rather than wrapping response bodies.
- **The checkpoint fetch** also has a 30 s deadline, which the plan did not list.
- **Content-Security-Policy** allows `blob:` for scripts, workers and connections, which Tone.js needs.
- **Additions not in the plan's architecture:** the `/weather` endpoint and the hover-card `i` field on bucket items.

## Open points

- The `/status` note says "a 4096-certificate buffer". That is the shipped value, but `channelSize` is configurable and the note does not follow it.
- `maxLag` and `maxPerIP` have no code defaults; leaving them out of a config turns catch-up and the per-IP limit off. It is unclear whether that is intended.
