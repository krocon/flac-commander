import { TestBed } from '@angular/core/testing';
import { LogApi } from '../../core/log/log-api';
import { PlayerApi } from '../../core/player/player-api';
import { FakeLogApi, FakePlayerApi } from '../../../testing/fake-apis';
import { signalLevel, smoothVuLevel, SpectrumFeed } from './spectrum-feed';

describe('SpectrumFeed', () => {
  it('computes a monotonic signal level in 0..1 from dB-scaled bands', () => {
    expect(signalLevel([])).toBe(0);
    expect(signalLevel([0, 0, 0, 0])).toBe(0);
    expect(signalLevel([Number.NaN, -1, 0])).toBe(0);
    expect(signalLevel([1])).toBe(1);

    const quiet = signalLevel([0.5]);
    const medium = signalLevel([0.7]);
    const loud = signalLevel([0.9]);
    expect(quiet).toBeGreaterThan(0);
    expect(medium).toBeGreaterThan(quiet);
    expect(loud).toBeGreaterThan(medium);
    expect(loud).toBeLessThanOrEqual(1);

    // broadband energy across several bands registers louder than a single band
    expect(signalLevel([0.6, 0.6, 0.6, 0.6, 0.6, 0.6])).toBeGreaterThan(signalLevel([0.6]));
  });

  it('attacks immediately, decays smoothly while playing, and drops to 0 on silence', () => {
    expect(smoothVuLevel(0.8, 0.2)).toBe(0.8);
    expect(smoothVuLevel(0.2, 0.8)).toBeCloseTo(0.8 * 0.72, 5);
    expect(smoothVuLevel(0.7, 0.8)).toBe(0.7);
    expect(smoothVuLevel(0, 0.8)).toBe(0);
  });

  it('shares one backend subscription across multiple consumers until the last leaves', async () => {
    const api = new FakePlayerApi();
    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerApi, useValue: api },
        { provide: LogApi, useValue: new FakeLogApi() },
      ],
    });
    const feed = TestBed.inject(SpectrumFeed);
    const seenA: number[] = [];
    const seenB: number[] = [];

    const stopA = feed.subscribe((bands) => seenA.push(bands.length));
    const stopB = feed.subscribe((bands) => seenB.push(bands.length));
    await vi.waitFor(() => expect(api.spectrumRequests).toEqual(['on']));
    expect(api.spectrumHandlers.size).toBe(1);

    api.emitSpectrum([0, 0.5, 1, 0.25]);
    expect(seenA).toEqual([4]);
    expect(seenB).toEqual([4]);
    expect(feed.level()).toBe(1);

    // removing one consumer keeps the backend analysis active for the other
    stopA();
    expect(api.spectrumRequests).toEqual(['on']);
    expect(api.spectrumHandlers.size).toBe(1);

    api.emitSpectrum([0.5, 0.5, 0.5, 0.5]);
    expect(seenA).toEqual([4]);
    expect(seenB).toEqual([4, 4]);
    expect(feed.level()).toBeGreaterThan(0);

    // removing the last consumer turns off analysis and resets the level
    stopB();
    await vi.waitFor(() => expect(api.spectrumRequests).toEqual(['on', 'off']));
    expect(api.spectrumHandlers.size).toBe(0);
    expect(feed.level()).toBe(0);
  });
});
