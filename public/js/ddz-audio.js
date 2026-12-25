class DdzAudio {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('yayin_ddz_muted') === '1';
  }

  isMuted() { return this.muted; }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('yayin_ddz_muted', this.muted ? '1' : '0');
    return this.muted;
  }

  ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, dur, type = 'triangle', gainPeak = 0.08, freqEnd = null) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playSelect() {
    this.playTone(620, 0.05, 'sine', 0.035, 760);
  }

  playCard() {
    this.playTone(220, 0.09, 'triangle', 0.09, 130);
    setTimeout(() => this.playTone(460, 0.05, 'sine', 0.03, 300), 18);
  }

  playPass() {
    this.playTone(290, 0.09, 'sine', 0.05, 210);
  }

  playBid() {
    this.playTone(440, 0.09, 'triangle', 0.06, 554);
  }

  playBomb() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufSize = Math.floor(ctx.sampleRate * 0.35);
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i += 1) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.32));
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(85, now + 0.34);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    noise.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    noise.start(now);
    this.playTone(130, 0.32, 'sawtooth', 0.11, 42);
  }

  playRocket() {
    this.playTone(260, 0.38, 'sawtooth', 0.07, 1180);
    setTimeout(() => this.playBomb(), 260);
  }

  playAlert() {
    this.playTone(760, 0.1, 'square', 0.035);
    setTimeout(() => this.playTone(960, 0.14, 'square', 0.035), 110);
  }

  playWin(isWinner = true) {
    const notes = isWinner ? [523, 659, 784, 1046] : [392, 349, 311, 261];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.22, 'triangle', 0.07), idx * 95);
    });
  }
}

export const ddzAudio = new DdzAudio();
