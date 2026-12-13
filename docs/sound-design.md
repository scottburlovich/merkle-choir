# Sound design

merkle-choir turns the public Certificate Transparency (CT) logs into music. Every time a website gets a TLS certificate, the certificate is written to a public log. The server reads those logs, and the page in your browser plays what it hears with Tone.js (bundled in `web/vendor/`).

This page explains what the code does today. Where the first plan said something different, the change is noted. Every figure here comes from the code or from [measurements.md](measurements.md) and [easter-eggs.md](easter-eggs.md).

## In short

- Each certificate is heard as one tiny, soft tick: a **grain**. You hear the whole volume of the logs as a fine texture.
- A small sample of certificates also becomes a **note** in a tune. The note's pitch comes from the domain name.
- How busy the logs are, compared with their last 5 minutes, sets how busy the music is.
- A certificate that **looks suspicious** gets a dark string chord.
- There are four scenes (classic, space, ocean, landscape). Each has its own instruments and its own groove.

## What the server sends

The server reads the logs and sends one message every 500 ms (a "tick"). See `internal/stream/aggregator.go`.

Each certificate is counted once (duplicates are dropped). It then goes into at most one of three lists:

| List | What goes in | Most per tick | How they are chosen |
|---|---|---|---|
| `sus` | Certificates that look suspicious | 10 | Highest score first; ties go to the earliest. The rest are only counted. |
| `accents` | Wildcard or sensitive-TLD certificates that do not look suspicious | 2 | A random sample |
| `notes` | Everything else | 1 to 12 | See below |

A certificate older than the maximum event age (120 s by default) is counted but never placed in a list.

**Notes follow the real volume.** A tick sends one note for every 40 certificates it saw, at least 1 and at most 12. That is about 4 a tick at 300 certificates a second, and 12 at about 960 a second. Each certificate authority (CA) keeps a random sample of up to 12 of its own. The notes are then taken in turns, one from each CA per round, from a rotating start. So the mix of CAs in the music matches the mix in the logs. Each note also says how many of that CA's certificates were not sent (`more`).

Every message also carries the full count of certificates in the tick. That count drives the grains and the music's level.

**Changed from the plan.** The plan capped notes at a fixed 4 per tick, one per CA, "deliberately not proportional". The owner asked for the real volume to be heard, so notes are now proportional (approved 2026-12-13; see easter-eggs.md, "The music carries the real volume").

## The sample is a menu, not a queue

The plan asked this page to say so, and it still holds at the server. Hundreds of certificates arrive each second. The server picks a handful to be notes. The rest are never sent as names. They are not waiting anywhere to be played later.

The page then treats what it gets as a menu too. Notes go into a pool and wait for a place in the bar. A note that cannot find a place in time is dropped, not saved:

- A note, accent or suspicious item expires 3 s after it arrives (`FRESH_MS`).
- It also expires once its age at the server plus its time in the pool passes 120 s.
- The pool holds at most 24 items. If it overflows, the oldest go first. This is a safety cap only.
- An item that expires is never played and never drawn.

**Changed from the plan.** The plan expected most notes to be dropped: up to 8 a second offered, about 0.8 to 3.4 played. The code now tries to play every note it is sent. Once a note has waited 900 ms (`LATE_MS`), it plays on the very next step, even on a rest, beside any other late notes, more softly. This is because the logs publish in batches, and a batch should drain before the next one arrives. Measured live: 5.6 notes played a second, with the counter at 336 certificates a second (easter-eggs.md). At that rate the server's rule sends about 8 a second. The gap was not measured further.

## How a certificate becomes a note

