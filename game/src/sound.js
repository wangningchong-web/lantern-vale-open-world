// sound.js — synthesized sound effects with WebAudio.
//
// The game ships no audio files; every effect is a few oscillators
// (and one noise buffer for the lantern swing). Sounds are triggered
// by name from the simulation's event list: step, coin, star, talk,
// swing, hit, defeat, hurt, mount, dismount, beacon, respawn, win.
//
// Browsers require a user gesture before audio may start, so the
// AudioContext is created lazily on the first click or key press.

export function createSound() {
  let context = null;
  let masterGain = null;
  let muted = false;
  let ambientTimer = null;

  function ensureContext() {
    if (context) {
      if (context.state === 'suspended') context.resume();
      return true;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    context = new AudioCtor();
    masterGain = context.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(context.destination);
    startAmbience();
    return true;
  }

  // One enveloped oscillator note. `slideTo` bends the pitch.
  function tone({ freq, end, delay = 0, duration = 0.18, type = 'sine', gain = 0.16 }) {
    if (!context || muted) return;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, start);
    if (end) oscillator.frequency.exponentialRampToValueAtTime(end, start + duration);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(gain, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0008, start + duration);
    oscillator.connect(envelope).connect(masterGain);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  }

  // Filtered noise burst for swings and splashes.
  function noise({ delay = 0, duration = 0.22, gain = 0.12, from = 1600, to = 300 }) {
    if (!context || muted) return;
    const start = context.currentTime + delay;
    const length = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + duration);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0008, start + duration);
    source.connect(filter).connect(envelope).connect(masterGain);
    source.start(start);
  }

  // Gentle birdsong: a soft two-note chirp every few seconds.
  function startAmbience() {
    if (ambientTimer) return;
    const chirp = () => {
      if (!muted && context && context.state === 'running') {
        const base = 2200 + Math.random() * 900;
        tone({ freq: base, end: base * 1.25, duration: 0.11, gain: 0.022 });
        tone({ freq: base * 1.12, end: base * 0.94, delay: 0.14, duration: 0.13, gain: 0.02 });
      }
      ambientTimer = window.setTimeout(chirp, 3800 + Math.random() * 5200);
    };
    ambientTimer = window.setTimeout(chirp, 1600);
  }

  const effects = {
    step: () => noise({ duration: 0.07, gain: 0.028, from: 420, to: 180 }),
    coin: () => {
      tone({ freq: 1318, duration: 0.1, gain: 0.11 });
      tone({ freq: 1760, delay: 0.07, duration: 0.16, gain: 0.11 });
    },
    star: () => [1046, 1318, 1568, 2093].forEach((freq, i) =>
      tone({ freq, delay: i * 0.08, duration: 0.22, gain: 0.11 })),
    talk: () => tone({ freq: 620, end: 840, duration: 0.12, type: 'triangle', gain: 0.09 }),
    swing: () => noise({ duration: 0.2, gain: 0.1, from: 2200, to: 500 }),
    hit: () => tone({ freq: 220, end: 90, duration: 0.16, type: 'square', gain: 0.08 }),
    defeat: () => [523, 659, 784].forEach((freq, i) =>
      tone({ freq, delay: i * 0.07, duration: 0.18, type: 'triangle', gain: 0.1 })),
    hurt: () => tone({ freq: 330, end: 160, duration: 0.24, type: 'sawtooth', gain: 0.07 }),
    mount: () => tone({ freq: 440, end: 660, duration: 0.16, type: 'triangle', gain: 0.1 }),
    dismount: () => tone({ freq: 660, end: 440, duration: 0.16, type: 'triangle', gain: 0.1 }),
    beacon: () => {
      [523, 659, 784, 1046].forEach((freq, i) =>
        tone({ freq, delay: i * 0.11, duration: 0.55, gain: 0.13 }));
      tone({ freq: 261, duration: 0.8, type: 'triangle', gain: 0.1 });
      noise({ duration: 0.5, gain: 0.035, from: 900, to: 2400 });
    },
    respawn: () => tone({ freq: 392, end: 784, duration: 0.4, type: 'triangle', gain: 0.1 }),
    win: () => [523, 659, 784, 1046, 784, 1046, 1318].forEach((freq, i) =>
      tone({ freq, delay: i * 0.16, duration: 0.5, gain: 0.13 })),
  };

  return {
    /** Call from any user gesture so audio is allowed to start. */
    unlock() {
      ensureContext();
    },
    play(name) {
      if (!context || muted) return;
      const effect = effects[name];
      if (effect) effect();
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    get muted() {
      return muted;
    },
  };
}
