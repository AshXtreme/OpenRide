/**
 * Real-time telemetry inputs fed into the procedural motorcycle engine synthesizer.
 */
export interface EngineSoundParams {
  /** Signed forward bike speed in meters/second. */
  speed: number;
  /** Reference normal top speed in meters/second. */
  maxSpeed?: number;
  /** Whether nitro boost (`Shift`) is active. */
  isBoosting?: boolean;
  /** Whether handbrake drift (`Space`) is active. */
  isDrifting?: boolean;
  /** Whether throttle is currently held. */
  throttle?: boolean;
}

/** 6-speed motorcycle gear speed bands (normalized fractions of `maxSpeed`). */
const GEAR_THRESHOLDS = [0.18, 0.34, 0.52, 0.71, 0.88, 1.4] as const;

/**
 * Zero-asset procedural Web Audio API motorcycle engine & wind synthesizer.
 *
 * Signal path:
 * - **Engine:** Sawtooth fundamental + triangle sub-octave -> low-pass filter -> engine gain
 * - **Wind:** Looping procedural white noise buffer -> speed-scaled band-pass filter -> wind gain
 * - Both sum into a click-free master gain node controlled by `setMuted()`.
 */
export class EngineSound {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private sawOsc: OscillatorNode | null = null;
  private triOsc: OscillatorNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private initialized = false;
  private muted = false;
  private disposed = false;

  /**
   * Lazily constructs the Web Audio graph. Safe to call repeatedly and from
   * user gesture handlers (`keydown`, `pointerdown`, button click).
   */
  unlock(): void {
    if (this.disposed) {
      return;
    }

    if (!this.initialized) {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        return;
      }

      try {
        const ctx = new AudioCtx();
        const masterGain = ctx.createGain();
        masterGain.gain.value = this.muted ? 0 : 0.22;
        masterGain.connect(ctx.destination);

        // Engine oscillator bank (sawtooth bark + triangle sub-rumble).
        const engineFilter = ctx.createBiquadFilter();
        engineFilter.type = 'lowpass';
        engineFilter.frequency.value = 260;
        engineFilter.Q.value = 2.6;

        const engineGain = ctx.createGain();
        engineGain.gain.value = 0.2;

        const sawOsc = ctx.createOscillator();
        sawOsc.type = 'sawtooth';
        sawOsc.frequency.value = 54;

        const triOsc = ctx.createOscillator();
        triOsc.type = 'triangle';
        triOsc.frequency.value = 27;

        const triMix = ctx.createGain();
        triMix.gain.value = 0.65;

        sawOsc.connect(engineFilter);
        triOsc.connect(triMix);
        triMix.connect(engineFilter);
        engineFilter.connect(engineGain);
        engineGain.connect(masterGain);

        sawOsc.start();
        triOsc.start();

        // Procedural 2-second white noise buffer for speed-scaled wind rush.
        const bufferSize = ctx.sampleRate * 2;
        const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          output[i] = Math.random() * 2 - 1;
        }

        const windSource = ctx.createBufferSource();
        windSource.buffer = noiseBuffer;
        windSource.loop = true;

        const windFilter = ctx.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.frequency.value = 280;
        windFilter.Q.value = 0.7;

        const windGain = ctx.createGain();
        windGain.gain.value = 0;

        windSource.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(masterGain);
        windSource.start();

        this.ctx = ctx;
        this.masterGain = masterGain;
        this.engineGain = engineGain;
        this.engineFilter = engineFilter;
        this.sawOsc = sawOsc;
        this.triOsc = triOsc;
        this.windSource = windSource;
        this.windFilter = windFilter;
        this.windGain = windGain;
        this.initialized = true;
      } catch (error) {
        console.warn('[OpenRide audio] Web Audio initialization skipped:', error);
        return;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Browsers may reject resume until an explicit user gesture fires.
      });
    }
  }

  /**
   * Smoothly enables or mutes master audio output without clicks or pops.
   */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.22,
        this.ctx.currentTime,
        0.03
      );
    }
  }

  /**
   * Updates engine RPM pitch, filter brightness, exhaust volume, and wind rush
   * smoothly from current bike speed and input state.
   */
  update({
    speed,
    maxSpeed = 42,
    isBoosting = false,
    isDrifting = false,
    throttle = false,
  }: EngineSoundParams): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    const speedNorm = Math.min(Math.abs(speed) / Math.max(maxSpeed, 1), 1.4);

    // Compute simulated 6-speed gear RPM ratio in [0, 1].
    let gear = 0;
    let gearMin = 0;
    for (let i = 0; i < GEAR_THRESHOLDS.length; i++) {
      if (speedNorm <= GEAR_THRESHOLDS[i] || i === GEAR_THRESHOLDS.length - 1) {
        gear = i;
        break;
      }
      gearMin = GEAR_THRESHOLDS[i];
    }
    const gearMax = GEAR_THRESHOLDS[gear];
    const inGear = Math.min(
      Math.max((speedNorm - gearMin) / Math.max(gearMax - gearMin, 0.05), 0),
      1
    );

    const idleFreq = 46;
    const boostBonus = isBoosting ? 36 : 0;
    const driftRevBonus = isDrifting ? 18 : 0;
    const throttleBonus = throttle ? 12 : 0;
    const gearBase = gear * 12;

    const engineFreq =
      idleFreq + gearBase + inGear * 92 + throttleBonus + driftRevBonus + boostBonus;

    this.sawOsc?.frequency.setTargetAtTime(engineFreq, now, 0.045);
    this.triOsc?.frequency.setTargetAtTime(engineFreq * 0.5, now, 0.045);

    const filterCutoff =
      230 +
      inGear * 520 +
      speedNorm * 420 +
      (throttle ? 240 : 0) +
      (isBoosting ? 480 : 0);
    this.engineFilter?.frequency.setTargetAtTime(filterCutoff, now, 0.05);

    const engineVol =
      0.16 +
      speedNorm * 0.14 +
      (throttle ? 0.1 : 0) +
      (isBoosting ? 0.1 : 0);
    this.engineGain?.gain.setTargetAtTime(
      Math.min(engineVol, 0.52),
      now,
      0.05
    );

    // Wind noise grows quadratically with speed and stays silent while parked.
    const clampedWindNorm = Math.min(speedNorm, 1.3);
    const windVol = clampedWindNorm * clampedWindNorm * 0.24;
    const windFreq = 260 + clampedWindNorm * 1450;
    this.windGain?.gain.setTargetAtTime(windVol, now, 0.06);
    this.windFilter?.frequency.setTargetAtTime(windFreq, now, 0.06);
  }

  /**
   * Stops oscillators and releases the underlying `AudioContext`.
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    try {
      this.sawOsc?.stop();
      this.triOsc?.stop();
      this.windSource?.stop();
    } catch {
      // Nodes may already be stopped if context failed to start.
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors during teardown.
      });
    }
    this.ctx = null;
    this.initialized = false;
  }
}

/** Shared singleton engine synthesizer instance for OpenRide. */
export const engineSound = new EngineSound();
