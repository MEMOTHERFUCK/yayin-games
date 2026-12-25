/**
 * 雅弈 · 大富翁 程序化 Web Audio 音效引擎
 */

class MonopolyAudio {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('yayin_mono_muted') === '1';
  }

  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('yayin_mono_muted', this.muted ? '1' : '0');
    return this.muted;
  }

  tone(freq, dur = 0.12, type = 'sine', gain = 0.08, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playDice() {
    for (let i = 0; i < 6; i += 1) {
      this.tone(240 + Math.random() * 260, 0.045, 'triangle', 0.06, i * 0.055);
    }
  }

  playStep(stepIdx = 0) {
    this.tone(420 + (stepIdx % 6) * 35, 0.06, 'sine', 0.055, 0);
  }

  playCashGain() {
    this.tone(587.3, 0.1, 'triangle', 0.08, 0);
    this.tone(880, 0.16, 'triangle', 0.09, 0.08);
  }

  playCashLoss() {
    this.tone(330, 0.12, 'sawtooth', 0.045, 0);
    this.tone(247, 0.18, 'sawtooth', 0.045, 0.09);
  }

  playBuild() {
    this.tone(392, 0.09, 'square', 0.05, 0);
    this.tone(523.3, 0.11, 'square', 0.055, 0.08);
    this.tone(659.3, 0.16, 'triangle', 0.08, 0.16);
  }

  playCard() {
    this.tone(520, 0.08, 'sine', 0.06, 0);
    this.tone(740, 0.14, 'triangle', 0.07, 0.06);
  }

  playJail() {
    this.tone(220, 0.18, 'sawtooth', 0.055, 0);
    this.tone(165, 0.28, 'sawtooth', 0.055, 0.16);
  }

  playWin() {
    const notes = [523.3, 659.3, 784, 1046.5];
    notes.forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.09, i * 0.11));
  }
}

export const monoAudio = new MonopolyAudio();
