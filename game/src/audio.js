// Zero-asset procedural WebAudio sound effects synthesizer with mute support.

export function createAudio() {
  let ctx = null;
  let muted = false;

  function ensureContext() {
    if (muted) return null;
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) {
      try {
        ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freqStart, freqEnd, duration, type = 'sine', gainPeak = 0.12, delay = 0) {
    const audioCtx = ensureContext();
    if (!audioCtx || muted) return;
    const t0 = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function play(kind) {
    if (muted) return;
    switch (kind) {
      case 'move':
        tone(170, 110, 0.09, 'triangle', 0.09, 0);
        tone(130, 95, 0.08, 'triangle', 0.06, 0.05);
        break;
      case 'attack':
        tone(440, 210, 0.14, 'sawtooth', 0.08, 0);
        break;
      case 'hit':
        tone(220, 68, 0.16, 'square', 0.12, 0);
        tone(140, 52, 0.18, 'triangle', 0.14, 0.01);
        break;
      case 'crit':
        tone(520, 880, 0.12, 'triangle', 0.11, 0);
        tone(260, 75, 0.22, 'sawtooth', 0.13, 0.02);
        break;
      case 'miss':
        tone(340, 180, 0.14, 'sine', 0.06, 0);
        break;
      case 'heal':
        tone(523.25, 523.25, 0.16, 'sine', 0.09, 0);
        tone(659.25, 659.25, 0.18, 'sine', 0.09, 0.07);
        tone(783.99, 783.99, 0.24, 'triangle', 0.1, 0.14);
        break;
      case 'skill':
        tone(280, 560, 0.18, 'sawtooth', 0.09, 0);
        tone(420, 210, 0.25, 'triangle', 0.11, 0.08);
        break;
      case 'victory':
        tone(523.25, 523.25, 0.16, 'triangle', 0.11, 0);
        tone(659.25, 659.25, 0.16, 'triangle', 0.11, 0.13);
        tone(783.99, 783.99, 0.18, 'triangle', 0.12, 0.26);
        tone(1046.5, 1046.5, 0.38, 'triangle', 0.14, 0.39);
        break;
      case 'defeat':
        tone(349.23, 329.63, 0.24, 'sawtooth', 0.09, 0);
        tone(293.66, 220.0, 0.38, 'triangle', 0.1, 0.22);
        break;
      case 'click':
      default:
        tone(620, 480, 0.045, 'sine', 0.05, 0);
        break;
    }
  }

  return {
    play,
    unlock: ensureContext,
    isMuted() {
      return muted;
    },
    setMuted(val) {
      muted = Boolean(val);
    },
    toggleMute() {
      muted = !muted;
      if (!muted) ensureContext();
      return muted;
    },
  };
}
