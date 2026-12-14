// Sound, generated in the browser with Web Audio (03-design.md 6). No sound files.
const PENTA = [0, 2, 4, 7, 9]; // D major pentatonic steps
const BASE = 293.66; // D4
const BEAT = 60 / 96 / 2; // eighth note at 96 bpm

export class Audio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  fx!: GainNode;
  humBus!: GainNode;
  amb!: GainNode;
  private hum: OscillatorNode[] = [];
  private humGain!: GainNode;
  private ambSrc: AudioBufferSourceNode | null = null;
  private ambFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private notesInSlot = new Map<number, number>();
  private regionNote = new Map<number, number>();
  vol = { master: 0.7, fx: 1, hum: 0.3, amb: 0.4 };
  muted = false;
  humActive = true;
  started = false;

  /** start on the first touch (browser rule); resume after interruptions (iOS) */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        const nav = navigator as unknown as { audioSession?: { type: string } };
        if (nav.audioSession) nav.audioSession.type = 'ambient';
      } catch { /* not supported */ }
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.connect(c.destination);
      this.fx = c.createGain(); this.fx.connect(this.master);
      this.humBus = c.createGain(); this.humBus.connect(this.master);
      this.amb = c.createGain(); this.amb.connect(this.master);
      this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.humGain = c.createGain(); this.humGain.gain.value = 0; this.humGain.connect(this.humBus);
      for (const [f, g] of [[100, 0.5], [200, 0.3], [300, 0.18]] as [number, number][]) {
        const o = c.createOscillator(); o.frequency.value = f;
        const gg = c.createGain(); gg.gain.value = g; o.connect(gg); gg.connect(this.humGain); o.start();
        this.hum.push(o);
      }
      this.ambFilter = c.createBiquadFilter(); this.ambFilter.type = 'lowpass'; this.ambFilter.frequency.value = 700;
      this.ambFilter.connect(this.amb);
      this.applyVolumes();
      this.started = true;
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }

  applyVolumes(): void {
    if (!this.ctx) return;
    const m = this.muted ? 0 : this.vol.master;
    this.master.gain.value = m;
    this.fx.gain.value = this.vol.fx;
    this.humBus.gain.value = this.vol.hum * (this.humActive ? 1 : 0);
    this.amb.gain.value = this.vol.amb * 0.25;
  }

  suspend(): void { if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend(); }

  private slot(): number {
    // quantise to the next eighth note, max 6 musical sounds per half bar (4 eighths)
    const c = this.ctx!;
    const t = c.currentTime;
    const next = Math.ceil(t / BEAT) * BEAT;
    const key = Math.floor(next / (BEAT * 4));
    const n = this.notesInSlot.get(key) ?? 0;
    if (n >= 6) return -1;
    this.notesInSlot.set(key, n + 1);
    if (this.notesInSlot.size > 32) this.notesInSlot.delete(this.notesInSlot.keys().next().value!);
    return next;
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, bus = this.fx): void {
    const c = this.ctx!;
    const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(bus); o.start(at); o.stop(at + dur + 0.05);
  }

  private noiseBurst(at: number, dur: number, freq: number, vol: number, q = 1): void {
    const c = this.ctx!;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f); f.connect(g); g.connect(this.fx); s.start(at, Math.random()); s.stop(at + dur + 0.02);
  }

  crank(swing: number): void {
    if (!this.ctx) return;
    this.noiseBurst(this.ctx.currentTime, 0.12, 300 + swing * 60, 0.12 + Math.min(0.2, swing * 0.015), 3);
  }

  bulbOn(): void {
    if (!this.ctx) return;
    const at = this.ctx.currentTime;
    this.tone(BASE * 2, at, 0.6, 'sine', 0.12);
  }

  connect(region: number): void {
    if (!this.ctx) return;
    const at = this.slot();
    if (at < 0) return;
    this.noiseBurst(at, 0.008, 3000, 0.25, 0.5);
    const i = this.regionNote.get(region) ?? 0;
    this.regionNote.set(region, (i + 1) % 10);
    const step = PENTA[i % 5] + 12 * Math.floor(i / 5);
    this.tone(BASE * Math.pow(2, step / 12), at + 0.01, 0.5, 'sine', 0.14);
  }

  generator(): void {
    if (!this.ctx) return;
    const at = this.slot();
    if (at < 0) return;
    this.tone(BASE / 2, at, 0.7, 'triangle', 0.16);
    this.tone(BASE / 3, at, 0.7, 'triangle', 0.1);
  }

  chord(at?: number, vol = 0.1): void {
    if (!this.ctx) return;
    const t = at ?? this.slot();
    if (t < 0) return;
    for (const s of [0, 4, 7, 12]) this.tone(BASE * Math.pow(2, s / 12), t, 1.4, 'sine', vol);
  }

  fault(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 8; i++) this.noiseBurst(t + i * 0.05 + Math.random() * 0.03, 0.03, 2500, 0.2, 2);
  }

  ball(): void {
    if (!this.ctx) return;
    this.tone(880, this.ctx.currentTime, 1.5, 'sine', 0.03);
  }

  bell(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(BASE * 4, t, 1.2, 'sine', 0.12);
    this.tone(BASE * 6, t, 0.8, 'sine', 0.05);
  }

  gong(): void {
    if (!this.ctx) return;
    this.tone(BASE / 2, this.ctx.currentTime, 2.5, 'sine', 0.1);
  }

  sunrise(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const s of [0, 7, 12, 16, 19]) {
      const c = this.ctx;
      const o = c.createOscillator(); o.frequency.value = BASE * Math.pow(2, s / 12) / 2;
      const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 4); g.gain.exponentialRampToValueAtTime(0.0001, t + 9);
      o.connect(g); g.connect(this.fx); o.start(t); o.stop(t + 9.1);
    }
    for (const d of [9.5, 10.6]) for (let k = 0; k < 4; k++) this.tone(2400 + k * 180, t + d + k * 0.07, 0.06, 'sine', 0.03);
  }

  finale(regions: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 1.2;
    for (let k = 0; k < regions; k++) this.tone(BASE * Math.pow(2, (PENTA[k % 5] + 12 * Math.floor(k / 5)) / 12), t + k * 0.6, 1.2, 'sine', 0.1);
    this.chord(t + regions * 0.6 + 0.2, 0.08);
  }

  vibrate(on: boolean): void {
    if (on && 'vibrate' in navigator) try { navigator.vibrate(15); } catch { /* ignore */ }
  }

  /** hum follows the grid: calm in band, detuned on shortage, brighter with surplus */
  setHum(f: number, reserve: number, present: boolean, peak: boolean): void {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    this.humActive = present;
    const target = present ? 0.05 * (peak ? 1.6 : 1) : 0;
    this.humGain.gain.setTargetAtTime(target, t, 0.5);
    const detune = f < 0.999 ? -40 + Math.sin(t * 1.3) * 25 : reserve > 0.25 ? 15 : 0;
    for (const o of this.hum) o.detune.setTargetAtTime(detune, t, 0.3);
    this.humBus.gain.value = this.vol.hum;
  }

  setAmbience(land: string): void {
    if (!this.ctx) return;
    this.ambSrc?.stop();
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = { vale: 4200, coast: 500, dunes: 300, highlands: 1400, isles: 700 }[land] ?? 700;
    this.ambFilter.frequency.value = f;
    this.ambFilter.type = land === 'vale' ? 'highpass' : 'lowpass';
    s.connect(this.ambFilter); s.start();
    this.ambSrc = s;
  }
}
