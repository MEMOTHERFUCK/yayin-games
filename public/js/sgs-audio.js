/**
 * 雅弈 · 三国杀 古风程序化 Web Audio 音效引擎
 */

class SgsAudio {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('yayin_sgs_muted') === '1';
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
    localStorage.setItem('yayin_sgs_muted', this.muted ? '1' : '0');
    return this.muted;
  }

  tone(freq, dur = 0.14, type = 'triangle', gain = 0.08, delay = 0) {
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

  playSha() {
    this.tone(420, 0.07, 'sawtooth', 0.065, 0);
    this.tone(180, 0.14, 'triangle', 0.09, 0.05);
  }

  playShan() {
    this.tone(680, 0.08, 'sine', 0.06, 0);
    this.tone(920, 0.12, 'triangle', 0.05, 0.05);
  }

  playTao() {
    this.tone(523.3, 0.12, 'sine', 0.07, 0);
    this.tone(659.3, 0.14, 'sine', 0.07, 0.08);
    this.tone(784, 0.18, 'triangle', 0.08, 0.16);
  }

  playTrick() {
    this.tone(440, 0.09, 'triangle', 0.06, 0);
    this.tone(587.3, 0.12, 'triangle', 0.07, 0.06);
  }

  playDamage() {
    this.tone(130, 0.22, 'sawtooth', 0.09, 0);
    this.tone(86, 0.24, 'triangle', 0.09, 0.06);
  }

  playEquip() {
    this.tone(540, 0.08, 'square', 0.04, 0);
    this.tone(720, 0.12, 'triangle', 0.06, 0.06);
  }

  playSkill() {
    this.tone(493.9, 0.1, 'triangle', 0.07, 0);
    this.tone(740, 0.18, 'triangle', 0.08, 0.07);
  }

  playWin() {
    [523.3, 659.3, 784, 1046.5].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.09, i * 0.11));
  }
}

export const sgsAudio = new SgsAudio();
