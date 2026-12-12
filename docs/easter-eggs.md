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
| T2 | Clock | The visitor's local clock, with day length adjusted for the date. No location request, so sunrise and sunset are approximate. |
| T3 | Override | A 24 h scrubber plus "play day" (a full day in about a minute), and a way back to `live`. Shown in landscape and ocean. |
| T4 | Names | Fireflies at night; dandelion seeds drifting on the wind by day. |
| T5 | Ambience | Crickets at night, fading out at dawn; more wind by day. The music itself is unchanged. |
| T6 | Performance | Keyframe backgrounds pre-rendered once and crossfaded; sun, moon and stars drawn live. |
| T7 | **Risk: red sunsets** | Red is the suspicious signal. Sunsets stay orange and pink rather than red, and suspicious names get a stronger outline in the warm hours. |
| T8 | **Risk: daytime contrast** | Light names on a pale sky are hard to read. By day, names get dark text or a darker halo, checked against WCAG contrast. |

## Left out on purpose
- **Seasonal weather (such as snow in winter):** without location the hemisphere is unknown, so it would be wrong for half of visitors. Only date-based eggs that hold everywhere (L5, L6).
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

## Owner decisions (2026-12-12)
1. **Eggs:** all of them. S1–S11, O1–O10, L1–L13, C1–C5 and X1–X6. C5 needs the small server change noted above.
2. **Interaction with names:** yes, ordinary names only. Red names are never taken, moved or covered.
3. **Sound:** quiet and in key, on the accents layer (G7).
4. **Clickable:** no.
5. **Time of day:** landscape and ocean.
6. **Override control:** a 24 h scrubber plus "play day" (T3 option A).
7. **Daytime names in landscape:** dandelion seeds; fireflies return at dusk (T4).
8. **Moon phase and meteor showers:** yes (L5, L6).
9. **Build order:** in batches, with an owner review after each.
   - Batch 1: time of day for landscape and ocean.
   - Batch 2: each scene's main eggs (S1–S3, O1, L2, C1) plus secret words (X1).
   - Batch 3: the rest, scene by scene.
10. **Commit:** the scenes/sound work was committed and pushed before starting.
