# FLAC Commander

**English** · [Deutsch](README-de.md)

Cross-platform music player for local music libraries: fully interchangeable skins, multiple
independent windows, and a native audio engine in Rust. Its controls follow the Winamp tradition,
while code, architecture, and skin format are built from scratch.

<p align="center">
  <img src="skins/ruby/preview.webp" alt="FLAC Commander with the Ruby skin" width="610"><br>
  <sub>FLAC Commander with the built-in <strong>Ruby</strong> skin</sub>
</p>

**Status: all seven phases of the initial plan are complete.** The app plays playlists from local
files, remembers its state, and can be reshaped with skins – 47 skins are included, from the
"Vinyl" turntable (default) to the "Reel" and "Ruby" tape machines, and custom skins can be
imported as ZIP archives. Playlist and equalizer have their own windows, and tracks transition
gaplessly. Classic Winamp skins can be imported (first step: main window). What remains open and
what has not yet been heard or seen on real hardware is tracked in the
[Roadmap](docs/ROADMAP.md) and [manual tests](docs/MANUAL-TESTS.md).

## What works today

| Area | Status |
| --- | --- |
| Desktop app (Tauri 2 + Angular 22) | launches on macOS (verified); Linux and Windows are built and tested in CI |
| Playback | play, pause, stop, seek, volume, next/previous track, repeat (off/playlist/track), shuffle |
| Playlist | add files via dialog, drag & drop folders and files, or pass them on the command line; title, artist, and duration read from tags |
| Formats | FLAC, MP3, WAV, Ogg Vorbis, Opus, AAC/M4A, ALAC, AIFF – each verified by tests against real files |
| Engine | dedicated thread, lock-free ring buffer, resampling to the device rate, frame-accurate seek, gapless playback |
| Sound | 10-band equalizer with preamp and presets, takes effect immediately |
| Visualizer | spectrum bars in the player and as a skin component; disabled when "Reduce motion" is enabled |
| Resilience | unplayable files are marked and skipped; missing files are marked after restart; losing the audio device pauses playback |
| Skins | switchable at runtime; custom, purely declarative format with full validation; safe ZIP import and export ([SKIN-FORMAT.md](docs/SKIN-FORMAT.md)) |
| Winamp skins | import of classic `.wsz` skins via conversion: main window, buttons, colors – not pixel-exact, not yet tested with real-world skins ([WINAMP-SKINS.md](docs/WINAMP-SKINS.md)) |
| Library | dedicated window: choose a music folder, browse folders, albums as a cover grid, search across folder, album, artist, and title, play immediately or add to playlist – not yet verified in the running app ([ADR 0011](docs/decisions/0011-bibliothek-ohne-datenbank.md)) |
| Windows | playlist, equalizer, library, and skin picker as separate windows; all windows stay in sync via the backend |
| Persisted state | playlist, current track with position, volume, repeat, shuffle, skin, window positions, library folder |
| Keyboard | central action system; playlist operable as a listbox |
| Errors and logging | unified error codes, messages in German and English, log file |

Not yet available: reordering the playlist, multi-select; the library does not support sorting by
year or an "all albums by an artist" view across folders.
Audio output on Windows and Linux has not yet been verified on real hardware.

### Keyboard

| Key | Action |
| --- | --- |
| Space | Play / pause (with no track: open file) |
| V | Stop |
| ← / → | 5 seconds back / forward |
| ↑ / ↓ | Volume up / down |
| Z / B | Previous / next track |
| R / S | Cycle repeat / toggle shuffle |
| ⌘O or Ctrl+O | Add files |
| ⌘L or Ctrl+L | Playlist in its own window / in the main window |
| ⌘E or Ctrl+E | Equalizer window |
| ⌘B or Ctrl+B | Library window |
| ⌘K or Ctrl+K | Choose a skin |
| ⌘0 or Ctrl+0 | Back to the default skin (works in every skin) |
| In playlist: ↑ ↓ Home End | Move selection |
| In playlist: Enter / Del | Play / remove selected track |
| In library: ⌘F or Ctrl+F | Search field; Esc clears the search |
| In library: Tab, Enter | Select tile or track; Enter opens an album or plays a track |

## Prerequisites

- Node.js 22.22+ or 24.15+, pnpm 10
- Rust 1.93+ (stable)
- `cmake` and a C compiler (for libopus; without them, use `--no-default-features` to build without Opus)
- Linux additionally: `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev
  libssl-dev libasound2-dev`

## Getting started

```bash
pnpm install
```

```bash
pnpm dev
```

Run all checks (format, lint, tests, build – frontend and Rust):

```bash
pnpm check
```

Open files or folders directly in the app, or play a file through the engine without the app:

```bash
pnpm tauri dev -- -- --volume 0.3 "path/to/an/album"
```

```bash
cargo run -p fc-core --example play -- "path/to/file.flac" --seconds 10 --volume 0.3
```

More details in [DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Documentation

*(Currently written in German.)*

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) – layers, data flows, dependencies
- [AUDIO-ENGINE.md](docs/AUDIO-ENGINE.md) – audio architecture and threading
- [SKIN-FORMAT.md](docs/SKIN-FORMAT.md) – the skin format and how to build a skin
- [WINAMP-SKINS.md](docs/WINAMP-SKINS.md) – classic skins: analysis and import status
- [SECURITY.md](docs/SECURITY.md) – security model, skin import
- [ROADMAP.md](docs/ROADMAP.md) – phases and milestones
- [RISKS.md](docs/RISKS.md) – technical risks and open decisions
- [MANUAL-TESTS.md](docs/MANUAL-TESTS.md) – what can only be verified on real hardware
- [decisions/](docs/decisions) – architecture decision records (ADRs)
- [best-practices.md](docs/best-practices.md) – binding rules for code in this repo

## License

[MIT](LICENSE) © 2026 Marc Kronberg. Dependencies keep their own licenses (Symphonia: MPL-2.0, see [RISKS.md](docs/RISKS.md) R11).
