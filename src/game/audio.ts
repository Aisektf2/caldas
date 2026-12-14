export class GameAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    this.ensureNoiseBuffers();
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.silenceLoops();
    }
    return this.muted;
  }

  silenceLoops(): void {
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
    if (this.sirenGain && this.ctx) {
      this.sirenGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  private ensureLoops(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.engineOsc || !this.engineGain) {
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.start();
    }
    if (!this.sirenOsc || !this.sirenGain) {
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.ctx.destination);
      this.sirenOsc.start();
    }
  }

  updateDrivingLoops(inVehicle: boolean, speed: number, anySiren: boolean, dt: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      this.silenceLoops();
      return;
    }
    this.ensureLoops();

    const now = this.ctx.currentTime;
    if (this.engineOsc && this.engineGain) {
      if (inVehicle) {
        const freq = 52 + Math.min(125, Math.abs(speed) * 3.2);
        this.engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
        this.engineGain.gain.setTargetAtTime(0.032 + Math.min(0.04, Math.abs(speed) * 0.0012), now, 0.08);
      } else {
        this.engineGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }

    if (this.sirenOsc && this.sirenGain) {
      if (anySiren) {
        this.sirenPhase += dt * 4.8;
        const wail = 690 + Math.sin(this.sirenPhase) * 210;
        this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
        this.sirenGain.gain.setTargetAtTime(0.025, now, 0.08);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
  }

  playHorn(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playNpcHonk(distMeters: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (distMeters > 48) return;
    const atten = Math.max(0.15, 1 - distMeters / 48);
    const now = this.ctx.currentTime;
    // Double beep-beep Colombian dual-tone car horn
    const pulses = [
      { start: 0, dur: 0.14 },
      { start: 0.2, dur: 0.2 },
    ];
    for (const p of pulses) {
      for (const freq of [392, 493.88]) {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1150;
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + p.start);
        gain.gain.setValueAtTime(0.036 * atten, now + p.start);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + p.start + p.dur);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + p.start);
        osc.stop(now + p.start + p.dur + 0.01);
      }
    }
  }

  playHijack(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private crashNoiseBuf: AudioBuffer | null = null;
  private thunderNoiseBuf: AudioBuffer | null = null;

  private ensureNoiseBuffers(): void {
    if (!this.ctx) return;
    if (!this.crashNoiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.34);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      this.crashNoiseBuf = buf;
    }
    if (!this.thunderNoiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.7);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
      }
      this.thunderNoiseBuf = buf;
    }
  }

  playCrash(severity: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.ensureNoiseBuffers();
    if (!this.crashNoiseBuf) return;
    const now = this.ctx.currentTime;
    const dur = 0.14 + severity * 0.18;
    const src = this.ctx.createBufferSource();
    src.buffer = this.crashNoiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320 + severity * 520;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.09 + severity * 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, 0, dur);
  }

  playThunder(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.ensureNoiseBuffers();
    if (!this.thunderNoiseBuf) return;
    const now = this.ctx.currentTime;
    const dur = 0.7;
    const src = this.ctx.createBufferSource();
    src.buffer = this.thunderNoiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 140;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, 0, dur);
  }

  playMissionChime(success: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const notes = success ? [523.25, 659.25, 783.99] : [440, 554.37];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const start = this.ctx.currentTime + idx * 0.085;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.07, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.23);
    });
  }
}
