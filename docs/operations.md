# Operations

merkle-choir is one Go binary in a distroless, non-root container. The frontend is embedded in the binary. Docker is the only thing the host needs. Every command below is a Docker Compose command from the repository root.

## Running it

| Service | Profile | What it does | Command |
|---|---|---|---|
| `choir` | none | The live app on port 8080 | `docker compose up --build` |
| `demo` | `demo` | Offline synthetic feed on port 8081 (`/config.demo.yaml`) | `docker compose --profile demo up --build demo` |
| `test` | `tools` | Go tests with the race detector, no network | `docker compose run --rm test` |
| `webtest` | `tools` | Frontend tests (`node --test test/`), no network | `docker compose run --rm webtest` |
| `tail` | `tools` | The `-print` tracer against real CT logs | `docker compose run --rm tail` |
| `samples` | `tools` | Rebuilds `web/samples/` | `docker compose run --rm samples` |
| `zones` | `tools` | Rebuilds `web/zones.js` | `docker compose run --rm --build zones` |
| `godev`, `nodedev` | `dev` | Plain Go and Node toolchains with the source mounted | `docker compose run --rm godev <command>` |

`docker compose run` starts a profiled service by name, so the `tools` and `dev` services need no `--profile` flag.

`choir` restarts unless stopped. It has a 15 s stop grace period, and the binary shuts down within 10 s of SIGTERM. Its container healthcheck runs `/choir -healthcheck` every 15 s, which probes the local `/healthz`. Logs go to standard output: `docker compose logs choir`.

The config file is copied into the image at build time, not mounted. After editing `config.yaml`, rebuild with `docker compose up --build`.

### Binary flags

These are all the flags in `main.go`:

| Flag | Default | Meaning |
|---|---|---|
| `-config` | `/config.yaml` | Configuration file |
| `-addr` | `:8080` | Listen address |
| `-healthcheck` | off | Probe the local `/healthz` and exit (for container healthchecks) |
| `-print` | off | Tracer: tail the logs, print flagged names and a Markdown report, then exit |
| `-all` | off | With `-print`: include logs that are disabled in the config |
| `-duration` | `10m` | With `-print`: how long to run |
| `-v` | off | With `-print`: print every issuance |

The `tail` service already sets `-print`, so extra flags go after its name, for example `docker compose run --rm tail -all -duration 10m`.

## Configuration

There are three files. `config.yaml` is the live config. `config.demo.yaml` drives the offline demo. `config.test.yaml` drives the stability test (demo feed at 2,000/s, `maxPerIP: 0`, a smaller dedupe). Only the first two are copied into the image.

| Field | Meaning |
|---|---|
| `mode` | `live` (the default) or `demo` |
| `userAgent` | Sent on every request to CT logs and to Open-Meteo |
| `fixture.seed`, `fixture.rate` | Demo only: the random seed and entries per second |
| `weather.url` | Open-Meteo forecast endpoint. Empty turns weather off. Demo mode never fetches weather. |
| `ingest.maxLag` | Entries a source may fall behind before it jumps forward (counted as `skippedCatchup`) |
| `ingest.pollInterval` | How often each log is polled |
| `ingest.channelSize` | Buffer between the sources and the processor (default 4096) |
| `dedupe.window`, `dedupe.maxPerGen` | Duplicate-detection window and size cap. Both are required. |
| `stream.maxEventAge` | Older issuances are counted but never placed in a bucket (default 120 s) |
| `stream.maxClients` | Total WebSocket clients (default 150) |
| `stream.maxPerIP` | WebSocket clients per IP address. 0 means unlimited. |
| `stream.allowedOrigins` | Extra allowed WebSocket origins. Empty means same origin only. |
| `logs` | The CT logs: `name`, `operator`, `type` (`static` or `rfc6962`), `url`, `key`, `expiryEnd`, `enabled` |
| `cas` | Issuer Organization substring to CA key. First match wins; anything else is `other`. |
| `scoring` | Threshold, weights, brands and their owned domains, allowlist, ignored tokens, keywords and TLD lists |

## Rotating the CT logs

### Why it is needed

