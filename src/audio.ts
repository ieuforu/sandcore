import { EVT } from './wasm.ts';

export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private readonly lastPlayed = new Map<number, number>();

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 1.2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  playEvent(code: number, intensity = 1.0): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;

    const nowMs = performance.now();
    const prev = this.lastPlayed.get(code) ?? 0;
    const minGap = code === EVT.BOMB_EXPLODE || code === EVT.GUNPOWDER_DETONATED ? 70 : 55;
    if (nowMs - prev < minGap) return;
    this.lastPlayed.set(code, nowMs);

    const t = this.ctx.currentTime;
    const gainScale = Math.min(1.2, Math.max(0.25, intensity));

    switch (code) {
      case EVT.VOLT_CAST:
        this.synthZap(t, 0.22 * gainScale, 1950, 260, 0.16);
        break;
      case EVT.WATER_ELECTRIFIED:
      case EVT.ENEMY_ZAP:
        this.synthZap(t, 0.18 * gainScale, 2600, 420, 0.22);
        this.synthNoiseBurst(t, 0.14 * gainScale, 3200, 4.5, 0.18, 'bandpass');
        break;
      case EVT.SPARK_CAST:
        this.synthNoiseBurst(t, 0.16 * gainScale, 1200, 1.5, 0.12, 'bandpass');
        this.synthTone(t, 'triangle', 540, 210, 0.1, 0.11 * gainScale);
        break;
      case EVT.OIL_IGNITED:
      case EVT.WOOD_IGNITED:
        this.synthNoiseBurst(t, 0.14 * gainScale, 520, 1.2, 0.26, 'bandpass');
        break;
      case EVT.BOMB_CAST:
        this.synthTone(t, 'sine', 260, 120, 0.09, 0.14 * gainScale);
        break;
      case EVT.BOMB_EXPLODE:
      case EVT.GUNPOWDER_DETONATED:
        this.synthExplosion(t, 0.34 * Math.min(1.1, gainScale));
        break;
      case EVT.OIL_SPLASH:
      case EVT.WATER_SPLASH:
        this.synthNoiseBurst(t, 0.15 * gainScale, 1450, 2.2, 0.14, 'bandpass');
        this.synthTone(t, 'sine', 380, 190, 0.08, 0.08 * gainScale);
        break;
      case EVT.LAVA_WATER_STEAM:
      case EVT.ACID_CORRODE:
        this.synthNoiseBurst(t, 0.09 * gainScale, 3600, 2.4, 0.16, 'highpass');
        break;
      case EVT.ENEMY_DIE:
        this.synthTone(t, 'sawtooth', 320, 75, 0.18, 0.15 * gainScale);
        this.synthNoiseBurst(t, 0.12 * gainScale, 1600, 1.8, 0.12, 'bandpass');
        break;
      case EVT.PLAYER_HURT:
        this.synthTone(t, 'sawtooth', 165, 62, 0.16, 0.2);
        break;
      case EVT.RELIC_FOUND:
        this.synthTone(t, 'triangle', 523.25, 523.25, 0.18, 0.18);
        this.synthTone(t + 0.09, 'triangle', 659.25, 659.25, 0.2, 0.18);
        this.synthTone(t + 0.18, 'triangle', 783.99, 1046.5, 0.35, 0.2);
        break;
      default:
        break;
    }
  }

  private synthTone(
    t: number,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  private synthNoiseBurst(
    t: number,
    vol: number,
    freq: number,
    q: number,
    dur: number,
    filterType: BiquadFilterType,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.setValueAtTime(q, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(t, Math.random() * 0.4, dur + 0.02);
  }

  private synthZap(t: number, vol: number, f0: number, f1: number, dur: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const g = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur);

    lfo.type = 'square';
    lfo.frequency.setValueAtTime(58, t);
    lfoGain.gain.setValueAtTime(420, t);
    lfo.connect(lfoGain).connect(osc.frequency);

    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1650, t);
    hp.Q.setValueAtTime(1.4, t);

    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(hp).connect(g).connect(ctx.destination);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.01);
    lfo.stop(t + dur + 0.01);
  }

  private synthExplosion(t: number, vol: number): void {
    // Sub-bass seismic punch
    this.synthTone(t, 'sine', 128, 26, 0.45, vol * 1.15);
    // Low-pass blast roar
    this.synthNoiseBurst(t, vol * 0.95, 420, 0.7, 0.48, 'lowpass');
    // Falling rocky rubble crackle
    this.synthNoiseBurst(t + 0.12, vol * 0.32, 1350, 2.2, 0.24, 'bandpass');
    this.synthNoiseBurst(t + 0.24, vol * 0.22, 920, 2.6, 0.18, 'bandpass');
  }
}
