/**
 * 中国象棋音效 · xq-audio.js（雅弈游艺厅 · 中国象棋独立模块）
 * 纯 WebAudio 合成，无外部音频资源。
 */

let ctx = null;
let enabled = true;

function ensureCtx() {
  if (!enabled) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone({ freq = 440, dur = 0.15, type = 'sine', gain = 0.2, delay = 0, slideTo = null }) {
  const ac = ensureCtx();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise({ dur = 0.12, gain = 0.18, delay = 0, filterFreq = 1800 }) {
  const ac = ensureCtx();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = filterFreq;
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t0);
}

const SFX = {
  select: () => tone({ freq: 1150, dur: 0.06, type: 'triangle', gain: 0.12 }),
  move: () => {
    noise({ dur: 0.07, gain: 0.14, filterFreq: 2400 });
    tone({ freq: 210, dur: 0.1, type: 'sine', gain: 0.2, slideTo: 150 });
  },
  capture: () => {
    noise({ dur: 0.16, gain: 0.24, filterFreq: 1500 });
    tone({ freq: 150, dur: 0.2, type: 'sine', gain: 0.3, slideTo: 90 });
    tone({ freq: 520, dur: 0.08, type: 'square', gain: 0.08, delay: 0.02 });
  },
  cannon: () => {
    noise({ dur: 0.22, gain: 0.28, filterFreq: 900 });
    tone({ freq: 120, dur: 0.3, type: 'sine', gain: 0.34, slideTo: 60 });
    tone({ freq: 760, dur: 0.1, type: 'sawtooth', gain: 0.06, slideTo: 220 });
  },
  check: () => {
    tone({ freq: 660, dur: 0.16, type: 'square', gain: 0.12 });
    tone({ freq: 880, dur: 0.22, type: 'square', gain: 0.12, delay: 0.12 });
  },
  stamp: () => {
    noise({ dur: 0.12, gain: 0.26, filterFreq: 500 });
    tone({ freq: 95, dur: 0.26, type: 'sine', gain: 0.32, slideTo: 55 });
  },
  win: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.16, delay: i * 0.12 }));
  },
  lose: () => {
    [440, 370, 294, 233].forEach((f, i) => tone({ freq: f, dur: 0.26, type: 'triangle', gain: 0.14, delay: i * 0.14 }));
  },
  draw: () => {
    tone({ freq: 440, dur: 0.2, type: 'triangle', gain: 0.14 });
    tone({ freq: 440, dur: 0.28, type: 'triangle', gain: 0.12, delay: 0.22 });
  },
  ui: () => tone({ freq: 820, dur: 0.05, type: 'sine', gain: 0.08 }),
  chat: () => tone({ freq: 980, dur: 0.08, type: 'sine', gain: 0.09 }),
  error: () => tone({ freq: 170, dur: 0.16, type: 'square', gain: 0.1 }),
};

export const xqAudio = {
  setEnabled(v) {
    enabled = Boolean(v);
  },
  isEnabled() {
    return enabled;
  },
  play(name) {
    if (!enabled) return;
    const fn = SFX[name];
    if (fn) {
      try {
        fn();
      } catch {
        /* 音效失败静默 */
      }
    }
  },
};

export default xqAudio;