CT logs are sharded by certificate expiry. A shard such as `2027h1` only accepts certificates that expire inside its window. Each entry in `config.yaml` records the end of that window as `expiryEnd`.

At start-up the server checks every enabled log. If its `expiryEnd` is less than 45 days away, it logs:

```
warning: log <name> covers expiries only until <date>; rotate it (docs/operations.md)
```

The warning is a late backstop. A shard goes quiet well before its `expiryEnd`. New certificates go to the shard that covers today plus their lifetime. As CAs shorten certificate lifetimes, that busiest shard moves, and it can move earlier than you might expect. So the log choice needs a manual config edit every few months, not just when the warning appears.

### How to rotate

1. Get the candidates from Chrome's CT log list, `https://www.gstatic.com/ct/log_list/v3/log_list.json`. The current `config.yaml` entries came from version 100.1 (2026-12-11). Pick logs whose `state` is `usable`. For each log, copy:
   - **type:** an entry under `tiled_logs` is `static`; one under `logs` is `rfc6962`;
   - **url:** a tiled log's `monitoring_url` (not its `submission_url`), or an RFC 6962 log's `url`;
   - **key:** the list's `key` (base64 DER SubjectPublicKeyInfo);
   - **expiryEnd:** the date of `temporal_interval.end_exclusive`.

   (Checked against version 100.2 of the list, 2026-12-12: the two default logs match their `config.yaml` entries this way.)
2. Add them to `logs` in `config.yaml` with `enabled: false`.
3. Measure every candidate with the tracer:

   ```
   docker compose run --rm --build tail -all -duration 10m
   ```

   `--build` picks up the edited config. `-all` includes disabled logs. The report gives, per log: entries per second, parse success, decode failures, catch-up skips, retries, errors, ingress, median and p90 entry age, the share of issuances seen only in that log, and its CA mix.
4. Choose the defaults the way `docs/measurements.md` did. Keep at least one Static CT and one RFC 6962 log. Prefer low entry age, no catch-up skips, and a large unique contribution. A log whose tree advances rarely and in big jumps is not usable for a live feed.
5. Set `enabled: true` on the chosen logs and `false` on the rest. Remove expired shards.
6. Rebuild and start: `docker compose up --build`. Then check that `/status` shows each source as `live`.

Do not lower `maxLag` below one CDN checkpoint refresh step. Static CT checkpoints are cached for about 15 s, so a jump of about 3,900 entries is normal (see `docs/measurements.md`).

## Health and status

### `/healthz`

Liveness only. It returns 200 `ok` if the processor ticked in the last 5 s, and 503 otherwise. Upstream logs are deliberately not part of it, so a dead log cannot cause a restart loop. When every log is down, `/healthz` stays 200.

### `/status`

JSON, never cached. It returns **503 when `feed` is `down`**, and 200 otherwise.

| Field | Meaning |
|---|---|
| `mode` | `live` or `demo` |
| `feed` | Overall feed state, below |
| `sources` | One entry per log, below |
| `processor` | Counters after the buffer: `issuances`, `duplicates`, `dedupeFallback`, `flaggedIssuances`, `flaggedDomains`, `sansTruncated`, `namesRejected`, `stale` (too old to place), `dedupeSize` |
| `clients` | Connected WebSocket clients |
| `clientIPs` | Distinct client IP addresses |
| `note` | Reminds you that source and processor counters cover different intervals and are not expected to reconcile |

Each source has `name`, `state`, `entriesRead`, `entriesX509`, `entriesPrecert`, `parseFailX509`, `parseFailPrecert`, `decodeFail` (RFC 6962 only), `skippedCatchup`, `issuerFetchFail`, `regressions`, `retries`, `bytesIn` (wire bytes, TLS included), `errorsByClass`, `lastError`, `lastSuccess`, `treeSize` and `next`. Error classes are best effort.

Source states:

| State | Meaning |
|---|---|
| `starting` | No successful pass yet, within 2 minutes of start |
| `live` | A successful pass in the last 30 s |
| `degraded` | Live, but the tree went backwards in the last 5 minutes. Still serving. |
| `lagging` | Last successful pass between 30 s and 2 minutes ago |
| `down` | No successful pass for over 2 minutes (or none at all after start-up) |

