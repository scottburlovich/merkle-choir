// Audio engine: a shared core (master, reverb, one mixer channel per layer, activity fades, the
// suspicious sounds, the string section) plus one kit per scene, each its own genre: cert voices, ambience,
// accents, and a rhythm section (drums, bass, a chord part) playing that scene's groove from beat.js. Kits are
// built the first time they are chosen and crossfade on a switch. Everything is built after the first
// user gesture. Tone is the UMD global from vendor/Tone.js, passed in so this module never touches window.
import { CHORDS, GROOVES, createBeat, harmonyAt, stepsOf } from './beat.js';
import { SAMPLES } from './samples/index.js';

export const LAYERS = ['voices', 'rain', 'accents', 'sus', 'drone', 'beat'];
const MASTER_DB = -14;
const KIT_FADE = 1.5;
// Cert voice volumes in the kits below are gain-staged, not guessed: each voice played the same 12-note
// phrase in its register at velocity 0.7, K-weighted energy measured through its full chain, and set
// to the same level (see docs/measurements.md). Re-measure after changing a voice's sample or effects.
// Reverb decay per scene (s): a dry campfire, a medium room, a deep sea, open space.
const ROOM = { landscape: 2, classic: 3.5, ocean: 4.5, space: 9 };
// One grain per issuance: every certificate the logs carried in a tick is heard as a tiny, soft tick of
// high sine, so the music carries the real volume, not only the sampled names. The logs publish in
// batches (measured: half the ticks empty, up to 523 in one), so each tick's grains spread over the next
// GRAIN_SPAN seconds, overlapping the next ticks': the total stays exact and the stream doesn't stutter.
// GRAIN_MAX is a safety cap per tick (4,000/s).
export const GRAIN_SPAN = 2;
export const GRAIN_MAX = 2000;
const GRAIN_MS = 4;

// Adds count grains to a stereo buffer (l, r) at random times, pitches (2.5-7 kHz), levels and pans.
export function fillGrains(l, r, sr, count, random = Math.random) {
  const len = Math.round((sr * GRAIN_MS) / 1000);
  if (l.length <= len) return;
  for (let g = 0; g < count; g++) {
    const at = Math.floor(random() * (l.length - len));
    const w = (2 * Math.PI * (2500 + random() * 4500)) / sr;
    const amp = 0.05 + random() * 0.15;
    const pan = (random() * Math.PI) / 2;
    const gl = amp * Math.cos(pan);
    const gr = amp * Math.sin(pan);
    for (let i = 0; i < len; i++) {
      const v = Math.sin(w * i) * Math.exp((-5 * i) / len);
      l[at + i] += v * gl;
      r[at + i] += v * gr;
    }
  }
}
const SEA_FADE = 3.5; // seconds for the ocean's music to take on a new sea, as long as the picture's fade
// String section level per scene (dB): forward in space, a bed in classic and ocean, light at the campfire.
const PAD_DB = { space: -6, classic: -10, ocean: -10, landscape: -14 };

