import { SoundCue } from '../game/simulation';

export type AudioMode = 'ALL' | 'SFX_ONLY' | 'MUTED';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  public mode: AudioMode = 'ALL';
  public speechRate = 1.0;
  /** 保留舊的調校欄位（相容），佇列播放不再使用冷卻。 */
  public speechCooldownMs = 2400;
  /** 訊息排隊超過這麼久還沒輪到就丟棄（過期不念）。 */
  public speechMaxAgeMs = 8000;
  public speechMaxQueue = 6;
  private speechQueue: Array<{ text: string; role: 'tower' | 'pilot' | 'event'; queuedAt: number }> = [];
  private speaking = false;
  private speechTimer: ReturnType<typeof setTimeout> | null = null;
  private englishVoices: SpeechSynthesisVoice[] = [];
  private voicesLoaded = false;
  private voiceListUnavailable = false;

  constructor() {
    this.initVoices();
  }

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
    if (this.mode !== 'ALL') {
      this.clearSpeech();
    }
    if (this.mode !== 'MUTED') {
      this.play('click');
    }
    return this.mode;
  }

  /** 語音狀態：供 UI 顯示是否能聽到英文語音。 */
  public get speechStatus(): 'ready' | 'loading' | 'no-english-voice' | 'unsupported' {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return 'unsupported';
    if (!this.voicesLoaded) return 'loading';
    return this.englishVoices.length > 0 || this.voiceListUnavailable ? 'ready' : 'no-english-voice';
  }

  /** 清掉尚未播報的語音（重新開始遊戲、靜音時使用）。 */
  public clearSpeech(): void {
    this.speechQueue.length = 0;
    this.speaking = false;
    if (this.speechTimer) {
      clearTimeout(this.speechTimer);
      this.speechTimer = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  /** 排隊播放：依序念完，只丟棄已過期的訊息，不會截斷正在念的句子。 */
  public speakRadio(text: string, role: 'tower' | 'pilot' | 'event' = 'tower'): void {
    if (this.mode !== 'ALL') return;
    if (this.speechStatus === 'unsupported' || this.speechStatus === 'no-english-voice') return;

    this.speechQueue.push({ text, role, queuedAt: performance.now() });
    // 積壓太多時，先丟最舊的系統/通報訊息，其次才是最舊的指令。
    while (this.speechQueue.length > this.speechMaxQueue) {
      const idx = this.speechQueue.findIndex((q) => q.role === 'event');
      this.speechQueue.splice(idx >= 0 ? idx : 0, 1);
    }
    this.pumpSpeech();
  }

  private initVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const load = () => {
      const all = synth.getVoices();
      if (all.length === 0) return;
      this.voicesLoaded = true;
      const en = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
      // 排序：自然/神經網路語音最優先，其次 Google、系統高品質語音；新奇或機器人聲音排最後。
      const rank = (v: SpeechSynthesisVoice) => {
        let r = v.lang === 'en-US' ? 0 : v.lang === 'en-GB' ? 0.6 : v.lang === 'en-AU' ? 1 : 1.5;
        if (/natural|neural|online/i.test(v.name)) r -= 4;
        else if (/google/i.test(v.name)) r -= 2.5;
        else if (/premium|enhanced|siri|samantha|daniel|alex|karen|aria|guy|jenny|ryan/i.test(v.name)) r -= 2;
        if (/espeak|zarvox|bells|bad news|bahh|boing|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|albert|fred|junior|kathy|ralph|deranged|hysterical|pipe/i.test(v.name)) r += 10;
        return r;
      };
      this.englishVoices = en.sort((a, b) => rank(a) - rank(b));
    };
    load();
    synth.addEventListener?.('voiceschanged', load);
    // 部分瀏覽器永遠不回報語音清單：2 秒後視為「清單不可得」，仍以預設語音嘗試念。
    setTimeout(() => {
      if (!this.voicesLoaded) {
        this.voicesLoaded = true;
        this.englishVoices = [];
        this.voiceListUnavailable = true;
      }
    }, 2000);
  }

  private pumpSpeech(): void {
    if (this.speaking) return;
    const now = performance.now();
    while (this.speechQueue.length > 0 && now - this.speechQueue[0].queuedAt > this.speechMaxAgeMs) {
      this.speechQueue.shift();
    }
    const item = this.speechQueue.shift();
    if (!item) return;

    try {
      const utter = new SpeechSynthesisUtterance(item.text);
      utter.lang = 'en-US';
      const voices = this.englishVoices;
      if (voices.length > 0) {
        // 塔台與機師盡量用不同聲音；只有一個語音時用音高區分。
        const towerVoice = voices[0];
        const pilotVoice = voices.find((v) => v.name !== towerVoice.name && v.lang === towerVoice.lang) ?? voices.find((v) => v.name !== towerVoice.name) ?? towerVoice;
        utter.voice = item.role === 'pilot' ? pilotVoice : towerVoice;
        utter.lang = utter.voice.lang;
      }
      utter.rate = this.speechRate;
      // 兩個聲音不同時音高只微調；同一聲音時拉開差距以區分塔台與機師。
      const sameVoice = voices.length < 2;
      utter.pitch = item.role === 'pilot' ? (sameVoice ? 1.2 : 1.05) : item.role === 'tower' ? (sameVoice ? 0.92 : 0.95) : 1.0;
      utter.volume = 0.45;
      this.speaking = true;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.speechTimer) clearTimeout(this.speechTimer);
        this.speechTimer = null;
        this.radioKey(false);
        this.speaking = false;
        this.pumpSpeech();
      };
      utter.onend = done;
      utter.onerror = done;
      // 保險：onend 沒觸發時（部分瀏覽器的已知問題）自行前進。
      const words = item.text.split(/\s+/).length;
      this.speechTimer = setTimeout(done, (1500 + (words * 420) / this.speechRate) * 1.8);
      // 開口前先「喀」一聲模擬按下通話鍵；念完再一聲放開。
      this.radioKey(true);
      window.speechSynthesis.speak(utter);
    } catch {
      this.speaking = false;
      // Gracefully ignore speech synthesis errors in restricted environments
    }
  }

  /** 無線電按鍵聲：短促帶通雜訊 + 低頻「喀」。press=true 為按下，false 為放開。 */
  private radioKey(press: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseSweep(ctx, now, press ? 0.07 : 0.05, press ? 0.05 : 0.035);
    this.tone(ctx, press ? 1200 : 900, 'square', now, 0.02, 0.025);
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
