# Easter eggs and time of day: proposal

Status: **approved by the owner on 2026-12-12; nothing built yet.** It sits outside the approved plan's phases. It is built in batches, each reviewed by the owner (decision 9).

## How every egg behaves

| # | Rule |
|---|---|
| G1 | **Rare:** random, about every 3–6 minutes, never in the first 1–2 minutes, one egg at a time. Rare variants (two UFOs, a double shooting star) come up about 1 in 5 eggs. |
| G2 | **Never hides the signal:** eggs stay clear of the UI panels and never cover or take red (suspicious) names. Large shapes (whale, balloon) pass behind the names. |
| G3 | **Drawn in code** like the existing scenes: no image files, no new dependencies. Cheap enough for space's current ~40 fps. |
| G4 | **Reduced motion:** eggs are skipped when the visitor has reduced motion turned on. |
| G5 | **Review trigger:** `__choir.egg()` shows the current scene's egg on demand. |
| G6 | **Tests:** timing and paths are unit-tested, like `scenes.test.js`. |
| G7 | **Sound:** a short, quiet signature in key on the accents layer, so the mixer mutes it. |

## Eggs by scene

### Space
| # | Egg | Notes |
|---|---|---|
| S1 | **UFO flyby** (main) | Saucer on a lazy wobbling path, soft pulsing underlight. |
| S2 | **Two UFOs** (rare variant) | One chasing the other, or flying in formation and splitting off. |
| S3 | **UFO abduction** | Pauses over an ordinary name, beams it up, leaves. Never a red name (G2). |
| S4 | Drifting astronaut | Slowly tumbling. |
| S5 | Satellite | Blinking light. |
| S6 | **Solar flare** (environment) | Rare wash of light across the field. |
| S7 | **Padlock constellation** | Background stars briefly connect into a constellation shaped like the browser's TLS padlock, then fade. |
| S8 | Deep-space probe | A small probe drifts past and plays the cert melody's next note back from its "golden record". |
| S9 | Space station | A slow crossing with blinking running lights. |
| S10 | Black hole | Rare: the sky round it bends, twists and drains into it; comets that come too close are swallowed. Ordinary names nearby are drawn in a little, never swallowed. Never red names. |
| S11 | Pulsar Morse | The pulsar ticks briefly spell "CT" in Morse code; only an attentive listener will catch it. |

### Ocean
| # | Egg | Notes |
|---|---|---|
| O1 | **Whale** (main) | Large slow silhouette behind the names, soft low call (G7). Mostly at night if O5 is chosen. |
| O2 | Message in a bottle | Floats along the surface; its "message" is a real cert's domain. |
| O3 | Jellyfish | Rises, pulsing. |
| O4 | School of fish | Parts around names. |
| O5 | **Time of day** (environment). **Decided: yes.** | Sun rays by day; at night the rays fade and names glow like bioluminescent plankton. Shares landscape's clock and override (T2, T3). |
| O6 | **Anglerfish** (night) | A glowing lure drifts in the dark, next to a suspicious name if one is on screen: a quiet nod to lookalike domains that lure people in. |
| O7 | Sunken chest | On the sea floor, it creaks open to show a golden padlock, then closes. |
| O8 | Sea turtle | Glides slowly across mid-water. |
| O9 | Submarine periscope | Rises at the surface, turns to "look" at the names, sinks. |
| O10 | Lighthouse beam (night) | A distant beam sweeps across the surface. |

### Landscape
| # | Egg | Notes |
|---|---|---|
| L1 | **Time of day** (main) | See below. |
| L2 | **Shooting star** | At night only. Correct here, seen from Earth. Rare double streak. |
| L3 | Fox or deer | Silhouette crosses the ridge and pauses. |
| L4 | Hot-air balloon | Drifts very slowly across the daytime sky. |
| L5 | **Real moon phase** (environment) | The moon shows tonight's actual phase, computed from the date. |
| L6 | **Meteor showers** (environment) | Many more shooting stars around the Perseids (around 12 Aug) and Geminids (around 14 Dec). |
| L7 | **Northern lights** (night) | Rare: an aurora ripples across the upper sky. |
| L8 | Cabin | A tiny cabin on a ridge; its window lights at dusk and goes dark late at night. |
| L9 | Owl (night) | A silhouette on a branch that blinks, turns its head, and is gone the next time you look. |
| L10 | Distant train (night) | A line of lit windows crossing the far valley. |
| L11 | Geese | A V formation crossing at dawn or dusk. |
| L12 | Rainbow (day) | Rare, faint, briefly over the far ridge. |
| L13 | Kite (day) | Bobs on its string above the near ridge. |