export function createEngine(Tone) {
  const transport = Tone.getTransport();
  const limiter = new Tone.Limiter(-3).toDestination();
  // Gentle glue so the layers sit together; the limiter is only a safety.
  const glue = new Tone.Compressor({ threshold: -24, ratio: 2, attack: 0.03, release: 0.25, knee: 10 }).connect(limiter);
  // Mastering EQ: measured mixes were bass-heavy and ~10 dB short of presence and air.
  const eq = new Tone.EQ3({ low: -2, mid: 0, high: 3, lowFrequency: 200, highFrequency: 3500 }).connect(glue);
  const master = new Tone.Volume(-Infinity).connect(eq);
  const meter = new Tone.Meter({ smoothing: 0 }); // pre-limiter level, for checking headroom
  eq.connect(meter);
  const fft = new Tone.FFT({ size: 4096, normalRange: false }); // for checking the mix's balance
  eq.connect(fft);
  const reverb = new Tone.Reverb({ decay: 7, preDelay: 0.03, wet: 1 }).connect(master);
  const reverbIn = new Tone.Filter(250, 'highpass').connect(reverb); // no bass or kick in the tail: it muddies

  // Each layer: kit instruments -> Channel (volume/mute/solo, for the mixer) -> activity gain
  // (fades when the CT feed is unavailable) -> dry to master + send to reverb.
  const sends = { voices: 0.35, rain: 0.25, accents: 0.6, sus: 0.45, drone: 0.5, beat: 0.18 };
  // Fixed balance under the mixer (dB): the cert melody leads, the beat supports it. Measured before:
  // voices sat 7-12 dB under the beat in every scene.
  const TRIM = { voices: 7, rain: 0, accents: 3, sus: 0, drone: 0, beat: -2 };
  const channels = {};
  const activity = {};
  for (const name of LAYERS) {
    const act = new Tone.Gain(1).connect(master);
    act.connect(new Tone.Gain(sends[name]).connect(reverbIn));
    channels[name] = new Tone.Channel({ volume: 0 }).connect(new Tone.Volume(TRIM[name]).connect(act));
    activity[name] = act.gain;
  }
  let active = true;


  // --- suspicious: one gesture in every scene, so red is always recognisable, written to sit in the
  // music rather than interrupt it: it enters on the next 8th note, takes the darker side of whatever
  // chord is playing (its relative minor, or the chord itself if already minor), and swells in through
  // a dark filter. The full swell at most every 4 s; between swells, a soft dark fifth.
  const susFilter = new Tone.Filter({ frequency: 2200, type: 'lowpass', rolloff: -24 }).connect(channels.sus);
  const susLow = sampled(Tone, 'cellos', susFilter, { volume: 1, attack: 0.5, release: 2, pan: -0.15 });
  const susHigh = sampled(Tone, 'violins', susFilter, { volume: -3, attack: 0.6, release: 2, pan: 0.15 });

  // --- the grains (fillGrains), on the rain layer: the texture of the feed, muted with it in the mixer.
  const grainOut = new Tone.Filter({ frequency: 1800, type: 'highpass' }).connect(new Tone.Volume(-16).connect(channels.rain));

  // --- strings: a real section under every scene, holding each bar's chord (cellos low, violins on
  // top), so the harmony is played rather than droned. Level set per scene.
  const padLevel = new Tone.Volume(-10).connect(channels.drone);
  const padFilter = new Tone.Filter(2500, 'lowpass').connect(padLevel);
  const padLow = sampled(Tone, 'cellos', padFilter, { volume: 2, attack: 0.9, release: 1.8, pan: -0.25 });
  const padHigh = sampled(Tone, 'violins', padFilter, { volume: 2, attack: 1.2, release: 1.8, pan: 0.25 });
  // --- easter eggs (G7): short, quiet, in the key of the chord playing; on the accents layer so the
  // mixer mutes them with the accents.
  const eggChimes = sampled(Tone, 'handchimes', new Tone.Filter(5000, 'lowpass').connect(channels.accents), { volume: -22, release: 2 });
  const eggVibes = sampled(Tone, 'vibes', new Tone.PingPongDelay({ delayTime: '8n', feedback: 0.35, wet: 0.4 }).connect(channels.accents), { volume: -20, release: 1.5 });
  // A ship's horn: a brassy FM saw with a quick swell, rich enough in overtones to carry on small speakers.
  const horn = new Tone.PolySynth({ voice: Tone.FMSynth, maxPolyphony: 4, options: { harmonicity: 1, modulationIndex: 2.5, oscillator: { type: 'sawtooth' }, modulation: { type: 'sine' }, envelope: { attack: 0.12, decay: 0.2, sustain: 0.9, release: 0.6 }, modulationEnvelope: { attack: 0.2, sustain: 1, release: 0.6 } } })
    .chain(new Tone.Filter(1600, 'lowpass'), new Tone.Reverb({ decay: 3, wet: 0.3 }), channels.accents);
  horn.volume.value = 0;
  const eggCello = sampled(Tone, 'cellos', new Tone.Filter(700, 'lowpass').connect(channels.accents), { volume: -12, attack: 1.2, release: 3 });
  // A polar bear's roar: a recorded bear growl (two takes, alternating).
  const roar = hit(Tone, 'bear', channels.accents, { volume: -5 });
  // Santa: recorded sleigh bells (19 s of steady shaking, played straight through), panned across
  // with the sleigh and faded in and out with it, and his "Ho ho ho".
  const sleighPan = new Tone.Panner(0).connect(channels.accents);
  const sleighGain = new Tone.Gain(0).connect(sleighPan);
  const sleighBells = new Tone.Player(BASE + SAMPLES.sleighbells.hits[0]).connect(sleighGain);
  sleighBells.volume.value = -4;
  const ringBells = (t0, seconds) => {
    if (!sleighBells.loaded) return;
    sleighGain.gain.cancelScheduledValues(t0);
    sleighGain.gain.setValueAtTime(0, t0);
    sleighGain.gain.linearRampToValueAtTime(1, t0 + 0.8);
    sleighGain.gain.setValueAtTime(1, t0 + seconds - 2);
    sleighGain.gain.linearRampToValueAtTime(0, t0 + seconds);
    sleighBells.start(t0).stop(t0 + seconds + 0.1);
  };
  const hoHoHo = hit(Tone, 'hohoho', channels.accents, { volume: -6 });
  // A pure sine beep, for the satellite's ping and the pulsar's Morse.
  const eggBeep = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.004, decay: 0.05, sustain: 0.8, release: 0.03 } }).connect(channels.accents);
  eggBeep.volume.value = -30;
  // The probe's playback: a note heard as if from far away (narrow band, long echo).
  const eggRadio = sampled(Tone, 'vibes', new Tone.Filter(1400, 'bandpass').chain(new Tone.FeedbackDelay({ delayTime: '4n', feedback: 0.55, wet: 0.6 }), channels.accents), { volume: -16, release: 1.5 });

  // --- weather (landscape and ocean), on the ambience ("rain") layer: a rain hiss (muffled under the
  // sea), a wind bed that follows the wind, and distant thunder after each lightning flash. Quiet.
  const rainFilter = new Tone.Filter(3200, 'bandpass');
  rainFilter.Q.value = 0.4;
  const rainLevel = new Tone.Volume(-80).connect(channels.rain);
  const rainNoise = new Tone.Noise('pink').chain(rainFilter, new Tone.Filter(7000, 'lowpass'), rainLevel);
  const windLevel = new Tone.Volume(-80).connect(channels.rain);
  const windFilter = new Tone.Filter(500, 'bandpass');
  const windLfo = new Tone.LFO(0.07, 250, 900).connect(windFilter.frequency);
  const windNoise = new Tone.Noise('pink').chain(windFilter, windLevel);
  // Thunder voices, one per strike, made on demand (a voice cannot be started earlier than its last start,
  // so overlapping strikes each need their own), for strikes too far off to be heard as a crack:
  //  - the boom and roll: low noise (darker the further off) that swells and surges for several seconds.
  // Pink noise, not brown: brown keeps nearly all its energy under 100 Hz, which small speakers cannot play.
  const thunderVoices = [];
  // A strike close by (within about 2 km) is a recorded crack and roll (8 takes, samples/thundercrack),
  // duller and quieter the further off: high frequencies die out over distance.
  const strikeTone = new Tone.Filter({ frequency: 16000, type: 'lowpass' });
  // The takes are matched in loudness (-20 dB over their first second). Measured: at -4 dB a strike came
  // out only 2 dB over a storm's peaks.
  const strikeLevel = new Tone.Volume(23).connect(channels.rain);
  const strikes = new Tone.Sampler({ urls: Object.fromEntries(SAMPLES.thundercrack.hits.map((f, i) => [60 + i, f])), baseUrl: BASE, release: 0.5 }).chain(strikeTone, strikeLevel);
  let lastStrike = -1;
  const thunderVoice = () => {
    const env = new Tone.AmplitudeEnvelope({ attack: 0.1, decay: 6, sustain: 0, release: 1.5 });
    const level = new Tone.Volume(-Infinity).connect(channels.rain);
    const tone = new Tone.Filter({ frequency: 500, type: 'lowpass', rolloff: -24 });
    const body = new Tone.Filter({ frequency: 110, type: 'peaking', Q: 0.8, gain: 8 }); // the boom's weight
    const noise = new Tone.Noise('pink').chain(tone, body, env, level);
    const v = { env, level, tone, noise, until: 0 };
    thunderVoices.push(v);
    return v;
  };
  let wet = 0; // rain or snow 0..1: the crickets go quiet
  let windBase = -80; // the wind's level without gusts (dB), its gusts' extra, and the gust now
  let windGust = 0;
  let gustNow = 0;
  // Raindrops: single ticks of noise scattered across the stereo field over the rain's hiss, bright
  // on land, dull under the sea (heard through the surface).
  const dropPan = new Tone.Panner(0).connect(channels.rain);
  const dropFilter = new Tone.Filter(2600, 'highpass').connect(dropPan);
  const drops = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.025, sustain: 0, release: 0.01 } }).connect(dropFilter);
  drops.volume.value = -80;
  let dropRate = 0; // drops per tick (40 ticks a second)
  let lastDrop = 0; // the drop voice is monophonic: each start must come after the one before

  let chord = CHORDS.D; // the chord the rhythm section is on, kept by beat()

  // --- kits ---
  const kits = {};
  let kitName = 'classic';
  let seaName = 'temperate'; // the ocean's sea, which colours its kit
  const room = (name) => ROOM[name] + (name === 'ocean' && seaName === 'polar' ? 3 : 0);
  let kit = null;
  let started = false;
  let textureProb = 0;
  let daylight = 0; // 0 night .. 1 day, from the page's time of day
  let intensity = 0;
  let burst = 1;
  const groove = createBeat();

  function useKit(name) {
    const next = kits[name] || (kits[name] = buildKit(Tone, name, channels));
    if (next === kit) return;
    const t = Tone.now();
    if (kit) {
      const old = kit;
      for (const g of Object.values(old.out)) g.gain.rampTo(0, KIT_FADE, t);
      // Retired kits are disposed, not kept: idle filters, LFOs and delays still cost audio-thread time.
      setTimeout(() => {
        if (old === kit) return;
        old.dispose();
        for (const [n, k] of Object.entries(kits)) if (k === old) delete kits[n];
      }, (KIT_FADE + 0.5) * 1000);
    }
    kit = next;
    kit.setSea?.(seaName, 0);
    kit.start();
    for (const g of Object.values(kit.out)) g.gain.rampTo(1, KIT_FADE, t);
    const g = GROOVES[name];
    reverb.decay = room(name); // regenerates the impulse in the background
    padLevel.volume.rampTo(PAD_DB[name], 2);
    transport.bpm.rampTo(g.bpm, 2);
    transport.swingSubdivision = g.swingSub;
    transport.swing = g.swing;
  }

  transport.bpm.value = 84;
  transport.scheduleRepeat((time) => {
    if (kit && active) kit.texture(time, textureProb, Math.max(daylight, Math.min(1, wet * 2)));
    if (Math.random() < dropRate) {
      dropPan.pan.setValueAtTime(Math.random() * 1.6 - 0.8, time);
      // Scattered within the tick, but never before the last drop: swing and tempo ramps can bring a tick's
      // time close to the last one, and an earlier start throws inside the transport, which would take the
      // rest of that tick's events (the names' notes) down with it.
      lastDrop = Math.max(time + Math.random() / 40, lastDrop + 0.003);
      drops.triggerAttackRelease(0.02, lastDrop, 0.3 + Math.random() * 0.7);
    }
  }, 1 / 40);

  return {
    channels,
    transport,
    peak: () => meter.getValue(),
    spectrum: () => fft.getValue(),

    // Must be called from a user gesture. Safe to call more than once.
    async start() {
      if (started) return;
      started = true;
      await Tone.start();
      await reverb.ready;
      useKit(kitName);
      transport.start('+0.1');
      master.volume.rampTo(MASTER_DB, 2);
    },

    async pause() {
      master.volume.rampTo(-Infinity, 0.3);
      await new Promise((r) => setTimeout(r, 320));
      transport.pause();
      await Tone.getContext().rawContext.suspend();
    },

    async resume() {
      await Tone.getContext().rawContext.resume();
      transport.start();
      master.volume.rampTo(MASTER_DB, 0.5);
    },

    // The ocean's sea (tropical, temperate, polar): its kit changes colour over a few seconds.
    setSea(sea) {
      if (sea === seaName) return;
      seaName = sea;
      if (!started) return;
      kit?.setSea?.(sea, SEA_FADE);
      if (kitName === 'ocean') reverb.decay = room('ocean');
    },

    // The scene's kit; before start() it is only remembered.
    setKit(name) {
      kitName = GROOVES[name] ? name : 'classic';
      if (started) useKit(kitName);
    },

    // Certificate-driven activity lost: every layer but the drone fades over 3 s; the drone holds
    // 10 s, then fades out by 15 s. Regained: the drone fades in first, then the layers.
    setActive(on) {
      if (on === active) return;
      active = on;
      const t = Tone.now();
      for (const name of LAYERS) {
        const g = activity[name];
        g.cancelAndHoldAtTime(t);
        const held = g.getValueAtTime(t);
        if (name === 'drone') {
          if (on) g.linearRampToValueAtTime(1, t + 3);
          else g.setValueAtTime(held, t + 10).linearRampToValueAtTime(0, t + 15);
        } else if (on) {
          g.setValueAtTime(held, t + 1.5).linearRampToValueAtTime(1, t + 4.5);
        } else {
          g.linearRampToValueAtTime(0, t + 3);
        }
      }
      if (!on) textureProb = 0;
    },

    // Time of day for the ambience (crickets at night only).
    setDaylight(d) {
      daylight = d;
    },

    // Weather state (weather.js fields, 0..1): rain hiss and wind bed follow it; noise sources run only
    // while audible.
    setWeather(wx) {
      wet = Math.max(wx.rain, wx.snow);
      const under = kitName === 'ocean';
      rainFilter.frequency.rampTo(under ? 700 : 3200, 1);
      const rainDb = wx.rain > 0.02 ? -22 + 18 * wx.rain - (under ? 2 : 0) : -80; // ~10 dB under the music
      // Drops: under the sea fewer and duller; their level follows the rain's.
      dropRate = wx.rain > 0.02 ? Math.min(0.9, wx.rain * (under ? 0.5 : 0.9)) : 0;
      dropFilter.type = under ? 'bandpass' : 'highpass';
      dropFilter.frequency.rampTo(under ? 900 : 2600, 1);
      drops.volume.rampTo(dropRate ? -18 + 10 * wx.rain - (under ? 4 : 0) : -80, 1);
      // Wind: on land it gusts through the air; under the sea it is the waves it raises, a low slow
      // surge washing overhead; falling snow on its own is a soft hush.
      windLfo.frequency.rampTo(under ? 0.12 : 0.07, 1);
      windLfo.min = under ? 90 : 250;
      windLfo.max = under ? 380 : 900;
      // In a storm the base wind sits just under the rain's hiss and each gust (setGust) roars up over it
      // (measured: rain alone about -41 dB at the output, wind -49 base, -37 with a 12 dB gust).
      const blow = wx.wind > 0.2 ? -34 + 16 * wx.wind + 16 * wx.storm + (under ? 4 : 0) : -80;
      const hush = wx.snow > 0.05 ? -40 + 10 * wx.snow : -80;
      windBase = Math.max(blow, hush);
      windGust = blow > -80 ? 15 * wx.storm : 0;
      rainLevel.volume.rampTo(rainDb, 1);
      windLevel.volume.rampTo(windBase > -80 ? windBase + windGust * gustNow : -80, 0.3);
      for (const [src, db] of [[rainNoise, rainDb], [windNoise, windBase]]) {
        if (db > -80 && src.state !== 'started') src.start();
        else if (db <= -80 && src.state === 'started') src.stop('+1.2');
      }
      if (windBase > -80 && windLfo.state !== 'started') windLfo.start();
    },

    // A storm gust 0..1 (weather.js gustAt), sent many times a second: the gusts are too brief for setWeather.
    setGust(g) {
      gustNow = g;
      if (windBase > -80 && windGust) windLevel.volume.rampTo(windBase + windGust * g, 0.06);
    },

    // Thunder `delay` seconds from now (3 s a kilometre: the strike's distance); strength 0..1.
    thunder(delay, strength = 1) {
      const t = Tone.now() + delay;
      if (delay < 6 && strikes.loaded) {
        const n = SAMPLES.thundercrack.hits.length;
        let i = Math.floor(Math.random() * n);
        if (i === lastStrike) i = (i + 1) % n; // never the same take twice running
        lastStrike = i;
        const far = delay / 6;
        strikeTone.frequency.setValueAtTime(16000 * 0.15 ** far, t); // 16 kHz alongside, about 2.4 kHz at 2 km
        strikes.triggerAttack(hz(60 + i), t, 10 ** ((-6 * far - 4 * (1 - strength)) / 20));
        return;
      }
      const v = thunderVoices.find((x) => x.until <= t) ?? (thunderVoices.length < 8 ? thunderVoice() : null);
      if (!v) return; // eight rumbles already rolling: this one is lost in them
      const far = Math.min(1, delay / 15);
      const len = 6 + 4 * far; // distant thunder rolls longer
      v.until = t + len + 2;
      const r = Math.random;
      // The boom: nearer, a fast, heavy swell; far off, a slow, dark roll.
      v.tone.frequency.setValueAtTime(900 - 600 * far, t);
      v.env.attack = 0.08 + 1.2 * far;
      v.env.decay = len;
      const top = 20 - 16 * far + 6 * (strength - 1);
      v.level.volume.cancelScheduledValues(t);
      v.level.volume.setValueAtTime(top, t);
      // The roll: the level surges and sags as echoes come back off the hills and the cloud.
      for (let k = 1, at = t; at < t + len; k++) {
        at += 0.35 + r() * 0.9;
        v.level.volume.linearRampToValueAtTime(top - (k === 1 ? 0 : r() * 9), at);
      }
      v.noise.start(t).stop(t + len + 1.6);
      v.env.triggerAttackRelease(len * 0.5, t);
    },

    // level 0..1: the rate's place in its recent range -> texture density.
    setRainRate(level) {
      textureProb = active ? 0.9 * level : 0;
    },

    // intensity 0..1: the rate's place in its recent range; burst = this tick's rate over the smoothed rate.
    setActivity(i, b) {
      intensity = i;
      burst = b;
    },

    // One 16th-note step of the rhythm section.
    beat(step, time) {
      if (!kit) return;
      const g = GROOVES[kitName];
      chord = harmonyAt(g, step).chord;
      const bars = padBars(g, step);
      if (bars) {
        // Even with the feed lost: the drone layer's own fade handles that.
        const { low, high } = padVoicing(chord);
        const dur = bars * Tone.Time('1m').toSeconds();
        padLow.triggerAttackRelease(low.map(hz), dur, time, 0.6);
        padHigh.triggerAttackRelease(high.map(hz), dur, time + 0.03, 0.45);
      }
      if (!active) return;
      for (const h of groove.step(GROOVES[kitName], step, intensity, burst)) kit.parts[h.part]?.(time, h.vel, h.notes);
    },

    playNote(ca, midi, velocity, time) {
      if (kit) kit.note(ca, Tone.Frequency(midi, 'midi').toNote(), velocity, time);
    },

    // midi: a chord tone from the scheduler (the lab page sends none).
    playAccent(kind, time, midi = 62) {
      if (kit) kit.accent(kind, time, midi);
    },

    // An easter egg's signature. kind: ufo | beam | star | whale | merkle.
    playEgg(kind, detail = {}, time = Tone.now() + 0.05) {
      const [root, third, fifth] = chord;
      const up = (m, n) => hz(m + 12 * n);
      if (kind === 'ufo') {
        const motif = [fifth, root + 12, third];
        const once = (t0) => motif.forEach((m, i) => eggVibes.triggerAttackRelease(up(m, 1), '8n', t0 + i * 0.2, 0.35));
        once(time);
        if (detail.pair) once(time + 0.9);
      } else if (kind === 'beam') {
        eggChimes.triggerAttackRelease(up(root, 2), '2n', time, 0.3);
        eggChimes.triggerAttackRelease(up(fifth, 2), '2n', time + 0.25, 0.25);
      } else if (kind === 'star') {
        const fall = (t0) => [fifth, third, root].forEach((m, i) => eggChimes.triggerAttackRelease(up(m, 2), '8n', t0 + i * 0.09, 0.25));
        fall(time);
        if (detail.double) fall(time + 0.35);
      } else if (kind === 'whale') {
        const low = 36 + ((root - 36) % 12); // the chord's root in octave 2
        eggCello.triggerAttackRelease(hz(low), 3.5, time, 0.5);
        eggCello.triggerAttackRelease(hz(low + 7), 3, time + 2.6, 0.4);
      } else if (kind === 'astronaut') {
        // A slow two-note float, high and soft.
        eggChimes.triggerAttackRelease(up(third, 2), '1n', time, 0.18);
        eggChimes.triggerAttackRelease(up(fifth, 2), '1n', time + 1.6, 0.15);
      } else if (kind === 'santa') {
        if (detail.part === 'bells') {
          const side = 0.7 * (detail.dir ?? 1);
          sleighPan.pan.setValueAtTime(-side, time);
          sleighPan.pan.linearRampToValueAtTime(side, time + (detail.dur ?? 18));
          ringBells(time, detail.dur ?? 18);
        } else hoHoHo(time, 1);
      } else if (kind === 'satellite') {
        // Two pings, like an old orbital beacon, on the chord's fifth.
        for (let i = 0; i < 2; i++) eggBeep.triggerAttackRelease(up(fifth, 2), 0.09, time + i * 0.5, 0.5);
      } else if (kind === 'station') {
        eggVibes.triggerAttackRelease([up(root, 1), up(fifth, 1), up(third, 2)], '2n', time, 0.25);
      } else if (kind === 'probe') {
        // The melody's next note, played back from the golden record: the chord's third, far away.
        eggRadio.triggerAttackRelease(up(third, 1), '4n', time, 0.5);
      } else if (kind === 'flare') {
        const low = 48 + ((root - 48) % 12);
        eggCello.triggerAttackRelease([hz(low), hz(low + 7)], 4, time, 0.35);
      } else if (kind === 'padlock') {
        // A chime as each line of the constellation joins, climbing; the last one closes the lock.
        const tones = [root, third, fifth, root + 12];
        const last = detail.n === detail.of - 1;
        eggChimes.triggerAttackRelease(up(last ? root + 12 : tones[detail.n % 4], 1), '4n', time, last ? 0.3 : 0.14);
      } else if (kind === 'blackhole') {
        const low = 36 + ((root - 36) % 12);
        eggCello.triggerAttackRelease(hz(low), 6, time, 0.45);
      } else if (kind === 'morse') {
        // CT in Morse, starting 0.6 s in, on a high chord tone (the pulsar's ticks).
        let t = time + 0.6;
        for (const [on, d] of detail.steps) {
          if (on) eggBeep.triggerAttackRelease(up(root, 3), d, t, 0.45);
          t += d;
        }
      } else if (kind === 'bottle') {
        // A glassy clink, twice, as it bobs.
        eggChimes.triggerAttackRelease(up(fifth, 2), '8n', time, 0.16);
        eggChimes.triggerAttackRelease(up(root + 12, 2), '8n', time + 0.18, 0.12);
      } else if (kind === 'jelly') {
        eggVibes.triggerAttackRelease(up(third, 1), '1n', time, 0.2);
      } else if (kind === 'fish') {
        // A quick shimmer down the chord as the school flashes by.
        [root + 12, fifth, third, root].forEach((m, i) => eggChimes.triggerAttackRelease(up(m, 2), '16n', time + i * 0.06, 0.1));
      } else if (kind === 'angler') {
        // A low, faraway note, as if from the dark.
        eggRadio.triggerAttackRelease(up(root, 0), '2n', time, 0.4);
      } else if (kind === 'chest') {
        if (detail.part === 'creak') eggCello.triggerAttackRelease(hz(36 + ((root - 36) % 12)), 1.2, time, 0.3);
        else {
          eggChimes.triggerAttackRelease(up(root, 2), '2n', time, 0.25);
          eggChimes.triggerAttackRelease(up(third, 2), '2n', time + 0.15, 0.2);
        }
      } else if (kind === 'turtle') {
        eggVibes.triggerAttackRelease(up(root, 0), '1n', time, 0.25);
        eggVibes.triggerAttackRelease(up(fifth, 0), '1n', time + 1.2, 0.2);
      } else if (kind === 'periscope') {
        // A sonar ping, echoing.
        eggRadio.triggerAttackRelease(up(fifth, 2), 0.12, time, 0.5);
      } else if (kind === 'ship') {
        // A ship's horn: long and low for a cargo ship, shorter for a trawler; a yacht only a bell.
        const low = 36 + ((root - 36) % 12);
        // Clicked (detail.click): the ship answers. A cargo ship's deep two-tone blast; a trawler's
        // two medium blasts; a yacht's small, bright horn, two quick toots.
        if (detail.kind === 'cargo') horn.triggerAttackRelease([hz(low + 12), hz(low + 16)], detail.click ? 2.8 : 3.5, time, detail.click ? 0.9 : 0.5);
        else if (detail.kind === 'trawler') {
          horn.triggerAttackRelease([hz(low + 19), hz(low + 24)], 1.1, time, 0.7);
          if (detail.click) horn.triggerAttackRelease([hz(low + 19), hz(low + 24)], 1.1, time + 1.5, 0.7);
        } else if (detail.click) {
          horn.triggerAttackRelease([hz(low + 28), hz(low + 31)], 0.22, time, 0.6);
          horn.triggerAttackRelease([hz(low + 28), hz(low + 31)], 0.35, time + 0.35, 0.6);
        } else eggChimes.triggerAttackRelease(up(fifth, 2), '2n', time, 0.15);
      } else if (kind === 'bear' && detail.click) {
        roar(time, 1);
      } else if (kind === 'bear') {
        // Ice creaking: a low cello swell and two soft, high notes like the floe groaning.
        const low = 36 + ((root - 36) % 12);
        eggCello.triggerAttackRelease(hz(low + 12), 2.5, time, 0.2);
        eggChimes.triggerAttackRelease(up(fifth, 1), '4n', time + 1.4, 0.1);
      } else if (kind === 'lighthouse') {
        // A soft, distant foghorn: two low notes.
        const low = 36 + ((root - 36) % 12);
        eggCello.triggerAttackRelease(hz(low), 2.2, time, 0.3);
        eggCello.triggerAttackRelease(hz(low), 2.2, time + 3, 0.25);
      } else if (kind === 'merkle') {
        // One chime per level as the tree builds, climbing chord tones; the root rings an octave up.
        const tones = [root, third, fifth, root + 12];
        const m = detail.level === detail.top ? root + 12 : tones[detail.level % tones.length];
        eggChimes.triggerAttackRelease(up(m, 1), '2n', time, detail.level === detail.top ? 0.4 : 0.28);
      }
    },

    // One grain for each of this tick's issuances, over the next GRAIN_SPAN seconds from time: one buffer
    // and one source node per tick, not one per grain.
    grains(count, time) {
      if (!active || !(count > 0)) return;
      const raw = Tone.getContext().rawContext;
      const buf = raw.createBuffer(2, Math.round(raw.sampleRate * GRAIN_SPAN), raw.sampleRate);
      fillGrains(buf.getChannelData(0), buf.getChannelData(1), raw.sampleRate, Math.min(count, GRAIN_MAX));
      const src = new Tone.ToneBufferSource(buf).connect(grainOut);
      src.onended = () => src.dispose();
      src.start(time);
    },

    // When the n-th suspicious sound of this tick should start: on the scene's 8th grid (triplet 8ths in
    // the jig), one 8th apart.
    susTime(n) {
      const grid = stepsOf(GROOVES[kitName]) === 12 ? '8t' : '8n';
      const t = transport.state === 'started' ? transport.nextSubdivision(grid) : Tone.now();
      return Math.max(Tone.now(), t) + n * Tone.Time(grid).toSeconds();
    },

    playSour(time) {
      const [low, root, third, fifth] = darkOf(chord);
      susLow.triggerAttackRelease([hz(low), hz(root)], 2.2, time, 0.8);
      susHigh.triggerAttackRelease([hz(third + 12), hz(fifth + 12)], 2.2, time + 0.04, 0.7);
    },

    playSting(time) {
      const [low] = darkOf(chord);
      susLow.triggerAttackRelease([hz(low)], 1.2, time, 0.5);
    },
  };
}

