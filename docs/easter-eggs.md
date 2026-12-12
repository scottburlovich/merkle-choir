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
| S10 | Black hole | Rare: a dark lens bends the stars behind it; ordinary names nearby curve slightly as they pass. Never red names. |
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
  - Local weather in landscape and ocean. Planned as a server-side fetch for the zone's city, cached, so visitors' IPs never reach the weather service. Which service to use is still to be chosen.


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