### Classic
| # | Egg | Notes |
|---|---|---|
| C1 | **Merkle tree** (main) | A handful of on-screen names link up level by level into a tree that hashes up to one glowing root, then dissolves. Explains the project's name. |
| C2 | Conductor's baton | A flick that makes all names pulse together on the beat. |
| C3 | **Certificate chain** | A name briefly shows its chain: a thin line up to an intermediate, then to a root, labelled with the issuer. |
| C4 | Choir formation | Names briefly line up in rows like a choir on risers, "sing" one chord together, then drift apart. |
| C5 | Log heartbeat | The field pulses once in time with a real signed tree head arriving from a CT log. Needs a small server change: tree-head arrivals are not in the browser stream today. |

## Across all scenes

| # | Egg | Notes |
|---|---|---|
| X1 | **Secret words** | Typing a scene's word (`ufo`, `whale`, `aurora`, `merkle`) plays its main egg on demand. A visitor-facing version of G5. |
| X2 | **Milestones** | When today's count of certs seen passes a round number (each million), a small celebration in the scene's own style: UFO salute, whale breach, fireworks over the ridge, Merkle root burst. |
| X3 | **Name flourishes** | A cert whose domain contains "merkle" or "choir" gets a gold glow when it plays. |
| X4 | **New Year** | At local midnight on 1 January, fireworks in landscape and ocean, a supernova in space, and a full-tree burst in classic. |
| X5 | **Long listener** | After an hour with the page open, a small "thanks for listening" line fades in and out once. |
| X6 | **Konami code** | Every name on screen sings the current chord in unison for one bar. |

## Time of day: landscape (L1) and ocean (O5)


| # | Part | Proposal |
|---|---|---|
| T1 | Sky | About 7 keyframes (night, dawn, sunrise, day, golden hour, sunset, dusk). Each sets the sky gradient, ridge and haze colours, and star brightness. The sun and moon move on an arc. |
| T2 | Clock | The visitor's local clock at a rough location from the browser's time zone: the zone's principal city (owner decision, 2026-12-12). Sunrise, sunset and solar noon come from the NOAA solar equations. No IP address and no location permission. |
| T3 | Override | A 24 h scrubber plus "play day" (a full day in about a minute), and a way back to `live`. Shown in landscape and ocean. |
| T4 | Names | Fireflies at night; dandelion seeds drifting on the wind by day. |
| T5 | Ambience | Crickets at night, fading out at dawn; more wind by day. The music itself is unchanged. |
| T6 | Performance | Keyframe backgrounds pre-rendered once and crossfaded; sun, moon and stars drawn live. |
| T7 | **Risk: red sunsets** | Red is the suspicious signal. Sunsets stay orange and pink rather than red, and suspicious names get a stronger outline in the warm hours. |
| T8 | **Risk: daytime contrast** | Light names on a pale sky are hard to read. By day, names get dark text or a darker halo, checked against WCAG contrast. |

## Weather and seasons: landscape and ocean (batch 3)

Added at the owner's request on 2026-12-12. Location comes from the browser's time zone (T2).