// ------------------------------------------------------------------ kits

const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// A string voicing for a chord: cellos on the root and fifth (root in D2..C#3), violins on the third
// and fifth in the octave above middle C.
// How many bars the string pad holds from this step: 0 when it does not start one. Per scene (groove.pad):
// 'bar' swells on every bar; 'chord' holds through each chord, swelling only when the chord changes;
// 'none' has no string section.
export function padBars(g, step) {
  const n = stepsOf(g);
  const mode = g.pad ?? 'bar';
  if (step % n !== 0 || mode === 'none') return 0;
  if (mode === 'bar') return 1;
  const bar = step / n;
  const at = (b) => g.prog[((b % g.prog.length) + g.prog.length) % g.prog.length];
  if (step > 0 && at(bar - 1) === at(bar)) return 0;
  let k = 1;
  while (k < g.prog.length && at(bar + k) === at(bar)) k++;
  return k;
}

export function padVoicing(c) {
  const up = (m, floor) => floor + ((((m - floor) % 12) + 12) % 12);
  const r = up(c[0], 38);
  return { low: [r, r + 7], high: [up(c[1], 62), up(c[2], 62)] };
}

// The darker side of a chord: its relative minor (D -> Bm), or itself if already minor. Voiced in the
// mids (root B3..A#4), where the mix has room, over one low root an octave down as an anchor; the
// kick and bass own the range below.
export function darkOf(c) {
  const r = (c[1] - c[0]) % 12 === 3 ? c[0] : c[0] - 3;
  const root = 59 + ((((r - 59) % 12) + 12) % 12);
  return [root - 12, root, root + 3, root + 7];
}
const BASE = 'samples/';
const into = (T, dest, pan) => (pan ? new T.Panner(pan).connect(dest) : dest);