Feed states:

| Feed | Meaning |
|---|---|
| `live` | At least one source is `live` or `degraded`, and none is `down` |
| `degraded` | At least one source is serving, and at least one is `down` |
| `down` | No source is `live` or `degraded`. `/status` returns 503. |

`lagging` and `starting` sources count as neither serving nor down. If every source is lagging, the feed reads `down`.

`docs/measurements.md` records the loss test: with one log broken, the feed went `degraded`; with both broken, it went `down`, `/status` gave 503, `/healthz` stayed 200, and nothing restarted.

## Client limits

The WebSocket hub refuses a connection with a plain 503, before any WebSocket traffic, when either limit is reached:

- `stream.maxClients`: total clients (150 in `config.yaml`).
- `stream.maxPerIP`: clients per IP address (8 in `config.yaml`).

The per-IP limit uses the connection's `RemoteAddr`. Behind a reverse proxy or load balancer, every visitor shares the proxy's address. One limit of 8 would then cover everyone. There is no trusted-proxy setting yet, and `X-Forwarded-For` is not read. **This is a known open item, and it blocks public deployment behind a proxy.** Until it is fixed, run the service directly, or only for yourself.

## Weather

The page shows the current weather in its landscape and ocean. The browser picks a location from its time zone (the zone's principal city in `web/zones.js`). It does not use geolocation. It asks the server at `/weather?lat=..&lon=..`.

The server fetches the data from Open-Meteo, so visitors' IP addresses never reach Open-Meteo. Before fetching, it snaps the location to a half-degree grid (about 55 km). Only the cell centre is sent. Results are cached per cell for 30 minutes, with at most 1,024 cells. Upstream calls are at least 10 s apart, so at most 8,640 a day. That keeps inside the free limits of under 10,000 a day and 600 a minute. When a call is not allowed, a stale cached value is served if there is one; otherwise the server returns 503 with `Retry-After: 60`.

Terms: Open-Meteo's free tier is for non-commercial use only, and the data is licensed CC BY 4.0. The page shows a "Weather data by Open-Meteo.com" credit. Commercial use needs an Open-Meteo plan, or set `weather.url` to empty to turn weather off. With weather off, and always in demo mode, `/weather` returns 404 and the page keeps clear skies.

## User-Agent

`userAgent` in `config.yaml` is sent to every CT log and to Open-Meteo:

```
merkle-choir/0.1 (+https://github.com/scottburlovich/merkle-choir)
```

If you run your own copy, change it to point somewhere that reaches you, so log operators can contact you.

## Regenerating assets

**Samples** (`tools/samples`): `docker compose run --rm samples` fetches every sample in `tools/samples/manifest.json` from its pinned CC0 source (a git commit, or a zip checked against a SHA-256). It trims, normalises and encodes each one to mono 44.1 kHz MP3, then writes `web/samples/` and `web/samples/index.js`. Downloads are cached in the `samplecache` volume. Files in `tools/samples/local` are checked against their SHA-256 too.

**Zones** (`tools/zones`): `docker compose run --rm --build zones` writes `web/zones.js` from Debian's IANA time zone data: each zone's principal-city coordinates, plus the link names browsers may report instead. `--build` refreshes the time zone data in the tool image.

Rebuild the app image afterwards, because the frontend is embedded in the binary.

## Not done

- **No persistence.** Counters, dedupe and the day's totals live in memory and reset on restart.
- **No metrics stack.** There is `/status` and standard-output logs; there is no Prometheus endpoint, dashboard or alerting.
- **No soak test.** The 30-minute soak test has not been run. The only long run on record is the 5-minute stability test in `docs/measurements.md`.
- **Multi-arch images not built.** The Dockerfile is written for it: build stages run on `$BUILDPLATFORM` and cross-compile with `TARGETOS` and `TARGETARCH`, so `docker buildx build --platform` should work. It has not been run. All recorded runs were on one arm64 machine.
- **No trusted-proxy setting** (see Client limits). This blocks public deployment behind a proxy.
