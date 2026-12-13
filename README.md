# merkle choir

Every TLS certificate a public website gets is first written to public **Certificate Transparency** (CT) logs. merkle choir listens to a few of those logs as they are written and turns them into ambient music and a living picture in your browser: hundreds of certificates a second, each one heard.

- **Every certificate is a sound.** Each one adds a soft grain to a quiet texture, so the music grows denser when the logs are busy and thinner when they are quiet.
- **Some become notes.** A sample of them, about one in forty, plays a note. Each issuer has its own instrument and register, and the domain's name picks the note, in key with the music. Its name appears in the scene as it sounds.
- **Names that look suspicious sound sour.** A name that looks like it imitates a well-known brand, such as a lookalike spelling or a homograph, plays a dark, sour chord and glows red. This is a heuristic on the name alone. It is not a verdict on the site, and a red name may well be harmless.
- **The scene follows the feed.** In the landscape, the campfire burns higher and throws up more embers when the logs are busy.

![The landscape scene at night: a tent and campfire under a mountain range, with certificate names drifting like fireflies; one red name looks suspicious](docs/images/landscape.jpg)

*Screenshots are from the offline demo, so every name is a reserved `.example` or `.test` name and the red ones imitate fictional brands.*

## Scenes

Pick one from the menu at the top:

- **space:** names fly out from a vanishing point, each one a star igniting.
- **landscape:** a camp under a mountain range. Names drift like fireflies, and the weather and the time of day follow your own.
- **ocean:** names rise like bubbles under the waves. The sea (tropical, temperate or polar) follows your latitude, and its music changes with it.
- **classic:** plain names on a dark background.

| ocean | space |
|---|---|
| ![The ocean scene: names rising like bubbles under the waves, among kelp and fish](docs/images/ocean.jpg) | ![The space scene: names flaring like stars, a comet crossing, and three red names](docs/images/space.jpg) |

The landscape and ocean have live weather, a day that follows your local sunrise and sunset, and the seasons. You can also pick the weather or play through a whole day. There are a few easter eggs to find.

Other controls:
- **Mixer:** mute each layer of the music, or solo the suspicious sounds.
- **display:** full screen, with only the scene and its names.
- **Hover a name:** see its issuer, validity, fingerprint and log, and for a red name, why it looks suspicious.

With reduced motion turned on in your system settings, the names appear as a calm list instead.

![The page with its controls: scene, time and weather pickers, the mixer, and the counters for certificates per second and names that look suspicious today, in the landscape on a snowy day](docs/images/controls.jpg)

## Run it

You need [Docker](https://docs.docker.com/get-docker/) with Compose. Everything (building, tests and running) happens in containers.

```bash
docker compose up --build
```

Then open <http://localhost:8080> and click **click to listen**.

There is also an offline **demo**, with a synthetic feed of reserved `.example` names and fictional brands. It needs no network, and it is always labelled DEMO.

```bash
docker compose --profile demo up --build demo
```

The demo runs on <http://localhost:8081>.

Tests:

```bash
docker compose --profile tools run --rm --build test
```

```bash
docker compose --profile tools run --rm --build webtest
```

## How it works

A single Go binary does everything on the server, with the web page embedded in it:

1. It reads new entries from two CT logs: one Static CT log (tiles) and one RFC 6962 log.
2. It drops duplicates, such as the precertificate and final certificate of the same issuance.
3. It scores every name for how suspicious it looks.
4. Every 500 ms it sends each browser a small event over a WebSocket: the counts, a sample of names to play, any accents, and any names that look suspicious.

The browser does the rest: the music (with [Tone.js](https://tonejs.github.io/) and recorded instrument samples) and the scenes (on a canvas).

More detail:
- [Architecture](docs/architecture.md): the pipeline, sources, deduplication and limits.
- [Scoring](docs/scoring.md): how names are scored, and what the scoring cannot do.
- [Sound design](docs/sound-design.md): how certificates become music.
- [Operations](docs/operations.md): configuration, rotating the logs, and running it.
- [Measurements](docs/measurements.md): real measurements from building it.
- [Easter eggs](docs/easter-eggs.md): what's hidden, and the build log of the scenes. Spoilers.

## Limits

- **Only a few logs.** Rates are what the selected logs carry ("certs/s seen in 2 logs"), not all certificates issued worldwide.
- **Deduplication is approximate,** and only the first 100 names on a certificate are examined.
- **Suspicious is a guess.** The score is a heuristic on the name alone. It is calibrated against a small set of test cases, with no measured accuracy, and its known blind spots are published in [Scoring](docs/scoring.md).
- **Verification is light.** RFC 6962 logs get their signed tree heads checked, but no inclusion or consistency proofs.
- **Browsers:** built and checked in Chromium-based browsers. Safari and Firefox have not been checked.
- **Not ready for public hosting.** The per-visitor connection limit uses the connecting address, which needs a trusted-proxy setting before it can run behind a proxy. See [Operations](docs/operations.md).

## Privacy

- **The page makes no requests to third parties.** It talks only to its own server.
- **Location is approximate and stays private.** For the weather and the sky, the page estimates your location from your browser's time zone, not from GPS or your IP address. The server then asks [Open-Meteo](https://open-meteo.com/) for the weather at a coarse grid point, so your address never reaches Open-Meteo.
- **Nothing is stored on the server.** There is no tracking, no analytics and no database. Your choices (scene, sea and so on) are saved in your own browser only.

## Related work

merkle choir isn't the first to listen to or watch CT logs, and it borrows ideas from:
- [certstream](https://certstream.calidog.io/), a live stream of CT log updates;
- [phishing_catcher](https://github.com/x0rz/phishing_catcher), which scores new certificate names;
- [Listen to Wikipedia](http://listen.hatnote.com/), which turns live edits into sound;
- the many CT log visualisations that came before.

## Licence

MIT, see [LICENSE](LICENSE). Third-party material is credited in [NOTICE](NOTICE):
- Unicode confusables data (Unicode License v3);
- Tone.js (MIT);
- instrument samples from the Versilian Community Sample Library and VSCO 2 Community Edition, and a few sound effects (bear growls, sleigh bells, "ho ho ho"), all CC0;
- thunder recordings used under their channel's stated royalty-free terms (not CC0; details in NOTICE);
- the Go modules compiled into the binary, under their own licences.

Weather data is by Open-Meteo (CC BY 4.0).