// A recorded instrument (CC0 samples, see NOTICE). Notes before the samples load are skipped.
function sampled(T, name, dest, { volume = 0, attack = 0, release = 1, pan = 0 } = {}) {
  const s = new T.Sampler({ urls: SAMPLES[name].notes, baseUrl: BASE, attack, release }).connect(into(T, dest, pan));
  s.volume.value = volume;
  return {
    triggerAttackRelease(note, dur, time, vel) {
      if (s.loaded) s.triggerAttackRelease(note, dur, time, vel);
    },
  };
}

// A recorded one-shot (drum, gong...), alternating between its takes so repeats don't sound copied.
function hit(T, name, dest, { volume = 0, pan = 0, filter } = {}) {
  const files = SAMPLES[name].hits;
  const urls = Object.fromEntries(files.map((f, i) => [60 + i, f]));
  let out = into(T, dest, pan);
  if (filter) out = new T.Filter(filter[0], filter[1]).connect(out);
  const s = new T.Sampler({ urls, baseUrl: BASE, release: 0.05 }).connect(out);
  s.volume.value = volume;
  let rr = 0;
  return (t, v) => {
    if (s.loaded) s.triggerAttack(hz(60 + (rr++ % files.length)), t, v);
  };
}

// A short synthesized thump to put weight under a recorded kick.
function thump(T, dest, { note = 'D1', decay = 0.3, volume = -14 } = {}) {
  const k = new T.MembraneSynth({ pitchDecay: 0.03, octaves: 2.5, envelope: { attack: 0.002, decay, sustain: 0, release: 0.05 } }).chain(new T.Filter(180, 'lowpass'), dest);
  k.volume.value = volume;
  return (t, v) => k.triggerAttackRelease(note, '16n', t, v);
}