### Weather
| # | Part | Proposal |
|---|---|---|
| W1 | Source | **Open-Meteo** (owner decision 12): free, no API key, worldwide. Data under CC BY 4.0, credited on the page. Free for non-commercial use only: a commercial deployment would need its paid plan. |
| W2 | Privacy | The page sends the server only the zone's coarse coordinates. The server fetches the weather for that spot, so visitors' IPs never reach the weather service. Nothing about the visitor is stored. |
| W3 | Server | A small same-origin endpoint. Coordinates are validated and rounded to a grid cell; results are cached per cell for about 30 minutes; outbound requests are capped. The content security policy is unchanged. |
| W4 | Fallback | Demo mode, offline, an unknown zone or a failed fetch: clear weather. Weather never blocks the page. |
| W5 | States | Clear, cloudy, rain, snow, fog, thunder; plus wind speed. |
| W6 | Landscape | Cloudy: drifting cloud layers that dim the sun and stars. Rain: streaks and a darker sky. Snow: falling snow. Fog: mist over the ridges. Thunder: rare distant flashes behind the ridges. Wind: faster clouds, more drift for seeds and fireflies. |
| W7 | Ocean | Cloudy: duller water and weaker rays. Rain: ripples at the surface, murkier water. Fog: shorter visibility. Thunder: a flicker at the surface. Wind: a rougher surface. |
| W8 | Sound | Rain swells the rain layer. The wind bed follows wind speed (this also covers T5's "more wind by day"). Crickets fall silent in rain and snow. Thunder is a soft distant rumble. All of it stays quiet, on the existing mixer layers. |
| W9 | Legibility | Red names stay readable in every weather: rain and fog never dim them. Every state gets the same contrast check as daytime (T8). |
| W10 | Override | The time-of-day control gains a weather choice (live, or any state) for review and for visitors. Shown only in landscape and ocean. |

### Seasons
| # | Part | Proposal |
|---|---|---|
| SE1 | Season | From the date and the hemisphere of the location, so it is right in both hemispheres. This replaces the earlier reason for leaving seasons out. |
| SE2 | Landscape names by day | Spring: blossom petals. Summer: dandelion seeds (as now). Autumn: falling leaves. Winter: snowflakes when it is cold, otherwise seeds. Fireflies stay at night (T4). |
| SE3 | Landscape colours | Ridge and haze palettes shift a little by season: fresher green in spring, warm tints in autumn, snow caps on the far ridge in winter. |
| SE4 | Ocean | Slight changes only: warmer water tint in summer, colder and clearer in winter. |
| SE5 | Tests | Season by hemisphere and date, weather mapping from the service's codes, the fallback, and contrast for every state. |

## Left out on purpose
- ~~**Seasonal weather (such as snow in winter):** without location the hemisphere is unknown.~~ Superseded on 2026-12-12: location now comes from the time zone, and weather and seasons are batch 3.
- **Birdsong:** it would need CC0 bird samples, and synthesised birds would sound artificial.
- **Clickable eggs:** the owner decided against them.

## Batch 1 built: time of day (2026-12-12)

Approved by the owner on 2026-12-12.

- **`web/daytime.js`:**
  - Local-clock sun times at a nominal 45° latitude, with a daylight-saving shift.
  - Elevation and daylight.
  - A clock with live, manual and play-day modes.
  - The sky palette keyframes.
  - Tests: `test/daytime.test.js` (6), including a check that no warm-hour sky colour reads as red.
- **Landscape:**
  - Live sky gradient, stars that fade with the light, and sun and moon arcs behind the ridges (the moon sets as the sun rises).
  - Ridges and haze repainted only when the light changes, at most 10 times a second.
  - Dandelion seeds by day, fireflies at night; red lanterns unchanged.
  - Crickets only at night.
- **Ocean:** light rays by day. At night the water darkens, the moon leaves a faint surface shimmer, plankton glows and names get a bioluminescent glow.
- **Control:** a 24 h scrubber, "play day" (a full day in about a minute, then back to live) and "live". Shown only in landscape and ocean; hidden with reduced motion.
- **Legibility:**
  - Names keep their dark outline at every hour: at least 6.0:1 contrast (WCAG AA needs 4.5:1).
  - In daylight the top-left page text gets a dark backing: grey text at 4.6–5.2:1 over the top of the sky.
- **Measured in Chrome at 1440×900:** 60 fps in landscape while playing a day, and in ocean by day and by night. No errors.
- **Not done:**
  - Wind does not yet rise by day (T5).
  - Safari not checked.

## Batch 2 built: main eggs and secret words (2026-12-12)

Approved by the owner on 2026-12-12.

- **`web/eggs.js`:** timing, secret words, paths and drawing. Tests: `test/eggs.test.js` (11).
  - Timing: first egg after 1.5–2.5 min, then one every 3–6 min, one at a time; about one in five is the rare variant.
  - Eggs run only while the music plays and the tab is in view. A shooting star waits for night.
- **Drawing order:** eggs are drawn after the background and before the names, so a red name is never covered. Red names are never taken or used as leaves.
- **Space (S1–S3):** a saucer crossing on a wobble.
  - Rare: a second saucer chasing.
  - About half of lone flybys hover over a fresh ordinary name and beam it up. The name rises into the saucer, shrinking and fading.
- **Ocean (O1):** a painted humpback crossing in about 30 s, behind the names.
  - Countershaded (dark back, white belly), with a flat-topped snout, mouth line under the eye, throat grooves, knobs on the head, a small dorsal hump and a deep tail stock.
  - A slim white flipper about a third of the body long, with a knobbed leading edge.
  - Horizontal flukes that tilt with each up-and-down stroke.
  - It hazes into the water toward the tail. At night it is moonlit and stirs glowing plankton.
  - Revised twice after owner feedback ("line drawing", then "tail and fin unrealistic").
- **Landscape (L2):** a shooting star at night, kept above the ridges; rare double streak.
- **Classic (C1):** a Merkle tree over 4 or 8 nearby fresh names. Hashes appear level by level up to a glowing root, then the tree dissolves before its leaves fade.
- **Secret words (X1):** `ufo`, `whale`, `star`, `merkle` switch to that scene and play its egg. Typing in the mixer or scrubber is ignored. `aurora` comes with the northern lights in batch 3; `star` stands in for landscape until then.
- **Sound (G7):** quiet sampled signatures in the key of the current chord, on the accents layer:
  - UFO: a vibraphone motif with echo; the beam-up adds chimes.
  - Shooting star: falling chimes.
  - Whale: low cello root then fifth.
  - Merkle tree: one chime per level, the root an octave up.
- **Review:** `__choir.egg(kind, rare)` plays an egg now (G5).
- **Batch 1 fix (owner):** the sun and moon moved along two straight lines, up to noon and down again. They now move on a true arc by the fraction of the day or night passed. Tested: at a quarter of the day the sun is 71% up, where the straight-line version was 50%.
- **Measured in Chrome at 1440×900:**
  - Ocean with the whale: 60 fps.
  - Space with the UFO pair: 56 fps.
  - No errors.
- **Not done:** Safari not checked. The egg sounds were checked by code path only; nobody has heard them.
- **Location (owner request, decided 2026-12-12):** the visitor's rough location comes from the browser's IANA time zone.
  - Each zone maps to its principal city's coordinates, and old link names (`US/Eastern`, `Asia/Calcutta`) map to their zone. The table is `web/zones.js` (312 zones, 135 links, about 19 KB), generated through Docker from Debian's tzdata by `tools/zones/gen.py` (`docker compose --profile tools run --rm zones`).
  - Unknown zones fall back to 45° latitude and the longitude implied by the UTC offset.
  - Sunrise, sunset and true solar noon come from the NOAA solar equations.
  - Near the poles, polar night shows a sliver of day and midnight sun a nearly full day.
  - Tests: sun times for three places within 6 minutes of hand-entered published times, the polar cases, a sunset after midnight, and the zone lookup.
  - Precision is city to region (one zone can span a large area). No IP address or location permission is used.
- **Next, as its own batch (owner decisions, 2026-12-12):**
  - Hemisphere and seasons from the location: this unlocks the seasonal eggs set aside earlier.
  - Local weather in landscape and ocean. Planned as a server-side fetch for the zone's city, cached, so visitors' IPs never reach the weather service. Open-Meteo (decision 12); built in batch 3.


## Batch 3 built: weather and seasons (2026-12-12)

Approved by the owner on 2026-12-12.

- **Server (`internal/weather`):** `GET /weather?lat=..&lon=..`.
  - The location is snapped to a half-degree cell (about 55 km). Only the cell centre goes to Open-Meteo, from our server, so visitors' IPs never reach it. Nothing about the visitor is stored or logged.
  - Cached per cell for 30 minutes. Upstream calls at least 10 s apart (at most 8,640 a day, under the free 10,000). When limited, a stale entry is served, or 503 with `Retry-After`. At most 1,024 cells cached.
  - Open-Meteo's reply is checked: every field present and finite, weather code 0–99, values clamped. Body capped at 64 KB, 5 s timeout.
  - Off in demo mode and when `weather.url` is empty: 404, and the page keeps clear skies.
  - Tests: snapping and caching, call spacing and the stale fallback, rejected replies, the handler's input checks.
- **Page (`web/weather.js`):** WMO codes to clear, cloudy, rain, snow, fog or thunder, with levels for cloud, rain, snow, fog, storm and wind. Seasons by date and hemisphere (always summer within 23.5° of the equator). What drifts by day. Tests: 6.
  - Fetched every 15 minutes while the tab is in view; after a "try later", again in a minute. Not fetched for an unknown time zone.
  - Changes drift in over about 10 s (2 s for a pick in the control).
- **Control (W10):** a weather picker under the time control: live, or any state. When live data is shown, "Weather data by Open-Meteo.com" links to Open-Meteo next to it (their licence asks for a link next to the data). Its tooltip names CC BY 4.0 and says the data is shown as scene weather.
- **Landscape:**
  - Drifting cloud banks that dim the sun, moon and stars; a greyer, darker sky in rain.
  - Slanted rain that follows the wind; snow; fog thickest over the far ridges.
  - In storms: a lightning bolt behind the far ridge, the sky lit behind the ridges, thunder 3–18 s later.
  - Seasons: near ridges tinted a little (green in spring and summer, amber in autumn, grey in winter); snow on the far peaks in winter.
  - By day the drifting mark is a blossom petal in spring, a dandelion seed in summer, a leaf in autumn (amber and gold, never red), and a snowflake in winter when it is below 2 °C or snowing.
- **Ocean:** cloud dulls the water and the light rays; rain rings spread on the underside of the surface and the water clouds; fog shortens visibility; lightning flickers at the surface. Slightly warmer water in summer, colder and clearer in winter.
- **Sound (W8):** on the ambience ("rain") slider.
  - A rain hiss (muffled under the sea) and a wind bed that follows the wind speed (covers T5).
  - Distant thunder after each flash. Crickets fall silent in rain or snow.
  - The noise runs only while audible.
- **Legibility (W9):** names and red names are drawn above all weather and keep their halo. In daylight the bottom-left counters now get the same dark backing as the top-left text: over snow by day, without it, they measured 0.9:1 against the brightest pixel behind them.
- **Review hooks:** `__choir.weather`, `__choir.season('spring'|'summer'|'autumn'|'winter'|null)`, `__choir.flash()`.
- **Measured in Chrome at 1440×900:**
  - Landscape, every state at 13:00 and 23:00: 60 fps.
  - Ocean, every state at 13:00 and 23:00: 56–60 fps (lowest: rain by day).
  - Live server against Open-Meteo: first call 138 ms, cached 1.5 ms, a second cell within 10 s refused as designed, bad input 400.
  - No page errors.
- **Sun and moon (owner feedback):**
  - The sun used to stop just above the hills at sunset and vanish. Its arc now ends below the highest ridge at either edge, so it sinks fully behind the hills (a little before the clock's sunset, as hills do) and rises from behind them. Halos fade with the light instead of switching off.
  - The moon shows only at night: it rises from behind the hills after the sun has set and sets by sunrise.
  - Moon phase is real: worked out from the date (mean lunar month; tested against the new moon of the 8 April 2024 eclipse and the full moon of 23 April 2024, both within 3% of a cycle). Lit on the right while waxing in the northern hemisphere, mirrored in the southern (from the time zone's latitude), and the dark part only just visible by earthshine, fading as the moon fills (owner: it was too bright). Its glow, and the ocean's moonlight, scale with how much is lit.
  - Markings (owner request): the moon's real near side, stylized. The dark seas (Imbrium, Procellarum, Serenitatis, Tranquillitatis, Crisium, Fecunditatis, Nectaris, Nubium, Humorum, Frigoris) are soft blended patches in their true places, with bright Tycho (and faint rays), Copernicus and Kepler. They show only on the lit part, so a full moon shows all of them. From the southern hemisphere the whole moon is drawn upside down, as it is seen there.
  - Fixed on the way: the lit part had been drawn in the earthshine's grey-blue instead of the moon's cream.
  - Limitation: a real moon's rise time depends on its phase (a crescent is up in the afternoon, a new moon rises with the sun). The scene keeps the owner's rule that the moon appears only after sunset, so only its shape is true to the date, not its timing.
- **Fix to batch 2's doc edit:** the "Owner decisions" heading below had been dropped; restored.
- **Not done:**
  - The weather sounds were not heard by anyone (checked by code path only).
  - Wind does not change how the names move; it moves only the seed sway, the clouds and the rain.
  - Safari not checked.
  - Open-Meteo's free tier is non-commercial only.

## Batch 4, space (S4–S11) built (2026-12-12)

Approved by the owner on 2026-12-12.

- **Pool:** the space scene now picks from all its eggs by weight: UFO 3, satellite 1.5, astronaut 1, padlock 1, probe 1, station 1, solar flare 0.8, pulsar Morse 0.8, black hole 0.5 (rarest). The other scenes keep their main egg until their batches.
- **S4 astronaut:** a white suit with a gold visor tumbles slowly across in about 40 s. Two high chimes.
- **S5 satellite:** a body with two blue solar panels and a blinking beacon, about 22 s. Two pings a fifth apart.
- **S9 space station:** a long truss, four pairs of gold panels, white and green running lights, about 38 s. A soft vibes chord.
- **S8 probe:** a dish, a boom and a golden record. Halfway across, rings spread from it and it plays the third of the current chord through a radio-like filter and echo. Limitation: "the melody's next note" is the chord's third, not a note predicted from the stream.
- **S6 solar flare:** a warm wash of light from one edge, about 7 s, with a cello fifth.
- **S7 padlock constellation:** 13 stars in the upper sky (left or right side only, clear of the names) join line by line into a padlock, with a rising chime per line, hold, then fade.
- **S11 pulsar Morse:** a pulsar flashes "CT" in Morse, with beeps on the key's root. Limitation: it is its own beeps, not the scene kit's pulsar sound.
- **S10 black hole (owner-reviewed over several rounds):**
  - Nothing is drawn on top. Each frame, an area of about 8× its radius is redrawn from the scene's own live sky through a warp that depends only on time:
    - an inflow like water down a drain, so the area swallowed grows steadily and stars speed up as they near it;
    - a twist that is strongest close in, so the inflow winds into spirals;
    - a lens that stretches the sky outward round the shadow.
  - The warp fades to nothing at the edge of that area, so there is no seam. The shadow's edge is soft: the sky darkens gradually into it.
  - A comet whose head reaches the swallowed area is gone for good, and its tail follows it in (tested by aiming one at it).
  - Ordinary names nearby are drawn in and swept round a little, never into the shadow. Red names are never touched.
  - It stays still for its 18 s and fades in and out over 3 s.
  - Earlier versions the owner rejected: a disc drawn like Saturn, a glowing sprite, a bright ring, and a patch fed back into itself that looked like added effects.
  - Limitation: the background stars are one fixed picture, so stars it drew in fade back in as it fades out. Comets are truly removed.
- **Tests:** 87 web tests pass, including the egg pool, crossing paths, timing envelopes, the padlock's shape, Morse timing and the black hole's warp (no seam at the edge, flowing in over time, turning faster close in, black inside).
- **Measured in Chrome at 1440×900:** black hole 53–57 fps, station 60 fps, the rest 56–60 fps. No page errors. Each egg was seen in the scene; the astronaut, satellite, station and probe were also checked enlarged.
- **Not done:**
  - The egg sounds were not heard by anyone (checked by code path only).
  - Safari not checked.

## Since batch 4 space: Santa, playback, display mode, landscape (2026-12-12)

Built and reviewed with the owner in one session. Wildlife is still awaiting the owner's approval; everything else here the owner has seen and accepted.

- **Santa (December only):** a sleigh with nine reindeer: four pairs, and the lead alone in front with a glowing red nose. Space helmets in space only. Night only over landscape and ocean; any time in space and classic.
- **Cert playback follows the real stream:**
  - Measured on 2 live CT logs: about 250–360 certificates a second, published in bursts every 1–2.5 s. The server sends at most 4 notes per 500 ms tick, one per CA, so about 3–4.5 notes/s arrive. They arrive 1.7–6.1 s after being logged (median 3.5 s).
  - Before: each scene's fixed tempo held notes back, and some scenes dropped many. Share of sent notes played: space 18%, ocean 41%, classic 66%, landscape 81%.
  - Now: a note waiting longer than 0.9 s plays on the next step, together with any others waiting, so bursts come out as chords (up to 5 at once). Measured share played: about 100% in every scene.
  - Open question for the owner: the server cap means about 4 of roughly 300 certificates a second are heard. Sending more needs a server change and a denser way to show them. Answered 2026-12-13: see "The music carries the real volume".
- **What the colours mean:** the info panel lists each issuer's colour, what italic names mean (wildcards; government, military, bank and insurance domains), and what red means.
- **Hover cards for every name:** issuer, valid from and expiry (UTC), the first 16 bytes of the SHA-256 fingerprint (marked when it is a precertificate), and the log. Red names keep the heuristic note ("looks suspicious").
- **Display mode:** a button hides everything but the scene and its names, and asks for full screen. Esc leaves. The cursor hides after 2 s still. Where full screen is refused (some embedded browsers), it still hides the controls.
- **Landscape:**
  - Mountains: overlapping peaks of varied heights, curved and roughened flanks, blunted summits. Snow is moonlit, not glowing, at night.
  - The view is seen from a camp on a knoll: a ridge tent, a stone fire pit and a log in front.
  - The fire builds up over the 8 minutes before sunset and dies down over the 8 minutes before sunrise, using the real sun times. By day the pit stays, cold. It smoulders for 45 minutes after sunrise.
  - The sun is pale gold, not white. Golden-hour light warms the scene while the sun is low. Soft sun rays fan out behind the sun and the ridges, faint by day and strongest at golden hour.
  - The camp is a level terrace low in the view. Beyond its back edge lies an open meadow, with the forest edge behind it.
- **Landscape wildlife (awaiting owner approval):**
  - Through the camp, between the fire and the log, each animal at the hours it is really out:
    - by day: chipmunks and squirrels;
    - by night, with firelight in their eyes: raccoons, skunks and foxes;
    - at any hour: rabbits.
  - On the meadow, by day: deer (rarely with a fawn), elk led by an antlered bull, moose, and black bears (rarely a mother with a cub). They graze when they stop, and are seen across the whole meadow beyond the camp.
  - All of them share one four-legged body. Each species is its proportions, colours, ears, tail and markings. Legs step with the distance walked, so feet do not slide.
  - The shooting star stays the most common landscape egg (weight 3; animals 0.5–1.2).
  - Limitations:
    - The animals make no sound.
    - The tent's peak stands against the meadow, so an animal can pass behind it.
- **Tests:** 114 web tests pass, adding: the stroll timing, the day and night rules, the plans, every species drawn walking, standing, by day and by night, the fire and smoke timing, and the soft rays. Go tests pass, including the issuer name and the cert details sent with each note.
- **Seen in Chrome at 1440×900:**
  - every species, enlarged on a separate canvas, by day and by night;
  - foxes in the camp at night, squirrels by day, an elk herd and a moose crossing the meadow;
  - the fire at four times around sunset and sunrise, and the smoke at 2, 30 and 50 minutes after sunrise.
- **Measured:** 60 fps with Santa in all 4 scenes, and with the first version of the rays. No page errors.
- **Not done:**
  - Not re-measured after the rays were softened or with the animals.
  - Not heard by anyone.
  - Safari not checked.
  - The demo build (port 8081) predates all of this.

## Weather follow-ups and the storm egg (2026-12-13, committed at the owner's request: ddfaa16)

- **Smooth weather changes:**
  - The overcast's cloud texture was rebuilt about 5 times a second during a change, each rebuild stalling a frame. Its noise is now computed once (while the page is idle) and only the shading is redone, in fine steps.
  - Measured at 1440×900 in Chrome: clear to thunder had 9 frames over 50 ms (max 67 ms) before, and 0 after (max 18 ms). Thunder to cloudy and cloudy to snow: 0 over 50 ms.
- **Rain and snow stop sooner** than the clouds clear: about 3 times faster, so no drizzle lingers.
- **Puddles dry and snow melts in sunshine** (daylight under a clear sky), far faster than under cloud.
- **Storm gusts are short and sharp:** about 9 a minute; each builds over 0.4 s, holds 0.4–1.4 s and drops within a second (the longest measured over 10 minutes: 2.7 s). The wind sound follows each gust within about 60 ms.
- **Wind in the scene:** the conifers lean and sway with the wind, and bow as each gust sweeps across from the left. The tent leans in a gust; its windward panel is pressed in and its leeward panel bellies out, with a slow ripple, its staked corners fixed.
- **Fog is thick:** the fog veil had been drawn at about a third of its strength (the mist before it left the canvas's opacity low). Now, in fog, the range is a ghost by day, the sun and moon are hidden, and a lighter haze lies over the camp.
- **Blizzard:** a new weather state: a storm's wind and gusts with dense, wind-driven snow and a white-out, and no lightning or thunder. The ground is buried in about 10 s. It isn't offered on a tropical sea.
- **Snow melts round the fire while it burns** (none round the cold pit by day), and partly round the tent.
- **Snow on the log:** a rounded cap along its top, following its curve, while the snowpack rises round it from the ground; when they meet it is a soft lump. Its foot fades into the ground's own snow colour, and the fire lights it as it lights the ground. Snow throws back firelight about 2.6 times as strongly as grass, so at night snow near the fire reads as snow, not brown earth. Buried in about 13 minutes of steady snow, or 1.5 in a blizzard.
- **Snow on the fire pit:** on the ash, the stones' tops and the charred logs, only once the fire is out and has stopped smouldering (45 minutes after sunrise). A lit fire melts it off in about 15 s.
- **Slow melting:** settled snow takes about 10 minutes to melt under overcast, 4 in rain, 1.5 in sunshine; the log's deeper snow 2.5 times as long. (Before: about 40 s in rain, which looked like it vanished.)
- **Blizzard snow:** about 5,800 fine flakes, with broad veils of blowing snow streaming across the whole view, the camp too, thicker in each gust; driven sideways at about 460 px/s at the base wind and 1,100 px/s in a gust (at 1440 px wide). Measured: 60 fps held (max frame 18 ms).
- **Parallax:** rain and snow fall in three depths: near drops and flakes larger, faster and brighter, far ones smaller, slower and fainter.
- **The storm egg (`gust`):**
  - Only while a storm or blizzard blows; by day a squirrel or chipmunk, at night a raccoon.
  - Each gust lifts it off its feet and tumbles it across the camp, legs going, with a flurry of leaves. In each lull it lands, gets up and trudges back into the wind, until the next gust bowls it over. In the rare version a camp mug clatters along ahead of it.
  - Drawn 1.6 times its true scale, or it is too small to read.
  - Weight 2.5, so the shooting star stays the most common landscape egg.
- **Tests:** 124 web tests pass: rain stopping before the clouds clear, the new gust shape, the blizzard state, and the storm egg (it crosses, is lifted, walks back between gusts, and is cleared once the storm passes).
- **Not done:**
  - The certificates-stop-on-weather-change report was not reproduced (14 rapid weather changes, by day and night, kept notes flowing with no errors); the owner then withdrew it.
  - Nothing here has been heard by anyone; the storm egg makes no sound of its own.
  - Not checked in Safari. (The demo build was rebuilt later, with 04826fd.)

## Owner decisions (2026-12-12)

1. **Eggs:** all of them. S1–S11, O1–O10, L1–L13, C1–C5 and X1–X6. C5 needs the small server change noted above.
2. **Interaction with names:** yes, ordinary names only. Red names are never taken, moved or covered.
3. **Sound:** quiet and in key, on the accents layer (G7).
4. **Clickable:** no.
5. **Time of day:** landscape and ocean.
6. **Override control:** a 24 h scrubber plus "play day" (T3 option A).
7. **Daytime names in landscape:** dandelion seeds; fireflies return at dusk (T4).
8. **Moon phase and meteor showers:** yes (L5, L6).
9. **Build order:** in batches, with an owner review after each. Revised 2026-12-12 to add weather and seasons.
   - Batch 1: time of day for landscape and ocean.
   - Batch 2: each scene's main eggs (S1–S3, O1, L2, C1) plus secret words (X1).
   - Batch 3: weather and seasons (W1–W10, SE1–SE5). Several remaining eggs depend on them: the rainbow after rain, the northern lights and meteor showers against real cloud, and the seasonal touches.
   - Batch 4: the rest, scene by scene.
10. **Commit:** the scenes/sound work was committed and pushed before starting.
11. **Location (2026-12-12):** from the browser's time zone; no IP lookup. Location also drives true solar noon, hemisphere and seasons, and local weather.
12. **Weather source (2026-12-12):** Open-Meteo (W1).

## The music carries the real volume (2026-12-13, approved by the owner)

The owner asked for the real certificate volume to be heard, as the brief required. Before, about 4 of roughly 300 certificates a second were heard, and the rate's only effect sat on a fixed 20–800/s scale where the live band (250–360/s) always sounded the same. Three changes, all approved by the owner:

- **One grain per certificate (A):** each 500 ms tick, the page plays one tiny, soft high tick (2.5–7 kHz, 4 ms) for every issuance the server counted, on the rain layer (so the mixer's rain control mutes it). The logs publish in batches (measured: about half the ticks empty, up to 523 in one), so each tick's grains spread over 2 s, overlapping the next ticks'; the total stays exact. One buffer and one source node per tick, not one per grain. Tested: the buffer's energy doubles with twice the certificates.
- **The music follows the rate's own recent range (B):** the groove's level (sparse, mid, busy), the texture and the chance of a second note now follow (every scene's composed melody, not density, decides which steps play: found while writing `docs/sound-design.md`) where a 25 s average of the rate sits in its last 5 minutes (10th to 90th percentile), 0 to 1. The span is at least 20% of the middle, so a steady feed's noise is not stretched. It holds at 0.5 for the first 30 s. Tested: a 250–360/s swing reaches below 0.15 and above 0.85; a steady feed stays near 0.5; steady batches move it less than 0.1 a second. The fixed scale (`intensityOf`) is removed.
- **The server sends notes in proportion (C):** a tick sends one note per 40 issuances, from 1 to 12 (was a fixed 4), so about 8 notes a second at 300/s. Each CA keeps a random sample of up to 12, and the notes round-robin over the CAs, so the mix of CAs is kept. Each note's `more` counts that CA's issuances not sent. This reverses the plan's "deliberately not proportional" cap. Tested: 351 issuances send 9 notes over 5 CAs; a busy single-CA tick sends 12; a quiet tick 1.
- **Measured live (2 logs, 2 minutes, landscape):** 234 grains a second (the counter read 336 certificates/s), 5.6 notes played a second (was 3–4.5), worst frame 18 ms, no errors. The level moved at most about 0.2 per 5 s; it sat at 0.73–1 because the feed rose during the run and the range was still young.
- **Owner's listening check:** "Sounds right", grains at −16 dB on the rain layer.
- **Not done:** not checked in Safari or on the demo build.


## The campfire follows the certificate feed (2026-12-13, approved by the owner)

After two rejected name layouts (a pitch-and-time score, and one light per certificate: "unrealistic, noisy"), the volume is shown by something that belongs in the scene. The campfire follows the same level as the music (the rate's place in its last 5 minutes, a 25 s average):

- **Quiet:** 3 embers, flames at 80% of the original height, the glow on the ground at 75%.
- **Mid:** about 11 embers, the original flames and glow.
- **Busy:** 25 embers, flames at 120%, the glow at 125%. Embers grow faster toward busy, so a busy spell shows as a stream of sparks.
- An ember added or dropped fades in or out. The first owner check found ±8% and 5–15 embers too subtle ("not enough difference"); the range was widened and approved ("That's right").
- Tested: ember counts at quiet, mid and busy. Checked side by side at night on a test canvas, and live in the scene (worst frame 18 ms).
- **Not done:** the other scenes (ocean bioluminescence, space meteors) are proposals only.
