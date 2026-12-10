import { SoundCue } from '../game/simulation';

export type AudioMode = 'ALL' | 'SFX_ONLY' | 'MUTED';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  public mode: AudioMode = 'ALL';
  public speechRate = 1.12;
  public speechCooldownMs = 2400;
  private lastSpokenAt = 0;

  private ensureContext(): AudioContext | null {
    if (this.mode === 'MUTED') return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public cycleMode(): AudioMode {
    const order: AudioMode[] = ['ALL', 'SFX_ONLY', 'MUTED'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    if (this.mode === 'MUTED' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.mode !== 'MUTED') {
      this.play('click');
    }
    return this.mode;
  }

  public speakRadio(text: string): void {
    if (this.mode !== 'ALL') return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const now = performance.now();
    if (now - this.lastSpokenAt < this.speechCooldownMs) return;
    this.lastSpokenAt = now;

    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = this.speechRate;
      utter.pitch = 1.05;
      utter.volume = 0.45;
      window.speechSynthesis.speak(utter);
    } catch {
      // Gracefully ignore speech synthesis errors in restricted environments
    }
  }

  public play(cue: SoundCue): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    switch (cue) {
      case 'click':
        this.tone(ctx, 680, 'triangle', now, 0.055, 0.09, 860);
        break;
      case 'newFlight':
        this.tone(ctx, 523.25, 'sine', now, 0.08, 0.09);
        this.tone(ctx, 659.25, 'sine', now + 0.07, 0.12, 0.09);
        break;
      case 'combo':
        this.tone(ctx, 587.33, 'triangle', now, 0.08, 0.11);
        this.tone(ctx, 783.99, 'triangle', now + 0.06, 0.09, 0.11);
        this.tone(ctx, 1046.5, 'triangle', now + 0.12, 0.16, 0.12);
        break;
      case 'colorMatch':
        this.tone(ctx, 523.25, 'sine', now, 0.1, 0.1);
        this.tone(ctx, 659.25, 'sine', now + 0.05, 0.12, 0.1);
        this.tone(ctx, 783.99, 'sine', now + 0.1, 0.2, 0.11);
        break;
      case 'touchdown':
        this.tone(ctx, 210, 'sine', now, 0.12, 0.12, 110);
        this.tone(ctx, 440, 'triangle', now + 0.06, 0.09, 0.08, 560);
        break;
      case 'takeoff':
        this.noiseSweep(ctx, now, 0.5, 0.08);
        this.tone(ctx, 320, 'sine', now, 0.25, 0.07, 660);
        break;
      case 'windShift':
        this.tone(ctx, 493.88, 'sine', now, 0.14, 0.1);
        this.tone(ctx, 392.0, 'sine', now + 0.12, 0.2, 0.1);
        break;
      case 'goAround':
        this.tone(ctx, 620, 'sawtooth', now, 0.11, 0.09, 520);
        this.tone(ctx, 620, 'sawtooth', now + 0.14, 0.14, 0.09, 520);
        break;
      case 'victory':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
          this.tone(ctx, freq, 'triangle', now + idx * 0.1, 0.22, 0.12);
        });
        break;
      case 'gameOver':
        [392, 349.23, 311.13, 261.63].forEach((freq, idx) => {
          this.tone(ctx, freq, 'sawtooth', now + idx * 0.14, 0.22, 0.08);
        });
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    freq: number,
    type: OscillatorType,
    startTime: number,
    duration: number,
    gainVal: number,
    endFreq?: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainVal, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseSweep(ctx: AudioContext, startTime: number, duration: number, gainVal: number): void {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, startTime);
    filter.frequency.exponentialRampToValueAtTime(1600, startTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainVal, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
  }
}