const both = (...fns) => (t, v) => fns.forEach((f) => f(t, v));

// A noise bed with a slowly moving filter (wind, solar wind, rain).
function bed(T, dest, { filter, lfo, volume }) {
  const n = new T.Noise('pink');
  const f = new T.Filter(lfo[1], filter);
  new T.LFO(lfo[0], lfo[1], lfo[2]).connect(f.frequency).start();
  n.chain(f, new T.Volume(volume), dest);
  return n;
}

function buildKit(Tone, name, channels) {
  // Record every node the kit constructs so all of it can be disposed when the scene changes.
  const made = [];
  const T = new Proxy(Tone, {
    get(t, key) {
      const v = t[key];
      if (typeof v !== 'function' || !/^[A-Z]/.test(String(key)) || !v.prototype?.dispose) return v;
      return new Proxy(v, {
        construct(C, args) {
          const o = new C(...args);
          made.push(o);
          return o;
        },
      });
    },
  });
  const out = {};
  for (const layer of ['voices', 'rain', 'accents']) out[layer] = new T.Gain(0).connect(channels[layer]);
  out.beat = new T.Gain(0).connect(channels.beat); // steady: ducking under red read as the beat fading out
  const k = KITS[name](T, out);
  const voice = (ca) => k.voices[ca] || k.voices[ca === 'digicert' || ca === 'sectigo' ? 'strings' : 'other'];
  return {
    out,
    parts: k.parts,
    texture: k.texture,
    accent: k.accent,
    setSea: k.setSea,
    note(ca, note, vel, time) {
      const [inst, dur, gain] = voice(ca);
      inst.triggerAttackRelease(note, dur, time, vel * gain);
    },
    start() {
      for (const s of k.sources ?? []) if (s.state !== 'started') s.start();
    },
    dispose() {
      for (const o of made) o.dispose();
    },
  };
}

