// Audio engine: every node is built once, on the first user gesture.
// Tone is the UMD global from vendor/Tone.js, passed in so this module never touches window.

export const LAYERS = ['voices', 'rain', 'accents', 'sus', 'drone'];
const MASTER_DB = -14;

export function createEngine(Tone) {
  const transport = Tone.getTransport();
  const limiter = new Tone.Limiter(-3).toDestination();
  const master = new Tone.Volume(-Infinity).connect(limiter);
  const reverb = new Tone.Reverb({ decay: 7, preDelay: 0.03, wet: 1 }).connect(master);

  // Each layer: instrument(s) -> Channel (volume/mute/solo, for the mixer) -> activity gain
  // (fades when the CT feed is unavailable) -> dry to master + send to reverb.
  const sends = { voices: 0.35, rain: 0.25, accents: 0.6, sus: 0.45, drone: 0.5 };
  const channels = {};
  const activity = {};
  for (const name of LAYERS) {
    const act = new Tone.Gain(1).connect(master);
    act.connect(new Tone.Gain(sends[name]).connect(reverb));
    channels[name] = new Tone.Channel({ volume: 0 }).connect(act);
    activity[name] = act.gain;
  }
  let active = true;

  // --- voices: one instrument per CA family ---
  const marimba = new Tone.PolySynth({
    voice: Tone.FMSynth,
    maxPolyphony: 6,
    options: {
      harmonicity: 4,
      modulationIndex: 2.2,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.002, decay: 0.9, sustain: 0, release: 0.9 },
      modulationEnvelope: { attack: 0.002, decay: 0.15, sustain: 0, release: 0.1 },
    },
  }).connect(channels.voices);
  marimba.volume.value = -8;

  // PluckSynth is not a monophonic voice, so PolySynth can't host it: use a small round-robin pool.
  const harpBus = new Tone.Volume(-6).connect(channels.voices);
  const harps = Array.from({ length: 4 }, () =>
    new Tone.PluckSynth({ attackNoise: 0.6, dampening: 3600, resonance: 0.96, release: 1.2 }).connect(harpBus),
  );
  let harpIdx = 0;

  const stringFilter = new Tone.Filter(900, 'lowpass').connect(channels.voices);
  const strings = new Tone.PolySynth({
    voice: Tone.AMSynth,
    maxPolyphony: 6,
    options: {
      harmonicity: 2,
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.25, decay: 0.6, sustain: 0.3, release: 2.5 },
    },
  }).connect(stringFilter);
  strings.volume.value = -16;

  const sine = new Tone.PolySynth({
    voice: Tone.Synth,
    maxPolyphony: 6,
    options: { oscillator: { type: 'sine' }, envelope: { attack: 0.01, decay: 1.2, sustain: 0, release: 1.2 } },
  }).connect(channels.voices);
  sine.volume.value = -14;

  // --- rain: sparse noise "drops" over a quiet pink bed; density follows the issuance rate ---
  const rainPan = new Tone.Panner(0).connect(channels.rain);
  const dropFilter = new Tone.Filter(2600, 'highpass').connect(rainPan);
  const drops = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.025, sustain: 0, release: 0.01 },
  }).connect(dropFilter);
  drops.volume.value = -30;
  const bed = new Tone.Noise('pink');
  bed.chain(new Tone.Filter(900, 'lowpass'), new Tone.Volume(-40), channels.rain);
  let dropProbability = 0;

  // --- accents ---
  const bell = new Tone.FMSynth({
    harmonicity: 1.4,
    modulationIndex: 8,
    envelope: { attack: 0.001, decay: 3.5, sustain: 0, release: 3 },
    modulationEnvelope: { attack: 0.001, decay: 2, sustain: 0, release: 2 },
  }).connect(channels.accents);
  bell.volume.value = -14;
  const chime = new Tone.FMSynth({
    harmonicity: 7,
    modulationIndex: 1.5,
    envelope: { attack: 0.001, decay: 4, sustain: 0, release: 4 },
    modulationEnvelope: { attack: 0.001, decay: 0.8, sustain: 0, release: 0.5 },
  }).connect(channels.accents);
  chime.volume.value = -22;

  // --- sour chord: minor 2nd + tritone over D, detuned, with a queasy vibrato ---
  const sour = new Tone.PolySynth({
    voice: Tone.Synth,
    maxPolyphony: 6,
    options: {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.04, decay: 1.4, sustain: 0.15, release: 2.2 },
    },
  });
  sour.chain(new Tone.Vibrato(5, 0.12), new Tone.Filter(1500, 'lowpass'), channels.sus);
  sour.volume.value = -16;
  const SOUR = [['D4', -12], ['D#4', +17], ['G#4', -9]].map(([n, cents]) =>
    Tone.Frequency(n).toFrequency() * 2 ** (cents / 1200),
  );

  // --- drone: root and fifth, slowly breathing ---
  const droneFilter = new Tone.Filter(500, 'lowpass').connect(channels.drone);
  new Tone.LFO(0.04, 280, 900).connect(droneFilter.frequency).start();
  const drone = new Tone.PolySynth({
    voice: Tone.Synth,
    maxPolyphony: 4,
    options: {
      oscillator: { type: 'fattriangle', count: 3, spread: 14 },
      envelope: { attack: 6, decay: 0, sustain: 1, release: 8 },
    },
  }).connect(droneFilter);
  drone.volume.value = -22;
  const DRONE_NOTES = ['D2', 'A2', 'D3'];

  transport.bpm.value = 84;
  transport.scheduleRepeat((time) => {
    if (Math.random() < dropProbability) {
      rainPan.pan.setValueAtTime(Math.random() * 1.6 - 0.8, time);
      drops.triggerAttackRelease(0.02, time, 0.4 + Math.random() * 0.6);
    }
  }, 1 / 40);

  let started = false;

  return {
    channels,
    transport,

    // Must be called from a user gesture. Safe to call more than once.
    async start() {
      if (started) return;
      started = true;
      await Tone.start();
      await reverb.ready;
      bed.start();
      drone.triggerAttack(DRONE_NOTES);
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

    // Certificate-driven activity lost: voices, rain, accents and sus fade over 3 s; the drone holds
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
      if (!on) dropProbability = 0;
    },

    // rate: smoothed issuances per second -> drops per tick probability.
    setRainRate(rate) {
      dropProbability = active ? Math.min(0.9, rate / 800) : 0;
    },

    playNote(ca, midi, velocity, time) {
      const note = Tone.Frequency(midi, 'midi').toNote();
      switch (ca) {
        case 'letsencrypt':
          marimba.triggerAttackRelease(note, '8n', time, velocity);
          break;
        case 'google': {
          const h = harps[harpIdx++ % harps.length];
          h.triggerAttack(note, time);
          break;
        }
        case 'digicert':
        case 'sectigo':
          strings.triggerAttackRelease(note, '4n', time, velocity * 0.8);
          break;
        default:
          sine.triggerAttackRelease(note, '8n', time, velocity);
      }
    },

    playAccent(kind, time) {
      if (kind === 'wildcard') bell.triggerAttackRelease('D3', '2n', time, 0.7);
      else chime.triggerAttackRelease(Math.random() < 0.5 ? 'A5' : 'D6', '2n', time, 0.6);
    },

    playSour(time) {
      sour.triggerAttackRelease(SOUR, 1.6, time, 0.7);
    },
  };
}
