import { TestBed } from '@angular/core/testing';
import { ActionService } from '../../core/actions/action.service';
import { setLanguage } from '../../core/i18n/i18n';
import { LogApi } from '../../core/log/log-api';
import { PlayerApi } from '../../core/player/player-api';
import { PlaylistApi } from '../../core/playlist/playlist-api';
import { SkinApi } from '../../core/skins/skin-api';
import {
  FakeLogApi,
  FakePlayerApi,
  FakePlaylistApi,
  FakeSkinApi,
  PLAYLIST,
  RETRO_SKIN,
  TRACK_STATE,
} from '../../../testing/fake-apis';
import { PlaylistStore } from '../playlist/playlist.store';
import { playerActions } from './player.actions';
import { PlayerStore } from './player.store';
import { SkinnedPlayer } from './skinned-player';

describe('SkinnedPlayer', () => {
  let player: FakePlayerApi;
  let playlist: FakePlaylistApi;
  let el: HTMLElement;
  let opened: number;

  beforeEach(async () => {
    setLanguage('de');
    player = new FakePlayerApi();
    player.snapshot = TRACK_STATE;
    playlist = new FakePlaylistApi();
    playlist.snapshot = PLAYLIST;
    const skins = new FakeSkinApi();
    skins.snapshot = RETRO_SKIN;
    opened = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerApi, useValue: player },
        { provide: PlaylistApi, useValue: playlist },
        { provide: SkinApi, useValue: skins },
        { provide: LogApi, useValue: new FakeLogApi() },
      ],
    });
    TestBed.inject(ActionService).register([
      ...playerActions(TestBed.inject(PlayerStore), TestBed.inject(PlaylistStore)),
      { id: 'app.skins', label: () => 'Skin wählen', run: () => opened++ },
    ]);
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', RETRO_SKIN.player);
    el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(button('Pause')).toBeTruthy());
  });

  afterEach(() => setLanguage('en'));

  function button(label: string): HTMLButtonElement {
    const found = el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (!found) {
      throw new Error(`no button "${label}"`);
    }
    return found;
  }

  function box(element: HTMLElement): string {
    const s = element.style;
    return `${s.left} ${s.top} ${s.width} ${s.height}`;
  }

  it('has the size and background the skin asks for', () => {
    const window = el.querySelector<HTMLElement>('.window');
    expect(window?.style.width).toBe('320px');
    expect(window?.style.height).toBe('440px');
    expect(window?.style.backgroundImage).toBe(
      'url("skin://io.github.krocon.retro/assets/background.png")',
    );
    expect(window?.classList.contains('pixelated')).toBe(true);
  });

  it('puts every component where the skin says', () => {
    expect(box(button('Pause'))).toBe('40px 124px 30px 24px');
    expect(box(el.querySelector<HTMLElement>('input[aria-label="Position"]')!)).toBe(
      '8px 100px 304px 16px',
    );
    expect(box(el.querySelector<HTMLElement>('app-playlist')!)).toBe('10px 166px 300px 264px');
  });

  it('shows the same texts as the standard player', () => {
    const texts = [...el.querySelectorAll('p.text')].map((p) => p.textContent?.trim());
    expect(texts).toEqual(['People', '1:01', 'Wiedergabe läuft', '3:42']);
    const title = el.querySelector<HTMLElement>('p.text');
    expect(title?.style.color).toBe('rgb(93, 255, 122)');
    expect(title?.style.fontSize).toBe('14px');
    expect(el.querySelector('[role=status]')?.textContent?.trim()).toBe('Wiedergabe läuft');
  });

  it('gives a button the pictures of its states and tells whether it is on', () => {
    const play = button('Pause');
    expect(play.classList.contains('pictured')).toBe(true);
    expect(play.style.getPropertyValue('--normal')).toBe(
      'url("skin://io.github.krocon.retro/assets/play.png")',
    );
    expect(play.style.getPropertyValue('--active')).toContain('play-active.png');
    expect(play.style.getPropertyValue('--hover')).toBe('');
    expect(play.classList.contains('active')).toBe(true);
    expect(play.getAttribute('aria-pressed')).toBe('true');
    expect(play.title).toBe('Wiedergabe / Pause (Space)');
  });

  it('shows a button without pictures with its name', () => {
    const stop = button('Stopp');
    expect(stop.classList.contains('pictured')).toBe(false);
    expect(stop.textContent?.trim()).toBe('Stopp');
  });

  it('runs the actions of the app: a skin has no behaviour of its own', async () => {
    button('Pause').click();
    button('Stopp').click();
    button('Skin wählen').click();
    await vi.waitFor(() => expect(player.commands).toEqual(['pause', 'stop']));
    expect(opened).toBe(1);
  });

  it('follows the player: label, state and position', async () => {
    player.emit({ ...TRACK_STATE, status: 'paused', positionMs: 125_000 });
    await vi.waitFor(() => expect(button('Wiedergabe').classList.contains('active')).toBe(false));
    expect(button('Stopp').disabled).toBe(false);
    expect([...el.querySelectorAll('p.text')].map((p) => p.textContent?.trim())).toEqual([
      'People',
      '2:05',
      'Pausiert',
      '3:42',
    ]);
    player.emit({ ...TRACK_STATE, status: 'stopped', positionMs: 0 });
    await vi.waitFor(() => expect(button('Stopp').disabled).toBe(true));
  });

  it('seeks and sets the volume with its sliders', async () => {
    const seek = el.querySelector<HTMLInputElement>('input[aria-label="Position"]')!;
    seek.value = '90000';
    seek.dispatchEvent(new Event('change'));
    const volume = el.querySelector<HTMLInputElement>('input[aria-label="Lautstärke"]')!;
    expect(volume.value).toBe('80');
    volume.value = '20';
    volume.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(player.commands).toEqual(['seek 90000', 'volume 0.20']));
  });

  it('shows an error in place of the status', async () => {
    player.emit({
      ...TRACK_STATE,
      status: 'paused',
      error: { code: 'audio_device', message: 'output stream failed' },
    });
    await vi.waitFor(() =>
      expect(el.querySelector('[role=status]')?.textContent?.trim()).toBe(
        'Das Audio-Ausgabegerät meldet einen Fehler',
      ),
    );
  });

  it('a skin with a stretch line fills a taller window: the playlist grows, the rest stays', async () => {
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', {
      ...RETRO_SKIN.player,
      resize: { stretchX: null, stretchY: 300, maxWidth: null, maxHeight: null },
    });
    const grown = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(grown.querySelector('app-playlist')).toBeTruthy());
    const extra = window.innerHeight - 440;
    expect(extra).toBeGreaterThan(0);
    expect(grown.querySelector<HTMLElement>('.window')?.style.height).toBe(
      `${window.innerHeight}px`,
    );
    // as wide as the skin: only the height has a stretch line
    expect(grown.querySelector<HTMLElement>('.window')?.style.width).toBe('320px');
    expect(grown.querySelector<HTMLElement>('app-playlist')?.style.height).toBe(`${264 + extra}px`);
    expect(grown.querySelector<HTMLElement>('input[type="range"]')?.style.top).toBe('100px');
    // the background: above the line, the line drawn out, below the line
    const slices = [...grown.querySelectorAll<HTMLElement>('.slice')];
    expect(slices.map((slice) => `${slice.style.top} ${slice.style.height}`)).toEqual([
      '0px 300px',
      `300px ${extra + 1}px`,
      `${301 + extra}px 139px`,
    ]);
  });

  it('a spinner that asks for the cover shows it round, over its own picture', async () => {
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', {
      ...RETRO_SKIN.player,
      components: [
        {
          type: 'spinner',
          x: 10,
          y: 10,
          width: 96,
          height: 96,
          action: null,
          source: 'track.cover',
          states: {
            normal: 'assets/label.png',
            hover: null,
            pressed: null,
            active: null,
            disabled: null,
          },
          align: null,
          fontSize: null,
          color: null,
          period: 1800,
        },
      ],
    });
    const page = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(page.querySelector('.spinner.turning')).toBeTruthy());
    const label = page.querySelector<HTMLElement>('.spinner');
    expect(label?.classList.contains('round')).toBe(true);
    expect(label?.style.backgroundImage).toContain('url("cover://');
    expect(label?.style.backgroundImage).toContain('assets/label.png');
    expect(label?.style.animationDuration).toBe('1800ms');
  });

  it('a pack shows a circle of its picture, cut to its window if it has one', () => {
    const pack = {
      type: 'pack' as const,
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      action: null,
      source: null,
      states: {
        normal: 'assets/tape.png',
        hover: null,
        pressed: null,
        active: null,
        disabled: null,
      },
      align: null,
      fontSize: null,
      color: null,
      from: 100,
      to: 40,
      rest: 60,
    };
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', {
      ...RETRO_SKIN.player,
      components: [
        pack,
        { ...pack, x: 120, clip: { x: 0, y: 30, width: 90, height: 40 } },
        { ...pack, x: 230, clip: { x: 0, y: 30, width: 90, height: 40, radius: 20 } },
      ],
    });
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const [whole, cut, pill] = Array.from(page.querySelectorAll<HTMLElement>('.pack-window'));
    expect(whole.style.clipPath).toBe('');
    expect(cut.style.clipPath).toBe('inset(30px 10px 30px 0px)');
    expect(pill.style.clipPath).toBe('inset(30px 10px 30px 0px round 20px)');
    expect(cut.querySelector<HTMLElement>('.pack')?.style.clipPath).toMatch(
      /^circle\(.+px at 50% 50%\)$/,
    );
    expect(cut.querySelector<HTMLElement>('.pack')?.style.backgroundImage).toContain(
      'assets/tape.png',
    );
  });

  it('without its list a skin that has a height for that is cut off above it', async () => {
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', { ...RETRO_SKIN.player, collapsedHeight: 158 });
    const page = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(page.querySelector('app-playlist')).toBeTruthy());
    const grip = page.querySelector<HTMLButtonElement>('button.grip');
    expect(grip?.getAttribute('aria-expanded')).toBe('true');
    expect(page.querySelector<HTMLElement>('.window')?.style.height).toBe('440px');

    fixture.componentRef.setInput('listAway', true);
    await vi.waitFor(() => expect(page.querySelector('app-playlist')).toBeNull());
    // the skin's height without the list, and the grip below it
    expect(page.querySelector<HTMLElement>('.window')?.style.height).toBe('172px');
    expect(page.querySelector('button[aria-label="Pause"]')).toBeTruthy();
    expect(grip?.getAttribute('aria-expanded')).toBe('false');
    expect(grip?.classList.contains('closed')).toBe(true);
  });

  it('a skin without such a height keeps its list and has no grip', async () => {
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', RETRO_SKIN.player);
    fixture.componentRef.setInput('listAway', true);
    const page = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(page.querySelector('app-playlist')).toBeTruthy());
    expect(page.querySelector('button.grip')).toBeNull();
  });

  it('a skin without collapsedHeight but with an app.playlist button toggles an opaque in-screen list without a grip', async () => {
    const toggleBtn = {
      type: 'button' as const,
      action: 'app.playlist',
      x: 10,
      y: 10,
      width: 24,
      height: 24,
      source: null,
      states: null,
      align: null,
      fontSize: null,
      color: null,
    };
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', {
      ...RETRO_SKIN.player,
      components: [...RETRO_SKIN.player!.components, toggleBtn],
    });
    const page = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(page.querySelector('app-playlist.overlay')).toBeTruthy());
    expect(page.querySelector('button.grip')).toBeNull();

    fixture.componentRef.setInput('listAway', true);
    await vi.waitFor(() => expect(page.querySelector('app-playlist')).toBeNull());
    expect(page.querySelector('button.grip')).toBeNull();
  });

  it('a pack with source playlist.position follows the progress of the whole playlist', async () => {
    const packBase = {
      type: 'pack' as const,
      x: 10,
      y: 10,
      width: 240,
      height: 240,
      action: null,
      source: 'playlist.position',
      states: {
        normal: 'assets/tape.png',
        hover: null,
        pressed: null,
        active: null,
        disabled: null,
      },
      align: null,
      fontSize: null,
      color: null,
    };
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', {
      ...RETRO_SKIN.player,
      components: [
        { ...packBase, from: 236, to: 104 },
        { ...packBase, x: 260, from: 104, to: 236 },
      ],
    });
    playlist.emit({
      entries: [
        {
          id: 1,
          path: '/a.flac',
          fileName: 'a.flac',
          meta: { title: 'A', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
        {
          id: 2,
          path: '/b.flac',
          fileName: 'b.flac',
          meta: { title: 'B', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
        {
          id: 3,
          path: '/c.flac',
          fileName: 'c.flac',
          meta: { title: 'C', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
      ],
      currentId: 2,
      repeat: 'off',
      shuffle: false,
    });
    player.emit({
      ...TRACK_STATE,
      track: { ...TRACK_STATE.track!, info: { ...TRACK_STATE.track!.info, durationMs: 100_000 } },
      positionMs: 50_000,
    });
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const packs = () => Array.from(page.querySelectorAll<HTMLElement>('.pack'));

    // Track 2 of 3 at 50 s -> 150 s / 300 s = 50 % -> both reels at diameter 170 px (radius 85 px)
    expect(packs()[0].style.clipPath).toBe('circle(85px at 50% 50%)');
    expect(packs()[1].style.clipPath).toBe('circle(85px at 50% 50%)');

    // Track 1 at 0 s -> 0 % -> left full (radius 118 px), right empty (radius 52 px)
    playlist.emit({
      ...playlist.snapshot,
      entries: [
        {
          id: 1,
          path: '/a.flac',
          fileName: 'a.flac',
          meta: { title: 'A', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
        {
          id: 2,
          path: '/b.flac',
          fileName: 'b.flac',
          meta: { title: 'B', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
        {
          id: 3,
          path: '/c.flac',
          fileName: 'c.flac',
          meta: { title: 'C', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
      ],
      currentId: 1,
    });
    player.emit({
      ...TRACK_STATE,
      track: { ...TRACK_STATE.track!, info: { ...TRACK_STATE.track!.info, durationMs: 100_000 } },
      positionMs: 0,
    });
    fixture.detectChanges();
    expect(packs()[0].style.clipPath).toBe('circle(118px at 50% 50%)');
    expect(packs()[1].style.clipPath).toBe('circle(52px at 50% 50%)');

    // Track 3 at 100 s -> 100 % -> left empty (radius 52 px), right full (radius 118 px)
    playlist.emit({
      ...playlist.snapshot,
      entries: [
        {
          id: 1,
          path: '/a.flac',
          fileName: 'a.flac',
          meta: { title: 'A', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
        {
          id: 2,
          path: '/b.flac',
          fileName: 'b.flac',
          meta: { title: 'B', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
        {
          id: 3,
          path: '/c.flac',
          fileName: 'c.flac',
          meta: { title: 'C', artist: null, album: null, durationMs: 100_000 },
          error: null,
        },
      ],
      currentId: 3,
    });
    player.emit({
      ...TRACK_STATE,
      track: { ...TRACK_STATE.track!, info: { ...TRACK_STATE.track!.info, durationMs: 100_000 } },
      positionMs: 100_000,
    });
    fixture.detectChanges();
    expect(packs()[0].style.clipPath).toBe('circle(52px at 50% 50%)');
    expect(packs()[1].style.clipPath).toBe('circle(118px at 50% 50%)');
  });

  it('a needle with source player.level deflects with the audio signal and keeps analysis on across skin changes', async () => {
    const vuNeedle = {
      type: 'needle' as const,
      x: 200,
      y: 100,
      width: 10,
      height: 48,
      action: null,
      source: 'player.level',
      states: {
        normal: 'assets/pointer.png',
        hover: null,
        pressed: null,
        active: null,
        disabled: null,
      },
      align: null,
      fontSize: null,
      color: null,
      pivotX: 5,
      pivotY: 44,
      from: -48,
      to: 46,
      rest: -48,
    };
    const spectrum = {
      type: 'spectrum' as const,
      x: 20,
      y: 20,
      width: 120,
      height: 24,
      action: null,
      source: null,
      states: null,
      align: null,
      fontSize: null,
      color: '#a31d16',
    };
    const fixture = TestBed.createComponent(SkinnedPlayer);
    fixture.componentRef.setInput('layout', {
      ...RETRO_SKIN.player,
      components: [spectrum, vuNeedle],
    });
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(player.spectrumRequests).toEqual(['on']));

    const needle = () => page.querySelector<HTMLElement>('.needle.meter')!;
    expect(needle().getAttribute('aria-hidden')).toBe('true');
    expect(needle().getAttribute('role')).toBeNull();
    expect(needle().getAttribute('tabindex')).toBeNull();
    expect(needle().style.transform).toBe('rotate(-48deg)');

    // full-scale audio swings the VU needle to `to`
    player.emitSpectrum([0, 0.5, 1, 0.25]);
    fixture.detectChanges();
    expect(needle().style.transform).toBe('rotate(46deg)');

    // pausing drops the needle back to rest
    player.emit({ ...TRACK_STATE, status: 'paused' });
    fixture.detectChanges();
    expect(needle().style.transform).toBe('rotate(-48deg)');

    // resuming and switching to a layout without a spectrum bar keeps the VU needle fed
    player.emit({ ...TRACK_STATE, status: 'playing' });
    fixture.componentRef.setInput('layout', {
      ...RETRO_SKIN.player,
      components: [vuNeedle],
    });
    fixture.detectChanges();
    expect(player.spectrumRequests).toEqual(['on']);
    player.emitSpectrum([0, 0.5, 1, 0.25]);
    fixture.detectChanges();
    expect(needle().style.transform).toBe('rotate(46deg)');

    // switching to a skin without a VU needle turns off spectrum analysis
    fixture.componentRef.setInput('layout', RETRO_SKIN.player);
    fixture.detectChanges();
    await vi.waitFor(() => expect(player.spectrumRequests).toEqual(['on', 'off']));
  });
});