1. **Grid.** The page steps through the bar on a grid: 16th notes in most scenes, triplet 8ths in the landscape's jig. One loop ticks 48 times a bar, so a scene can switch grid on the bar line.
2. **Rhythm.** Each scene has a composed melody rhythm (`melody` in `web/beat.js`) at three levels: sparse, normal and busy. The level is set by how many notes are waiting: 0 or 1 waiting plays sparse, 2 or 3 normal, 4 or more busy. On a hit, the next waiting note plays. With none waiting, the hit is silent. The last beat of every second bar always rests, so phrases breathe.
3. **Which note.** The pick among waiting notes is random, so the CA mix from the server is kept. An accent is preferred when one is waiting, but after an accent the next 3 played steps are notes, if any are waiting.
4. **Pitch.** The domain name is hashed (32-bit FNV-1a, `web/pitch.js`). On a strong beat the hash picks one of the current chord's notes. Between strong beats it picks a note of D major pentatonic. So a domain keeps its place in the harmony. In the last half-bar of a 4-bar phrase, strong beats land on the chord's root, so the phrase resolves.
5. **Octave.** Each CA has a home register: DigiCert and Sectigo at D3, Let's Encrypt and other CAs at D4, Google at D5. The line drifts up and back down over the 4-bar phrase and stays close to that voice's previous note. Every note stays between D3 and F#5 (`FLOOR` and `CEIL`, 28 semitones).
6. **Loudness.** Velocity swells over the 4-bar phrase, from 0.55 up to 0.9 at its middle. Leaned-on hits play at full weight, others at 0.82. A second note in the same step plays at 0.7. Each note then gets ±12% at random, so repeats do not sound stamped. Notes play on the grid.
7. **Second notes.** On a leaned-on hit, a second note may join to make a dyad. Its chance is the density (below) times 0.2.
8. **Picture.** The name is drawn at the moment its note sounds, scheduled with `Tone.Draw` (`drawAt` in `web/main.js`). Tone.Draw skips a drawing that is more than 0.25 s late. Each certificate is played and drawn at most once.

**Changed from the plan.** The plan picked pitch from the hash alone (`midiFor` in `pitch.js` still does this) and skipped a strong beat when the note did not fit. Owner feedback said the melody felt aimless, so notes now follow each scene's chord progression (measurements.md, "Melody").

### Why most certificates are only grains

At 300 a second, the server sends about 8 notes a second. A tune with hundreds of notes a second would be noise. So most certificates are heard only as grains, and the notes are a fair sample of who is issuing.

## How the real volume is heard

### Grains: one per certificate

For every certificate counted in a tick, the page adds one grain to a short stereo buffer (`fillGrains` in `web/audio.js`):

- a 4 ms tick of a sine wave between 2.5 and 7 kHz, fading fast;
- at a random level, pan and time.

The logs publish in batches. Measured: about half the ticks are empty, and up to 523 certificates arrived in one. So each tick's grains are spread over the next 2 s (`GRAIN_SPAN`), overlapping the next ticks'. The total stays exact and the sound does not stutter. There is one buffer and one sound source per tick, not one per grain. A tick is capped at 2,000 grains (4,000 a second) as a safety limit.

The grains go through a 1.8 kHz high-pass filter at −16 dB, on the rain layer. The mixer's rain control mutes them. The owner's listening check: "Sounds right" at −16 dB. Measured live: 234 grains a second while the counter read 336 certificates a second.

### The level: busy compared with itself

The live logs swing in a narrow band (measured 250 to 360 a second). A fixed scale heard that as constant. So the music measures the rate against its own recent past (`createRange` in `web/sched.js`):

- The rate is averaged over about 25 s, so it follows the feed's minutes, not its batches. (A 2.5 s average was measured swinging from 0 to 1 within a second.)
- The level is where that average sits between the 10th and 90th percentile of the last 5 minutes, from 0 to 1.
- The range is at least 20% of its middle, so a steady feed's small noise stays near 0.5.
- For the first 30 s there is no range yet, and the level holds at 0.5.

The level drives:

- **Groove.** Below 0.3 the rhythm section plays its sparse pattern, up to 0.65 normal, above that busy. It changes only at the start of a bar, so the groove stays locked.
- **Density.** `density` runs from 0.4 to 1.0 with the level. It sets the chance of a second note on a leaned-on hit. It would also gate every step for a scene with no composed melody, but all four scenes have one. (The plan had 0.15 to 0.6; the owner's listening checks moved it to 0.4 to 1.0.)
- **Texture.** Each scene's small sounds (raindrops, pulsar ticks, bubbles, crickets) come more often as the level rises.
- **The campfire.** In the landscape scene the fire follows the same level: 3 embers when quiet, about 11 at mid, 25 when busy, with flames from 80% to 120% of their height. This was approved by the owner (easter-eggs.md, "The campfire follows the certificate feed").

**Fills.** A drum fill plays in the last quarter of every eighth bar. It also plays at the end of a 4-bar phrase when this tick's rate is more than 1.3 times the smoothed rate.

## How "looks suspicious" sounds

The server scores names, and the reasons are shown on the page. The sound is the same gesture in every scene, so red is always recognisable. It is written to sit in the music rather than interrupt it:

- It starts on the next 8th note (triplet 8th in the jig). Several in one tick go an 8th apart, so each is heard.
- It takes the darker side of the chord now playing: its relative minor, or the chord itself if it is already minor (`darkOf`).
- **The full chord:** sampled cellos on a low root and the root, violins on the third and fifth above. It swells in (0.5 to 0.6 s attack) through a 24 dB per octave low-pass at 2.2 kHz and rings for 2.2 s.
- **At most one full chord every 4 s.** Any other fresh suspicious certificate gets a **sting**: one quieter low cello note.
- Every fresh one is heard and drawn in red in time with its sound. A stale one makes no sound and is not drawn. It only shows in the counters.

**Changed from the plan.** The plan played a detuned chord with a tritone, and a suspicious certificate during the cool-down was silent. Owner checks asked that every one be heard, that it blend in key, and that it be less harsh (measurements.md, "Owner listening check" and the later owner reviews).

## The layers

There are six layers, each with its own mixer channel (`LAYERS` in `web/audio.js`):

| Layer | What is on it |
|---|---|
| voices | The certificate notes |
| rain | Ambience: each scene's bed and texture, the grains, weather |
| accents | Wildcard and sensitive-TLD accents, and the easter eggs' sounds |
| sus | The suspicious chord and sting |
| drone | The string section holding the chords |
| beat | Drums, bass, chords and arpeggio |

**Accents** play a chord tone picked by the name's hash, on the scene's accent sound (below).

**The string section** is sampled cellos (root and fifth, low) and violins (third and fifth, above middle C). In classic it swells on every bar. In space it holds each chord until the chord changes. Ocean and landscape have no string section (`pad: 'none'` in their grooves).

**When the feed is lost,** every layer but the drone fades out over 3 s. The drone holds for 10 s, then fades out by 15 s. When the feed returns, the drone comes back first, then the rest. Grains stop while the feed is lost.

## The scenes

Every scene is in D major. The chords change each bar.

| Scene | Tempo | Feel | Chords |
|---|---|---|---|
| Classic | 84 BPM, light swing | A straight, laid-back beat | D, Bm, G, A |
| Space | 66 BPM | No drums: sub bass, string swells and an arpeggio | D, D, G, G, Bm, Bm, G, A |
| Ocean | 70 BPM, swung | Dub, one-drop: kick and rim on beat 3, offbeat skanks | Bm, Bm, Em, Em |
| Landscape | 126 BPM, 12/8 | A folk jig around a campfire | D, D, G, D, D, G, A, A |

Each scene's instruments ("kit") are built the first time it is chosen. On a switch they crossfade over 1.5 s, and the old kit is then removed.

| Scene | Let's Encrypt | Google | DigiCert, Sectigo | Other CAs | Accents | Rhythm section | Ambience |
|---|---|---|---|---|---|---|---|
| Classic | marimba | harp | violins | vibraphone | hand chimes | recorded kick with a synth thump, snare, hi-hats, upright bass | a soft noise bed, raindrops |
| Space | vibraphone | wine glass | cellos | glockenspiel | gong (wildcard), mark tree | no drums: a sub bass and a soft saw arpeggio | solar wind bed, pulsar ticks |
| Ocean | electric piano | kalimba | cellos | vibraphone | sonar ping (wildcard), wine glass | bass drum with thump, rim, hi-hat, clavinet skanks in a dub echo, upright bass | a recorded ocean drum, bubbles |
| Landscape | strumstick | harp | fiddle | flute | hand chimes | cajon with thump, shaker, tambourine when busy, strummed guitar, upright bass | wind bed, crickets at night |

The ocean's melody trails long echoes. The space voices sit in a ping-pong echo. The ocean also changes with its sea: tropical (strummed lead, marimba, shaker, short echoes), temperate (the instruments in the table) and polar (bells lead, glockenspiel, cellos forward, darker, longer echoes and a longer room). The change takes 3.5 s.

The landscape's crickets go quiet by day, and in rain or snow.

### Weather

The landscape and ocean scenes have weather, on the rain layer:

- **Rain:** a hiss of filtered noise and scattered raindrops. Under the sea they are fewer and duller.
- **Wind:** a noise bed whose tone drifts slowly. In a storm, gusts rise over the rain. Under the sea it is a low, slow surge. Falling snow alone is a soft hush.
- **Thunder** follows each lightning flash, 3 s for each kilometre. A strike within 6 s (about 2 km) is a recorded crack, duller and quieter the further off. A further strike is a low rumble of noise that swells and rolls; up to 8 can sound at once.

Measured: rain alone about −41 dB at the output, wind −49 dB, and −37 dB with a 12 dB gust. A close strike at the first setting came out only 2 dB over a storm's peaks, so it was raised.

## The signal chain

Each layer runs:

instruments → the kit's crossfade gain → mixer channel (volume, mute, solo) → fixed trim → feed-loss fade → master

Each layer also sends some of its sound to a shared reverb, through a 250 Hz high-pass so bass and kick do not muddy the tail.

| Layer | Trim (dB) | Reverb send |
|---|---|---|
| voices | +7 | 0.35 |
| rain | 0 | 0.25 |
| accents | +3 | 0.6 |
| sus | 0 | 0.45 |
| drone | 0 | 0.5 |
| beat | −2 | 0.18 |

The trims were set by measurement: before them, the voices sat 7 to 12 dB under the beat in every scene. The reverb's decay is set per scene: landscape 2 s, classic 3.5 s, ocean 4.5 s (3 s longer on a polar sea), space 9 s.

The master runs:

master volume (−14 dB, faded in over 2 s) → mastering EQ (−2 dB below 200 Hz, +3 dB above 3.5 kHz) → a gentle compressor (−24 dB threshold, 2:1) → limiter at −3 dB → speakers

The mastering EQ is there because measured mixes were bass-heavy and short of presence and air. The limiter is a safety only. The audio buffer uses Tone's `playback` setting: the default buffer crackled under a heavy kit, and latency does not matter for ambient music.

The four certificate voices in each scene were set to equal measured loudness, within 1.4 dB of one another (measurements.md, "The voices are still unbalanced"). Re-measure after changing a voice's sample or effects.

The mixer on the page has a slider, mute and solo for each layer. A slider at −40 dB or lower is off.

## Samples

Most instruments are recordings, listed in `tools/samples/manifest.json` and fetched by `tools/samples/fetch.py`. They are trimmed, normalised and stored as MP3 in `web/samples/`. Pitched samples are normalised to the same loudness over their first second; drum hits are peak-normalised. Credits are in [NOTICE](../NOTICE):

- [Versilian Community Sample Library (VCSL)](https://github.com/sgossner/VCSL), CC0.
- [VSCO 2: Community Edition](https://github.com/sgossner/VSCO-2-CE), CC0.
- Bear growls recorded by the U.S. Fish & Wildlife Service, CC0 (an easter egg).
- Sleigh bells and "Ho ho ho" by Joseph Sardin, BigSoundBank, CC0 (an easter egg).
- Close thunder strikes cut from a recording by RoyaltyFreeUseSoundEffects. These are **not** CC0. They are used under the channel's stated terms, which NOTICE quotes.

Some sounds are synthesised on purpose: the space kick, sub bass, arpeggio and pulsar ticks, the ocean's sonar and bubbles, the grains, rain, wind, the far thunder, and a few easter-egg sounds.

## Limits

- **Checked in Chrome only,** in a Chromium browser pane. Safari was not checked (measurements.md says so in several places).
- **Levels are set by measurement,** not by ear alone. The meters and the loudness probe are in measurements.md. Its loudness weighting is an approximation, not a certified LUFS meter.
- **Some checks are still open** in measurements.md: whether crackle in the space scene is gone by ear, and whether the mix sounds natural to a listener.
- **The volume changes** (grains, the level, proportional notes) were checked live, not on the demo build.
- **The level is relative.** A quiet hour sounds quiet only against the last 5 minutes. It does not tell you the absolute rate; the counter on the page does.