// How each sea mixes the ocean kit: gains, the melody instruments' treble cutoff (Hz), and the echoes'
// feedback as a multiple of temperate's.
const OCEAN_SEAS = {
  tropical: { vibes: 0, marimba: 1, kalimba: 1.5, glock: 0, skank: 1.3, hat: 0, shaker: 1, epiano: 0, strum: 1, bells: 0, rim: 1, cellos: 0.4, cutoff: 20000, echo: 0.7 },
  temperate: { vibes: 1, marimba: 0, kalimba: 1, glock: 0, skank: 1, hat: 1, shaker: 0, epiano: 1, strum: 0, bells: 0, rim: 1, cellos: 1, cutoff: 20000, echo: 1 },
  polar: { vibes: 1, marimba: 0, kalimba: 0, glock: 1, skank: 0, hat: 0, shaker: 0, epiano: 0, strum: 0, bells: 1, rim: 0.35, cellos: 2.4, cutoff: 1400, echo: 1.4 },
};

const KITS = {
  // Classic: the Phase 3 palette made real (marimba, harp, violins, vibraphone; rain; hand chimes;
  // warm drone) over a laid-back beat with a plucked upright bass.
  classic(T, out) {
    const pan = new T.Panner(0).connect(out.rain);
    const drops = new T.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.025, sustain: 0, release: 0.01 } }).chain(new T.Filter(2600, 'highpass'), pan);
    drops.volume.value = -30;
    const chimes = sampled(T, 'handchimes', new T.Filter(4000, 'lowpass').connect(out.accents), { volume: -20, release: 2 });
    const upright = sampled(T, 'upright', out.beat, { volume: -2 });
    return {
      voices: {
        letsencrypt: [sampled(T, 'marimba', out.voices, { volume: -5, pan: -0.2 }), '8n', 1],
        google: [sampled(T, 'harp', out.voices, { volume: -7.5, pan: 0.25 }), '8n', 1],
        strings: [sampled(T, 'violins', new T.Filter(2500, 'lowpass').connect(out.voices), { volume: -2.5, attack: 0.03, release: 1.5 }), '4n', 0.8],
        other: [sampled(T, 'vibes', out.voices, { volume: -3.5, release: 0.8, pan: 0.1 }), '8n', 1],
      },
      // Hand chimes on a chord tone: lower for wildcards, an octave up for the rest.
      accent(kind, time, midi) {
        chimes.triggerAttackRelease(hz(kind === 'wildcard' ? midi : midi + 12), '2n', time, 0.55);
      },
      sources: [bed(T, out.rain, { filter: 'lowpass', lfo: [0.03, 800, 1000], volume: -40 })],
      texture(time, p) {
        if (Math.random() < p) {
          pan.pan.setValueAtTime(Math.random() * 1.6 - 0.8, time);
          drops.triggerAttackRelease(0.02, time, 0.4 + Math.random() * 0.6);
        }
      },
      parts: {
        kick: both(thump(T, out.beat, { volume: -5 }), hit(T, 'bassdrum', out.beat, { volume: -9, filter: [500, 'lowpass'] })),
        snare: hit(T, 'snare', out.beat, { volume: 1, filter: [6000, 'lowpass'] }),
        hat: hit(T, 'hat', out.beat, { volume: -15, pan: 0.3 }),
        open: hit(T, 'openhat', out.beat, { volume: -17, pan: 0.3 }),
        bass: (t, v, n) => upright.triggerAttackRelease(hz(n[0]), '4n', t, v),
      },
    };
  },

  // Space, cinematic ambient: vibraphone and wine glasses in a ping-pong echo, glockenspiel sparkles,
  // a slow violin section that swells on each chord, a clean sub bass, a deep kick and an echoing clap;
  // gong and wind chimes; solar wind and pulsar ticks.
  space(T, out) {
    const echo = new T.PingPongDelay({ delayTime: '8n.', feedback: 0.35, wet: 0.3 }).connect(out.voices);
    const gong = hit(T, 'gong', out.accents, { volume: -16 });
    const trees = hit(T, 'marktree', out.accents, { volume: -20 });

    const p = new T.Panner(0).connect(out.rain);
    const pulsar = new T.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.012, sustain: 0, release: 0.01 } }).connect(p);
    pulsar.volume.value = -36;

    const sub = new T.PolySynth({ voice: T.Synth, maxPolyphony: 4, options: { oscillator: { type: 'custom', partials: [1, 0.25] }, envelope: { attack: 0.02, decay: 0.5, sustain: 0.5, release: 0.6 } } }).connect(new T.Filter(400, 'lowpass').connect(out.beat));
    sub.volume.value = -14;
    const kick = new T.MembraneSynth({ pitchDecay: 0.05, octaves: 3, envelope: { attack: 0.002, decay: 0.55, sustain: 0, release: 0.1 } }).chain(new T.Filter(220, 'lowpass'), out.beat);
    kick.volume.value = -7;
    // A soft synthwave arpeggio, a filtered saw, in its own ping-pong echo.
    const arp = new T.Synth({ oscillator: { type: 'sawtooth' }, envelope: { attack: 0.005, decay: 0.25, sustain: 0.1, release: 0.3 } })
      .chain(new T.Filter(1100, 'lowpass'), new T.PingPongDelay({ delayTime: '4n.', feedback: 0.3, wet: 0.35 }), out.beat);
    arp.volume.value = -27;
    return {
      voices: {
        letsencrypt: [sampled(T, 'vibes', echo, { volume: -3.5, release: 2.5, pan: -0.15 }), '2n', 1],
        google: [sampled(T, 'glass', echo, { volume: -7, release: 2, pan: 0.2 }), '1n', 1],
        strings: [sampled(T, 'cellos', new T.Filter(1500, 'lowpass').connect(out.voices), { volume: -11, attack: 0.04, release: 2 }), '2n', 0.8],
        other: [sampled(T, 'glock', echo, { volume: -11.5, release: 2, pan: 0.3 }), '2n', 1],
      },
      accent(kind, time) {
        if (kind === 'wildcard') gong(time, 0.6);
        else trees(time, 0.5);
      },
      sources: [bed(T, out.rain, { filter: 'bandpass', lfo: [0.02, 300, 2500], volume: -42 })],
      texture(time, pr) {
        if (Math.random() < pr * 0.1) {
          p.pan.setValueAtTime(Math.random() * 1.6 - 0.8, time);
          pulsar.triggerAttackRelease(1500, 0.01, time, 0.6);
        }
      },
      parts: {
        kick: (t, v) => kick.triggerAttackRelease('F1', '8n', t, v),
        hat: hit(T, 'hat', out.beat, { volume: -19, pan: 0.3, filter: [5000, 'highpass'] }),
        arp: (t, v, n) => arp.triggerAttackRelease(hz(n[0]), '16n', t, v),
        bass: (t, v, n) => sub.triggerAttackRelease(hz(n[0]), '2n', t, v),
      },
    };
  },

  // Ocean, dub: FM electric piano with tremolo, kalimba drops, low cellos, vibraphone; clavinet
  // skanks on the offbeats drowning in echo; a deep round bass; a one-drop of boomy bass drum and
  // cross-stick through a dub delay; the sea itself (a recorded ocean drum) and bubbles.
  // The sea colours it (setSea), over the same groove, tempo, key and melody. Tropical: strummed lead,
  // marimba for the vibraphone, kalimba and clavinet forward, a shaker for the hi-hat, cellos back,
  // short echoes. Temperate: as it is. Polar: bells lead, glockenspiel for the kalimba, no clavinet or
  // hi-hat, a faint cross-stick, cellos forward, darker, long echoes and a longer room (set by the engine).
  ocean(T, out) {
    const tone = new T.Filter(20000, 'lowpass').connect(out.voices); // darkened for the polar sea
    const wet = new T.FeedbackDelay({ delayTime: '8n.', feedback: 0.45, wet: 0.4 }).connect(tone); // the melody trails long echoes
    const mix = {
      vibes: new T.Gain(1).connect(wet),
      marimba: new T.Gain(0).connect(wet),
      kalimba: new T.Gain(1).connect(wet),
      glock: new T.Gain(0).connect(out.voices), // past the darkening: the ice should ring
      skank: new T.Gain(1),
      hat: new T.Gain(1).connect(out.beat),
      // The lead: electric piano; a bright strummed one in the tropics; bells at the pole.
      epiano: new T.Gain(1), // into the tremolo, below
      strum: new T.Gain(0).connect(wet),
      bells: new T.Gain(0).connect(out.voices),
      shaker: new T.Gain(0).connect(out.beat), // the tropics' hi-hat
      rim: new T.Gain(1),
      cellos: new T.Gain(1).connect(tone), // forward at the pole, back in the tropics
    };
    const pair = (a, b) => ({
      triggerAttackRelease(n, d, t, v) {
        a.triggerAttackRelease(n, d, t, v);
        b.triggerAttackRelease(n, d, t, v);
      },
    });
    const trem = new T.Tremolo(4, 0.35).connect(wet).start();
    mix.epiano.connect(trem);
    const sonar = new T.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.005, decay: 2.5, sustain: 0, release: 2 } }).chain(new T.FeedbackDelay({ delayTime: '4n', feedback: 0.5, wet: 0.5 }), out.accents);
    sonar.volume.value = -20;
    const glass = sampled(T, 'glass', out.accents, { volume: -18 });

    const sea = new T.Player({ url: BASE + SAMPLES.oceandrum.hits[0], loop: true, fadeIn: 2, fadeOut: 2, autostart: true }).chain(new T.Filter(2500, 'lowpass'), out.rain);
    sea.volume.value = -22;
    const pan = new T.Panner(0).connect(out.rain);
    const bubble = new T.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.003, decay: 0.08, sustain: 0, release: 0.03 } }).connect(pan);
    bubble.volume.value = -34;

    const dub = new T.FeedbackDelay({ delayTime: '8n.', feedback: 0.5, wet: 0.45 }).connect(out.beat);
    mix.skank.connect(into(T, dub, 0.35));
    const skank = sampled(T, 'clavi', new T.Filter(500, 'highpass').connect(mix.skank), { volume: -12, release: 0.1 });
    const bass = sampled(T, 'upright', new T.Filter(380, 'lowpass').connect(out.beat), { volume: 2, release: 0.3 });
    const rimEcho = new T.FeedbackDelay({ delayTime: '8n.', feedback: 0.45, wet: 0.4 }).connect(out.beat);
    mix.rim.connect(rimEcho);
    return {
      voices: {
        letsencrypt: [
          pair(
            pair(sampled(T, 'epiano', mix.epiano, { volume: -0.5, pan: -0.2 }), sampled(T, 'strum', mix.strum, { volume: -4, release: 0.6, pan: -0.2 })),
            sampled(T, 'handchimes', mix.bells, { volume: -12, release: 3, pan: -0.2 }),
          ),
          '8n',
          1,
        ],
        google: [pair(sampled(T, 'kalimba', mix.kalimba, { volume: -5, pan: 0.3 }), sampled(T, 'glock', mix.glock, { volume: -16, release: 1.5, pan: 0.3 })), '8n', 1],
        strings: [sampled(T, 'cellos', new T.Filter(900, 'lowpass').connect(mix.cellos), { volume: -12, attack: 0.04, release: 2 }), '2n', 0.8],
        other: [pair(sampled(T, 'vibes', mix.vibes, { volume: -4, release: 0.8, pan: 0.1 }), sampled(T, 'marimba', mix.marimba, { volume: -3, pan: 0.1 })), '8n', 1],
      },
      setSea(sea, fade) {
        const p = OCEAN_SEAS[sea] ?? OCEAN_SEAS.temperate;
        for (const [k, g] of Object.entries(mix)) g.gain.rampTo(p[k], Math.max(0.01, fade));
        tone.frequency.rampTo(p.cutoff, Math.max(0.01, fade));
        dub.feedback.rampTo(0.5 * p.echo, Math.max(0.01, fade)); // the echoes trail longer at the pole
        rimEcho.feedback.rampTo(0.45 * p.echo, Math.max(0.01, fade));
      },
      accent(kind, time, midi) {
        if (kind === 'wildcard') sonar.triggerAttackRelease(hz(midi + 12), 0.1, time, 0.6);
        else glass.triggerAttackRelease(hz(midi + 12), '2n', time, 0.5);
      },
      texture(time, p) {
        if (Math.random() < p * 0.12) {
          pan.pan.setValueAtTime(Math.random() * 1.6 - 0.8, time);
          const f = 700 + Math.random() * 1400;
          bubble.triggerAttackRelease(f, 0.06, time, 0.5);
          bubble.frequency.exponentialRampToValueAtTime(f * 2, time + 0.07);
        }
      },
      parts: {
        kick: both(thump(T, out.beat, { note: 'B0', decay: 0.4, volume: -5 }), hit(T, 'bassdrum', out.beat, { volume: -5, filter: [250, 'lowpass'] })),
        snare: hit(T, 'rim', mix.rim, { volume: -3 }),
        hat: both(hit(T, 'hat', mix.hat, { volume: -17, pan: 0.3, filter: [7000, 'lowpass'] }), hit(T, 'shaker', mix.shaker, { volume: -12, pan: 0.3 })),
        bass: (t, v, n) => bass.triggerAttackRelease(hz(n[0]), '8n', t, v),
        chord: (t, v, n) => skank.triggerAttackRelease(n.map((m) => hz(m + 12)), 0.12, t, v),
      },
    };
  },

  // Landscape, folk around a campfire: strumstick picking and strumming, folk harp, fiddle, flute;
  // plucked upright bass on boom-chick; cajon and a shaker in a shuffle, tambourine on the busy
  // bars; hand chimes; crickets and wind.
  landscape(T, out) {
    const pan = new T.Panner(0).connect(out.rain);
    const cricket = new T.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.002, decay: 0.025, sustain: 0, release: 0.01 } }).connect(pan);
    cricket.volume.value = -28;
    let chirpEnd = 0;
    const chimes = sampled(T, 'handchimes', out.accents, { volume: -20, release: 2 });
    const guitar = sampled(T, 'strum', into(T, out.beat, -0.35), { volume: -10, release: 0.8 });
    const upright = sampled(T, 'upright', out.beat, { volume: -2 });
    return {
      voices: {
        letsencrypt: [sampled(T, 'strum', out.voices, { volume: -6.5, pan: 0.3 }), '8n', 1],
        google: [sampled(T, 'harp', out.voices, { volume: -7, pan: 0.15 }), '8n', 1],
        strings: [sampled(T, 'fiddle', new T.Filter(2800, 'lowpass').connect(out.voices), { volume: -15, release: 0.4, pan: -0.1 }), '8n', 0.8], // spiccato: on the beat at jig speed; its bite softened, it cut through
        other: [sampled(T, 'flute', out.voices, { volume: -10, release: 0.4 }), '8n', 0.9], // staccato, likewise
      },
      accent(kind, time, midi) {
        chimes.triggerAttackRelease(hz(kind === 'wildcard' ? midi : midi + 12), '2n', time, 0.55);
      },
      sources: [bed(T, out.rain, { filter: 'bandpass', lfo: [0.05, 300, 900], volume: -34 })],
      texture(time, p, day = 0) {
        if (time > chirpEnd && Math.random() < p * 0.12 * (1 - day)) { // crickets sing at night
          chirpEnd = time + 0.1; // one chirp at a time: the synth is monophonic
          pan.pan.setValueAtTime(Math.random() * 1.8 - 0.9, time);
          const f = 4200 + Math.random() * 600;
          for (let i = 0; i < 3; i++) cricket.triggerAttackRelease(f, 0.02, time + i * 0.045, 0.5);
        }
      },
      parts: {
        kick: both(thump(T, out.beat, { decay: 0.25, volume: -7 }), hit(T, 'cajon', out.beat, { volume: -13, filter: [1200, 'lowpass'] })),
        snare: hit(T, 'cajon', out.beat, { volume: -5 }),
        hat: hit(T, 'shaker', out.beat, { volume: -13, pan: 0.3 }),
        open: hit(T, 'tamb', out.beat, { volume: -15, pan: 0.35 }),
        bass: (t, v, n) => upright.triggerAttackRelease(hz(n[0]), '4n', t, v),
        // Strum: downstrokes ring the whole chord low to high, softer upstrokes just the top, high to low.
        chord(t, v, n) {
          const voicing = [n[0], n[2], n[0] + 12, n[1] + 12, n[2] + 12];
          const strings = v < 0.5 ? voicing.slice(2).reverse() : voicing;
          strings.forEach((m, i) => guitar.triggerAttackRelease(hz(m), '4n', t + i * 0.018, v * 0.8));
        },
      },
    };
  },
};
