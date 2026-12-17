import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Unsubscribe } from '../../core/backend/events';
import { toAppError } from '../../core/errors/app-error';
import { LogApi } from '../../core/log/log-api';
import { PlayerApi } from '../../core/player/player-api';

/** Matches `FLOOR_DB` in `fc_core::audio::spectrum`: band level 0 stands for −70 dBFS, 1 for 0 dBFS. */
const SPECTRUM_FLOOR_DB = -70;
/** Dynamic range shown by a VU needle: −48 dBFS rests at `from`, 0 dBFS reaches `to`. */
const VU_RANGE_DB = 48;
/** Decay factor per 40 ms frame while playing, for damped moving-coil VU meter ballistics. */
const VU_FALL_FACTOR = 0.72;

/**
 * Overall signal strength (0…1) reconstructed from the engine's dB-scaled spectrum bands.
 * Silence or invalid values give 0; full-scale energy gives 1.
 */
export function signalLevel(bands: readonly number[]): number {
  let power = 0;
  for (const raw of bands) {
    if (!Number.isFinite(raw) || raw <= 0) {
      continue;
    }
    const clamped = Math.min(raw, 1);
    const db = SPECTRUM_FLOOR_DB * (1 - clamped);
    const amp = 10 ** (db / 20);
    power += amp * amp;
  }
  if (power <= 0) {
    return 0;
  }
  const db = 10 * Math.log10(power);
  return Math.min(1, Math.max(0, (db + VU_RANGE_DB) / VU_RANGE_DB));
}

/** Fast attack on peaks, smooth decay between frames, immediate return to 0 on silence. */
export function smoothVuLevel(target: number, previous: number): number {
  const clamped = Number.isFinite(target) ? Math.min(Math.max(target, 0), 1) : 0;
  if (clamped <= 0) {
    return 0;
  }
  if (clamped >= previous) {
    return clamped;
  }
  return Math.max(clamped, previous * VU_FALL_FACTOR);
}

/**
 * Reference-counted spectrum feed for this window. Multiple components in the same window
 * (a spectrum bar visualizer and one or more VU needles) share one backend subscription so
 * destroying one never turns off analysis for the others.
 */
@Injectable({ providedIn: 'root' })
export class SpectrumFeed {
  private readonly api = inject(PlayerApi);
  private readonly log = inject(LogApi);

  private readonly listeners = new Set<(bands: readonly number[]) => void>();
  private readonly levelState = signal(0);
  private generation = 0;
  private unsub: Unsubscribe | null = null;

  /** Smoothed VU signal level (0…1); 0 while nothing plays or no consumer is subscribed. */
  readonly level = this.levelState.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.listeners.size > 0) {
        this.listeners.clear();
        this.stop();
      }
    });
  }

  /**
   * Starts receiving spectrum updates until the returned function is called. `onBands` is
   * optional for consumers that only read {@link level}.
   */
  subscribe(onBands?: (bands: readonly number[]) => void): () => void {
    const listener = onBands ?? (() => undefined);
    const first = this.listeners.size === 0;
    this.listeners.add(listener);
    if (first) {
      this.start();
    }
    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stop();
      }
    };
  }

  private start(): void {
    const gen = ++this.generation;
    this.api
      .onSpectrum((bands) => this.handle(bands))
      .then((unsub) => {
        if (this.generation !== gen) {
          unsub();
          return;
        }
        this.unsub = unsub;
        return this.api.setSpectrum(true);
      })
      .catch((e: unknown) => this.report(e));
  }

  private stop(): void {
    this.generation++;
    const unsub = this.unsub;
    this.unsub = null;
    unsub?.();
    this.levelState.set(0);
    this.api.setSpectrum(false).catch((e: unknown) => this.report(e));
  }

  private handle(bands: readonly number[]): void {
    this.levelState.set(smoothVuLevel(signalLevel(bands), this.levelState()));
    for (const listener of this.listeners) {
      listener(bands);
    }
  }

  private report(e: unknown): void {
    const error = toAppError(e);
    this.log.error(`visualizer: ${error.code}: ${error.message}`);
  }
}
