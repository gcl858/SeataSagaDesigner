// Pure Web Audio API procedural sound synthesizer — zero external audio files.

class ShowcaseSoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private lastCueTimes = new Map<string, number>();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      const ctx = this.ensureContext();
      if (ctx) {
        this.playTone({
          freq: 523.25,
          freqEnd: 659.25,
          duration: 0.16,
          gain: 0.045,
          type: 'sine',
        });
      }
    }
  }

  private canFire(cueKey: string, cooldownMs: number): boolean {
    if (!this.enabled) return false;
    const now = performance.now();
    const last = this.lastCueTimes.get(cueKey) ?? 0;
    if (now - last < cooldownMs) return false;
    this.lastCueTimes.set(cueKey, now);
    return true;
  }

  private playTone(opts: {
    freq: number;
    freqEnd?: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
    delay?: number;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.enabled) return;

    const now = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();

    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(opts.freq, now);
    if (opts.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, opts.freqEnd),
        now + opts.duration
      );
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(opts.gain, now + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    osc.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + opts.duration + 0.02);
  }

  public playChapterTransition(): void {
    if (!this.canFire('chapter', 240)) return;
    this.playTone({ freq: 329.63, duration: 0.28, gain: 0.035, type: 'sine', delay: 0 });
    this.playTone({ freq: 493.88, duration: 0.34, gain: 0.03, type: 'triangle', delay: 0.06 });
  }

  public playPulse(step = 0): void {
    if (!this.canFire('pulse', 180)) return;
    const scale = [392.0, 440.0, 523.25, 587.33, 659.25];
    const freq = scale[step % scale.length];
    this.playTone({ freq, freqEnd: freq * 1.04, duration: 0.14, gain: 0.032, type: 'sine' });
  }

  public playFault(): void {
    if (!this.canFire('fault', 350)) return;
    this.playTone({ freq: 220, freqEnd: 155, duration: 0.24, gain: 0.048, type: 'triangle' });
    this.playTone({ freq: 185, freqEnd: 130, duration: 0.28, gain: 0.032, type: 'sawtooth', delay: 0.05 });
  }

  public playCompensate(step = 0): void {
    if (!this.canFire('compensate', 190)) return;
    const descending = [587.33, 493.88, 392.0, 329.63];
    const freq = descending[step % descending.length];
    this.playTone({ freq, freqEnd: freq * 0.94, duration: 0.19, gain: 0.038, type: 'triangle' });
  }

  public playPassTick(index = 0): void {
    if (!this.canFire('pass', 110)) return;
    const base = 523.25 + (index % 7) * 32;
    this.playTone({ freq: base, duration: 0.08, gain: 0.022, type: 'sine' });
  }

  public playUiClick(): void {
    if (!this.canFire('click', 60)) return;
    this.playTone({ freq: 680, freqEnd: 510, duration: 0.05, gain: 0.024, type: 'sine' });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const showcaseSound = new ShowcaseSoundEngine();
