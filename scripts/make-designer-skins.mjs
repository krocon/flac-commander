#!/usr/bin/env node
// Draws the built-in skins "Hi-Fi", "Neon", "Tape", "Vinyl" and "Panel" (skins/hifi, … skins/panel).
//
// Every picture is original artwork described below as HTML and CSS, rendered by a headless
// Chrome at twice the size and cut into the files a skin needs. Nothing is copied from another
// player. The results are committed; this script only runs when a design changes:
//
//   node scripts/make-designer-skins.mjs            # writes skins/<name>/
//   node scripts/make-designer-skins.mjs --mock DIR # also writes DIR/<name>.png, the skin "in use"
//
// CHROME=/path/to/chrome overrides the browser.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCALE = 2;
const CHROME =
  process.env.CHROME ??
  [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find(existsSync);

const CWEBP = ['/opt/homebrew/bin/cwebp', '/usr/local/bin/cwebp', '/usr/bin/cwebp'].find(existsSync);

// ---------------------------------------------------------------- icons (24 × 24, currentColor)

const filled = (d) => `<svg viewBox="0 0 24 24"><path fill="currentColor" d="${d}"/></svg>`;
const stroked = (d, extra = '') =>
  `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${extra}</svg>`;

const ICON = {
  previous: filled('M6 5h2.6v14H6zM19 5v14l-9.4-7z'),
  next: filled('M15.4 5H18v14h-2.6zM5 5l9.4 7L5 19z'),
  play: filled('M7.5 4.5v15L20 12z'),
  pause: filled('M6.5 5h4v14h-4zM13.5 5h4v14h-4z'),
  stop: filled('M6.5 6.5h11v11h-11z'),
  open: filled('M12 5l7.5 9h-15zM4.5 16.5h15V19h-15z'),
  repeat: stroked('M6 11v-1a3 3 0 0 1 3-3h9M18 13v1a3 3 0 0 1-3 3H6M15.5 4.5 18 7l-2.5 2.5M8.5 14.5 6 17l2.5 2.5'),
  shuffle: stroked(
    'M4 7h3c2.2 0 3.2 1.2 4.3 3l1.4 4c1.1 1.8 2.1 3 4.3 3h3M4 17h3c1.6 0 2.6-.6 3.5-1.7M13.5 8.7c.9-1.1 1.9-1.7 3.5-1.7h3M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5',
  ),
  equalizer: stroked(
    'M7 4v16M12 4v16M17 4v16',
    '<g fill="currentColor"><circle cx="7" cy="9" r="2.6"/><circle cx="12" cy="15" r="2.6"/><circle cx="17" cy="8" r="2.6"/></g>',
  ),
  skins: filled('M12 3.2c3.2 3.8 5.8 7 5.8 10.2a5.8 5.8 0 0 1-11.6 0c0-3.2 2.6-6.4 5.8-10.2z'),
  library: filled('M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z'),
  none: '',
  list: filled('M4 5.5h2.5V8H4zM9 5.5h11V8H9zM4 10.75h2.5v2.5H4zM9 10.75h11v2.5H9zM4 16h2.5v2.5H4zM9 16h11v2.5H9z'),
};

// ---------------------------------------------------------------- the designs
//
// A design is a window of fixed size with: `css` and `art` (the face without buttons), `buttons`
// (drawn once per state and cut out), and `components` (everything the app draws itself).
// A button's rectangle is larger than its visible face by `pad`, so shadows and glows fit in.

const button = (action, icon, x, y, width, height, look, more = {}) => ({
  action,
  icon,
  x,
  y,
  width,
  height,
  look,
  ...more,
});
const PLAY = { activeIcon: 'pause', toggle: true };

/**
 * The tape of a cassette: wound off the left hub and on to the right one as the track goes
 * on, and seen only through `window` (in the coordinates of the skin).
 */
const cassettePacks = (window, hubs, big, small) =>
  hubs.map(([cx, cy], n) => {
    const x = Math.round(cx - big / 2);
    const y = Math.round(cy - big / 2);
    const left = Math.max(window.x, x);
    const top = Math.max(window.y, y);
    const width = Math.min(window.x + window.width, x + big) - left;
    const height = Math.min(window.y + window.height, y + big) - top;
    const radius = window.radius ? { radius: Math.min(window.radius, Math.floor(Math.min(width, height) / 2)) } : {};
    return { name: n === 0 ? 'tape-left' : 'tape-right', x, y, width: big, height: big, from: n === 0 ? big : small, to: n === 0 ? small : big, clip: { x: left - x, y: top - y, width, height, ...radius }, html: '<div class="wound"></div>' };
  });
const TOGGLE = { toggle: true };

const hifi = {
  folder: 'hifi',
  manifest: {
    id: 'io.github.krocon.hifi',
    name: 'Hi-Fi',
    description: 'Brushed aluminium, turned knobs and an amber display: a receiver from the rack.',
    theme: {
      background: '#191612',
      surface: '#0e0c09',
      surfaceRaised: '#27221a',
      foreground: '#f3e8d2',
      muted: '#b3a385',
      accent: '#ffb000',
      accentContrast: '#1a1200',
      border: '#4a4132',
      ok: '#8fd98a',
      danger: '#ff9b85',
      focus: '#7fc4ff',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      fontMono: 'Menlo, Consolas, monospace',
      radius: 2,
    },
  },
  width: 400,
  height: 528,
  pad: 4,
  css: `
    body {
      background:
        repeating-linear-gradient(0deg, rgba(255,255,255,.16) 0 .5px, rgba(0,0,0,.05) .5px 1px, transparent 1px 2.5px),
        linear-gradient(90deg, rgba(0,0,0,.10), transparent 12%, transparent 88%, rgba(0,0,0,.10)),
        linear-gradient(180deg, #dfe2e5 0%, #c6cace 28%, #b3b7bc 62%, #cdd1d5 100%);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.9), inset 0 -1px 0 rgba(0,0,0,.35);
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
    }
    .glass {
      position: absolute; border-radius: 4px;
      background: linear-gradient(118deg, rgba(255,255,255,.07) 0 34%, transparent 34.4%), linear-gradient(#0a0907, #13100b);
      box-shadow: inset 0 2px 7px #000, inset 0 0 0 1px #000, 0 1px 0 rgba(255,255,255,.85), 0 -1px 0 rgba(0,0,0,.3);
    }
    .well { position: absolute; border-radius: 3px; background: #0e0c09;
      box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.85), 0 -1px 0 rgba(0,0,0,.3); }
    .slot { position: absolute; border-radius: 3px; background: #2a2c2f;
      box-shadow: inset 0 1px 2px #000, 0 1px 0 rgba(255,255,255,.8); }
    .engraved { position: absolute; font-size: 7.5px; font-weight: 600; letter-spacing: .22em; color: #4d5157;
      text-shadow: 0 1px 0 rgba(255,255,255,.75); white-space: nowrap; }
    .face { color: #2a2d32; }
    .face svg { width: 46%; height: 46%; }
    .round { border-radius: 50%;
      background: conic-gradient(from 20deg, #f6f7f8, #a4a8ad, #eef0f1, #979ba0, #f6f7f8, #a4a8ad, #eef0f1, #979ba0, #f6f7f8);
      box-shadow: 0 2px 3px rgba(0,0,0,.5), 0 0 0 1px #6c7076, inset 0 0 0 1px rgba(255,255,255,.7), inset 0 0 0 5px rgba(255,255,255,.12); }
    .key { border-radius: 3px; background: linear-gradient(#f4f5f6, #c2c6ca);
      box-shadow: 0 1px 2px rgba(0,0,0,.55), 0 0 0 1px #74787e, inset 0 1px 0 #fff; }
    .key svg { width: 15px; height: 15px; }
    .key.led svg { margin-top: 6px; }
    .key.led::before { content: ''; position: absolute; top: 4px; left: 50%; width: 12px; height: 3px; margin-left: -6px;
      border-radius: 2px; background: #6a5a38; box-shadow: inset 0 1px 1px rgba(0,0,0,.6); }
    .hover .face { filter: brightness(1.07); }
    .pressed .round { filter: brightness(.92);
      box-shadow: 0 0 1px rgba(0,0,0,.6), 0 0 0 1px #5a5e64, inset 0 2px 5px rgba(0,0,0,.4); }
    .pressed .key { background: linear-gradient(#c9cdd1, #dcdfe2);
      box-shadow: 0 0 0 1px #5a5e64, inset 0 2px 3px rgba(0,0,0,.35); }
    .pressed .face svg { transform: translateY(1px); }
    .active .round { color: #b85c00;
      box-shadow: 0 2px 3px rgba(0,0,0,.5), 0 0 0 1px #6c7076, 0 0 0 3px rgba(255,176,0,.9), inset 0 0 0 1px rgba(255,255,255,.7); }
    .active .key.led::before { background: #ffb000; box-shadow: 0 0 5px 1px rgba(255,160,0,.9); }
  `,
  art: `
    <div class="glass" style="left:14px;top:14px;width:372px;height:112px"></div>
    <div class="slot" style="left:12px;top:136px;width:376px;height:14px"></div>
    <div class="engraved" style="left:282px;top:168px">VOLUME</div>
    <div class="slot" style="left:280px;top:182px;width:108px;height:14px"></div>
    <div class="engraved" style="left:176px;top:233px">LOSSLESS · STEREO</div>
    <div class="well" style="left:14px;top:262px;width:372px;height:252px"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 14, 166, 48, 48, 'round'),
    button('player.togglePlay', 'play', 64, 160, 60, 60, 'round', PLAY),
    button('player.stop', 'stop', 126, 166, 48, 48, 'round'),
    button('player.next', 'next', 176, 166, 48, 48, 'round'),
    button('player.open', 'open', 226, 166, 48, 48, 'round'),
    button('player.repeat', 'repeat', 14, 222, 50, 34, 'key led', TOGGLE),
    button('player.shuffle', 'shuffle', 66, 222, 50, 34, 'key led', TOGGLE),
    button('window.equalizer', 'equalizer', 118, 222, 50, 34, 'key led', TOGGLE),
    button('app.playlist', 'list', 286, 222, 50, 34, 'key led', TOGGLE),
    button('app.skins', 'skins', 338, 222, 50, 34, 'key'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 28, y: 22, width: 344, height: 22, fontSize: 15, color: '#ffb000' },
    { type: 'text', source: 'track.artist', x: 28, y: 44, width: 344, height: 16, fontSize: 12, color: '#d09324' },
    { type: 'time', source: 'position', x: 28, y: 70, width: 112, height: 44, fontSize: 32, color: '#ffb000' },
    { type: 'spectrum', x: 150, y: 76, width: 140, height: 34, color: '#ffb000' },
    { type: 'text', source: 'player.status', x: 296, y: 78, width: 76, height: 14, fontSize: 10, align: 'right', color: '#d09324' },
    { type: 'time', source: 'duration', x: 296, y: 96, width: 76, height: 14, fontSize: 11, align: 'right', color: '#d09324' },
    { type: 'seekbar', x: 14, y: 138, width: 372, height: 10 },
    { type: 'volume', x: 282, y: 184, width: 104, height: 10 },
    { type: 'playlist', x: 18, y: 266, width: 364, height: 244 },
  ],
};

const neon = {
  folder: 'neon',
  manifest: {
    id: 'io.github.krocon.neon',
    name: 'Neon',
    description: 'Glowing tubes over a night-time grid: cyan, magenta and a setting sun.',
    theme: {
      background: '#120826',
      surface: '#0d0620',
      surfaceRaised: '#25123f',
      foreground: '#f6edff',
      muted: '#b9a3da',
      accent: '#ff5fdc',
      accentContrast: '#1c0322',
      border: '#56308a',
      ok: '#6ff0b0',
      danger: '#ff9a9a',
      focus: '#5ff4ff',
      fontFamily: '"Avenir Next", "Segoe UI", "Helvetica Neue", sans-serif',
      fontMono: 'Menlo, Consolas, monospace',
      radius: 8,
    },
  },
  width: 380,
  height: 540,
  pad: 5,
  css: `
    body { background: radial-gradient(130% 55% at 50% 0%, #43177a 0%, #1d0c3c 55%, #0e0620 100%); }
    .floor { position: absolute; left: -60%; top: 150px; width: 220%; height: 260px; opacity: .34;
      background:
        repeating-linear-gradient(90deg, #ff5fdc 0 1.5px, transparent 1.5px 34px),
        repeating-linear-gradient(0deg, #ff5fdc 0 1.5px, transparent 1.5px 30px);
      transform: perspective(170px) rotateX(58deg); transform-origin: 50% 0;
      -webkit-mask-image: linear-gradient(#000 0%, transparent 78%); }
    .horizon { position: absolute; left: 0; top: 149px; width: 100%; height: 2px;
      background: linear-gradient(90deg, transparent, #5ff4ff 20%, #fff 50%, #5ff4ff 80%, transparent);
      box-shadow: 0 0 10px 1px rgba(95,244,255,.7); opacity: .0; }
    .panel { position: absolute; border-radius: 12px; overflow: hidden;
      background: linear-gradient(180deg, #0d0620, #150a30);
      box-shadow: 0 0 0 1.5px rgba(95,244,255,.75), 0 0 14px rgba(95,244,255,.45), inset 0 0 26px rgba(0,0,0,.8); }
    .panel.list { background: #0d0620; box-shadow: 0 0 0 1.5px rgba(255,95,220,.7), 0 0 14px rgba(255,95,220,.4); }
    .sun { position: absolute; right: 16px; top: 22px; width: 92px; height: 92px; border-radius: 50%; opacity: .9;
      background: linear-gradient(180deg, #ffe14d 0%, #ff8a3d 45%, #ff3fa4 100%);
      -webkit-mask-image: linear-gradient(#000 0 50%, transparent 50% 54%, #000 54% 62%, transparent 62% 67%, #000 67% 74%, transparent 74% 80%, #000 80% 86%, transparent 86% 93%, #000 93%);
      filter: drop-shadow(0 0 10px rgba(255,95,160,.6)); }
    .groove { position: absolute; border-radius: 10px; background: rgba(13,6,32,.9);
      box-shadow: 0 0 0 1px rgba(95,244,255,.35); }
    .face { color: #5ff4ff; }
    .face svg { width: 52%; height: 52%; filter: drop-shadow(0 0 3px rgba(95,244,255,.8)); }
    .tile { border-radius: 11px; background: rgba(18,8,40,.9);
      box-shadow: inset 0 0 0 1.5px #5ff4ff, inset 0 0 9px rgba(95,244,255,.35), 0 0 5px rgba(95,244,255,.55); }
    .tile.small svg { width: 17px; height: 17px; }
    .orb { border-radius: 50%; color: #1c0322; background: linear-gradient(160deg, #ffe14d 0%, #ff7a4d 45%, #ff3fb4 100%);
      box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.55), 0 0 6px rgba(255,95,200,.9); }
    .orb svg { width: 48%; height: 48%; filter: none; }
    .hover .tile { color: #fff; background: rgba(40,20,80,.95);
      box-shadow: inset 0 0 0 1.5px #b5fbff, inset 0 0 12px rgba(95,244,255,.6), 0 0 5px rgba(95,244,255,.9); }
    .hover .orb { filter: brightness(1.12) saturate(1.1); }
    .pressed .tile { color: #0d0620; background: #5ff4ff; box-shadow: 0 0 5px rgba(95,244,255,.9); }
    .pressed .tile svg { filter: none; }
    .pressed .orb { filter: brightness(.85); box-shadow: inset 0 2px 5px rgba(0,0,0,.4), 0 0 3px rgba(255,95,200,.9); }
    .active .tile { color: #ff5fdc; background: rgba(48,8,48,.95);
      box-shadow: inset 0 0 0 1.5px #ff5fdc, inset 0 0 12px rgba(255,95,220,.55), 0 0 5px rgba(255,95,220,.9); }
    .active .tile svg { filter: drop-shadow(0 0 3px rgba(255,95,220,.9)); }
    .active .orb { box-shadow: inset 0 0 0 1.5px #fff, 0 0 5px 1px rgba(255,225,77,.95); }
  `,
  art: `
    <div class="floor"></div>
    <div class="panel" style="left:14px;top:14px;width:352px;height:118px"><div class="sun"></div></div>
    <div class="groove" style="left:11px;top:142px;width:358px;height:14px"></div>
    <div class="groove" style="left:165px;top:249px;width:100px;height:14px"></div>
    <div class="panel list" style="left:14px;top:290px;width:352px;height:236px"></div>
  `,
  buttons: [
    button('player.stop', 'stop', 57, 174, 50, 50, 'tile'),
    button('player.previous', 'previous', 107, 174, 50, 50, 'tile'),
    button('player.togglePlay', 'play', 157, 166, 66, 66, 'orb', PLAY),
    button('player.next', 'next', 223, 174, 50, 50, 'tile'),
    button('player.open', 'open', 273, 174, 50, 50, 'tile'),
    button('player.repeat', 'repeat', 9, 236, 50, 40, 'tile small', TOGGLE),
    button('player.shuffle', 'shuffle', 59, 236, 50, 40, 'tile small', TOGGLE),
    button('window.equalizer', 'equalizer', 109, 236, 50, 40, 'tile small', TOGGLE),
    button('app.playlist', 'list', 271, 236, 50, 40, 'tile small', TOGGLE),
    button('app.skins', 'skins', 321, 236, 50, 40, 'tile small'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 28, y: 24, width: 232, height: 22, fontSize: 16, color: '#f6edff' },
    { type: 'text', source: 'track.artist', x: 28, y: 46, width: 232, height: 16, fontSize: 12, color: '#5ff4ff' },
    { type: 'time', source: 'position', x: 28, y: 72, width: 108, height: 40, fontSize: 30, color: '#ff5fdc' },
    { type: 'spectrum', x: 144, y: 82, width: 112, height: 28, color: '#5ff4ff' },
    { type: 'text', source: 'player.status', x: 28, y: 112, width: 150, height: 14, fontSize: 10, color: '#b9a3da' },
    { type: 'time', source: 'duration', x: 190, y: 112, width: 66, height: 14, fontSize: 10, align: 'right', color: '#b9a3da' },
    { type: 'seekbar', x: 14, y: 145, width: 352, height: 8 },
    { type: 'volume', x: 168, y: 252, width: 94, height: 8 },
    { type: 'playlist', x: 20, y: 296, width: 340, height: 224 },
  ],
};

const hub = (name, x, y) => ({
  name,
  x,
  y,
  width: 30,
  height: 30,
  period: 2600,
  html: '<div class="hub" style="left:0;top:0"><i></i><i></i><i></i></div>',
});

const tape = {
  folder: 'tape',
  manifest: {
    id: 'io.github.krocon.tape',
    name: 'Tape',
    description: 'A cassette deck in cream and orange: paper label, piano keys and two reels.',
    theme: {
      background: '#e7dbc0',
      surface: '#f7f0df',
      surfaceRaised: '#fffaf0',
      foreground: '#2a2018',
      muted: '#655440',
      accent: '#a83410',
      accentContrast: '#fff8ec',
      border: '#b6a583',
      ok: '#1f6b3a',
      danger: '#a3231b',
      focus: '#1f5fbf',
      fontFamily: '"American Typewriter", "Courier New", Courier, serif',
      fontMono: '"American Typewriter", "Courier New", Courier, monospace',
      radius: 3,
    },
  },
  width: 400,
  height: 540,
  pad: 2,
  css: `
    body { background:
        radial-gradient(120% 80% at 50% 0%, rgba(255,255,255,.35), transparent 60%),
        linear-gradient(#efe5cd, #e1d3b3);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.9), inset 0 -1px 0 rgba(0,0,0,.25);
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .stripes { position: absolute; left: 0; top: 34px; width: 100%; height: 30px;
      background: linear-gradient(#d9541e 0 33.3%, #e9a23b 33.3% 66.6%, #6b3a22 66.6%); }
    .shell { position: absolute; left: 30px; top: 14px; width: 340px; height: 156px; border-radius: 9px;
      background: linear-gradient(#34322f, #24221f);
      box-shadow: 0 3px 6px rgba(60,40,10,.45), inset 0 1px 0 rgba(255,255,255,.22), inset 0 0 0 1px #151412; }
    .screw { position: absolute; width: 9px; height: 9px; border-radius: 50%;
      background: radial-gradient(circle at 35% 30%, #cfcfcf, #6d6d6d 70%); box-shadow: 0 0 0 1px #111; }
    .screw::after { content: ''; position: absolute; left: 1px; right: 1px; top: 4px; height: 1px; background: #2a2a2a; transform: rotate(40deg); }
    .label { position: absolute; left: 20px; top: 10px; width: 300px; height: 70px; border-radius: 4px; background: #f7f0df;
      box-shadow: inset 0 0 0 1px rgba(120,90,40,.35), 0 1px 0 rgba(0,0,0,.4); overflow: hidden; }
    .label::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 7px;
      background: linear-gradient(90deg, #d9541e 0 62%, #e9a23b 62% 84%, #6b3a22 84%); }
    .label::after { content: ''; position: absolute; left: 10px; right: 10px; top: 36px; height: 30px;
      background: repeating-linear-gradient(#0000 0 21px, rgba(120,90,40,.3) 21px 22px); }
    .side { position: absolute; right: 9px; bottom: 5px; font-size: 8px; font-weight: 700; letter-spacing: .15em; color: #a83410; }
    .window { position: absolute; left: 62px; top: 88px; width: 216px; height: 50px; border-radius: 6px; overflow: hidden;
      background: linear-gradient(#1a1410, #0f0c0a); box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.18); }
    .window::after { content: ''; position: absolute; inset: 0; background: linear-gradient(115deg, rgba(255,255,255,.13) 0 30%, transparent 30.5%); }
    .hub { position: absolute; width: 30px; height: 30px; border-radius: 50%; background: #efe7d6;
      box-shadow: inset 0 0 0 3px #efe7d6, inset 0 0 0 9px #17120e, 0 0 0 1px #17120e; }
    .hub i { position: absolute; left: 13px; top: 2px; width: 4px; height: 26px; background: linear-gradient(#efe7d6 0 7px, transparent 7px 19px, #efe7d6 19px); }
    .hub i:nth-child(2) { transform: rotate(60deg); } .hub i:nth-child(3) { transform: rotate(120deg); }
    .feet { position: absolute; left: 80px; bottom: 0; width: 180px; height: 12px; border-radius: 6px 6px 0 0;
      background: #1b1917; box-shadow: inset 0 1px 0 rgba(255,255,255,.14); }
    .plate { position: absolute; border-radius: 3px; background: #f7f0df;
      box-shadow: inset 0 1px 3px rgba(60,40,10,.55), 0 1px 0 rgba(255,255,255,.8); }
    .caption { position: absolute; font-size: 7px; font-weight: 700; letter-spacing: .2em; color: #7a6548; white-space: nowrap; }
    .slot { position: absolute; border-radius: 4px; background: #cdbd99;
      box-shadow: inset 0 1px 2px rgba(60,40,10,.55), 0 1px 0 rgba(255,255,255,.8); }
    .bed { position: absolute; left: 28px; top: 244px; width: 344px; height: 54px; border-radius: 5px; background: #17150f;
      box-shadow: inset 0 2px 4px #000, 0 1px 0 rgba(255,255,255,.8); }
    .card { position: absolute; border-radius: 4px; background: #f7f0df;
      box-shadow: inset 0 0 0 1px rgba(120,90,40,.4), 0 2px 4px rgba(60,40,10,.3); }
    .face { color: #efe7d6; }
    .piano { border-radius: 3px 3px 5px 5px; background: linear-gradient(#45423e 0%, #2b2926 70%, #1d1b19 100%);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.3), inset 0 -5px 0 rgba(0,0,0,.4), 0 2px 2px rgba(0,0,0,.5); }
    .piano svg { width: 20px; height: 20px; margin-top: -4px; }
    .piano.go { color: #ff8a4a; }
    .pill { border-radius: 14px; color: #5a3a22; background: linear-gradient(#fffaf0, #e9dcc0);
      box-shadow: 0 1px 2px rgba(60,40,10,.55), inset 0 0 0 1px rgba(120,90,40,.5), inset 0 1px 0 #fff; }
    .pill svg { width: 16px; height: 16px; }
    .hover .piano { background: linear-gradient(#55524d 0%, #33312d 70%, #1d1b19 100%); }
    .hover .pill { background: linear-gradient(#fff, #f1e6cd); }
    .pressed .piano { transform: translateY(3px); background: linear-gradient(#34322f 0%, #232120 70%, #191817 100%);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.2), inset 0 -2px 0 rgba(0,0,0,.4); }
    .pressed .pill { background: linear-gradient(#e2d4b4, #efe5cd); box-shadow: inset 0 1px 3px rgba(60,40,10,.6), inset 0 0 0 1px rgba(120,90,40,.5); }
    .active .piano { transform: translateY(3px); color: #ffb37a;
      background: linear-gradient(#3a2a22 0%, #2a1c16 70%, #1c1310 100%);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.2), inset 0 -2px 0 rgba(0,0,0,.4), inset 0 0 12px rgba(255,120,50,.35); }
    .active .piano svg { filter: drop-shadow(0 0 3px rgba(255,130,60,.9)); }
    .active .pill { color: #fff8ec; background: linear-gradient(#d9541e, #a83410);
      box-shadow: 0 1px 2px rgba(60,40,10,.55), inset 0 0 0 1px #7c260b, inset 0 1px 0 rgba(255,255,255,.35); }
  `,
  art: `
    <div class="stripes"></div>
    <div class="shell">
      <div class="screw" style="left:6px;top:6px"></div><div class="screw" style="right:6px;top:6px"></div>
      <div class="screw" style="left:6px;bottom:6px"></div><div class="screw" style="right:6px;bottom:6px"></div>
      <div class="label"><div class="side">SIDE A · LOSSLESS</div></div>
      <div class="window"></div>
      <div class="feet"></div>
    </div>
    <div class="caption" style="left:30px;top:179px">COUNTER</div>
    <div class="plate" style="left:30px;top:190px;width:98px;height:30px"></div>
    <div class="caption" style="left:138px;top:179px">LEVEL</div>
    <div class="plate" style="left:138px;top:190px;width:128px;height:30px"></div>
    <div class="slot" style="left:28px;top:226px;width:344px;height:14px"></div>
    <div class="bed"></div>
    <div class="caption" style="left:180px;top:303px">VOLUME</div>
    <div class="slot" style="left:178px;top:314px;width:92px;height:14px"></div>
    <div class="card" style="left:30px;top:346px;width:340px;height:180px"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 30, 246, 68, 50, 'piano'),
    button('player.togglePlay', 'play', 98, 246, 68, 50, 'piano go', PLAY),
    button('player.stop', 'stop', 166, 246, 68, 50, 'piano'),
    button('player.next', 'next', 234, 246, 68, 50, 'piano'),
    button('player.open', 'open', 302, 246, 68, 50, 'piano'),
    button('player.repeat', 'repeat', 28, 304, 48, 34, 'pill', TOGGLE),
    button('player.shuffle', 'shuffle', 76, 304, 48, 34, 'pill', TOGGLE),
    button('window.equalizer', 'equalizer', 124, 304, 48, 34, 'pill', TOGGLE),
    button('app.playlist', 'list', 276, 304, 48, 34, 'pill', TOGGLE),
    button('app.skins', 'skins', 324, 304, 48, 34, 'pill'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 60, y: 35, width: 280, height: 22, fontSize: 15, color: '#2a2018' },
    { type: 'text', source: 'track.artist', x: 60, y: 57, width: 200, height: 18, fontSize: 12, color: '#655440' },
    { type: 'time', source: 'position', x: 32, y: 191, width: 94, height: 28, fontSize: 20, align: 'center', color: '#2a2018' },
    { type: 'spectrum', x: 144, y: 195, width: 116, height: 21, color: '#a83410' },
    { type: 'text', source: 'player.status', x: 276, y: 190, width: 94, height: 14, fontSize: 10, align: 'right', color: '#655440' },
    { type: 'time', source: 'duration', x: 276, y: 206, width: 94, height: 14, fontSize: 11, align: 'right', color: '#655440' },
    { type: 'seekbar', x: 30, y: 228, width: 340, height: 10 },
    { type: 'volume', x: 180, y: 316, width: 88, height: 10 },
    { type: 'playlist', x: 34, y: 350, width: 332, height: 172 },
  ],
  packs: cassettePacks({ x: 92, y: 102, width: 216, height: 50, radius: 6 }, [[146, 127], [254, 127]], 86, 44),
  spinners: [hub('hub-left', 131, 112), hub('hub-right', 239, 112)],
};

const vinyl = {
  folder: 'vinyl',
  manifest: {
    id: 'io.github.krocon.vinyl',
    name: 'Vinyl',
    description: 'A soft, dark turntable: a record under the needle and controls pressed out of the surface.',
    theme: {
      background: '#23262b',
      surface: '#1c1f23',
      surfaceRaised: '#2d3138',
      foreground: '#e9ecf0',
      muted: '#a0a9b3',
      accent: '#66b5f5',
      accentContrast: '#0a1622',
      border: '#14161a',
      ok: '#7fdca0',
      danger: '#ff9d94',
      focus: '#ffd166',
      fontFamily: '"SF Pro Rounded", "Avenir Next", "Segoe UI", sans-serif',
      fontMono: '"SF Pro Rounded", "Avenir Next", "Segoe UI", sans-serif',
      radius: 8,
    },
  },
  width: 640,
  height: 562,
  pad: 6,
  css: `
    body { background: linear-gradient(145deg, #272a30, #202327); }
    .platter { position: absolute; left: 8px; top: 30px; width: 304px; height: 304px; border-radius: 50%; background: #1c1f23;
      box-shadow: inset 5px 5px 10px rgba(0,0,0,.6), inset -4px -4px 9px rgba(255,255,255,.05); }
    .record { position: absolute; left: 20px; top: 42px; width: 280px; height: 280px; border-radius: 50%;
      background:
        /* the smooth middle around the label, and the lead-in at the rim */
        radial-gradient(circle, #0b0b0d 0 54px, #17181b 54px 55px, #0a0a0c 55px 62px, transparent 62px 134px, #0c0c0e 134px 137px, #1d1e21 137px 138.5px, #060607 138.5px),
        /* the gaps between the songs */
        radial-gradient(circle, transparent 0 79px, rgba(0,0,0,.7) 79px 80.2px, rgba(255,255,255,.06) 80.2px 80.8px, transparent 80.8px 96px, rgba(0,0,0,.7) 96px 97.2px, rgba(255,255,255,.06) 97.2px 97.8px, transparent 97.8px 111px, rgba(0,0,0,.7) 111px 112.4px, rgba(255,255,255,.06) 112.4px 113px, transparent 113px 124px, rgba(0,0,0,.7) 124px 125.2px, transparent 125.2px),
        /* light from the upper left, and its fainter twin opposite */
        conic-gradient(from 285deg, transparent 0deg, rgba(255,255,255,.04) 8deg, rgba(255,255,255,.30) 24deg, rgba(255,255,255,.34) 30deg, rgba(255,255,255,.08) 46deg, transparent 58deg, transparent 176deg, rgba(255,255,255,.03) 186deg, rgba(255,255,255,.17) 204deg, rgba(255,255,255,.05) 222deg, transparent 236deg),
        /* the grooves: fine, and not quite even */
        repeating-radial-gradient(circle, rgba(255,255,255,.045) 0 .5px, transparent .5px 3.7px),
        repeating-radial-gradient(circle, #030304 0 .55px, #1a1b1e .55px 1.15px);
      box-shadow: 0 5px 12px rgba(0,0,0,.6), 0 0 0 1px #050506, inset 0 0 0 1px rgba(255,255,255,.07); }
    .pivot { position: absolute; left: 270px; top: 36px; width: 52px; height: 52px; border-radius: 50%;
      background: linear-gradient(145deg, #30343b, #1e2125);
      box-shadow: 4px 4px 8px rgba(0,0,0,.55), -3px -3px 7px rgba(255,255,255,.06); }
    .arm { position: absolute; inset: 0; filter: drop-shadow(3px 4px 3px rgba(0,0,0,.5)); }
    .arm i { position: absolute; display: block; }
    .arm .weight { left: 7px; top: 2px; width: 16px; height: 26px; border-radius: 4px;
      background: linear-gradient(90deg, #5d646b, #c9ced3 45%, #6f767d); }
    .arm .tube { left: 12px; top: 30px; width: 6px; height: 186px; border-radius: 3px;
      background: linear-gradient(90deg, #7d848b, #eef1f3 45%, #9aa1a8); }
    .arm .cap { left: 4px; top: 27px; width: 22px; height: 22px; border-radius: 50%;
      background: radial-gradient(circle at 35% 30%, #f1f3f5, #8b9299 75%); box-shadow: 0 0 0 1px rgba(0,0,0,.35); }
    .arm .shell { left: 6px; top: 208px; width: 18px; height: 30px; border-radius: 3px;
      background: linear-gradient(90deg, #2b2e33, #4a4f56 50%, #2b2e33); box-shadow: inset 0 -4px 0 #66b5f5; }
    .disc-label { position: absolute; inset: 2px; border-radius: 50%;
      background:
        radial-gradient(circle, #0b0c0d 0 4px, #dfe5ea 4px 6px, transparent 6px),
        radial-gradient(circle, transparent 0 25px, #3f8fd8 25px 26px, transparent 26px),
        conic-gradient(from 20deg, #66b5f5 0 62%, #9ad0fb 62% 70%, #66b5f5 70% 82%, #4a9be3 82% 90%, #66b5f5 90%);
      box-shadow: 0 0 0 1px #050506; }
    .disc-label::after { content: 'FLAC · 33'; position: absolute; left: 0; right: 0; top: 9px; text-align: center;
      font: 700 7px "Helvetica Neue", Arial, sans-serif; letter-spacing: .14em; color: #0a2540; }
    .spindle { position: absolute; left: 0; top: 0; width: 14px; height: 14px; border-radius: 50%; background: radial-gradient(circle, #0b0c0d 0 3px, #e3e7ea 3px 5px, #7d848b 5px); box-shadow: 0 1px 2px rgba(0,0,0,.6); }
    .well { position: absolute; border-radius: 12px; background: #1c1f23;
      box-shadow: inset 3px 3px 7px rgba(0,0,0,.6), inset -2px -2px 6px rgba(255,255,255,.05); }
    .face { color: #a9cdee; }
    .face svg { width: 44%; height: 44%; }
    .soft { border-radius: 50%; background: linear-gradient(145deg, #2e3238, #1f2226);
      box-shadow: 3px 3px 6px rgba(0,0,0,.6), -3px -3px 6px rgba(255,255,255,.065); }
    .soft.blue { color: #0a1622; background: linear-gradient(145deg, #7cc3fb, #3f8fd8);
      box-shadow: 3px 3px 6px rgba(0,0,0,.6), -3px -3px 6px rgba(255,255,255,.065), inset 0 0 0 1px rgba(255,255,255,.35); }
    .hover .soft { color: #fff; background: linear-gradient(145deg, #343940, #23262b); }
    .hover .soft.blue { color: #0a1622; background: linear-gradient(145deg, #93cffd, #4d9ce3); }
    .pressed .soft { background: #1e2125; box-shadow: inset 3px 3px 6px rgba(0,0,0,.65), inset -2px -2px 5px rgba(255,255,255,.05); }
    .pressed .soft.blue { background: linear-gradient(145deg, #3f8fd8, #5aa9ee); box-shadow: inset 3px 3px 6px rgba(0,0,0,.4); }
    .active .soft { color: #66b5f5; background: #1e2125;
      box-shadow: inset 3px 3px 6px rgba(0,0,0,.65), inset -2px -2px 5px rgba(255,255,255,.05), inset 0 0 0 1.5px rgba(102,181,245,.8); }
    .active .soft svg { filter: drop-shadow(0 0 3px rgba(102,181,245,.8)); }
    .active .soft.blue { color: #0a1622; background: linear-gradient(145deg, #7cc3fb, #3f8fd8);
      box-shadow: 3px 3px 6px rgba(0,0,0,.6), -3px -3px 6px rgba(255,255,255,.065), inset 0 0 0 2px #e9f5ff; }
    .active .soft.blue svg { filter: none; }
  `,
  art: `
    <div class="platter"></div><div class="record"></div>
    <div class="pivot"></div>
    <div class="well" style="left:341px;top:139px;width:286px;height:14px;border-radius:7px"></div>
    <div class="well" style="left:341px;top:333px;width:286px;height:14px;border-radius:7px"></div>
    <div class="well" style="left:12px;top:400px;width:616px;height:150px"></div>
  `,
  buttons: [
    button('player.open', 'open', 346, 183, 46, 46, 'soft'),
    button('player.previous', 'previous', 392, 178, 56, 56, 'soft'),
    button('player.togglePlay', 'play', 448, 170, 72, 72, 'soft blue', PLAY),
    button('player.next', 'next', 520, 178, 56, 56, 'soft'),
    button('player.stop', 'stop', 576, 183, 46, 46, 'soft'),
    button('player.repeat', 'repeat', 341, 264, 46, 46, 'soft', TOGGLE),
    button('player.shuffle', 'shuffle', 401, 264, 46, 46, 'soft', TOGGLE),
    button('window.equalizer', 'equalizer', 461, 264, 46, 46, 'soft', TOGGLE),
    button('app.playlist', 'list', 521, 264, 46, 46, 'soft', TOGGLE),
    button('app.skins', 'skins', 581, 264, 46, 46, 'soft'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 344, y: 34, width: 280, height: 26, fontSize: 18, color: '#e9ecf0' },
    { type: 'text', source: 'track.artist', x: 344, y: 62, width: 280, height: 18, fontSize: 13, color: '#66b5f5' },
    { type: 'text', source: 'player.status', x: 344, y: 86, width: 280, height: 14, fontSize: 10, color: '#a0a9b3' },
    { type: 'time', source: 'position', x: 344, y: 120, width: 80, height: 14, fontSize: 11, color: '#a0a9b3' },
    { type: 'time', source: 'duration', x: 544, y: 120, width: 80, height: 14, fontSize: 11, align: 'right', color: '#a0a9b3' },
    { type: 'seekbar', x: 344, y: 142, width: 280, height: 8 },
    { type: 'volume', x: 344, y: 336, width: 280, height: 8 },
    { type: 'spectrum', x: 60, y: 350, width: 200, height: 30, color: '#66b5f5' },
    { type: 'playlist', x: 18, y: 406, width: 604, height: 138 },
  ],
  spinners: [{ name: 'label', x: 112, y: 134, width: 96, height: 96, period: 1800, source: 'track.cover', html: '<div class="disc-label"></div>' }],
  // the spindle stays on top of the cover
  overlays: [{ name: 'spindle', x: 153, y: 175, width: 14, height: 14, html: '<div class="spindle"></div>' }],
  // the tonearm: turns from the first groove to the last with the track, and is dragged to seek
  needles: [
    {
      name: 'arm',
      x: 281,
      y: 24,
      width: 30,
      height: 242,
      pivotX: 15,
      pivotY: 38,
      from: 8,
      to: 28,
      rest: -3,
      html: '<div class="arm"><i class="weight"></i><i class="tube"></i><i class="shell"></i><i class="cap"></i></div>',
    },
  ],
};

const label = (text, x, y, width) =>
  `<div class="lbl" style="left:${x}px;top:${y}px;width:${width}px">${text}</div>`;

const panel = {
  folder: 'panel',
  manifest: {
    id: 'io.github.krocon.panel',
    name: 'Panel',
    description: 'Less, but better: a matt light panel, round push buttons and a single red one.',
    theme: {
      background: '#e8e7e3',
      surface: '#f5f4f0',
      surfaceRaised: '#ffffff',
      foreground: '#1c1c1a',
      muted: '#595854',
      accent: '#b83216',
      accentContrast: '#ffffff',
      border: '#a3a29d',
      ok: '#1f6b3a',
      danger: '#a3231b',
      focus: '#1f5fbf',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      radius: 2,
    },
  },
  width: 340,
  height: 560,
  pad: 5,
  css: `
    body { background: linear-gradient(160deg, #eeede9, #e3e2de); font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
      box-shadow: inset 0 1px 0 #fff, inset 0 -1px 0 rgba(0,0,0,.2); }
    .rule { position: absolute; left: 24px; width: 292px; height: 1px; background: #1c1c1a; opacity: .75; }
    .scale { position: absolute; left: 24px; top: 86px; width: 292px; height: 44px; border-radius: 2px; background: #f5f4f0;
      box-shadow: inset 0 1px 3px rgba(0,0,0,.4), 0 1px 0 #fff; }
    .scale::after { content: ''; position: absolute; left: 8px; right: 8px; bottom: 3px; height: 4px;
      background: repeating-linear-gradient(90deg, #1c1c1a 0 1px, transparent 1px 6px); opacity: .45; }
    .slot { position: absolute; border-radius: 7px; background: #cfcec9; box-shadow: inset 0 1px 2px rgba(0,0,0,.45), 0 1px 0 #fff; }
    .lbl { position: absolute; font-size: 8.5px; letter-spacing: .04em; color: #3c3b38; text-align: center; white-space: nowrap; }
    .sheet { position: absolute; left: 24px; top: 332px; width: 292px; height: 208px; border-radius: 2px; background: #f5f4f0;
      box-shadow: inset 0 0 0 1px #a3a29d; }
    .grille { position: absolute; right: 24px; top: 20px; width: 50px; height: 50px; border-radius: 50%;
      background: radial-gradient(circle, #2a2a28 1.1px, transparent 1.4px) 0 0 / 5px 5px; opacity: .8; }
    .face { color: #1c1c1a; }
    .face svg { width: 42%; height: 42%; }
    .disc { border-radius: 50%; background: linear-gradient(160deg, #fdfcfa, #d6d5d0);
      box-shadow: 0 0 0 1px #84837e, 0 2px 3px rgba(0,0,0,.28), inset 0 0 0 4px rgba(255,255,255,.4), inset 0 -3px 5px rgba(0,0,0,.08); }
    .disc.red { color: #fff; background: linear-gradient(160deg, #e7573a, #b83216);
      box-shadow: 0 0 0 1px #77200c, 0 2px 3px rgba(0,0,0,.3), inset 0 0 0 4px rgba(255,255,255,.14); }
    .hover .disc { background: linear-gradient(160deg, #fff, #e2e1dc); }
    .hover .disc.red { background: linear-gradient(160deg, #f0664a, #c63a1c); }
    .pressed .disc { background: linear-gradient(160deg, #cfcec9, #e6e5e0); box-shadow: 0 0 0 1px #84837e, inset 0 2px 4px rgba(0,0,0,.35); }
    .pressed .disc.red { background: linear-gradient(160deg, #a82c12, #cf4526); box-shadow: 0 0 0 1px #77200c, inset 0 2px 4px rgba(0,0,0,.4); }
    .pressed .face svg { transform: translateY(1px); }
    .active .disc { color: #fff; background: linear-gradient(160deg, #3a3a37, #1c1c1a);
      box-shadow: 0 0 0 1px #000, 0 1px 2px rgba(0,0,0,.3), inset 0 0 0 4px rgba(255,255,255,.07); }
    .active .disc.red { background: linear-gradient(160deg, #e7573a, #b83216);
      box-shadow: 0 0 0 1px #77200c, 0 0 0 3px #e8e7e3, 0 0 0 4.5px #b83216, inset 0 0 0 4px rgba(255,255,255,.14); }
  `,
  art: `
    <div class="grille"></div>
    <div class="rule" style="top:76px"></div>
    <div class="scale"></div>
    <div class="slot" style="left:22px;top:157px;width:296px;height:14px"></div>
    ${label('back', 30, 240, 56)}${label('play', 86, 240, 56)}${label('stop', 142, 240, 56)}${label('next', 198, 240, 56)}${label('open', 254, 240, 56)}
    <div class="rule" style="top:258px;opacity:.25"></div>
    ${label('repeat', 22, 310, 42)}${label('shuffle', 64, 310, 42)}${label('eq', 106, 310, 42)}${label('volume', 152, 310, 78)}${label('list', 234, 310, 42)}${label('skin', 276, 310, 42)}
    <div class="slot" style="left:152px;top:281px;width:78px;height:14px"></div>
    <div class="sheet"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 30, 182, 56, 56, 'disc'),
    button('player.togglePlay', 'play', 86, 182, 56, 56, 'disc red', PLAY),
    button('player.stop', 'stop', 142, 182, 56, 56, 'disc'),
    button('player.next', 'next', 198, 182, 56, 56, 'disc'),
    button('player.open', 'open', 254, 182, 56, 56, 'disc'),
    button('player.repeat', 'repeat', 22, 267, 42, 42, 'disc', TOGGLE),
    button('player.shuffle', 'shuffle', 64, 267, 42, 42, 'disc', TOGGLE),
    button('window.equalizer', 'equalizer', 106, 267, 42, 42, 'disc', TOGGLE),
    button('app.playlist', 'list', 234, 267, 42, 42, 'disc', TOGGLE),
    button('app.skins', 'skins', 276, 267, 42, 42, 'disc'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 24, y: 22, width: 232, height: 24, fontSize: 17, color: '#1c1c1a' },
    { type: 'text', source: 'track.artist', x: 24, y: 48, width: 232, height: 18, fontSize: 12, color: '#595854' },
    { type: 'spectrum', x: 34, y: 92, width: 170, height: 28, color: '#b83216' },
    { type: 'time', source: 'position', x: 214, y: 90, width: 92, height: 32, fontSize: 22, align: 'right', color: '#1c1c1a' },
    { type: 'text', source: 'player.status', x: 24, y: 136, width: 200, height: 14, fontSize: 10, color: '#595854' },
    { type: 'time', source: 'duration', x: 236, y: 136, width: 80, height: 14, fontSize: 10, align: 'right', color: '#595854' },
    { type: 'seekbar', x: 24, y: 160, width: 292, height: 8 },
    { type: 'volume', x: 154, y: 284, width: 74, height: 8 },
    { type: 'playlist', x: 28, y: 336, width: 284, height: 200 },
  ],
};

// ---- "Reel": a tape machine, white front, two reels that turn

const reelHtml = () => `
  <div class="reel">
    <b></b><b style="transform:rotate(120deg)"></b><b style="transform:rotate(240deg)"></b>
    <div class="core"></div><div class="tag"></div>
  </div>`;

const reelDeck = {
  folder: 'reel',
  manifest: {
    id: 'io.github.krocon.reel',
    name: 'Reel',
    description: 'A tape machine with a white front: two reels that turn, square keys and black knobs.',
    theme: {
      background: '#e9e9e5',
      surface: '#f6f6f2',
      surfaceRaised: '#ffffff',
      foreground: '#1d1d1b',
      muted: '#5a5a56',
      accent: '#b73e0e',
      accentContrast: '#ffffff',
      border: '#a6a6a1',
      ok: '#1f6b3a',
      danger: '#a3231b',
      focus: '#1f5fbf',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      radius: 2,
    },
  },
  width: 640,
  height: 530,
  pad: 4,
  css: `
    body { background: linear-gradient(170deg, #f1f1ee, #e2e2de); font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
      box-shadow: inset 0 0 0 1px #b9b9b4, inset 0 2px 0 #fff; }
    .screw { position: absolute; width: 7px; height: 7px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #d8d8d4, #84847f 75%); box-shadow: 0 0 0 1px rgba(0,0,0,.25); }
    .seat { position: absolute; width: 232px; height: 232px; border-radius: 50%; background: #dcdcd8;
      box-shadow: inset 0 2px 6px rgba(0,0,0,.22), 0 1px 0 #fff; }
    .path { position: absolute; left: 150px; top: 236px; width: 340px; height: 14px; border: 2px solid #3b2a20; border-top: none; border-radius: 0 0 14px 14px; opacity: .8; }
    .head { position: absolute; left: 252px; top: 196px; width: 136px; height: 50px; border-radius: 8px; background: linear-gradient(#fafaf7, #e4e4e0);
      box-shadow: 0 0 0 1px #9a9a95, 0 3px 5px rgba(0,0,0,.25); }
    .head::before { content: ''; position: absolute; left: 10px; right: 10px; top: 9px; bottom: 9px; border-radius: 2px; background: #f6f6f2; box-shadow: inset 0 1px 3px rgba(0,0,0,.45); }
    .sheet { position: absolute; border-radius: 2px; background: #f6f6f2; box-shadow: inset 0 0 0 1px #a6a6a1; }
    .slot { position: absolute; border-radius: 7px; background: #cfcfca; box-shadow: inset 0 1px 2px rgba(0,0,0,.45), 0 1px 0 #fff; }
    .cap { position: absolute; font-size: 7.5px; letter-spacing: .06em; color: #3c3c39; white-space: nowrap; }
    .reel { position: absolute; inset: 0; border-radius: 50%;
      background: radial-gradient(circle, transparent 0 104px, rgba(150,150,144,.55) 104px 106px, rgba(255,255,255,.5) 106px 110px, rgba(120,120,115,.8) 110px 112px);
      box-shadow: inset 0 0 0 112px rgba(255,255,255,.2); filter: drop-shadow(0 3px 4px rgba(0,0,0,.28)); }
    .wound { position: absolute; inset: 0; border-radius: 50%; background: repeating-radial-gradient(circle, #40302a 0 1.5px, #32251f 1.5px 3px); }
    .reel b { position: absolute; left: 50%; top: 50%; width: 40px; height: 108px; margin-left: -20px; transform-origin: 50% 0;
      background: linear-gradient(90deg, rgba(225,225,220,.88), rgba(248,248,245,.92) 50%, rgba(215,215,210,.88)); border-radius: 0 0 14px 14px; box-shadow: 0 0 0 1px rgba(0,0,0,.14); }
    .reel .core { position: absolute; left: 50%; top: 50%; width: 76px; height: 76px; margin: -38px; border-radius: 50%;
      background: radial-gradient(circle, #8a8a85 0 4px, #e9e9e5 4px 9px, #b5b5b0 9px 10px, #fbfbf8 10px);
      box-shadow: 0 0 0 1px #9a9a95, 0 1px 3px rgba(0,0,0,.3); }
    .reel .tag { position: absolute; left: 50%; top: 152px; width: 26px; height: 44px; margin-left: -13px; border-radius: 3px; background: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.25);
      background-image: linear-gradient(#b73e0e 0 8px, transparent 8px); }
    .face { color: #1d1d1b; }
    .face svg { width: 20px; height: 20px; }
    .sq { border-radius: 4px; background: linear-gradient(#fcfcf9, #dcdcd7); box-shadow: 0 0 0 1px #8c8c87, 0 2px 2px rgba(0,0,0,.25), inset 0 1px 0 #fff; }
    .sq.go::after { content: ''; position: absolute; left: 50%; bottom: 4px; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: #c9c9c4; }
    .sq.go svg { margin-top: -6px; }
    .knob { border-radius: 50%; color: #f6f6f2; background: radial-gradient(circle at 35% 28%, #5a5a55, #151513 72%); box-shadow: 0 2px 3px rgba(0,0,0,.4), 0 0 0 1px #000; }
    .knob svg { width: 16px; height: 16px; }
    .hover .sq { background: linear-gradient(#fff, #e8e8e3); }
    .hover .knob { background: radial-gradient(circle at 35% 28%, #74746e, #232320 72%); }
    .pressed .sq { background: linear-gradient(#d5d5d0, #e9e9e4); box-shadow: 0 0 0 1px #8c8c87, inset 0 2px 3px rgba(0,0,0,.3); }
    .pressed .knob { box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.8); }
    .pressed .face svg { transform: translateY(1px); }
    .active .sq.go { color: #b73e0e; }
    .active .sq.go::after { background: #f2581c; box-shadow: 0 0 4px rgba(242,88,28,.9); }
    .active .knob { color: #ff9a62; box-shadow: 0 2px 3px rgba(0,0,0,.4), 0 0 0 1px #000, 0 0 0 3px #f2581c; }
  `,
  art: `
    <div class="screw" style="left:8px;top:8px"></div><div class="screw" style="right:8px;top:8px"></div>
    <div class="screw" style="left:8px;top:356px"></div><div class="screw" style="right:8px;top:356px"></div>
    <div class="seat" style="left:34px;top:14px"></div><div class="seat" style="left:374px;top:14px"></div>
    <div class="path"></div><div class="head"></div>
    <div class="slot" style="left:22px;top:339px;width:284px;height:14px"></div>
    <div class="cap" style="left:386px;top:340px">volume</div>
    <div class="slot" style="left:430px;top:337px;width:188px;height:14px"></div>
    <div class="sheet" style="left:22px;top:376px;width:596px;height:142px"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 332, 270, 57, 48, 'sq'),
    button('player.togglePlay', 'play', 389, 270, 57, 48, 'sq go', PLAY),
    button('player.stop', 'stop', 446, 270, 57, 48, 'sq'),
    button('player.next', 'next', 503, 270, 57, 48, 'sq'),
    button('player.open', 'open', 560, 270, 57, 48, 'sq'),
    button('app.playlist', 'list', 332, 322, 44, 44, 'knob', TOGGLE),
    button('player.repeat', 'repeat', 298, 16, 44, 44, 'knob', TOGGLE),
    button('player.shuffle', 'shuffle', 298, 60, 44, 44, 'knob', TOGGLE),
    button('window.equalizer', 'equalizer', 298, 104, 44, 44, 'knob', TOGGLE),
    button('app.skins', 'skins', 298, 148, 44, 44, 'knob'),
  ],
  components: [
    { type: 'spectrum', x: 266, y: 208, width: 108, height: 26, color: '#b73e0e' },
    { type: 'text', source: 'track.title', x: 24, y: 270, width: 282, height: 24, fontSize: 17, color: '#1d1d1b' },
    { type: 'text', source: 'track.artist', x: 24, y: 294, width: 282, height: 18, fontSize: 12, color: '#5a5a56' },
    { type: 'time', source: 'position', x: 24, y: 319, width: 80, height: 16, fontSize: 12, color: '#1d1d1b' },
    { type: 'text', source: 'player.status', x: 104, y: 319, width: 122, height: 16, fontSize: 10, align: 'center', color: '#5a5a56' },
    { type: 'time', source: 'duration', x: 226, y: 319, width: 80, height: 16, fontSize: 12, align: 'right', color: '#5a5a56' },
    { type: 'seekbar', x: 24, y: 342, width: 280, height: 8 },
    { type: 'volume', x: 432, y: 340, width: 184, height: 8 },
    { type: 'playlist', x: 26, y: 380, width: 588, height: 134 },
  ],
  spinners: [
    { name: 'reel-left', x: 38, y: 18, width: 224, height: 224, period: 3200, html: reelHtml() },
    { name: 'reel-right', x: 378, y: 18, width: 224, height: 224, period: 3200, html: reelHtml() },
  ],
  // the tape: wound off the left reel and on to the right one as the track goes on
  packs: [
    { name: 'tape-left', x: 54, y: 34, width: 192, height: 192, from: 192, to: 92, html: '<div class="wound"></div>' },
    { name: 'tape-right', x: 394, y: 34, width: 192, height: 192, from: 92, to: 192, html: '<div class="wound"></div>' },
  ],
};

// ---- "Recorder": a pocket recorder, black body, a display that glows, a ring of keys

const recorder = {
  folder: 'recorder',
  manifest: {
    id: 'io.github.krocon.recorder',
    name: 'Recorder',
    description: 'A pocket recorder: matt black body, a glowing display and a ring of keys around play.',
    theme: {
      background: '#18191b',
      surface: '#0b0e10',
      surfaceRaised: '#2a2c30',
      foreground: '#e9eef0',
      muted: '#9aa4a8',
      accent: '#ff6156',
      accentContrast: '#1c0200',
      border: '#34373b',
      ok: '#7fdca0',
      danger: '#ff9d94',
      focus: '#7fc4ff',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      fontMono: 'Menlo, Consolas, monospace',
      radius: 3,
    },
  },
  width: 340,
  height: 600,
  pad: 5,
  css: `
    body { background: linear-gradient(90deg, rgba(255,255,255,.05), transparent 8%, transparent 92%, rgba(255,255,255,.05)), linear-gradient(#202124, #141516);
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .top { position: absolute; left: 0; top: 0; width: 100%; height: 44px;
      background: repeating-linear-gradient(0deg, rgba(255,255,255,.18) 0 .5px, rgba(0,0,0,.05) .5px 1px, transparent 1px 2.5px), linear-gradient(#e3e5e7, #a9adb1);
      box-shadow: 0 2px 4px rgba(0,0,0,.6), inset 0 1px 0 #fff; }
    .led { position: absolute; top: 18px; width: 8px; height: 8px; border-radius: 50%; box-shadow: inset 0 1px 1px rgba(0,0,0,.5), 0 1px 0 rgba(255,255,255,.7); }
    .mark { position: absolute; top: 15px; font-size: 8px; font-weight: 700; letter-spacing: .12em; color: #3b3e42; }
    .lcd { position: absolute; border-radius: 4px; background: linear-gradient(#0b0e10, #0e1215);
      box-shadow: inset 0 0 0 1px #000, inset 0 2px 8px #000, 0 0 0 3px #2b2d30, 0 0 0 4px #000, 0 1px 0 4px rgba(255,255,255,.08); }
    .hair { position: absolute; left: 12px; right: 12px; height: 1px; background: rgba(233,238,240,.22); }
    .ring { position: absolute; left: 30px; top: 240px; width: 164px; height: 164px; border-radius: 50%; background: #111214;
      box-shadow: inset 0 2px 6px #000, 0 1px 0 rgba(255,255,255,.1); }
    .slot { position: absolute; border-radius: 7px; background: #0b0c0d; box-shadow: inset 0 1px 2px #000, 0 1px 0 rgba(255,255,255,.1); }
    .tiny { position: absolute; font-size: 7px; font-weight: 700; letter-spacing: .16em; color: #7d858a; white-space: nowrap; }
    .face { color: #e9eef0; }
    .face svg { width: 18px; height: 18px; }
    .cap { border-radius: 50%; background: linear-gradient(#3c3e42, #1d1e21); box-shadow: 0 0 0 1px #000, 0 2px 3px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.2); }
    .cap.silver { color: #18191b; background: linear-gradient(#f4f5f6, #b4b8bc); box-shadow: 0 0 0 1px #000, 0 2px 3px rgba(0,0,0,.6), inset 0 1px 0 #fff; }
    .cap.silver svg { width: 26px; height: 26px; }
    .hover .cap { background: linear-gradient(#4b4e53, #26272b); }
    .hover .cap.silver { background: linear-gradient(#fff, #c6cace); }
    .pressed .cap { background: linear-gradient(#1d1e21, #2b2d30); box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.7); }
    .pressed .cap.silver { background: linear-gradient(#b4b8bc, #d9dcdf); box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.45); }
    .active .cap { color: #ff6156; box-shadow: 0 0 0 1px #000, 0 0 0 2.5px #ff6156, inset 0 1px 0 rgba(255,255,255,.2); }
    .active .cap.silver { color: #c2241a; box-shadow: 0 0 0 1px #000, 0 0 0 3px #ff6156, 0 0 8px 2px rgba(255,97,86,.6), inset 0 1px 0 #fff; }
  `,
  art: `
    <div class="top"></div>
    <div class="led" style="left:120px;background:#8fd98a"></div><div class="mark" style="left:134px">L</div>
    <div class="led" style="left:196px;background:#d7d9db"></div><div class="mark" style="left:210px">R</div>
    <div class="lcd" style="left:30px;top:62px;width:280px;height:150px"><div class="hair" style="top:44px"></div><div class="hair" style="top:104px"></div></div>
    <div class="slot" style="left:28px;top:221px;width:284px;height:14px"></div>
    <div class="ring"></div>
    <div class="tiny" style="left:214px;top:376px">VOLUME</div>
    <div class="slot" style="left:210px;top:387px;width:102px;height:14px"></div>
    <div class="lcd" style="left:30px;top:420px;width:280px;height:164px"></div>
  `,
  buttons: [
    button('player.open', 'open', 90, 242, 44, 44, 'cap'),
    button('player.previous', 'previous', 32, 300, 44, 44, 'cap'),
    button('player.togglePlay', 'play', 79, 289, 66, 66, 'cap silver', PLAY),
    button('player.next', 'next', 148, 300, 44, 44, 'cap'),
    button('player.stop', 'stop', 90, 358, 44, 44, 'cap'),
    button('player.repeat', 'repeat', 214, 242, 46, 46, 'cap', TOGGLE),
    button('player.shuffle', 'shuffle', 262, 242, 46, 46, 'cap', TOGGLE),
    button('window.equalizer', 'equalizer', 214, 286, 46, 46, 'cap', TOGGLE),
    button('app.playlist', 'list', 262, 286, 46, 46, 'cap', TOGGLE),
    button('app.skins', 'skins', 238, 330, 46, 46, 'cap'),
  ],
  components: [
    { type: 'spectrum', x: 42, y: 70, width: 256, height: 30, color: '#e9eef0' },
    { type: 'text', source: 'player.status', x: 42, y: 112, width: 90, height: 16, fontSize: 10, color: '#ff6156' },
    { type: 'time', source: 'duration', x: 42, y: 132, width: 90, height: 16, fontSize: 11, color: '#9aa4a8' },
    { type: 'time', source: 'position', x: 134, y: 110, width: 164, height: 50, fontSize: 36, align: 'right', color: '#e9eef0' },
    { type: 'text', source: 'track.title', x: 42, y: 170, width: 256, height: 20, fontSize: 13, color: '#e9eef0' },
    { type: 'text', source: 'track.artist', x: 42, y: 190, width: 256, height: 16, fontSize: 11, color: '#9aa4a8' },
    { type: 'seekbar', x: 30, y: 224, width: 280, height: 8 },
    { type: 'volume', x: 212, y: 390, width: 98, height: 8 },
    { type: 'playlist', x: 34, y: 424, width: 272, height: 156 },
  ],
};

// ---- "Deck": a cassette lying on dark brushed metal, ridged silver keys

const smallHub = (name, x, y) => ({
  name,
  x,
  y,
  width: 28,
  height: 28,
  period: 2600,
  html: '<div class="cog"><i></i><i></i><i></i></div>',
});
const COG_CSS = `
    .cog { position: absolute; inset: 0; border-radius: 50%; background: #f1ece0; box-shadow: inset 0 0 0 3px #f1ece0, inset 0 0 0 8px #141312, 0 0 0 1px #141312; }
    .cog i { position: absolute; left: 12px; top: 2px; width: 4px; height: 24px; background: linear-gradient(#f1ece0 0 6px, transparent 6px 18px, #f1ece0 18px); }
    .cog i:nth-child(2) { transform: rotate(60deg); } .cog i:nth-child(3) { transform: rotate(120deg); }`;

const deck = {
  folder: 'deck',
  manifest: {
    id: 'io.github.krocon.deck',
    name: 'Deck',
    description: 'A cassette on dark brushed metal, ridged silver keys and an orange stripe.',
    theme: {
      background: '#2b2c2e',
      surface: '#18191a',
      surfaceRaised: '#3a3b3e',
      foreground: '#f1f1ee',
      muted: '#b2b2ad',
      accent: '#ff8136',
      accentContrast: '#1c0c00',
      border: '#111213',
      ok: '#7fdca0',
      danger: '#ff9d94',
      focus: '#7fc4ff',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      radius: 3,
    },
  },
  width: 380,
  height: 600,
  pad: 3,
  css: `
    body { background:
        repeating-linear-gradient(90deg, rgba(255,255,255,.045) 0 .5px, rgba(0,0,0,.06) .5px 1px, transparent 1px 2.5px),
        linear-gradient(#3a3b3d, #252628 55%, #2c2d2f);
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .bay { position: absolute; left: 30px; top: 16px; width: 320px; height: 204px; border-radius: 8px; background: #151617;
      box-shadow: inset 0 3px 8px #000, 0 1px 0 rgba(255,255,255,.12); }
    .shell { position: absolute; left: 40px; top: 24px; width: 300px; height: 188px; border-radius: 7px; background: linear-gradient(#f1ece0, #ddd6c6);
      box-shadow: 0 4px 8px rgba(0,0,0,.6), inset 0 1px 0 #fff, inset 0 0 0 1px rgba(0,0,0,.25); }
    .band { position: absolute; left: 14px; top: 12px; width: 272px; height: 58px; border-radius: 3px; background: #18191a; }
    .stripe { position: absolute; left: 14px; top: 74px; width: 272px; height: 9px; background: linear-gradient(90deg, #ff8136 0 70%, #f1ece0 70% 72%, #ff8136 72% 80%, #f1ece0 80% 82%, #ff8136 82%); }
    .glass { position: absolute; left: 66px; top: 92px; width: 168px; height: 46px; border-radius: 6px; background: linear-gradient(#211a15, #100d0b); box-shadow: inset 0 2px 5px #000; overflow: hidden; }
    .foot { position: absolute; left: 60px; bottom: 0; width: 180px; height: 34px; background: #cfc8b8; clip-path: polygon(8% 0, 92% 0, 100% 100%, 0 100%); }
    .foot::after { content: ''; position: absolute; left: 30px; top: 12px; width: 120px; height: 10px; background: radial-gradient(circle, #18191a 3.5px, transparent 4px) 0 0 / 30px 10px; }
    .well { position: absolute; border-radius: 4px; background: #18191a; box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.1); }
    .slot { position: absolute; border-radius: 7px; background: #121314; box-shadow: inset 0 1px 2px #000, 0 1px 0 rgba(255,255,255,.1); }
    .block { position: absolute; left: 30px; top: 228px; width: 320px; height: 54px; border-radius: 5px; background: #121314; box-shadow: inset 0 2px 4px #000, 0 1px 0 rgba(255,255,255,.1); }
    ${COG_CSS}
    .face { color: #2b2c2e; }
    .face svg { width: 20px; height: 20px; }
    .ridge { border-radius: 3px;
      background: repeating-linear-gradient(0deg, rgba(0,0,0,.07) 0 1px, transparent 1px 4px), linear-gradient(#f6f6f4, #c4c4c0);
      box-shadow: 0 0 0 1px #0c0c0c, 0 3px 3px rgba(0,0,0,.55), inset 0 1px 0 #fff; }
    .flat { color: #b2b2ad; border-radius: 4px; }
    .flat svg { width: 18px; height: 18px; }
    .hover .ridge { background: repeating-linear-gradient(0deg, rgba(0,0,0,.06) 0 1px, transparent 1px 4px), linear-gradient(#fff, #d4d4d0); }
    .hover .flat { color: #fff; background: rgba(255,255,255,.07); }
    .pressed .ridge { transform: translateY(2px); background: repeating-linear-gradient(0deg, rgba(0,0,0,.08) 0 1px, transparent 1px 4px), linear-gradient(#cfcfcb, #b9b9b5);
      box-shadow: 0 0 0 1px #0c0c0c, 0 1px 1px rgba(0,0,0,.55); }
    .pressed .flat { color: #fff; background: rgba(0,0,0,.35); }
    .active .ridge { transform: translateY(2px); color: #d4520a; box-shadow: 0 0 0 1px #0c0c0c, 0 1px 1px rgba(0,0,0,.55), inset 0 -3px 0 #ff8136; }
    .active .flat { color: #ff8136; box-shadow: inset 0 -2px 0 #ff8136; }
  `,
  art: `
    <div class="bay"></div>
    <div class="shell"><div class="band"></div><div class="stripe"></div><div class="glass"></div><div class="foot"></div></div>
    <div class="block"></div>
    <div class="slot" style="left:164px;top:299px;width:96px;height:14px"></div>
    <div class="slot" style="left:22px;top:355px;width:336px;height:14px"></div>
    <div class="well" style="left:24px;top:394px;width:332px;height:192px"></div>
  `,
  buttons: [
    button('player.open', 'open', 34, 231, 56, 48, 'ridge'),
    button('player.previous', 'previous', 90, 231, 62, 48, 'ridge'),
    button('player.togglePlay', 'play', 152, 231, 76, 48, 'ridge', PLAY),
    button('player.next', 'next', 228, 231, 62, 48, 'ridge'),
    button('player.stop', 'stop', 290, 231, 56, 48, 'ridge'),
    button('player.repeat', 'repeat', 24, 288, 44, 36, 'flat', TOGGLE),
    button('player.shuffle', 'shuffle', 68, 288, 44, 36, 'flat', TOGGLE),
    button('window.equalizer', 'equalizer', 112, 288, 44, 36, 'flat', TOGGLE),
    button('app.playlist', 'list', 268, 288, 44, 36, 'flat', TOGGLE),
    button('app.skins', 'skins', 312, 288, 44, 36, 'flat'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 64, y: 42, width: 252, height: 24, fontSize: 16, color: '#f1f1ee' },
    { type: 'text', source: 'track.artist', x: 64, y: 66, width: 252, height: 18, fontSize: 12, color: '#ff8136' },
    { type: 'volume', x: 166, y: 302, width: 92, height: 8 },
    { type: 'time', source: 'position', x: 24, y: 334, width: 70, height: 16, fontSize: 12, color: '#f1f1ee' },
    { type: 'text', source: 'player.status', x: 94, y: 334, width: 90, height: 16, fontSize: 10, color: '#b2b2ad' },
    { type: 'spectrum', x: 190, y: 332, width: 100, height: 18, color: '#ff8136' },
    { type: 'time', source: 'duration', x: 292, y: 334, width: 64, height: 16, fontSize: 12, align: 'right', color: '#b2b2ad' },
    { type: 'seekbar', x: 24, y: 358, width: 332, height: 8 },
    { type: 'playlist', x: 28, y: 398, width: 324, height: 184 },
  ],
  packs: cassettePacks({ x: 106, y: 116, width: 168, height: 46, radius: 6 }, [[150, 139], [246, 139]], 82, 42),
  spinners: [smallHub('hub-left', 136, 125), smallHub('hub-right', 232, 125)],
};

// ---- "Walk": a pocket cassette player in orange and black

const bigHub = (name, x, y) => ({ ...smallHub(name, x, y), width: 36, height: 36, html: '<div class="cog big"><i></i><i></i><i></i></div>' });

const walk = {
  folder: 'walk',
  manifest: {
    id: 'io.github.krocon.walk',
    name: 'Walk',
    description: 'A pocket cassette player in orange and black, for music on the way.',
    theme: {
      background: '#1b1a19',
      surface: '#121110',
      surfaceRaised: '#2e2b28',
      foreground: '#f5efe4',
      muted: '#b9b0a1',
      accent: '#ff7a2a',
      accentContrast: '#1c0a00',
      border: '#0a0908',
      ok: '#7fdca0',
      danger: '#ff9d94',
      focus: '#7fc4ff',
      fontFamily: '"Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif',
      fontMono: '"Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif',
      radius: 3,
    },
  },
  width: 360,
  height: 580,
  titleBar: '#e9621a',
  pad: 2,
  css: `
    body { background:
        radial-gradient(circle, rgba(0,0,0,.10) .6px, transparent .9px) 0 0 / 5px 5px,
        radial-gradient(circle, rgba(255,255,255,.10) .6px, transparent .9px) 2px 3px / 7px 7px,
        linear-gradient(160deg, #f7742a, #e55a12);
      font-family: "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif; }
    .panel { position: absolute; left: 24px; top: 18px; width: 320px; height: 222px; background: #121110; clip-path: polygon(0 0, 100% 0, 100% 100%, 40% 100%, 0 52%); }
    .rim { position: absolute; left: 24px; top: 18px; width: 320px; height: 222px; }
    .rim::after { content: ''; position: absolute; left: 148px; top: 130px; width: 160px; height: 76px; border-radius: 5px; background: linear-gradient(#f5efe4, #dcd4c4); box-shadow: 0 0 0 1px #000; }
    .word { position: absolute; left: 44px; top: 150px; font-size: 19px; font-weight: 800; letter-spacing: .08em; color: #7a2a05; transform: rotate(49deg); transform-origin: 0 0; white-space: nowrap; opacity: .85; }
    .hole { position: absolute; top: 148px; width: 40px; height: 40px; border-radius: 50%; background: #121110; box-shadow: inset 0 2px 4px #000; }
    .hatch { position: absolute; left: 250px; top: 154px; width: 32px; height: 28px; background: repeating-linear-gradient(45deg, #121110 0 2px, transparent 2px 5px); opacity: .7; }
    .slot { position: absolute; border-radius: 7px; background: #3a1503; box-shadow: inset 0 1px 2px rgba(0,0,0,.7), 0 1px 0 rgba(255,255,255,.25); }
    .bar { position: absolute; left: 24px; top: 278px; width: 320px; height: 58px; border-radius: 6px; background: #121110; box-shadow: 0 2px 3px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.12); }
    .box { position: absolute; border-radius: 5px; background: #121110; box-shadow: 0 2px 3px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.12); }
    .tiny { position: absolute; font-size: 8px; font-weight: 800; letter-spacing: .14em; color: #5a1f04; white-space: nowrap; }
    ${COG_CSS}
    .cog.big i { left: 16px; top: 3px; height: 30px; background: linear-gradient(#f1ece0 0 8px, transparent 8px 22px, #f1ece0 22px); }
    .face { color: #f5efe4; }
    .face svg { width: 20px; height: 20px; }
    .slab { border-radius: 3px; background: linear-gradient(#4a4744, #2a2826); box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.22), inset 0 -3px 0 rgba(0,0,0,.35); }
    .chip { border-radius: 4px; background: #121110; box-shadow: 0 2px 3px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.14); }
    .chip svg { width: 17px; height: 17px; }
    .hover .slab { background: linear-gradient(#5d5a56, #353230); }
    .hover .chip { background: #2a2826; }
    .pressed .slab { background: linear-gradient(#2a2826, #353230); box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.6); }
    .pressed .chip { background: #000; box-shadow: inset 0 2px 4px #000; }
    .pressed .face svg { transform: translateY(1px); }
    .active .slab { color: #ff9a55; background: linear-gradient(#3a2416, #2a1a10); box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.6), inset 0 -3px 0 #ff7a2a; }
    .active .chip { color: #1c0a00; background: linear-gradient(#fff3e6, #ffd9b8); box-shadow: 0 2px 3px rgba(0,0,0,.4), inset 0 0 0 1px #fff; }
  `,
  art: `
    <div class="panel"></div><div class="rim"></div>
    <div class="word">STEREO</div>
    <div class="hole" style="left:182px"></div><div class="hole" style="left:286px"></div>
    <div class="hatch"></div>
    <div class="slot" style="left:22px;top:253px;width:324px;height:14px"></div>
    <div class="bar"></div>
    <div class="tiny" style="left:172px;top:346px">VOLUME</div>
    <div class="slot" style="left:170px;top:358px;width:78px;height:14px"></div>
    <div class="box" style="left:24px;top:392px;width:320px;height:174px"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 28, 282, 58, 50, 'slab'),
    button('player.togglePlay', 'play', 86, 282, 82, 50, 'slab', PLAY),
    button('player.stop', 'stop', 168, 282, 58, 50, 'slab'),
    button('player.next', 'next', 226, 282, 58, 50, 'slab'),
    button('player.open', 'open', 284, 282, 56, 50, 'slab'),
    button('player.repeat', 'repeat', 22, 344, 46, 36, 'chip', TOGGLE),
    button('player.shuffle', 'shuffle', 68, 344, 46, 36, 'chip', TOGGLE),
    button('window.equalizer', 'equalizer', 114, 344, 46, 36, 'chip', TOGGLE),
    button('app.playlist', 'list', 254, 344, 46, 36, 'chip', TOGGLE),
    button('app.skins', 'skins', 300, 344, 46, 36, 'chip'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 40, y: 28, width: 290, height: 26, fontSize: 19, color: '#f5efe4' },
    { type: 'text', source: 'track.artist', x: 40, y: 54, width: 290, height: 18, fontSize: 13, color: '#ff7a2a' },
    { type: 'time', source: 'position', x: 40, y: 78, width: 110, height: 40, fontSize: 30, color: '#f5efe4' },
    { type: 'spectrum', x: 176, y: 84, width: 154, height: 30, color: '#ff7a2a' },
    { type: 'text', source: 'player.status', x: 176, y: 118, width: 90, height: 14, fontSize: 10, color: '#b9b0a1' },
    { type: 'time', source: 'duration', x: 266, y: 118, width: 64, height: 14, fontSize: 11, align: 'right', color: '#b9b0a1' },
    { type: 'seekbar', x: 24, y: 256, width: 320, height: 8 },
    { type: 'volume', x: 172, y: 361, width: 74, height: 8 },
    { type: 'playlist', x: 28, y: 396, width: 312, height: 166 },
  ],
  spinners: [bigHub('hub-left', 184, 150), bigHub('hub-right', 288, 150)],
};

// ---- "Meter": dark steel, two meter windows, a cassette in its bay

const meter = {
  folder: 'meter',
  manifest: {
    id: 'io.github.krocon.meter',
    name: 'Meter',
    description: 'Dark steel with two meter windows, a cassette in its bay and a red ring around play.',
    theme: {
      background: '#2a3138', surface: '#151a1f', surfaceRaised: '#3a434c', foreground: '#eef2f5', muted: '#a9b4be',
      accent: '#ff6b60', accentContrast: '#1c0200', border: '#0b0e11', ok: '#7fdca0', danger: '#ffa39b', focus: '#7fc4ff',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif', radius: 3,
    },
  },
  width: 380,
  height: 640,
  pad: 4,
  css: `
    body { background: repeating-linear-gradient(90deg, rgba(255,255,255,.035) 0 .5px, rgba(0,0,0,.06) .5px 1px, transparent 1px 2.5px), linear-gradient(#333c45, #252b31);
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .vu { position: absolute; top: 20px; width: 160px; height: 84px; border-radius: 5px; background: linear-gradient(#12161a, #191f25); overflow: hidden;
      box-shadow: inset 0 2px 6px #000, 0 0 0 1px #0b0e11, 0 1px 0 1px rgba(255,255,255,.12); }
    .vu::before { content: ''; position: absolute; inset: 0;
      background: repeating-conic-gradient(from -42deg at 50% 190%, #a9b4be 0 .7deg, transparent .7deg 4deg);
      -webkit-mask-image: radial-gradient(circle at 50% 190%, transparent 0 138px, #000 138px 146px, transparent 146px); }
    .vu::after { content: ''; position: absolute; inset: 0;
      background: conic-gradient(from 18deg at 50% 190%, #ff6b60 0 24deg, transparent 24deg);
      -webkit-mask-image: radial-gradient(circle at 50% 190%, transparent 0 131px, #000 131px 135px, transparent 135px); }
    .bay { position: absolute; left: 24px; top: 116px; width: 332px; height: 170px; border-radius: 8px; background: #12161a; box-shadow: inset 0 3px 8px #000, 0 1px 0 rgba(255,255,255,.12); }
    .shell { position: absolute; left: 44px; top: 126px; width: 292px; height: 150px; border-radius: 6px; background: linear-gradient(#d3d8dd, #b4bbc2);
      box-shadow: 0 3px 6px rgba(0,0,0,.6), inset 0 1px 0 #fff, inset 0 0 0 1px rgba(0,0,0,.3); }
    .band { position: absolute; left: 12px; top: 8px; width: 268px; height: 54px; border-radius: 3px; background: #151a1f; box-shadow: inset 0 -3px 0 #ff6b60; }
    .glass { position: absolute; left: 62px; top: 68px; width: 168px; height: 46px; border-radius: 23px; background: linear-gradient(#211a15, #0f0c0a); box-shadow: inset 0 2px 5px #000, 0 0 0 2px #8e959c; overflow: hidden; }
    .foot { position: absolute; left: 66px; bottom: 0; width: 160px; height: 26px; background: #9aa1a8; clip-path: polygon(7% 0, 93% 0, 100% 100%, 0 100%); }
    .slot { position: absolute; border-radius: 7px; background: #12161a; box-shadow: inset 0 1px 2px #000, 0 1px 0 rgba(255,255,255,.12); }
    .well { position: absolute; border-radius: 4px; background: #151a1f; box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.12); }
    ${COG_CSS}
    .face { color: #eef2f5; }
    .face svg { width: 20px; height: 20px; }
    .knob { border-radius: 50%; background: radial-gradient(circle at 50% 25%, #4d5863, #1e242a 78%); box-shadow: 0 0 0 1px #0b0e11, 0 3px 4px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.22); }
    .knob.red { color: #ff6b60; box-shadow: 0 0 0 1px #0b0e11, 0 3px 4px rgba(0,0,0,.5), inset 0 0 0 4px #ff6b60, inset 0 0 0 5px #0b0e11; }
    .knob.red svg { width: 28px; height: 28px; }
    .tab { border-radius: 4px; color: #a9b4be; }
    .tab svg { width: 18px; height: 18px; }
    .hover .knob { background: radial-gradient(circle at 50% 25%, #5e6a76, #272e35 78%); }
    .hover .tab { color: #fff; background: rgba(255,255,255,.07); }
    .pressed .knob { background: radial-gradient(circle at 50% 70%, #3b444d, #171c21 78%); }
    .pressed .knob:not(.red) { box-shadow: 0 0 0 1px #0b0e11, inset 0 2px 5px rgba(0,0,0,.7); }
    .pressed .tab { color: #fff; background: rgba(0,0,0,.3); }
    .active .knob.red { color: #fff; box-shadow: 0 0 0 1px #0b0e11, 0 0 10px 2px rgba(255,107,96,.55), inset 0 0 0 4px #ff6b60, inset 0 0 0 5px #0b0e11, inset 0 0 16px rgba(255,107,96,.5); }
    .active .tab { color: #ff6b60; box-shadow: inset 0 -2px 0 #ff6b60; }
  `,
  art: `
    <div class="vu" style="left:24px"></div><div class="vu" style="left:196px"></div>
    <div class="bay"></div>
    <div class="shell"><div class="band"></div><div class="glass"></div><div class="foot"></div></div>
    <div class="slot" style="left:22px;top:315px;width:336px;height:14px"></div>
    <div class="slot" style="left:170px;top:441px;width:88px;height:14px"></div>
    <div class="well" style="left:24px;top:476px;width:332px;height:150px"></div>
  `,
  buttons: [
    button('player.open', 'open', 42, 357, 46, 46, 'knob'),
    button('player.previous', 'previous', 88, 350, 60, 60, 'knob'),
    button('player.togglePlay', 'play', 148, 338, 84, 84, 'knob red', PLAY),
    button('player.next', 'next', 232, 350, 60, 60, 'knob'),
    button('player.stop', 'stop', 292, 357, 46, 46, 'knob'),
    button('player.repeat', 'repeat', 24, 430, 46, 36, 'tab', TOGGLE),
    button('player.shuffle', 'shuffle', 70, 430, 46, 36, 'tab', TOGGLE),
    button('window.equalizer', 'equalizer', 116, 430, 46, 36, 'tab', TOGGLE),
    button('app.playlist', 'list', 264, 430, 46, 36, 'tab', TOGGLE),
    button('app.skins', 'skins', 310, 430, 46, 36, 'tab'),
  ],
  components: [
    { type: 'spectrum', x: 38, y: 58, width: 132, height: 38, color: '#f3ecd6' },
    { type: 'time', source: 'position', x: 208, y: 54, width: 136, height: 44, fontSize: 30, align: 'center', color: '#f3ecd6' },
    { type: 'text', source: 'track.title', x: 66, y: 138, width: 248, height: 22, fontSize: 15, color: '#eef2f5' },
    { type: 'text', source: 'track.artist', x: 66, y: 160, width: 248, height: 18, fontSize: 12, color: '#ff6b60' },
    { type: 'text', source: 'player.status', x: 24, y: 294, width: 200, height: 16, fontSize: 10, color: '#a9b4be' },
    { type: 'time', source: 'duration', x: 276, y: 294, width: 80, height: 16, fontSize: 11, align: 'right', color: '#a9b4be' },
    { type: 'seekbar', x: 24, y: 318, width: 332, height: 8 },
    { type: 'volume', x: 172, y: 444, width: 84, height: 8 },
    { type: 'playlist', x: 28, y: 480, width: 324, height: 142 },
  ],
  packs: cassettePacks({ x: 106, y: 194, width: 168, height: 46, radius: 23 }, [[154, 217], [246, 217]], 82, 42),
  spinners: [smallHub('hub-left', 140, 203), smallHub('hub-right', 232, 203)],
};

// ---- "Ferro": one big black cassette with white hubs

const ferro = {
  folder: 'ferro',
  manifest: {
    id: 'io.github.krocon.ferro',
    name: 'Ferro',
    description: 'One big black cassette: ribbed shell, white hubs and a number in pale blue.',
    theme: {
      background: '#1b1b1c', surface: '#101011', surfaceRaised: '#2e2e30', foreground: '#f3f3f0', muted: '#b1b1ad',
      accent: '#7dbdff', accentContrast: '#06121f', border: '#000000', ok: '#7fdca0', danger: '#ff9d94', focus: '#ffd166',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif', radius: 3,
    },
  },
  width: 400,
  height: 570,
  pad: 2,
  css: `
    body { background: linear-gradient(#232324, #161617); font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .shell { position: absolute; left: 14px; top: 14px; width: 372px; height: 240px; border-radius: 9px;
      background: repeating-linear-gradient(45deg, rgba(255,255,255,.035) 0 1px, transparent 1px 4px), repeating-linear-gradient(-45deg, rgba(255,255,255,.035) 0 1px, transparent 1px 4px), linear-gradient(#262627, #171718);
      box-shadow: 0 4px 8px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.22), inset 0 0 0 1px #000; }
    .paper { position: absolute; left: 18px; top: 14px; width: 336px; height: 30px; border-radius: 3px 3px 0 0; background: #f3f3f0;
      background-image: repeating-linear-gradient(#0000 0 13px, rgba(0,0,0,.35) 13px 14px); background-position: 46px 0; background-size: 280px 100%; background-repeat: no-repeat; }
    .paper::before { content: 'SIDE A'; position: absolute; left: 8px; top: 4px; font-size: 8px; font-weight: 700; letter-spacing: .1em; color: #1b1b1c; }
    .band { position: absolute; left: 18px; top: 44px; width: 336px; height: 54px; background: #101011; }
    .eye { position: absolute; top: 112px; width: 60px; height: 50px; border-radius: 12px; background: #f3f3f0; box-shadow: inset 0 0 0 1px #000; }
    .mid { position: absolute; left: 150px; top: 118px; width: 72px; height: 38px; border-radius: 4px; background: linear-gradient(#211a15, #0f0c0a); box-shadow: inset 0 2px 4px #000, 0 0 0 1px #000; }
    .type { position: absolute; left: 22px; top: 176px; font-size: 21px; letter-spacing: .02em; color: #9d9d99; }
    .type b { font-weight: 800; color: #d4d4d0; }
    .num { position: absolute; right: 22px; top: 170px; font-size: 30px; font-weight: 300; color: #7dbdff; }
    .foot { position: absolute; left: 70px; bottom: 0; width: 232px; height: 30px; background: #111112; clip-path: polygon(6% 0, 94% 0, 100% 100%, 0 100%); }
    .foot::after { content: ''; position: absolute; left: 36px; top: 10px; width: 160px; height: 10px; background: radial-gradient(circle, #f3f3f0 3.5px, transparent 4px) 0 0 / 40px 10px; }
    .slot { position: absolute; border-radius: 7px; background: #0b0b0c; box-shadow: inset 0 1px 2px #000, 0 1px 0 rgba(255,255,255,.1); }
    .well { position: absolute; border-radius: 4px; background: #101011; box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.1); }
    .cog { position: absolute; inset: 0; border-radius: 50%; background: #f3f3f0; box-shadow: inset 0 0 0 4px #f3f3f0, inset 0 0 0 10px #1b1b1c, 0 0 0 1px #000; }
    .cog i { position: absolute; left: 16px; top: 3px; width: 4px; height: 30px; background: linear-gradient(#f3f3f0 0 8px, transparent 8px 22px, #f3f3f0 22px); }
    .cog i:nth-child(2) { transform: rotate(60deg); } .cog i:nth-child(3) { transform: rotate(120deg); }
    .face { color: #f3f3f0; }
    .face svg { width: 20px; height: 20px; }
    .bar { border-radius: 4px; background: linear-gradient(#323234, #1d1d1e); box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.16); }
    .mini { border-radius: 4px; color: #b1b1ad; }
    .mini svg { width: 18px; height: 18px; }
    .hover .bar { background: linear-gradient(#434346, #262627); }
    .hover .mini { color: #fff; background: rgba(255,255,255,.07); }
    .pressed .bar { background: linear-gradient(#1d1d1e, #262627); box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.7); }
    .pressed .mini { color: #fff; background: rgba(0,0,0,.4); }
    .active .bar { color: #7dbdff; box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.16), inset 0 -3px 0 #7dbdff; }
    .active .mini { color: #7dbdff; box-shadow: inset 0 -2px 0 #7dbdff; }
  `,
  art: `
    <div class="shell">
      <div class="paper"></div><div class="band"></div>
      <div class="eye" style="left:84px"></div><div class="eye" style="left:228px"></div><div class="mid"></div>
      <div class="type"><b>FLAC</b> Fe·I lossless</div><div class="num">90</div>
      <div class="foot"></div>
    </div>
    <div class="slot" style="left:14px;top:285px;width:372px;height:14px"></div>
    <div class="slot" style="left:168px;top:373px;width:116px;height:14px"></div>
    <div class="well" style="left:16px;top:406px;width:368px;height:150px"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 20, 308, 72, 48, 'bar'),
    button('player.togglePlay', 'play', 92, 308, 72, 48, 'bar', PLAY),
    button('player.stop', 'stop', 164, 308, 72, 48, 'bar'),
    button('player.next', 'next', 236, 308, 72, 48, 'bar'),
    button('player.open', 'open', 308, 308, 72, 48, 'bar'),
    button('player.repeat', 'repeat', 18, 362, 46, 36, 'mini', TOGGLE),
    button('player.shuffle', 'shuffle', 64, 362, 46, 36, 'mini', TOGGLE),
    button('window.equalizer', 'equalizer', 110, 362, 46, 36, 'mini', TOGGLE),
    button('app.playlist', 'list', 290, 362, 46, 36, 'mini', TOGGLE),
    button('app.skins', 'skins', 336, 362, 46, 36, 'mini'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 42, y: 62, width: 240, height: 24, fontSize: 16, color: '#f3f3f0' },
    { type: 'text', source: 'track.artist', x: 42, y: 86, width: 240, height: 18, fontSize: 12, color: '#7dbdff' },
    { type: 'spectrum', x: 288, y: 66, width: 72, height: 34, color: '#7dbdff' },
    { type: 'time', source: 'position', x: 16, y: 262, width: 80, height: 18, fontSize: 13, color: '#f3f3f0' },
    { type: 'text', source: 'player.status', x: 100, y: 262, width: 200, height: 18, fontSize: 10, align: 'center', color: '#b1b1ad' },
    { type: 'time', source: 'duration', x: 304, y: 262, width: 80, height: 18, fontSize: 13, align: 'right', color: '#b1b1ad' },
    { type: 'seekbar', x: 16, y: 288, width: 368, height: 8 },
    { type: 'volume', x: 170, y: 376, width: 112, height: 8 },
    { type: 'playlist', x: 20, y: 410, width: 360, height: 142 },
  ],
  packs: cassettePacks({ x: 165, y: 133, width: 70, height: 36, radius: 3 }, [[128, 151], [272, 151]], 160, 68),
  spinners: [
    { name: 'hub-left', x: 110, y: 133, width: 36, height: 36, period: 2600, html: '<div class="cog"><i></i><i></i><i></i></div>' },
    { name: 'hub-right', x: 254, y: 133, width: 36, height: 36, period: 2600, html: '<div class="cog"><i></i><i></i><i></i></div>' },
  ],
};

// ---- "Mixtape": a loud label in sky blue, white and black, written by hand

const mixtape = {
  folder: 'mixtape',
  manifest: {
    id: 'io.github.krocon.mixtape',
    name: 'Mixtape',
    description: 'A loud cassette label in sky blue, white and black, the titles written by hand.',
    theme: {
      background: '#f3efe7', surface: '#ffffff', surfaceRaised: '#ffffff', foreground: '#161616', muted: '#565656',
      accent: '#0a6a9e', accentContrast: '#ffffff', border: '#161616', ok: '#1f6b3a', danger: '#a3231b', focus: '#b83216',
      fontFamily: '"Marker Felt", "Segoe Print", "Comic Sans MS", sans-serif', fontMono: '"Marker Felt", "Segoe Print", "Comic Sans MS", sans-serif', radius: 4,
    },
  },
  width: 400,
  height: 580,
  pad: 4,
  css: `
    body { background: linear-gradient(#f7f3ec, #ebe6dc); font-family: "Helvetica Neue", "Arial Narrow", Arial, sans-serif; }
    .shell { position: absolute; left: 16px; top: 16px; width: 368px; height: 238px; border-radius: 10px; background: linear-gradient(#f1ebdf, #dfd8c9);
      box-shadow: 0 4px 8px rgba(60,40,10,.4), inset 0 1px 0 #fff, inset 0 0 0 1px rgba(0,0,0,.3); }
    .lab { position: absolute; left: 14px; top: 12px; width: 340px; height: 184px; border-radius: 6px; background: #2bb7ea; box-shadow: inset 0 0 0 1px rgba(0,0,0,.35); }
    .white { position: absolute; left: 10px; top: 10px; width: 232px; height: 62px; border-radius: 3px; background: #fff;
      background-image: linear-gradient(#2bb7ea, #2bb7ea); background-size: 204px 1.5px; background-position: 20px 32px; background-repeat: no-repeat; }
    .white::before { content: 'A'; position: absolute; left: 5px; top: 2px; font: 800 17px "Helvetica Neue", Arial, sans-serif; color: #161616; }
    .c60 { position: absolute; right: 10px; top: 10px; width: 80px; height: 40px; background: #161616; color: #fff; font: 800 25px/40px "Helvetica Neue", Arial, sans-serif; text-align: center; letter-spacing: .02em; }
    .say { position: absolute; top: 96px; font: 800 20px/22px "Helvetica Neue", "Arial Narrow", Arial, sans-serif; color: #fff; letter-spacing: .01em; }
    .gap { position: absolute; left: 96px; top: 88px; width: 148px; height: 52px; border-radius: 6px; background: #e9e2d2; box-shadow: inset 0 0 0 1px rgba(0,0,0,.4); }
    .gap::after { content: ''; position: absolute; left: 48px; top: 10px; width: 52px; height: 26px; border-radius: 3px; background: linear-gradient(#211a15, #0f0c0a); box-shadow: inset 0 2px 3px rgba(0,0,0,.6); }
    .base { position: absolute; left: 0; bottom: 0; width: 340px; height: 36px; border-radius: 0 0 6px 6px; background: #161616; color: #fff; font: 800 22px/36px "Helvetica Neue", "Arial Narrow", Arial, sans-serif; padding-left: 14px; letter-spacing: .04em; }
    .base i { position: absolute; right: 14px; top: 9px; padding: 0 8px; border: 1.5px solid #fff; font: italic 700 9px/15px "Helvetica Neue", Arial, sans-serif; letter-spacing: .1em; }
    .foot { position: absolute; left: 86px; bottom: 0; width: 196px; height: 30px; background: #cfc8b8; clip-path: polygon(6% 0, 94% 0, 100% 100%, 0 100%); }
    .foot::after { content: ''; position: absolute; left: 38px; top: 10px; width: 120px; height: 10px; background: radial-gradient(circle, #161616 3.5px, transparent 4px) 0 0 / 30px 10px; }
    .slot { position: absolute; border-radius: 7px; background: #d2ccbf; box-shadow: inset 0 1px 2px rgba(0,0,0,.5), 0 1px 0 #fff; }
    .card { position: absolute; border-radius: 4px; background: #fff; box-shadow: 0 0 0 1.5px #161616, 4px 4px 0 #2bb7ea; }
    ${COG_CSS}
    .cog { background: #fff; box-shadow: inset 0 0 0 3px #fff, inset 0 0 0 8px #161616, 0 0 0 2px #161616; }
    .cog i { background: linear-gradient(#fff 0 6px, transparent 6px 18px, #fff 18px); }
    .face { color: #fff; }
    .face svg { width: 22px; height: 22px; }
    .puck { border-radius: 50%; background: #161616; box-shadow: 3px 3px 0 #2bb7ea; }
    .puck.blue { color: #161616; background: #2bb7ea; box-shadow: 0 0 0 2px #161616, 3px 3px 0 2px #161616; }
    .tag { border-radius: 4px; color: #161616; background: #fff; box-shadow: 0 0 0 1.5px #161616; }
    .tag svg { width: 17px; height: 17px; }
    .hover .puck { background: #333; }
    .hover .puck.blue { background: #5acbf2; }
    .hover .tag { background: #e3f5fc; }
    .pressed .puck { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #2bb7ea; }
    .pressed .puck.blue { transform: translate(2px, 2px); box-shadow: 0 0 0 2px #161616, 1px 1px 0 2px #161616; }
    .pressed .tag { background: #161616; color: #fff; }
    .active .puck.blue { background: #fff; }
    .active .tag { color: #fff; background: #0a6a9e; }
  `,
  art: `
    <div class="shell">
      <div class="lab"><div class="white"></div><div class="c60">C-60</div>
        <div class="say" style="left:14px">HI-FI</div><div class="gap"></div><div class="say" style="left:256px;top:86px">LOW<br>NOISE</div>
        <div class="base">LOSSLESS<i>STEREO</i></div></div>
      <div class="foot"></div>
    </div>
    <div class="slot" style="left:14px;top:285px;width:372px;height:14px"></div>
    <div class="slot" style="left:176px;top:391px;width:102px;height:14px"></div>
    <div class="card" style="left:18px;top:424px;width:360px;height:138px"></div>
  `,
  buttons: [
    button('player.open', 'open', 30, 314, 56, 56, 'puck'),
    button('player.previous', 'previous', 96, 314, 56, 56, 'puck'),
    button('player.togglePlay', 'play', 164, 306, 72, 72, 'puck blue', PLAY),
    button('player.next', 'next', 248, 314, 56, 56, 'puck'),
    button('player.stop', 'stop', 314, 314, 56, 56, 'puck'),
    button('player.repeat', 'repeat', 16, 380, 50, 38, 'tag', TOGGLE),
    button('player.shuffle', 'shuffle', 66, 380, 50, 38, 'tag', TOGGLE),
    button('window.equalizer', 'equalizer', 116, 380, 50, 38, 'tag', TOGGLE),
    button('app.playlist', 'list', 284, 380, 50, 38, 'tag', TOGGLE),
    button('app.skins', 'skins', 334, 380, 50, 38, 'tag'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 64, y: 40, width: 206, height: 28, fontSize: 17, color: '#161616' },
    { type: 'text', source: 'track.artist', x: 64, y: 72, width: 206, height: 24, fontSize: 14, color: '#0a6a9e' },
    { type: 'time', source: 'position', x: 16, y: 262, width: 80, height: 20, fontSize: 15, color: '#161616' },
    { type: 'text', source: 'player.status', x: 96, y: 262, width: 100, height: 20, fontSize: 11, color: '#565656' },
    { type: 'spectrum', x: 200, y: 262, width: 100, height: 18, color: '#0a6a9e' },
    { type: 'time', source: 'duration', x: 304, y: 262, width: 80, height: 20, fontSize: 15, align: 'right', color: '#565656' },
    { type: 'seekbar', x: 16, y: 288, width: 368, height: 8 },
    { type: 'volume', x: 178, y: 394, width: 98, height: 8 },
    { type: 'playlist', x: 22, y: 428, width: 352, height: 130 },
  ],
  packs: cassettePacks({ x: 174, y: 126, width: 52, height: 26, radius: 3 }, [[150, 142], [236, 142]], 124, 44),
  spinners: [smallHub('hub-left', 136, 128), smallHub('hub-right', 222, 128)],
};

// ---- "System": white marks on black, one reel that turns, one green light

const systemSkin = {
  folder: 'system',
  manifest: {
    id: 'io.github.krocon.system',
    name: 'System',
    description: 'White marks on black: dots, hairlines, a reel that turns and a single green light.',
    theme: {
      background: '#0c0c0c', surface: '#000000', surfaceRaised: '#1f1f1f', foreground: '#f5f5f5', muted: '#a9a9a9',
      accent: '#49e58f', accentContrast: '#00210e', border: '#5c5c5c', ok: '#49e58f', danger: '#ff8f85', focus: '#7fc4ff',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif', radius: 1,
    },
  },
  width: 380,
  height: 610,
  pad: 5,
  css: `
    body { background: #0c0c0c; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .word { position: absolute; left: 24px; top: 18px; font-size: 12px; font-weight: 700; color: #f5f5f5; letter-spacing: .01em; }
    .dots { position: absolute; height: 8px; background: radial-gradient(circle, #f5f5f5 2.6px, transparent 3px) 0 0 / 14px 8px; }
    .line { position: absolute; height: 1px; background: #f5f5f5; opacity: .5; }
    .scale { position: absolute; left: 24px; top: 190px; width: 10px; height: 60px; border: 1px solid #f5f5f5;
      background: linear-gradient(#ff5a4f 0 30%, transparent 30%), repeating-linear-gradient(#0000 0 4px, #f5f5f5 4px 5px); }
    .seat { position: absolute; left: 196px; top: 92px; width: 164px; height: 164px; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(245,245,245,.5); }
    .led { position: absolute; width: 7px; height: 7px; border-radius: 50%; }
    .frame { position: absolute; background: #000; box-shadow: inset 0 0 0 1px #5c5c5c; }
    .wheel { position: absolute; inset: 6px; border-radius: 50%; border: 9px solid #f5f5f5;
      background: radial-gradient(circle, #0c0c0c 0 5px, #f5f5f5 5px 22px, transparent 22px); }
    .wheel b { position: absolute; left: 50%; top: 50%; width: 22px; height: 67px; margin-left: -11px; transform-origin: 50% 0; background: #f5f5f5; }
    .face { color: #f5f5f5; }
    .face svg { width: 18px; height: 18px; }
    .dot { border-radius: 50%; box-shadow: inset 0 0 0 1.5px #f5f5f5; }
    .dot.full { color: #0c0c0c; background: #f5f5f5; }
    .dot.full svg { width: 22px; height: 22px; }
    .hover .dot { background: #2a2a2a; }
    .hover .dot.full { background: #fff; box-shadow: 0 0 0 3px #0c0c0c, 0 0 0 4.5px #f5f5f5; }
    .pressed .dot { color: #0c0c0c; background: #f5f5f5; }
    .pressed .dot.full { background: #a9a9a9; }
    .active .dot { color: #49e58f; box-shadow: inset 0 0 0 1.5px #49e58f; }
    .active .dot.full { color: #00210e; background: #49e58f; box-shadow: 0 0 10px 1px rgba(73,229,143,.6); }
  `,
  art: `
    <div class="word">systems</div>
    <div class="dots" style="left:250px;top:22px;width:56px"></div>
    <div class="led" style="left:320px;top:22px;background:#49e58f"></div><div class="led" style="left:334px;top:22px;background:#f5f5f5"></div><div class="led" style="left:348px;top:22px;background:#ff5a4f"></div>
    <div class="line" style="left:24px;top:40px;width:332px"></div>
    <div class="scale"></div>
    <div class="seat"></div>
    <div class="dots" style="left:24px;top:262px;width:112px"></div>
    <div class="line" style="left:24px;top:352px;width:332px;opacity:.25"></div>
    <div class="frame" style="left:24px;top:418px;width:332px;height:174px"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 22, 292, 54, 54, 'dot'),
    button('player.togglePlay', 'play', 86, 292, 54, 54, 'dot full', PLAY),
    button('player.stop', 'stop', 150, 292, 54, 54, 'dot'),
    button('player.next', 'next', 214, 292, 54, 54, 'dot'),
    button('player.open', 'open', 278, 292, 54, 54, 'dot'),
    button('player.repeat', 'repeat', 22, 362, 46, 46, 'dot', TOGGLE),
    button('player.shuffle', 'shuffle', 68, 362, 46, 46, 'dot', TOGGLE),
    button('window.equalizer', 'equalizer', 114, 362, 46, 46, 'dot', TOGGLE),
    button('app.playlist', 'list', 266, 362, 46, 46, 'dot', TOGGLE),
    button('app.skins', 'skins', 312, 362, 46, 46, 'dot'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 24, y: 50, width: 332, height: 22, fontSize: 15, color: '#f5f5f5' },
    { type: 'text', source: 'track.artist', x: 24, y: 72, width: 332, height: 16, fontSize: 11, color: '#a9a9a9' },
    { type: 'time', source: 'position', x: 24, y: 104, width: 160, height: 56, fontSize: 44, color: '#f5f5f5' },
    { type: 'text', source: 'player.status', x: 24, y: 162, width: 100, height: 14, fontSize: 10, color: '#49e58f' },
    { type: 'time', source: 'duration', x: 104, y: 162, width: 80, height: 14, fontSize: 10, align: 'right', color: '#a9a9a9' },
    { type: 'spectrum', x: 44, y: 190, width: 140, height: 60, color: '#f5f5f5' },
    { type: 'seekbar', x: 24, y: 276, width: 332, height: 6 },
    { type: 'volume', x: 172, y: 382, width: 86, height: 6 },
    { type: 'playlist', x: 28, y: 422, width: 324, height: 166 },
  ],
  spinners: [
    { name: 'wheel', x: 196, y: 92, width: 164, height: 164, period: 3000, html: '<div class="wheel"><b></b><b style="transform:rotate(120deg)"></b><b style="transform:rotate(240deg)"></b></div>' },
  ],
};

// ---- "Console": matt grey, keys you press into the surface, small lights above them

const consoleSkin = {
  folder: 'console',
  manifest: {
    id: 'io.github.krocon.console',
    name: 'Console',
    description: 'Matt grey with hollow keys you press into the surface, small lights and one red key.',
    theme: {
      background: '#c5c7c9', surface: '#d7d9db', surfaceRaised: '#e7e9eb', foreground: '#1b1d1f', muted: '#44484c',
      accent: '#00513f', accentContrast: '#ffffff', border: '#8b8e91', ok: '#0b5a2b', danger: '#8f1d16', focus: '#1f5fbf',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif', radius: 4,
    },
  },
  width: 400,
  height: 580,
  pad: 5,
  css: `
    body { background: linear-gradient(160deg, #ccced0, #bbbdbf); font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .lcd { position: absolute; border-radius: 6px; background: #d7d9db; box-shadow: inset 0 2px 5px rgba(0,0,0,.4), inset 0 0 0 1px rgba(0,0,0,.25), 0 1px 0 rgba(255,255,255,.7); }
    .slot { position: absolute; border-radius: 7px; background: #a9acae; box-shadow: inset 0 1px 2px rgba(0,0,0,.5), 0 1px 0 rgba(255,255,255,.7); }
    .rail { position: absolute; left: 22px; top: 262px; width: 356px; height: 66px; border-radius: 8px; background: #2a2c2e; box-shadow: inset 0 2px 4px #000, 0 1px 0 rgba(255,255,255,.7); }
    .grill { position: absolute; width: 18px; height: 18px; background: radial-gradient(circle, #44484c 1.6px, transparent 2px) 0 0 / 6px 6px; }
    .tiny { position: absolute; font-size: 8px; letter-spacing: .06em; color: #44484c; text-align: center; white-space: nowrap; }
    .face { color: #2a2c2e; }
    .face svg { width: 22px; height: 22px; }
    .bowl { border-radius: 50%; top: 18px !important; background: linear-gradient(160deg, #a9acae, #e9ebed);
      box-shadow: 0 0 0 3px #d2d4d6, 0 0 0 4px #8b8e91, 0 4px 6px rgba(0,0,0,.3), inset 0 3px 6px rgba(0,0,0,.25); }
    .bowl::before { content: ''; position: absolute; left: 50%; top: -15px; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: #5a5e62; }
    .cell { border-radius: 5px; background: linear-gradient(160deg, #b3b6b8, #e3e5e7); box-shadow: 0 0 0 1px #17181a, inset 0 3px 5px rgba(0,0,0,.22); }
    .cell.red { color: #fff; background: linear-gradient(160deg, #c22a20, #ee5a4d); }
    .hover .bowl, .hover .cell { background: linear-gradient(160deg, #b7babc, #f5f7f9); }
    .hover .cell.red { background: linear-gradient(160deg, #d2382d, #f77467); }
    .pressed .bowl { background: linear-gradient(160deg, #94979a, #cfd1d3); box-shadow: 0 0 0 3px #d2d4d6, 0 0 0 4px #8b8e91, inset 0 5px 9px rgba(0,0,0,.4); }
    .pressed .cell { background: linear-gradient(160deg, #94979a, #cfd1d3); box-shadow: 0 0 0 1px #17181a, inset 0 5px 8px rgba(0,0,0,.4); }
    .pressed .cell.red { background: linear-gradient(160deg, #9d1f17, #cf453a); }
    .active .bowl::before { background: #19e0b6; box-shadow: 0 0 6px 2px rgba(25,224,182,.8); }
    .active .bowl { color: #00513f; }
    .active .cell { color: #00513f; background: linear-gradient(160deg, #9fd9cc, #d9f3ee); box-shadow: 0 0 0 1px #17181a, inset 0 3px 5px rgba(0,0,0,.22), inset 0 -3px 0 #19e0b6; }
  `,
  art: `
    <div class="lcd" style="left:22px;top:18px;width:356px;height:100px"></div>
    <div class="slot" style="left:22px;top:129px;width:356px;height:14px"></div>
    <div class="rail"></div>
    <div class="tiny" style="left:23px;top:332px;width:59px">repeat</div><div class="tiny" style="left:82px;top:332px;width:59px">shuffle</div><div class="tiny" style="left:141px;top:332px;width:59px">eq</div><div class="tiny" style="left:200px;top:332px;width:59px">list</div><div class="tiny" style="left:259px;top:332px;width:59px">skin</div><div class="tiny" style="left:318px;top:332px;width:59px">stop</div>
    <div class="grill" style="left:24px;top:352px"></div><div class="tiny" style="left:48px;top:356px">volume</div>
    <div class="slot" style="left:96px;top:353px;width:282px;height:14px"></div>
    <div class="lcd" style="left:22px;top:380px;width:356px;height:184px"></div>
  `,
  buttons: [
    button('player.previous', 'previous', 24, 150, 88, 106, 'bowl'),
    button('player.togglePlay', 'play', 112, 150, 88, 106, 'bowl', PLAY),
    button('player.next', 'next', 200, 150, 88, 106, 'bowl'),
    button('player.open', 'open', 288, 150, 88, 106, 'bowl'),
    button('player.repeat', 'repeat', 23, 264, 59, 62, 'cell', TOGGLE),
    button('player.shuffle', 'shuffle', 82, 264, 59, 62, 'cell', TOGGLE),
    button('window.equalizer', 'equalizer', 141, 264, 59, 62, 'cell', TOGGLE),
    button('app.playlist', 'list', 200, 264, 59, 62, 'cell', TOGGLE),
    button('app.skins', 'skins', 259, 264, 59, 62, 'cell'),
    button('player.stop', 'stop', 318, 264, 59, 62, 'cell red'),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 36, y: 26, width: 328, height: 24, fontSize: 16, color: '#1b1d1f' },
    { type: 'text', source: 'track.artist', x: 36, y: 50, width: 328, height: 18, fontSize: 12, color: '#44484c' },
    { type: 'time', source: 'position', x: 36, y: 72, width: 96, height: 38, fontSize: 28, color: '#1b1d1f' },
    { type: 'spectrum', x: 140, y: 78, width: 130, height: 28, color: '#00513f' },
    { type: 'text', source: 'player.status', x: 276, y: 78, width: 88, height: 14, fontSize: 10, align: 'right', color: '#00513f' },
    { type: 'time', source: 'duration', x: 276, y: 94, width: 88, height: 14, fontSize: 11, align: 'right', color: '#44484c' },
    { type: 'seekbar', x: 24, y: 132, width: 352, height: 8 },
    { type: 'volume', x: 98, y: 356, width: 278, height: 8 },
    { type: 'playlist', x: 26, y: 384, width: 348, height: 176 },
  ],
};

// ---- "Dial": one big turned knob; its mark shows the position and turning it seeks

const dial = {
  folder: 'dial',
  manifest: {
    id: 'io.github.krocon.dial',
    name: 'Dial',
    description: 'One big turned aluminium knob: its green mark shows the position, turning it seeks.',
    theme: {
      background: '#e3e4e5', surface: '#f3f4f5', surfaceRaised: '#ffffff', foreground: '#1c1d1f', muted: '#54575a',
      accent: '#256b0c', accentContrast: '#ffffff', border: '#a5a7a9', ok: '#256b0c', danger: '#a3231b', focus: '#1f5fbf',
      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontMono: '"Helvetica Neue", Helvetica, Arial, sans-serif', radius: 3,
    },
  },
  width: 360,
  height: 680,
  pad: 5,
  css: `
    body { background: linear-gradient(#f0f1f2, #d9dadb); font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; }
    .seat { position: absolute; left: 56px; top: 116px; width: 248px; height: 248px; border-radius: 50%; background: linear-gradient(#d2d3d4, #f6f7f8);
      box-shadow: inset 0 2px 5px rgba(0,0,0,.25), 0 1px 0 #fff; }
    .ticks { position: absolute; left: 40px; top: 100px; width: 280px; height: 280px; border-radius: 50%;
      background: repeating-conic-gradient(from 220deg, #54575a 0 .8deg, transparent .8deg 10deg);
      -webkit-mask-image: radial-gradient(circle, transparent 0 131px, #000 131px 138px, transparent 138px), conic-gradient(from 219deg, #000 0 282deg, transparent 282deg); -webkit-mask-composite: source-in; }
    .sign { position: absolute; top: 352px; font-size: 14px; color: #54575a; }
    .shade { position: absolute; left: 70px; top: 136px; width: 220px; height: 220px; border-radius: 50%; box-shadow: 0 12px 16px rgba(0,0,0,.3), 0 2px 3px rgba(0,0,0,.35); }
    .slot { position: absolute; border-radius: 7px; background: #c9cacb; box-shadow: inset 0 1px 2px rgba(0,0,0,.45), 0 1px 0 #fff; }
    .sheet { position: absolute; border-radius: 3px; background: #f3f4f5; box-shadow: inset 0 0 0 1px #a5a7a9; }
    .cap { position: absolute; font-size: 8px; letter-spacing: .08em; color: #54575a; white-space: nowrap; }
    .turn { position: absolute; inset: 0; border-radius: 50%;
      background: conic-gradient(from 0deg, #fdfdfd, #b9bbbd 12%, #f4f5f6 25%, #aeb0b2 37%, #fdfdfd 50%, #b9bbbd 62%, #f4f5f6 75%, #aeb0b2 87%, #fdfdfd);
      box-shadow: inset 0 0 0 1px #8f9193, inset 0 0 0 7px rgba(255,255,255,.35), inset 0 0 0 8px rgba(0,0,0,.12); }
    .turn::after { content: ''; position: absolute; left: 50%; top: 12px; width: 6px; height: 34px; margin-left: -3px; border-radius: 3px; background: #4fb81f; box-shadow: inset 0 0 0 1px rgba(0,0,0,.25); }
    .face { color: #1c1d1f; }
    .face svg { width: 18px; height: 18px; }
    .pad { border-radius: 50%; background: linear-gradient(#ffffff, #dcddde); box-shadow: 0 0 0 1px #9c9ea0, 0 2px 3px rgba(0,0,0,.2); }
    .pad.dark { color: #fff; background: linear-gradient(#3c3e40, #1c1d1f); box-shadow: 0 0 0 1px #000, 0 2px 3px rgba(0,0,0,.3); }
    .pad.dark svg { width: 24px; height: 24px; }
    .hover .pad { background: linear-gradient(#fff, #ebeced); }
    .hover .pad.dark { background: linear-gradient(#4e5052, #26272a); }
    .pressed .pad { background: linear-gradient(#d0d1d2, #e6e7e8); box-shadow: 0 0 0 1px #9c9ea0, inset 0 2px 4px rgba(0,0,0,.3); }
    .pressed .pad.dark { background: linear-gradient(#1c1d1f, #2c2d30); box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.7); }
    .active .pad { color: #256b0c; box-shadow: 0 0 0 1px #256b0c, 0 0 0 3px rgba(79,184,31,.45); }
    .active .pad.dark { color: #7fe24d; box-shadow: 0 0 0 1px #000, 0 0 0 3px #4fb81f; }
  `,
  art: `
    <div class="ticks"></div><div class="seat"></div><div class="shade"></div>
    <div class="sign" style="left:66px">–</div><div class="sign" style="right:66px">+</div>
    <div class="cap" style="left:166px;top:473px">volume</div>
    <div class="slot" style="left:164px;top:485px;width:80px;height:14px"></div>
    <div class="sheet" style="left:22px;top:516px;width:316px;height:148px"></div>
  `,
  buttons: [
    button('player.open', 'open', 26, 408, 52, 52, 'pad'),
    button('player.previous', 'previous', 84, 408, 52, 52, 'pad'),
    button('player.togglePlay', 'play', 144, 398, 72, 72, 'pad dark', PLAY),
    button('player.next', 'next', 224, 408, 52, 52, 'pad'),
    button('player.stop', 'stop', 282, 408, 52, 52, 'pad'),
    button('player.repeat', 'repeat', 20, 468, 46, 46, 'pad', TOGGLE),
    button('player.shuffle', 'shuffle', 66, 468, 46, 46, 'pad', TOGGLE),
    button('window.equalizer', 'equalizer', 112, 468, 46, 46, 'pad', TOGGLE),
    button('app.playlist', 'list', 248, 468, 46, 46, 'pad', TOGGLE),
    button('app.skins', 'skins', 294, 468, 46, 46, 'pad'),
  ],
  components: [
    { type: 'time', source: 'position', x: 24, y: 14, width: 312, height: 44, fontSize: 34, align: 'center', color: '#1c1d1f' },
    { type: 'text', source: 'track.title', x: 24, y: 60, width: 312, height: 22, fontSize: 15, align: 'center', color: '#1c1d1f' },
    { type: 'text', source: 'track.artist', x: 24, y: 82, width: 312, height: 16, fontSize: 11, align: 'center', color: '#54575a' },
    { type: 'text', source: 'player.status', x: 24, y: 376, width: 90, height: 16, fontSize: 10, color: '#256b0c' },
    { type: 'spectrum', x: 120, y: 374, width: 120, height: 18, color: '#256b0c' },
    { type: 'time', source: 'duration', x: 246, y: 376, width: 90, height: 16, fontSize: 11, align: 'right', color: '#54575a' },
    { type: 'volume', x: 166, y: 488, width: 76, height: 8 },
    { type: 'playlist', x: 26, y: 520, width: 308, height: 140 },
  ],
  needles: [
    { name: 'knob', x: 70, y: 130, width: 220, height: 220, pivotX: 110, pivotY: 110, from: -140, to: 140, rest: -140, html: '<div class="turn"></div>' },
  ],
};

// ---------------------------------------------------------------- a kit for the lower half
//
// Many skins differ in their face and share the order below it: seek bar, five transport keys,
// three switches with the volume and the skin key, the track list. `lower` lays that out from
// a height `y` down; the skin gives the looks.

const STATES = `
    .hover .face { filter: brightness(1.12); }
    .pressed .face { filter: brightness(.84); }
    .pressed .face svg { transform: translateY(1px); }`;

/** Slots for the sliders and the bed of the track list, for a light or a dark skin. */
const beds = (slot, well, light) => `
    .slot { position: absolute; border-radius: 7px; background: ${slot};
      box-shadow: inset 0 1px 2px rgba(0,0,0,${light ? 0.45 : 0.9}), 0 1px 0 rgba(255,255,255,${light ? 0.8 : 0.1}); }
    .well { position: absolute; border-radius: 4px; background: ${well};
      box-shadow: ${light ? 'inset 0 0 0 1px rgba(0,0,0,.28)' : 'inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.1)'}; }`;

function lower({ width, y, margin = 24, look, playLook = look, toggleLook = look, big = 72, mid = 56, toggle = [46, 38], list = 150, seek = true }) {
  const inner = width - 2 * margin;
  const rowY = seek ? y + 24 : y;
  const start = Math.round((width - 4 * mid - big) / 2);
  const midY = rowY + (big - mid) / 2;
  const [tw, th] = toggle;
  const toggleY = rowY + big + 8;
  const volumeX = margin + 3 * tw + 12;
  const volumeWidth = width - margin - 2 * tw - 10 - volumeX;
  const volumeY = toggleY + Math.round(th / 2) - 4;
  const listY = toggleY + th + 10;
  return {
    height: listY + list + 14,
    resize: { stretchY: listY + Math.round(list / 2) },
    art: `
      ${seek ? `<div class="slot" style="left:${margin - 2}px;top:${y}px;width:${inner + 4}px;height:14px"></div>` : ''}
      <div class="slot" style="left:${volumeX - 2}px;top:${volumeY - 3}px;width:${volumeWidth + 4}px;height:14px"></div>
      <div class="well" style="left:${margin}px;top:${listY}px;width:${inner}px;height:${list}px"></div>`,
    buttons: [
      button('player.open', 'open', start, midY, mid, mid, look),
      button('player.previous', 'previous', start + mid, midY, mid, mid, look),
      button('player.togglePlay', 'play', start + 2 * mid, rowY, big, big, playLook, PLAY),
      button('player.next', 'next', start + 2 * mid + big, midY, mid, mid, look),
      button('player.stop', 'stop', start + 3 * mid + big, midY, mid, mid, look),
      button('player.repeat', 'repeat', margin - 2, toggleY, tw, th, toggleLook, TOGGLE),
      button('player.shuffle', 'shuffle', margin - 2 + tw, toggleY, tw, th, toggleLook, TOGGLE),
      button('window.equalizer', 'equalizer', margin - 2 + 2 * tw, toggleY, tw, th, toggleLook, TOGGLE),
      button('app.playlist', 'list', width - margin - 2 * tw + 2, toggleY, tw, th, toggleLook, TOGGLE),
      button('app.skins', 'skins', width - margin - tw + 2, toggleY, tw, th, toggleLook),
    ],
    components: [
      ...(seek ? [{ type: 'seekbar', x: margin, y: y + 3, width: inner, height: 8 }] : []),
      { type: 'volume', x: volumeX, y: volumeY, width: volumeWidth, height: 8 },
      { type: 'playlist', x: margin + 4, y: listY + 4, width: inner - 8, height: list - 8 },
    ],
  };
}

/** The usual lines of a display in a box `w` wide and about 100 high. */
const display = (x, y, w, c) => [
  { type: 'text', source: 'track.title', x, y, width: w, height: 22, fontSize: 16, color: c.title },
  { type: 'text', source: 'track.artist', x, y: y + 23, width: w, height: 16, fontSize: 12, color: c.artist },
  { type: 'time', source: 'position', x, y: y + 46, width: 100, height: 38, fontSize: 28, color: c.time },
  { type: 'spectrum', x: x + 108, y: y + 52, width: w - 198, height: 28, color: c.bars },
  { type: 'text', source: 'player.status', x: x + w - 84, y: y + 52, width: 84, height: 14, fontSize: 10, align: 'right', color: c.artist },
  { type: 'time', source: 'duration', x: x + w - 84, y: y + 68, width: 84, height: 14, fontSize: 11, align: 'right', color: c.muted },
];

const theme = (colours, fontFamily, radius = 3, fontMono = fontFamily) => ({ ...colours, fontFamily, fontMono, radius });
const HELVETICA = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const skin = (folder, name, description, keywords, more) => ({
  folder,
  manifest: { id: `io.github.krocon.${folder}`, name, description, theme: more.theme },
  keywords,
  pad: 4,
  ...more,
});

// ---- "Pocket": a pocket calculator that plays music

const pocketLow = lower({ width: 340, y: 136, look: 'key', playLook: 'key red', toggleLook: 'key green', big: 64, mid: 54, toggle: [46, 46], list: 150 });
const pocket = skin('pocket', 'Pocket', 'A white pocket calculator that plays music: a slanted display and round keys in three colours.', ['calculator', 'light', 'minimal', 'white', 'round keys'], {
  theme: theme({ background: '#f1f1ee', surface: '#dfe5da', surfaceRaised: '#ffffff', foreground: '#1b201c', muted: '#4d564f', accent: '#9c2b1e', accentContrast: '#ffffff', border: '#9aa39b', ok: '#1f6b3a', danger: '#9c2b1e', focus: '#1f5fbf' }, HELVETICA, 3, '"Menlo", "Consolas", monospace'),
  width: 340,
  height: pocketLow.height,
  resize: pocketLow.resize,
  css: `
    body { background: linear-gradient(170deg, #fafaf8, #e9e9e5); box-shadow: inset 0 0 0 1px #c9c9c4, inset 0 2px 0 #fff; font-family: ${HELVETICA}; }
    .bezel { position: absolute; left: 22px; top: 22px; width: 296px; height: 104px; border-radius: 6px; background: linear-gradient(#d9d9d5, #f4f4f1); box-shadow: inset 0 1px 3px rgba(0,0,0,.35), 0 1px 0 #fff; }
    .lcd { position: absolute; left: 10px; top: 10px; right: 10px; bottom: 10px; border-radius: 3px; background: linear-gradient(#d6ddd1, #e6ebe1); box-shadow: inset 0 2px 5px rgba(0,0,0,.4), inset 0 0 0 1px rgba(0,0,0,.35); }
    ${beds('#cfcfca', '#dfe5da', true)}
    .face { color: #fff; } .face svg { width: 42%; height: 42%; }
    .key { border-radius: 50%; background: radial-gradient(circle at 40% 30%, #5c6862, #2f3a35 75%); box-shadow: 0 2px 3px rgba(0,0,0,.35), 0 0 0 1px #1d2521, inset 0 1px 0 rgba(255,255,255,.3); }
    .key.red { background: radial-gradient(circle at 40% 30%, #e0503f, #a3261a 75%); box-shadow: 0 2px 3px rgba(0,0,0,.35), 0 0 0 1px #6d150d, inset 0 1px 0 rgba(255,255,255,.4); }
    .key.green { background: radial-gradient(circle at 40% 30%, #6f9a84, #3d6551 75%); box-shadow: 0 2px 3px rgba(0,0,0,.35), 0 0 0 1px #24402f, inset 0 1px 0 rgba(255,255,255,.3); }
    .key.green svg { width: 18px; height: 18px; }
    ${STATES}
    .pressed .key { box-shadow: 0 0 0 1px #1d2521, inset 0 2px 4px rgba(0,0,0,.6); }
    .active .key.red { box-shadow: 0 0 0 1px #6d150d, 0 0 0 3px #f1f1ee, 0 0 0 4.5px #c0392b, inset 0 1px 0 rgba(255,255,255,.4); }
    .active .key.green { background: radial-gradient(circle at 40% 30%, #f6f6f3, #cfd6cf 75%); color: #24402f; box-shadow: 0 0 0 1px #24402f, inset 0 2px 3px rgba(0,0,0,.25); }
  `,
  art: `<div class="bezel"><div class="lcd"></div></div>${pocketLow.art}`,
  buttons: pocketLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 42, y: 38, width: 256, height: 18, fontSize: 13, color: '#1b201c' },
    { type: 'text', source: 'track.artist', x: 42, y: 56, width: 150, height: 14, fontSize: 10, color: '#4d564f' },
    { type: 'spectrum', x: 42, y: 76, width: 110, height: 30, color: '#4d564f' },
    { type: 'text', source: 'player.status', x: 200, y: 56, width: 98, height: 14, fontSize: 10, align: 'right', color: '#9c2b1e' },
    { type: 'time', source: 'position', x: 160, y: 70, width: 138, height: 40, fontSize: 32, align: 'right', color: '#1b201c' },
    ...pocketLow.components,
  ],
});

// ---- "Beat": a drum machine, warm dark rubber and one pad that glows

const beatLow = lower({ width: 380, y: 140, look: 'rubber', playLook: 'pad', toggleLook: 'rubber', big: 84, mid: 56, toggle: [46, 40], list: 150 });
const beat = skin('beat', 'Beat', 'A drum machine in warm dark rubber, with one pad that glows pink while the music plays.', ['drum machine', 'dark', 'pink', 'rubber', 'glow'], {
  theme: theme({ background: '#3b3835', surface: '#221f1d', surfaceRaised: '#4a4642', foreground: '#f1ece4', muted: '#b9b1a6', accent: '#ff7ab6', accentContrast: '#2a0014', border: '#151312', ok: '#7fdca0', danger: '#ffa39b', focus: '#7fc4ff' }, HELVETICA),
  width: 380,
  height: beatLow.height,
  resize: beatLow.resize,
  css: `
    body { background: radial-gradient(120% 70% at 50% 0%, #4a4642, #33302d 70%); font-family: ${HELVETICA}; }
    .screen { position: absolute; left: 22px; top: 20px; width: 336px; height: 108px; border-radius: 6px; background: linear-gradient(#1d1b19, #262321); box-shadow: inset 0 3px 8px #000, 0 1px 0 rgba(255,255,255,.12); }
    .mark { position: absolute; font-size: 7.5px; font-weight: 700; letter-spacing: .18em; color: #b9b1a6; white-space: nowrap; }
    ${beds('#1b1917', '#221f1d', false)}
    .face { color: #f1ece4; } .face svg { width: 20px; height: 20px; }
    .rubber { border-radius: 50%; background: radial-gradient(circle at 50% 22%, #57524d, #24211f 78%); box-shadow: 0 0 0 1px #121110, 0 4px 5px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.2); }
    .pad { border-radius: 50%; color: #4a1730; background: radial-gradient(circle, rgba(255,255,255,.14) 1px, transparent 1.4px) 0 0 / 6px 6px, radial-gradient(circle at 50% 35%, #7d3a57, #4a1c31 75%); box-shadow: 0 0 0 1px #121110, 0 0 0 5px #24211f, 0 0 0 6px #121110, inset 0 2px 5px rgba(0,0,0,.5); }
    .pad svg { width: 28px; height: 28px; color: #f6d5e3; }
    ${STATES}
    .pressed .rubber { box-shadow: 0 0 0 1px #121110, inset 0 3px 6px rgba(0,0,0,.7); }
    .active .rubber { color: #ff7ab6; box-shadow: 0 0 0 1px #121110, 0 4px 5px rgba(0,0,0,.5), inset 0 0 0 2px #ff7ab6; }
    .active .pad { background: radial-gradient(circle, rgba(255,255,255,.35) 1px, transparent 1.4px) 0 0 / 6px 6px, radial-gradient(circle at 50% 35%, #ffd5e8, #ff5fa5 70%);
      box-shadow: 0 0 0 1px #121110, 0 0 0 5px #24211f, 0 0 0 6px #121110, 0 0 18px 6px rgba(255,95,165,.55); }
    .active .pad svg { color: #4a0c28; }
  `,
  art: `<div class="screen"></div>${beatLow.art}`,
  buttons: beatLow.buttons,
  components: [...display(36, 28, 308, { title: '#f1ece4', artist: '#ff7ab6', time: '#f1ece4', bars: '#ff7ab6', muted: '#b9b1a6' }), ...beatLow.components],
});

// ---- "Stripe": a flat drawing, black outlines and stripes in blue and pink

const stripeLow = lower({ width: 380, y: 240, look: 'ring', playLook: 'ring full', toggleLook: 'ring', big: 68, mid: 54, toggle: [46, 46], list: 150 });
const stripe = skin('stripe', 'Stripe', 'A flat drawing: black outlines on cream, a cassette and racing stripes in blue and pink.', ['flat', 'illustration', 'light', 'stripes', 'cassette', 'blue', 'pink'], {
  theme: theme({ background: '#fbf7ef', surface: '#ffffff', surfaceRaised: '#ffffff', foreground: '#14161a', muted: '#54575e', accent: '#1f56b8', accentContrast: '#ffffff', border: '#14161a', ok: '#1f6b3a', danger: '#a3231b', focus: '#b83216' }, '"Avenir Next", "Segoe UI", "Helvetica Neue", sans-serif', 10),
  width: 380,
  height: stripeLow.height,
  resize: stripeLow.resize,
  css: `
    body { background: #fbf7ef; font-family: "Avenir Next", "Helvetica Neue", sans-serif; }
    .frame { position: absolute; left: 20px; top: 18px; width: 340px; height: 210px; border-radius: 18px; background: #fff; box-shadow: inset 0 0 0 2.5px #14161a; overflow: hidden; }
    .rays { position: absolute; left: 0; top: 82px; width: 100%; height: 30px;
      background: linear-gradient(#1f56b8 0 30%, #fff 30% 38%, #7fb2f0 38% 64%, #fff 64% 72%, #f08bb0 72%); }
    .tape { position: absolute; right: 18px; bottom: 18px; width: 170px; height: 100px; border-radius: 10px; background: #fff; box-shadow: inset 0 0 0 2.5px #14161a; }
    .tape::before { content: ''; position: absolute; left: 12px; right: 12px; top: 12px; height: 16px; background: repeating-linear-gradient(#14161a 0 2.5px, transparent 2.5px 6.5px); }
    .tape::after { content: ''; position: absolute; left: 22px; right: 22px; bottom: 16px; height: 40px; border-radius: 20px; box-shadow: inset 0 0 0 2.5px #14161a; }
    .wound { background: #14161a; }
    ${beds('#fff', '#fff', true)}
    .slot { box-shadow: inset 0 0 0 2px #14161a; } .well { border-radius: 12px; box-shadow: inset 0 0 0 2.5px #14161a; }
    .cog { position: absolute; inset: 0; border-radius: 50%; background: #14161a; }
    .cog i { position: absolute; left: 11px; top: 3px; width: 6px; height: 22px; background: linear-gradient(#fff 0 5px, transparent 5px 17px, #fff 17px); }
    .cog i:nth-child(2) { transform: rotate(60deg); } .cog i:nth-child(3) { transform: rotate(120deg); }
    .face { color: #14161a; } .face svg { width: 20px; height: 20px; }
    .ring { border-radius: 50%; background: #fff; box-shadow: inset 0 0 0 2.5px #14161a; }
    .ring.full { color: #fff; background: #14161a; box-shadow: 4px 4px 0 #f08bb0; }
    .ring.full svg { width: 26px; height: 26px; }
    .hover .ring { background: #e6f0fd; } .hover .ring.full { background: #1f56b8; }
    .pressed .ring { background: #14161a; color: #fff; } .pressed .ring.full { transform: translate(3px, 3px); box-shadow: 1px 1px 0 #f08bb0; }
    .active .ring { color: #fff; background: #1f56b8; } .active .ring.full { background: #1f56b8; box-shadow: 4px 4px 0 #14161a; }
  `,
  art: `<div class="frame"><div class="rays"></div><div class="tape"></div></div>${stripeLow.art}`,
  buttons: stripeLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 36, y: 30, width: 308, height: 26, fontSize: 18, color: '#14161a' },
    { type: 'text', source: 'track.artist', x: 36, y: 56, width: 200, height: 18, fontSize: 12, color: '#1f56b8' },
    { type: 'time', source: 'position', x: 36, y: 180, width: 80, height: 30, fontSize: 22, color: '#14161a' },
    { type: 'text', source: 'player.status', x: 36, y: 164, width: 100, height: 14, fontSize: 10, color: '#54575e' },
    { type: 'time', source: 'duration', x: 116, y: 190, width: 46, height: 16, fontSize: 11, color: '#54575e' },
    { type: 'spectrum', x: 36, y: 122, width: 100, height: 34, color: '#14161a' },
    ...stripeLow.components,
  ],
  packs: cassettePacks({ x: 196, y: 156, width: 122, height: 36, radius: 18 }, [[216, 178], [306, 178]], 76, 40),
  spinners: [
    { name: 'hub-left', x: 202, y: 164, width: 28, height: 28, period: 2600, html: '<div class="cog"><i></i><i></i><i></i></div>' },
    { name: 'hub-right', x: 292, y: 164, width: 28, height: 28, period: 2600, html: '<div class="cog"><i></i><i></i><i></i></div>' },
  ],
});

// ---- "Amp": a black amplifier, white print, white keys and a green lamp

const ampLow = lower({ width: 360, y: 150, look: 'oval', playLook: 'lamp', toggleLook: 'stud', big: 68, mid: 56, toggle: [46, 42], list: 150 });
const amp = skin('amp', 'Amp', 'A matt black amplifier with white print, white oval keys and a green lamp for play.', ['amplifier', 'black', 'dark', 'minimal', 'green', 'sixties'], {
  theme: theme({ background: '#1c1c1c', surface: '#0f0f0f', surfaceRaised: '#303030', foreground: '#f2f2f0', muted: '#adadaa', accent: '#6fe0a0', accentContrast: '#00210e', border: '#4a4a4a', ok: '#6fe0a0', danger: '#ff9d94', focus: '#7fc4ff' }, HELVETICA, 2),
  width: 360,
  height: ampLow.height,
  resize: ampLow.resize,
  css: `
    body { background: linear-gradient(#222, #171717); font-family: ${HELVETICA}; }
    .print { position: absolute; font-size: 9px; color: #f2f2f0; letter-spacing: .02em; white-space: nowrap; }
    .rule { position: absolute; left: 24px; width: 312px; height: 1px; background: #f2f2f0; opacity: .35; }
    .grid { position: absolute; right: 24px; top: 20px; width: 44px; height: 44px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px #f2f2f0; background: radial-gradient(circle, #f2f2f0 1.3px, transparent 1.7px) 4px 4px / 9px 9px; opacity: .8; }
    ${beds('#0a0a0a', '#0f0f0f', false)}
    .face { color: #1c1c1c; } .face svg { width: 18px; height: 18px; }
    .oval { border-radius: 46% / 50%; background: linear-gradient(160deg, #fff, #d2d2ce); box-shadow: 0 3px 4px rgba(0,0,0,.7), inset 0 -3px 5px rgba(0,0,0,.12); }
    .lamp { border-radius: 50%; color: #cfeedd; background: radial-gradient(circle at 40% 30%, #4a7d63, #1f3a2c 72%); box-shadow: 0 0 0 2px #0a0a0a, 0 0 0 3.5px #5a5a5a, inset 0 2px 4px rgba(255,255,255,.2); }
    .lamp svg { width: 24px; height: 24px; }
    .stud { border-radius: 50%; color: #f2f2f0; background: radial-gradient(circle at 40% 28%, #555, #151515 72%); box-shadow: 0 0 0 1px #000, 0 2px 3px rgba(0,0,0,.6); }
    .stud svg { width: 16px; height: 16px; }
    ${STATES}
    .pressed .oval { box-shadow: 0 1px 1px rgba(0,0,0,.7), inset 0 3px 5px rgba(0,0,0,.3); }
    .active .lamp { color: #00210e; background: radial-gradient(circle at 40% 30%, #d9ffe9, #49e58f 70%); box-shadow: 0 0 0 2px #0a0a0a, 0 0 0 3.5px #5a5a5a, 0 0 16px 4px rgba(73,229,143,.55); }
    .active .stud { color: #6fe0a0; box-shadow: 0 0 0 1px #000, 0 0 0 2.5px #49e58f; }
  `,
  art: `<div class="grid"></div><div class="rule" style="top:132px"></div>
    <div class="print" style="left:24px;top:138px">position</div>${ampLow.art}`,
  buttons: ampLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 24, y: 20, width: 256, height: 24, fontSize: 17, color: '#f2f2f0' },
    { type: 'text', source: 'track.artist', x: 24, y: 44, width: 256, height: 16, fontSize: 12, color: '#adadaa' },
    { type: 'time', source: 'position', x: 24, y: 70, width: 110, height: 44, fontSize: 34, color: '#f2f2f0' },
    { type: 'spectrum', x: 142, y: 80, width: 110, height: 30, color: '#6fe0a0' },
    { type: 'text', source: 'player.status', x: 256, y: 80, width: 80, height: 14, fontSize: 10, align: 'right', color: '#6fe0a0' },
    { type: 'time', source: 'duration', x: 256, y: 96, width: 80, height: 14, fontSize: 11, align: 'right', color: '#adadaa' },
    ...ampLow.components.map((c) => (c.type === 'seekbar' ? { ...c, y: 156 } : c)),
  ],
});
amp.art = amp.art.replace('top:150px;width:316px', 'top:153px;width:316px');

// ---- "Magnet": a silver radio recorder with a pink cassette

const magnetLow = lower({ width: 360, y: 232, look: 'chrome', playLook: 'chrome', toggleLook: 'knurl', big: 60, mid: 60, toggle: [46, 40], list: 150 });
const magnet = skin('magnet', 'Magnet', 'A silver radio recorder: a speaker grille, chrome keys in a row and a pink cassette.', ['radio recorder', 'boombox', 'silver', 'light', 'pink', 'cassette', 'eighties'], {
  theme: theme({ background: '#cfd2d6', surface: '#eceef0', surfaceRaised: '#ffffff', foreground: '#1a1c1f', muted: '#474b50', accent: '#a80f49', accentContrast: '#ffffff', border: '#7f858c', ok: '#0b5a2b', danger: '#8f1d16', focus: '#1f5fbf' }, HELVETICA),
  width: 360,
  height: magnetLow.height,
  resize: magnetLow.resize,
  pad: 1,
  css: `
    body { background: repeating-linear-gradient(0deg, rgba(255,255,255,.2) 0 .5px, rgba(0,0,0,.04) .5px 1px, transparent 1px 2.5px), linear-gradient(#e1e3e6, #b9bdc2); box-shadow: inset 0 1px 0 #fff; font-family: ${HELVETICA}; }
    .grille { position: absolute; left: 22px; top: 18px; width: 316px; height: 40px; border-radius: 4px; background: radial-gradient(circle, #1a1c1f 1.4px, transparent 1.8px) 0 0 / 6px 6px, #8d9299; box-shadow: inset 0 2px 4px rgba(0,0,0,.5), 0 1px 0 #fff; }
    .bay { position: absolute; left: 22px; top: 68px; width: 316px; height: 152px; border-radius: 6px; background: #17181a; box-shadow: inset 0 3px 8px #000, 0 1px 0 #fff; }
    .shell { position: absolute; left: 14px; top: 12px; width: 288px; height: 128px; border-radius: 6px; background: linear-gradient(#2c2d30, #1d1e20); box-shadow: inset 0 1px 0 rgba(255,255,255,.2), 0 0 0 1px #000; }
    .paper { position: absolute; left: 10px; top: 8px; width: 268px; height: 50px; border-radius: 3px; background: #eceef0; }
    .pink { position: absolute; left: 10px; top: 58px; width: 268px; height: 52px; background: linear-gradient(#ff5f98 0 16%, #fff 16% 22%, #ff3f84 22% 78%, #fff 78% 84%, #ff5f98 84%); }
    .eye { position: absolute; left: 76px; top: 66px; width: 136px; height: 36px; border-radius: 18px; background: #17181a; box-shadow: inset 0 2px 4px #000; }
    ${COG_CSS}
    ${beds('#9da2a8', '#eceef0', true)}
    .face { color: #1a1c1f; } .face svg { width: 20px; height: 20px; }
    .chrome { border-radius: 2px; background: linear-gradient(#fdfdfd 0%, #c3c7cc 45%, #9ea3a9 55%, #e4e6e9 100%); box-shadow: 0 0 0 1px #4e5257, inset 0 1px 0 #fff; }
    .knurl { border-radius: 50%; color: #fff; background: repeating-conic-gradient(#3a3d41 0 6deg, #1a1c1f 6deg 12deg); box-shadow: 0 2px 3px rgba(0,0,0,.4), inset 0 0 0 5px #2a2c2f, inset 0 0 0 6px #6c7076; }
    .knurl svg { width: 15px; height: 15px; }
    ${STATES}
    .pressed .chrome { transform: translateY(2px); box-shadow: 0 0 0 1px #4e5257, inset 0 3px 5px rgba(0,0,0,.35); }
    .active .chrome { transform: translateY(2px); color: #a80f49; box-shadow: 0 0 0 1px #4e5257, inset 0 3px 5px rgba(0,0,0,.3), inset 0 -3px 0 #ff3f84; }
    .active .knurl { color: #ff8fb8; box-shadow: 0 2px 3px rgba(0,0,0,.4), inset 0 0 0 5px #2a2c2f, inset 0 0 0 6px #ff3f84; }
  `,
  art: `<div class="grille"></div><div class="bay"><div class="shell"><div class="paper"></div><div class="pink"></div><div class="eye"></div></div></div>${magnetLow.art}`,
  buttons: magnetLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 54, y: 90, width: 252, height: 22, fontSize: 15, color: '#1a1c1f' },
    { type: 'text', source: 'track.artist', x: 54, y: 112, width: 150, height: 18, fontSize: 12, color: '#a80f49' },
    { type: 'time', source: 'position', x: 206, y: 112, width: 100, height: 18, fontSize: 13, align: 'right', color: '#474b50' },
    ...magnetLow.components,
  ],
  packs: cassettePacks({ x: 112, y: 146, width: 136, height: 36, radius: 18 }, [[142, 164], [218, 164]], 92, 44),
  spinners: [smallHub('hub-left', 128, 150), smallHub('hub-right', 204, 150)],
});

// ---- "Studio": black leather, a cream meter panel, steel knobs

const studioLow = lower({ width: 380, y: 150, look: 'steel', playLook: 'steel', toggleLook: 'tab', big: 76, mid: 54, toggle: [50, 34], list: 150 });
const studio = skin('studio', 'Studio', 'A recorder in black leather with a cream meter panel, steel knobs and tabs that light up blue.', ['recorder', 'leather', 'meter', 'cream', 'steel', 'skeuomorphic'], {
  theme: theme({ background: '#e9dfbf', surface: '#f4ecd2', surfaceRaised: '#fffaf0', foreground: '#2a2418', muted: '#62573f', accent: '#a3261c', accentContrast: '#fff8ec', border: '#8d8262', ok: '#1f6b3a', danger: '#a3261c', focus: '#1f5fbf' }, '"Georgia", "Times New Roman", serif'),
  width: 380,
  height: studioLow.height,
  resize: studioLow.resize,
  css: `
    body { background: radial-gradient(circle, rgba(255,255,255,.05) .7px, transparent 1px) 0 0 / 4px 4px, radial-gradient(circle, rgba(0,0,0,.4) .7px, transparent 1px) 2px 2px / 4px 4px, linear-gradient(#26282b, #17181a); font-family: Georgia, serif; }
    .stitch { position: absolute; inset: 8px; border-radius: 10px; border: 1.5px dashed rgba(255,255,255,.16); }
    .panel { position: absolute; left: 24px; top: 22px; width: 332px; height: 116px; border-radius: 12px; background: radial-gradient(120% 90% at 50% 0%, #fbf4dc, #e6dcb8); box-shadow: inset 0 2px 6px rgba(60,40,10,.5), 0 0 0 3px #0e0f10, 0 0 0 4px #5a5c60, 0 2px 0 4px rgba(255,255,255,.1); overflow: hidden; }
    .panel::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 100%;
      background: repeating-conic-gradient(from -16.2deg at 50% 500%, #2a2418 0 .22deg, transparent .22deg 1.6deg);
      -webkit-mask-image: radial-gradient(circle at 50% 500%, transparent 0 566px, #000 566px 573px, transparent 573px); }
    .panel::after { content: ''; position: absolute; inset: 0; background: conic-gradient(from 7deg at 50% 500%, #a3261c 0 9.4deg, transparent 9.4deg);
      -webkit-mask-image: radial-gradient(circle at 50% 500%, transparent 0 559px, #000 559px 563px, transparent 563px); }
    ${beds('#f4ecd2', '#f4ecd2', true)}
    .slot { box-shadow: inset 0 1px 3px rgba(60,40,10,.6), 0 0 0 2px #0e0f10, 0 1px 0 2px rgba(255,255,255,.12); }
    .well { border-radius: 8px; box-shadow: inset 0 2px 6px rgba(60,40,10,.45), 0 0 0 3px #0e0f10, 0 0 0 4px #5a5c60; }
    .face { color: #2a2d31; } .face svg { width: 38%; height: 38%; }
    .steel { border-radius: 50%; background: conic-gradient(from 30deg, #f4f5f6, #8f9398, #e9ebed, #84888d, #f4f5f6, #8f9398, #e9ebed, #84888d, #f4f5f6); box-shadow: 0 0 0 1px #0b0b0c, 0 0 0 5px #2b2d30, 0 0 0 6px #0b0b0c, 0 5px 6px rgba(0,0,0,.6), inset 0 0 0 1px rgba(255,255,255,.7); }
    .tab { border-radius: 12px; color: #9fb0c0; background: linear-gradient(#34373b, #1d1f21); box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.2); }
    .tab svg { width: 16px; height: 16px; }
    ${STATES}
    .pressed .steel { box-shadow: 0 0 0 1px #0b0b0c, 0 0 0 5px #2b2d30, 0 0 0 6px #0b0b0c, inset 0 3px 6px rgba(0,0,0,.45); }
    .active .steel { color: #a3261c; box-shadow: 0 0 0 1px #0b0b0c, 0 0 0 5px #2b2d30, 0 0 0 6px #d2372b, 0 0 12px 3px rgba(210,55,43,.5), inset 0 0 0 1px rgba(255,255,255,.7); }
    .active .tab { color: #06223d; background: linear-gradient(#d6efff, #6db9f5); box-shadow: 0 0 0 1px #000, 0 0 10px 2px rgba(109,185,245,.6), inset 0 1px 0 #fff; }
  `,
  art: `<div class="stitch"></div><div class="panel"></div>${studioLow.art}`,
  buttons: studioLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 40, y: 52, width: 300, height: 22, fontSize: 16, align: 'center', color: '#2a2418' },
    { type: 'text', source: 'track.artist', x: 40, y: 74, width: 300, height: 16, fontSize: 12, align: 'center', color: '#62573f' },
    { type: 'time', source: 'position', x: 40, y: 98, width: 90, height: 30, fontSize: 22, color: '#a3261c' },
    { type: 'spectrum', x: 136, y: 102, width: 108, height: 24, color: '#62573f' },
    { type: 'text', source: 'player.status', x: 250, y: 100, width: 90, height: 14, fontSize: 10, align: 'right', color: '#a3261c' },
    { type: 'time', source: 'duration', x: 250, y: 114, width: 90, height: 14, fontSize: 11, align: 'right', color: '#62573f' },
    ...studioLow.components,
  ],
});

// ---- "Crimson": two steel reels full of red tape on black

const crimsonReel = '<div class="spool"><b></b><b style="transform:rotate(120deg)"></b><b style="transform:rotate(240deg)"></b><i></i></div>';
const crimsonLow = lower({ width: 380, y: 270, look: 'bead', playLook: 'bead hot', toggleLook: 'bead', big: 64, mid: 52, toggle: [44, 44], list: 150 });
const crimson = skin('crimson', 'Crimson', 'Two steel reels full of red tape on black cloth, and a thin red line between them.', ['reel', 'dark', 'red', 'steel', 'minimal', 'skeuomorphic'], {
  theme: theme({ background: '#1c1c1d', surface: '#111112', surfaceRaised: '#2f2f31', foreground: '#f3f1ee', muted: '#b3afa9', accent: '#ff6257', accentContrast: '#1c0200', border: '#000000', ok: '#7fdca0', danger: '#ffa39b', focus: '#7fc4ff' }, HELVETICA),
  width: 380,
  height: crimsonLow.height,
  resize: crimsonLow.resize,
  css: `
    body { background: repeating-linear-gradient(45deg, rgba(255,255,255,.025) 0 1px, transparent 1px 3px), repeating-linear-gradient(-45deg, rgba(0,0,0,.25) 0 1px, transparent 1px 3px), radial-gradient(120% 80% at 50% 20%, #2a2a2c, #151516); font-family: ${HELVETICA}; }
    .line { position: absolute; left: 100px; top: 166px; width: 180px; height: 34px; border: 1.5px solid #c8281f; border-top: none; border-radius: 0 0 40px 40px; }
    .caps { position: absolute; left: 150px; top: 190px; width: 80px; height: 20px; border-radius: 10px; background: linear-gradient(#fafafa, #cfcfcf); box-shadow: 0 2px 4px rgba(0,0,0,.6); }
    .caps::after { content: ''; position: absolute; left: 24px; top: 7px; width: 32px; height: 6px; background: radial-gradient(circle, #c8281f 2.5px, transparent 3px) 0 0 / 12px 6px; }
    .wound { position: absolute; inset: 0; border-radius: 50%; background: repeating-radial-gradient(circle, #b3221a 0 1.5px, #8f1a13 1.5px 3px); }
    .spool { position: absolute; inset: 0; border-radius: 50%; filter: drop-shadow(0 3px 4px rgba(0,0,0,.6));
      background: radial-gradient(circle, transparent 0 68px, #f1f2f3 68px 70px, #9a9ea3 70px 74px, #e8eaec 74px 75px); }
    .spool b { position: absolute; left: 50%; top: 50%; width: 46px; height: 72px; margin-left: -23px; transform-origin: 50% 0; border-radius: 0 0 8px 8px;
      background: repeating-linear-gradient(0deg, rgba(0,0,0,.05) 0 1px, transparent 1px 3px), linear-gradient(90deg, #a9adb2, #f1f2f3 50%, #a9adb2); }
    .spool i { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px; border-radius: 50%; background: radial-gradient(circle, #1c1c1d 0 4px, #f4f5f6 4px 9px, #8f9398 9px 11px, #e9ebed 11px); box-shadow: 0 0 0 1px #5d6166; }
    ${beds('#0c0c0d', '#111112', false)}
    .face { color: #f3f1ee; } .face svg { width: 18px; height: 18px; }
    .bead { border-radius: 50%; background: radial-gradient(circle at 40% 28%, #4a4a4d, #19191a 72%); box-shadow: 0 0 0 1px #000, 0 3px 4px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.18); }
    .bead.hot { color: #2a0300; background: radial-gradient(circle at 40% 28%, #ff8a7f, #c8281f 72%); box-shadow: 0 0 0 1px #000, 0 3px 4px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.4); }
    .bead.hot svg { width: 24px; height: 24px; }
    ${STATES}
    .pressed .bead { box-shadow: 0 0 0 1px #000, inset 0 3px 5px rgba(0,0,0,.7); }
    .active .bead { color: #ff6257; box-shadow: 0 0 0 1px #000, 0 0 0 2.5px #c8281f, inset 0 1px 0 rgba(255,255,255,.18); }
    .active .bead.hot { color: #fff; box-shadow: 0 0 0 1px #000, 0 0 14px 4px rgba(255,98,87,.6), inset 0 1px 0 rgba(255,255,255,.4); }
  `,
  art: `<div class="line"></div><div class="caps"></div>${crimsonLow.art}`,
  buttons: crimsonLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 24, y: 214, width: 332, height: 22, fontSize: 16, align: 'center', color: '#f3f1ee' },
    { type: 'text', source: 'track.artist', x: 24, y: 236, width: 332, height: 16, fontSize: 12, align: 'center', color: '#ff6257' },
    { type: 'time', source: 'position', x: 24, y: 252, width: 80, height: 14, fontSize: 11, color: '#b3afa9' },
    { type: 'text', source: 'player.status', x: 110, y: 252, width: 160, height: 14, fontSize: 10, align: 'center', color: '#b3afa9' },
    { type: 'time', source: 'duration', x: 276, y: 252, width: 80, height: 14, fontSize: 11, align: 'right', color: '#b3afa9' },
    ...crimsonLow.components,
  ],
  packs: [
    { name: 'tape-left', x: 36, y: 24, width: 136, height: 136, from: 136, to: 60, html: '<div class="wound"></div>' },
    { name: 'tape-right', x: 208, y: 24, width: 136, height: 136, from: 60, to: 136, html: '<div class="wound"></div>' },
  ],
  spinners: [
    { name: 'reel-left', x: 29, y: 17, width: 150, height: 150, period: 3000, html: crimsonReel },
    { name: 'reel-right', x: 201, y: 17, width: 150, height: 150, period: 3000, html: crimsonReel },
  ],
});

// ---- "Mono": black on white and nothing else; the cover large

const NOTE = '<div class="blank"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M9 4v10.2a3.2 3.2 0 1 0 2 3V8h6V4z"/></svg></div>';
const monoLow = lower({ width: 360, y: 356, look: 'bare', playLook: 'disc', toggleLook: 'bare', big: 64, mid: 52, toggle: [44, 40], list: 150 });
const mono = skin('mono', 'Mono', 'Black on white and nothing else: the cover large, a row of bars, plain signs.', ['minimal', 'black', 'white', 'light', 'cover', 'flat'], {
  theme: theme({ background: '#ffffff', surface: '#ffffff', surfaceRaised: '#f2f2f2', foreground: '#000000', muted: '#555555', accent: '#000000', accentContrast: '#ffffff', border: '#000000', ok: '#0b5a2b', danger: '#a3231b', focus: '#1f5fbf' }, '"Avenir Next", "Segoe UI", "Helvetica Neue", sans-serif', 12),
  width: 360,
  height: monoLow.height,
  resize: monoLow.resize,
  css: `
    body { background: #fff; }
    .rim { position: absolute; left: 68px; top: 20px; width: 224px; height: 224px; border-radius: 26px; box-shadow: 0 0 0 3px #000; }
    .blank { position: absolute; inset: 0; border-radius: 24px; background: #f2f2f2; display: grid; place-items: center; color: #000; }
    .blank svg { width: 64px; height: 64px; }
    ${beds('#fff', '#fff', true)}
    .slot { height: 4px !important; margin-top: 5px; border-radius: 2px; background: #000; box-shadow: none; }
    .well { border-radius: 14px; box-shadow: inset 0 0 0 2.5px #000; }
    .face { color: #000; } .face svg { width: 22px; height: 22px; }
    .bare { border-radius: 50%; }
    .disc { border-radius: 50%; color: #fff; background: #000; } .disc svg { width: 26px; height: 26px; }
    .hover .bare { background: #eee; } .hover .disc { background: #333; }
    .pressed .bare { background: #000; color: #fff; } .pressed .disc { background: #666; }
    .active .bare { color: #fff; background: #000; } .active .disc { box-shadow: 0 0 0 3px #fff, 0 0 0 5.5px #000; }
  `,
  art: `<div class="rim"></div>${monoLow.art}`,
  buttons: monoLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 24, y: 256, width: 312, height: 24, fontSize: 17, color: '#000000' },
    { type: 'text', source: 'track.artist', x: 24, y: 280, width: 312, height: 18, fontSize: 12, color: '#555555' },
    { type: 'spectrum', x: 24, y: 304, width: 312, height: 30, color: '#000000' },
    { type: 'time', source: 'position', x: 24, y: 338, width: 80, height: 14, fontSize: 11, color: '#000000' },
    { type: 'text', source: 'player.status', x: 110, y: 338, width: 140, height: 14, fontSize: 10, align: 'center', color: '#555555' },
    { type: 'time', source: 'duration', x: 256, y: 338, width: 80, height: 14, fontSize: 11, align: 'right', color: '#000000' },
    ...monoLow.components,
  ],
  overlays: [{ name: 'cover', x: 68, y: 20, width: 224, height: 224, source: 'track.cover', html: NOTE }],
});

// ---- "Wheel": a white pocket player, a bright screen with the cover and a ring of keys

const wheel = skin('wheel', 'Wheel', 'A white pocket player: a bright screen with the cover of the album and a ring of keys below it.', ['pocket player', 'white', 'light', 'cover', 'ring', 'glossy'], {
  theme: theme({ background: '#f4f5f6', surface: '#e8f1f8', surfaceRaised: '#ffffff', foreground: '#111417', muted: '#49535c', accent: '#1a62a8', accentContrast: '#ffffff', border: '#8e98a1', ok: '#0b5a2b', danger: '#a3231b', focus: '#b83216' }, '"Lucida Grande", "Segoe UI", "Helvetica Neue", sans-serif', 4),
  width: 340,
  height: 700,
  resize: { stretchY: 610 },
  pad: 2,
  css: `
    body { background: linear-gradient(120deg, rgba(255,255,255,.9) 0 40%, transparent 40.3%), linear-gradient(#fdfdfd, #e9eaec); box-shadow: inset 0 0 0 1px #b9bdc1, inset 0 0 0 3px #fff; }
    .screen { position: absolute; left: 22px; top: 22px; width: 296px; height: 196px; border-radius: 6px; background: linear-gradient(#f4f9fc, #dcebf5); box-shadow: 0 0 0 4px #2a2d30, 0 0 0 5px #8e98a1; overflow: hidden; }
    .bar { position: absolute; left: 0; right: 0; top: 0; height: 22px; background: linear-gradient(#f7fafc, #c9dbe8); box-shadow: 0 1px 0 #9fb3c2; }
    .cell { position: absolute; right: 8px; top: 6px; width: 20px; height: 10px; border-radius: 2px; background: linear-gradient(#7fe07a, #2f9a2a); box-shadow: 0 0 0 1px #2a2d30; }
    .ringpad { position: absolute; left: 60px; top: 250px; width: 220px; height: 220px; border-radius: 50%; background: linear-gradient(#b9bdc1, #a8acb0); box-shadow: inset 0 1px 2px rgba(0,0,0,.25), 0 1px 0 #fff; }
    .blank { position: absolute; inset: 0; background: linear-gradient(135deg, #b9cfe0, #7fa3bf); display: grid; place-items: center; color: #fff; }
    .blank svg { width: 40px; height: 40px; }
    ${beds('#cfd3d7', '#e8f1f8', true)}
    .face { color: #fff; } .face svg { width: 20px; height: 20px; filter: drop-shadow(0 1px 0 rgba(0,0,0,.25)); }
    .on { border-radius: 50%; }
    .hub { border-radius: 50%; color: #6d747b; background: linear-gradient(#ffffff, #eceef0); box-shadow: 0 0 0 1px #a9aeb3, inset 0 1px 2px rgba(0,0,0,.08); }
    .hub svg { width: 30px; height: 30px; filter: none; }
    .lite { border-radius: 50%; color: #6d747b; } .lite svg { width: 17px; height: 17px; filter: none; }
    .hover .on { background: rgba(255,255,255,.25); } .hover .hub { background: #fff; } .hover .lite { background: rgba(0,0,0,.06); }
    .pressed .on { background: rgba(0,0,0,.14); } .pressed .hub { background: linear-gradient(#dfe2e5, #eef0f2); box-shadow: 0 0 0 1px #a9aeb3, inset 0 2px 4px rgba(0,0,0,.2); } .pressed .lite { background: rgba(0,0,0,.16); }
    .active .hub { color: #1a62a8; box-shadow: 0 0 0 1px #1a62a8, 0 0 0 3px rgba(26,98,168,.3); }
    .active .lite { color: #fff; background: #1a62a8; }
  `,
  art: `<div class="screen"><div class="bar"><div class="cell"></div></div></div><div class="ringpad"></div>
    <div class="slot" style="left:40px;top:177px;width:260px;height:14px"></div>
    <div class="slot" style="left:160px;top:497px;width:66px;height:14px"></div>
    <div class="well" style="left:22px;top:530px;width:296px;height:156px"></div>`,
  buttons: [
    button('player.open', 'open', 140, 254, 60, 50, 'on'),
    button('player.previous', 'previous', 64, 335, 60, 50, 'on'),
    button('player.togglePlay', 'play', 126, 316, 88, 88, 'hub', PLAY),
    button('player.next', 'next', 216, 335, 60, 50, 'on'),
    button('player.stop', 'stop', 140, 416, 60, 50, 'on'),
    button('player.repeat', 'repeat', 22, 482, 44, 44, 'lite', TOGGLE),
    button('player.shuffle', 'shuffle', 66, 482, 44, 44, 'lite', TOGGLE),
    button('window.equalizer', 'equalizer', 110, 482, 44, 44, 'lite', TOGGLE),
    button('app.playlist', 'list', 230, 482, 44, 44, 'lite', TOGGLE),
    button('app.skins', 'skins', 274, 482, 44, 44, 'lite'),
  ],
  components: [
    { type: 'text', source: 'player.status', x: 60, y: 24, width: 220, height: 18, fontSize: 12, align: 'center', color: '#111417' },
    { type: 'text', source: 'track.title', x: 140, y: 66, width: 166, height: 22, fontSize: 14, color: '#111417' },
    { type: 'text', source: 'track.artist', x: 140, y: 90, width: 166, height: 20, fontSize: 13, color: '#111417' },
    { type: 'spectrum', x: 140, y: 118, width: 166, height: 24, color: '#1a62a8' },
    { type: 'seekbar', x: 42, y: 180, width: 256, height: 8 },
    { type: 'time', source: 'position', x: 42, y: 194, width: 80, height: 16, fontSize: 12, color: '#111417' },
    { type: 'time', source: 'duration', x: 218, y: 194, width: 80, height: 16, fontSize: 12, align: 'right', color: '#111417' },
    { type: 'volume', x: 162, y: 500, width: 62, height: 8 },
    { type: 'playlist', x: 26, y: 534, width: 288, height: 148 },
  ],
  overlays: [{ name: 'cover', x: 40, y: 58, width: 88, height: 88, source: 'track.cover', html: NOTE }],
});

// ---- two reels above the kit: shared by the small tape machines

const twoReels = (html, period = 3000) => [
  { name: 'reel-left', x: 29, y: 17, width: 150, height: 150, period, html },
  { name: 'reel-right', x: 201, y: 17, width: 150, height: 150, period, html },
];
const twoPacks = [
  { name: 'tape-left', x: 36, y: 24, width: 136, height: 136, from: 136, to: 62, html: '<div class="wound"></div>' },
  { name: 'tape-right', x: 208, y: 24, width: 136, height: 136, from: 62, to: 136, html: '<div class="wound"></div>' },
];
const WOUND = `.wound { position: absolute; inset: 0; border-radius: 50%; background: repeating-radial-gradient(circle, #4a342a 0 1.5px, #38271f 1.5px 3px); }`;
/** Six round holes in a disc 150 wide, as a mask. */
const SIX_HOLES = [0, 60, 120, 180, 240, 300]
  .map((a) => `radial-gradient(circle at ${(75 + 46 * Math.sin((a * Math.PI) / 180)).toFixed(1)}px ${(75 - 46 * Math.cos((a * Math.PI) / 180)).toFixed(1)}px, transparent 0 16px, #000 16.5px)`)
  .join(', ');
const belowReels = (c) => [
  { type: 'text', source: 'track.title', x: 34, y: 186, width: 312, height: 22, fontSize: 16, align: 'center', color: c.title },
  { type: 'text', source: 'track.artist', x: 34, y: 208, width: 312, height: 16, fontSize: 12, align: 'center', color: c.artist },
  { type: 'time', source: 'position', x: 34, y: 232, width: 80, height: 14, fontSize: 11, color: c.muted },
  { type: 'text', source: 'player.status', x: 120, y: 232, width: 140, height: 14, fontSize: 10, align: 'center', color: c.muted },
  { type: 'time', source: 'duration', x: 266, y: 232, width: 80, height: 14, fontSize: 11, align: 'right', color: c.muted },
];

// ---- "Nano": a miniature tape recorder cut from steel, seen from above
//
// The face is the machine and nothing else: a steel plate in landscape, two reels that reach
// over its edge, the tape path along the heads, a small round meter. The parts of the machine
// are the keys: the roller loads, the pad stops, the two heads skip, the pinch roller plays.
// The track list lies below the machine and can be hidden, which leaves the machine alone.

const NANO_INK = '#1f2123';
const nanoAt = (r, deg, cx = 120, cy = 120) => [cx + r * Math.sin((deg * Math.PI) / 180), cy - r * Math.cos((deg * Math.PI) / 180)];
const nanoRing = (cx, cy, r) => `M${(cx - r).toFixed(1)} ${cy.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const NANO_HOLES = [0, 60, 120, 180, 240, 300].map((a) => nanoRing(...nanoAt(76, a), 27)).join('');
/** A flange with six holes, its hub with the locking bar, three brass pins. */
const nanoReel = (c) => `<svg class="flange" width="240" height="240" viewBox="0 0 240 240">
  <path fill-rule="evenodd" fill="${c.fill}" d="${nanoRing(120, 120, 119)}${NANO_HOLES}${nanoRing(120, 120, 38)}"/>
  <circle cx="120" cy="120" r="118.3" fill="none" stroke="${c.edge}" stroke-width="1.4"/>
  <circle cx="120" cy="120" r="114" fill="none" stroke="${c.dark}" stroke-width=".6" opacity=".5"/>
  <path d="${NANO_HOLES}" fill="none" stroke="${c.dark}" stroke-width="1.6"/>
  <path d="${NANO_HOLES}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".7" transform="translate(0 1.2)"/>
  <circle cx="120" cy="120" r="38" fill="#dfe1e2" stroke="#6f7274"/>
  <circle cx="120" cy="120" r="35" fill="none" stroke="#1f8a68" stroke-width="4.5"/>
  <circle cx="120" cy="120" r="31.5" fill="#e9eaea" stroke="#8b8e90" stroke-width=".8"/>
  <g transform="rotate(38 120 120)">
    <rect x="108.5" y="88" width="23" height="64" rx="2.5" fill="#f7f7f7" stroke="#85888a" stroke-width=".8"/>
    <rect x="108.5" y="88" width="5" height="64" rx="2" fill="rgba(0,0,0,.14)"/>
    <circle cx="120" cy="120" r="6.5" fill="#55585a" stroke="#2e3032"/>
    <rect x="114.5" y="119" width="11" height="2" fill="#17181a"/>
  </g>
  ${[30, 150, 270].map((a) => `<circle cx="${nanoAt(49, a)[0].toFixed(1)}" cy="${nanoAt(49, a)[1].toFixed(1)}" r="2.6" fill="#d9b86a" stroke="rgba(0,0,0,.35)" stroke-width=".6"/>`).join('')}
  ${(c.marks ?? []).map(([text, a]) => `<text x="120" y="13.5" text-anchor="middle" transform="rotate(${a} 120 120)" font-family="'Marker Felt', 'Chalkboard SE', sans-serif" font-size="10" fill="${c.ink}">${text}</text>`).join('')}
</svg>`;
const NANO_MINT = { fill: '#79b99a', edge: '#b9dccb', dark: '#3f7d62', ink: '#14271f', marks: [['FC 12', -98], ['6 H', 82]] };
const NANO_RED = { fill: '#d8232a', edge: '#e9e9e9', dark: '#8f1116', ink: '#fff' };

const nanoScrew = ([x, y], n) => `<g transform="translate(${x} ${y}) rotate(${(n * 47) % 180})"><circle r="3.6" fill="url(#nscrew)" stroke="#5d6062" stroke-width=".7"/><rect x="-3" y="-.6" width="6" height="1.2" fill="#2e3032"/></g>`;
const nanoPrint = (text, x, y, size = 7, more = '') => `<text x="${x}" y="${y}" font-size="${size}" ${more}>${text}</text>`;
/** A scale of minutes as it is printed beside the take-up reel. */
const nanoScale = (x, y, turn, label) => `<g transform="translate(${x} ${y}) rotate(${turn})"><path d="M0 0h58" stroke="${NANO_INK}" stroke-width="1.4"/>${Array.from({ length: 15 }, (_, n) => `<path d="M${n * 4 + 1} 0v${n % 5 === 0 ? -6 : -3.5}" stroke="${NANO_INK}" stroke-width=".8"/>`).join('')}${nanoPrint(label, 20, 10, 8)}</g>`;
const nanoStud = (action, icon, x) => button(action, icon, x, 259, 38, 38, 'stud', TOGGLE);

const NANO_ART = `<div class="plate"></div>
  <div class="socket" style="top:112px;height:92px"></div><div class="socket" style="top:226px;height:104px"></div>
  <div class="tab"></div><div class="jack"></div>
  <svg class="works" width="640" height="460" viewBox="0 0 640 460" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" fill="${NANO_INK}">
    <defs>
      <radialGradient id="nscrew" cx=".35" cy=".3"><stop offset="0" stop-color="#fafafa"/><stop offset="1" stop-color="#8e9193"/></radialGradient>
      <linearGradient id="nlight" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#f1f2f2"/><stop offset="1" stop-color="#c6c8c9"/></linearGradient>
      <linearGradient id="nturn" x1="0" x2="1"><stop offset="0" stop-color="#9da0a2"/><stop offset=".45" stop-color="#f4f5f5"/><stop offset="1" stop-color="#8e9193"/></linearGradient>
      <radialGradient id="nbrass" cx=".4" cy=".35"><stop offset="0" stop-color="#f3dc9a"/><stop offset="1" stop-color="#a47c2c"/></radialGradient>
      <filter id="nsh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.4" flood-opacity=".45"/></filter>
    </defs>
    <!-- the bright cut-out under the supply reel, and what the reels sit on -->
    <path d="M112 86h150a66 66 0 0 1 28 126h-58q-12 0-12 12v8h-108q-10 0-10-10v-126q0-10 10-10z" fill="#cfd1d2" stroke="#8b8e90"/>
    <path d="M113 87h150" stroke="rgba(0,0,0,.25)" stroke-width="2"/>
    <circle cx="170" cy="134" r="33" fill="url(#nlight)" stroke="#7b7e80"/>
    <circle cx="470" cy="134" r="52" fill="#b9b39f" stroke="#7b7e80"/><circle cx="470" cy="134" r="45" fill="#cfd1d2" stroke="#8b8e90"/>
    <circle cx="470" cy="134" r="33" fill="url(#nlight)" stroke="#7b7e80"/>
    <!-- print -->
    <path d="M30 62h14v-22" fill="none" stroke="${NANO_INK}" stroke-width="1.2"/><path d="M26 62l5-3v6z"/>
    ${nanoPrint('PHONES 1 kΩ or less', 50, 44)}
    ${nanoPrint('SUPPLY REEL', 110, 74, 11)}
    ${nanoPrint('SPEED', 348, 62, 9)}${nanoPrint('High&#160;&#160;&#160;Low', 344, 76, 6.5)}
    <circle cx="352" cy="84" r="1.2"/><circle cx="366" cy="84" r="1.2"/><circle cx="359" cy="94" r="5.5" fill="url(#nscrew)" stroke="#5d6062"/><path d="M355 96l8-4" stroke="#2e3032" stroke-width="1.3"/>
    ${nanoPrint('FLAC COMMANDER', 618, 37, 9, 'letter-spacing="1" text-anchor="end"')}
    ${nanoPrint('Lossless', 618, 47, 6.5, 'text-anchor="end"')}
    ${nanoPrint('Standard Tape', 466, 78, 7)}${nanoPrint('Timing Min.', 466, 87, 7)}
    ${nanoScale(506, 104, -22, '3¾″')}${nanoScale(512, 132, 0, '1⅞″')}${nanoScale(506, 160, 18, '15⁄16″')}
    <path id="nrew" d="M392 188a62 62 0 0 1-36 34" fill="none"/>
    <path d="M400 168a70 70 0 0 1-48 62" fill="none" stroke="${NANO_INK}" stroke-width="1.2"/><path d="M348 231l7-5 1 7z"/>
    <text font-size="7"><textPath href="#nrew">REWIND</textPath></text>
    ${nanoPrint('Pilot &amp; Remote', 0, 0, 6.5, 'transform="translate(27 198) rotate(-90)"')}
    ${nanoPrint('Mike or Line', 0, 0, 6.5, 'transform="translate(27 318) rotate(-90)"')}
    ${nanoPrint('▼ BATT', 0, 0, 7, 'transform="translate(622 252) rotate(-90)"')}
    ${nanoPrint('Press to', 0, 0, 6.5, 'transform="translate(615 316) rotate(-90)"')}${nanoPrint('TEST', 0, 0, 6.5, 'transform="translate(623 310) rotate(-90)"')}
    ${nanoPrint('MODE', 420, 284, 6)}
    ${nanoPrint('LOAD', 22, 440, 6.5)}<path d="M44 437.5h12" stroke="${NANO_INK}" stroke-width="1.2"/><path d="M60 437.5l-6-3v6z"/>
    ${nanoPrint('VOL', 426, 434, 6)}
    ${nanoPrint('A.L.C', 86, 352, 5)}
    <!-- the tape, from reel to reel along the heads -->
    <path d="M62 190L37 318Q24 372 24 398A26 26 0 0 0 50 424L120 419H404Q417 419 417 404L415 350L398 196" fill="none" stroke="#3a2a22" stroke-width="1.6"/>
    <!-- the guide between the reels -->
    <g filter="url(#nsh)">
      <path d="M284 22h72l-22 82q-2 8-10 8h-8q-8 0-10-8z" fill="url(#nlight)" stroke="#7b7e80"/>
      <rect x="313" y="34" width="14" height="52" rx="2" fill="#8e9193" stroke="#5d6062"/><rect x="317.5" y="40" width="5" height="40" rx="2.5" fill="url(#nturn)" stroke="#5d6062" stroke-width=".6"/>
      <rect x="315" y="30" width="10" height="7" fill="#6f7274"/>
      <rect x="308" y="96" width="24" height="26" rx="3" fill="url(#nlight)" stroke="#7b7e80"/><circle cx="320" cy="108" r="7" fill="#b9bbbc" stroke="#5d6062"/><circle cx="320" cy="108" r="3.5" fill="#e9eaea" stroke="#7b7e80"/>
    </g>
    <!-- post and wire at the left, lever, capstan and the arm of the pinch roller -->
    <path d="M56 300q16 10 2 26t0 30" fill="none" stroke="#17181a" stroke-width="1.2"/>
    <g filter="url(#nsh)">
      <circle cx="40" cy="322" r="9" fill="#8e9193" stroke="#5d6062"/><circle cx="39" cy="320" r="5" fill="#a9acae"/>
      <path d="M52 352h18q6 0 6 6v22h-30v-22q0-6 6-6z" fill="url(#nlight)" stroke="#7b7e80"/>
      <path d="M366 322l12-6 26 62-6 14-12 2z" fill="url(#nlight)" stroke="#7b7e80"/>
      <path d="M446 424l-20-18 12-22 66 8-6 28z" fill="url(#nlight)" stroke="#7b7e80"/>
      <path d="M404 320l14-6 12 12-6 16-16 2-8-12z" fill="#c9cbcc" stroke="#7b7e80"/><circle cx="416" cy="330" r="7" fill="url(#nbrass)" stroke="#6d5420"/><circle cx="416" cy="330" r="2.5" fill="#6d5420"/>
      <rect x="92" y="392" width="18" height="18" rx="2" fill="#e9eaea" stroke="#7b7e80"/>
    </g>
    <!-- the meter in its bracket -->
    <g filter="url(#nsh)">
      <rect x="530" y="326" width="84" height="84" rx="9" fill="url(#nlight)" stroke="#7b7e80"/>
      <circle cx="524" cy="412" r="9" fill="#dfe1e2" stroke="#7b7e80"/><circle cx="524" cy="412" r="4" fill="#b9bbbc" stroke="#5d6062"/>
    </g>
    <circle cx="572" cy="368" r="38" fill="url(#nturn)" stroke="#5d6062"/>
    <circle cx="572" cy="368" r="33.5" fill="#2a2420" stroke="#3a3c3e"/>
    <circle cx="572" cy="380" r="19" fill="#7a2a22"/><circle cx="572" cy="380" r="14" fill="url(#nbrass)" stroke="#6d5420"/>
    ${[0, 60, 120].map((a) => `<rect x="552" y="378.5" width="40" height="3" fill="#c9a347" stroke="#6d5420" stroke-width=".4" transform="rotate(${a} 572 380)"/>`).join('')}
    <circle cx="572" cy="380" r="3.5" fill="#b3261e"/>
    <path d="M540.5 368a31.5 31.5 0 0 1 63 0l-9 4h-45z" fill="#f6f4ec" stroke="#8b8e90" stroke-width=".6"/>
    <path d="M${nanoAt(27, 12, 572, 372).map((v) => v.toFixed(1)).join(' ')}A27 27 0 0 1 ${nanoAt(27, 50, 572, 372).map((v) => v.toFixed(1)).join(' ')}" fill="none" stroke="#2f8a4a" stroke-width="2.6"/>
    ${[-50, -37.5, -25, -12.5, 0, 12.5, 25, 37.5, 50].map((a, n) => `<path d="M${nanoAt(n % 2 ? 22 : 20.5, a, 572, 372).map((v) => v.toFixed(1)).join(' ')}L${nanoAt(24.5, a, 572, 372).map((v) => v.toFixed(1)).join(' ')}" stroke="${NANO_INK}" stroke-width=".7"/>`).join('')}
    ${['0', '10', '20', '30'].map((t, n) => nanoPrint(t, ...nanoAt(15.5, -42 + n * 28, 572, 373).map((v) => v.toFixed(1)), 4.5, 'text-anchor="middle"')).join('')}
    <path id="nlevel" d="M546 364a27 27 0 0 1 52 0" fill="none"/>
    <path d="M548 352q24-20 48 0" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="5" stroke-linecap="round"/>
    ${[[536, 332], [608, 332], [536, 404], [608, 404]].map(nanoScrew).join('')}
    ${[[30, 84], [26, 240], [604, 64], [610, 232], [300, 150], [340, 160], [320, 196], [300, 236], [342, 244], [126, 104], [232, 100], [150, 204], [240, 176], [424, 96], [524, 200], [432, 196], [92, 300], [596, 306], [512, 334], [61, 362], [101, 401], [386, 380]].map(nanoScrew).join('')}
  </svg>
  <div class="cast" style="left:52px"></div><div class="cast" style="left:352px"></div>
  <div class="slot" style="left:138px;top:424px;width:240px;height:14px"></div>
  <div class="slot" style="left:442px;top:424px;width:84px;height:14px"></div>
  <div class="well" style="left:12px;top:460px;width:616px;height:140px"></div>`;

const nano = skin('nano', 'Nano', 'A miniature tape recorder cut from steel, seen from above: a mint and a red reel reach over its edge, and the heads, the roller and the pad are its keys.', ['reel', 'steel', 'light', 'miniature', 'red', 'mint', 'landscape', 'skeuomorphic'], {
  theme: theme({ background: '#dcdddf', surface: '#f3f1ea', surfaceRaised: '#ffffff', foreground: '#1b1d20', muted: '#44484d', accent: '#a31d16', accentContrast: '#ffffff', border: '#6f7274', ok: '#0b5a2b', danger: '#8f1d16', focus: '#1f5fbf' }, HELVETICA, 2),
  width: 640,
  height: 610,
  resize: { stretchY: 530 },
  titleBar: '#ecedee',
  pad: 4,
  css: `
    body { background: linear-gradient(#ecedee, #dadbdd); font-family: ${HELVETICA}; }
    .plate { position: absolute; left: 12px; top: 20px; width: 616px; height: 426px; border-radius: 16px;
      background: repeating-linear-gradient(0deg, rgba(255,255,255,.13) 0 .5px, rgba(0,0,0,.05) .5px 1px, transparent 1px 2px), linear-gradient(100deg, #b6b9ba, #a6a9aa 46%, #b3b6b7 72%, #a4a7a8);
      box-shadow: 0 7px 14px rgba(0,0,0,.4), 0 0 0 1px #6b6e70, inset 0 1px 0 1px rgba(255,255,255,.55), inset 0 -2px 0 1px rgba(0,0,0,.18); }
    .socket { position: absolute; left: 4px; width: 9px; border-radius: 2px 0 0 2px; background: repeating-linear-gradient(#2c7a59 0 7px, #1d5a40 7px 9px); box-shadow: 0 0 0 1px #184a35; }
    .tab { position: absolute; left: 288px; top: 13px; width: 64px; height: 8px; border-radius: 2px 2px 0 0; background: linear-gradient(#d9dbdc, #a9acae); box-shadow: 0 0 0 1px #6b6e70; }
    .jack { position: absolute; left: 5px; top: 52px; width: 8px; height: 16px; border-radius: 2px; background: repeating-linear-gradient(#e9eaea 0 1px, #85888a 1px 2px); box-shadow: 0 0 0 1px #5d6062; }
    .works { position: absolute; left: 0; top: 0; }
    .cast { position: absolute; top: 20px; width: 236px; height: 236px; border-radius: 50%; box-shadow: 0 5px 9px rgba(0,0,0,.4); }
    .wound { position: absolute; inset: 0; border-radius: 50%; background: repeating-radial-gradient(circle, #33251e 0 1.2px, #241a15 1.2px 2.4px); box-shadow: inset 0 0 0 1px #17110e; }
    .flange { position: absolute; left: 0; top: 0; filter: drop-shadow(0 0 2px rgba(0,0,0,.5)); }
    .hand { position: absolute; left: 1px; top: 0; width: 1.5px; height: 100%; border-radius: 1px; background: #17181a; }
    ${beds('#85888a', '#f3f1ea', true)}
    .slot { border-radius: 3px; }
    .well { border-radius: 3px; box-shadow: inset 0 1px 3px rgba(0,0,0,.35), 0 1px 0 #fff; }
    .face { color: ${NANO_INK}; } .face svg { position: relative; width: 16px; height: 16px; }
    .roller { border-radius: 50%; color: #f4f0e2; background: radial-gradient(circle, #2a2c2e 0 9.5px, #8d8a7c 9.5px 10.5px, #f6f2e4 10.5px 17px, #cfcab8 17px 18px, #f8f5ea 18px 24.5px, #cdc8b6 24.5px); box-shadow: 0 3px 5px rgba(0,0,0,.45), 0 0 0 1px #77746a; }
    .roller svg { width: 12px; height: 12px; }
    .knob { border-radius: 50%; color: #fff; background: radial-gradient(circle at 40% 35%, #f0565b, #c2181f 70%, #8f1116); box-shadow: 0 2px 3px rgba(0,0,0,.5), 0 0 0 1px #6d0d11; }
    .knob svg { width: 14px; height: 14px; }
    .padk { border-radius: 3px 3px 13px 13px; color: #eceded; background: linear-gradient(#f1f2f2 0 12px, #6b6e70 12px 13px, #1d1e20 13px, #0f1011); box-shadow: 0 2px 4px rgba(0,0,0,.5), 0 0 0 1px #55585a; }
    .padk svg { margin-top: 12px; }
    .head { border-radius: 4px 4px 9px 9px; background: linear-gradient(160deg, #f1f2f2, #c9cbcc); box-shadow: 0 2px 4px rgba(0,0,0,.45), 0 0 0 1px #6f7274; }
    .head::before { content: ''; position: absolute; left: 9px; right: 9px; top: 13px; bottom: 0; border-radius: 4px 4px 11px 11px;
      background: repeating-linear-gradient(90deg, rgba(255,255,255,.12) 0 .5px, transparent .5px 2px), linear-gradient(90deg, #8e9193, #b9bcbd 40%, #84878a); box-shadow: 0 0 0 1px #5d6062, inset 0 1px 0 rgba(255,255,255,.5); }
    .head::after { content: ''; position: absolute; left: 3px; right: 3px; top: 3px; height: 8px;
      background: radial-gradient(circle at 4px 4px, #3a3c3e 0 .8px, #e3e4e5 1px 3px, #6f7274 3px 3.6px, transparent 3.8px), radial-gradient(circle at calc(100% - 4px) 4px, #3a3c3e 0 .8px, #e3e4e5 1px 3px, #6f7274 3px 3.6px, transparent 3.8px); }
    .head svg { margin-top: 12px; }
    .head.a { transform: rotate(-5deg); } .head.a svg { transform: rotate(5deg); }
    .head.b { transform: rotate(6deg); } .head.b svg { transform: rotate(-6deg); }
    .pinch { border-radius: 50%; background: radial-gradient(circle, #55585a 0 2px, transparent 2.5px), conic-gradient(from 20deg, #f3f4f4, #a5a8aa, #ecedee, #989b9d, #f3f4f4, #a5a8aa, #ecedee, #989b9d, #f3f4f4);
      box-shadow: 0 3px 6px rgba(0,0,0,.5), 0 0 0 1px #5d6062, inset 0 0 0 7px rgba(255,255,255,.2), inset 0 0 0 8px rgba(0,0,0,.16); }
    .pinch svg { width: 26px; height: 26px; }
    .stud { border-radius: 50%; background: radial-gradient(circle at 38% 30%, #fafafa, #b3b6b8 65%, #86898b); box-shadow: 0 2px 3px rgba(0,0,0,.45), 0 0 0 1px #5d6062; }
    .stud svg { width: 15px; height: 15px; }
    ${STATES}
    .pressed .head.a svg { transform: rotate(5deg) translateY(1px); } .pressed .head.b svg { transform: rotate(-6deg) translateY(1px); }
    .pressed .roller, .pressed .knob, .pressed .pinch, .pressed .stud { box-shadow: 0 0 0 1px #5d6062, inset 0 2px 4px rgba(0,0,0,.4); }
    .active .pinch { box-shadow: 0 0 0 1px #5d6062, 0 0 0 3px #d8232a, 0 0 10px 2px rgba(216,35,42,.5), inset 0 0 0 7px rgba(255,255,255,.2), inset 0 0 0 8px rgba(0,0,0,.16); }
    .active .stud { color: #b3141b; box-shadow: 0 0 0 1px #5d6062, 0 0 0 2.5px #d8232a; }
  `,
  art: NANO_ART,
  buttons: [
    button('player.open', 'open', 20, 368, 60, 60, 'roller'),
    button('app.skins', 'skins', 84, 314, 38, 38, 'knob'),
    button('player.stop', 'stop', 122, 358, 68, 60, 'padk'),
    button('player.previous', 'previous', 196, 340, 76, 76, 'head a'),
    button('player.next', 'next', 280, 334, 76, 76, 'head b'),
    button('player.togglePlay', 'play', 424, 338, 80, 80, 'pinch', PLAY),
    nanoStud('player.repeat', 'repeat', 444),
    nanoStud('player.shuffle', 'shuffle', 482),
    nanoStud('window.equalizer', 'equalizer', 520),
    nanoStud('app.playlist', 'list', 558),
  ],
  components: [
    { type: 'text', source: 'track.title', x: 62, y: 260, width: 334, height: 20, fontSize: 15, color: '#1b1d20' },
    { type: 'text', source: 'track.artist', x: 62, y: 280, width: 250, height: 16, fontSize: 11, color: '#8f1d16' },
    { type: 'text', source: 'player.status', x: 300, y: 280, width: 96, height: 16, fontSize: 10, align: 'right', color: '#1b1d20' },
    { type: 'time', source: 'position', x: 92, y: 424, width: 42, height: 14, fontSize: 11, align: 'right', color: '#1b1d20' },
    { type: 'seekbar', x: 140, y: 427, width: 236, height: 8 },
    { type: 'time', source: 'duration', x: 382, y: 424, width: 40, height: 14, fontSize: 11, color: '#1b1d20' },
    { type: 'volume', x: 444, y: 427, width: 80, height: 8 },
    { type: 'playlist', x: 18, y: 464, width: 604, height: 132 },
  ],
  packs: [
    { name: 'tape-left', source: 'playlist.position', x: 56, y: 20, width: 228, height: 228, from: 226, to: 100, html: '<div class="wound"></div>' },
    { name: 'tape-right', source: 'playlist.position', x: 356, y: 20, width: 228, height: 228, from: 100, to: 226, html: '<div class="wound"></div>' },
  ],
  spinners: [
    { name: 'reel-left', x: 50, y: 14, width: 240, height: 240, period: 3200, html: nanoReel(NANO_MINT) },
    { name: 'reel-right', x: 350, y: 14, width: 240, height: 240, period: 3200, html: nanoReel(NANO_RED) },
  ],
  needles: [{ name: 'hand', source: 'player.level', x: 570, y: 346, width: 4, height: 26, pivotX: 2, pivotY: 26, from: -46, to: 46, rest: -46, html: '<div class="hand"></div>' }],
});

// ---- "Silver": a silver front, smoked reels, a badge and knurled knobs

const silverReel = '<div class="smoke"><b></b><b style="transform:rotate(120deg)"></b><b style="transform:rotate(240deg)"></b><i></i></div>';
const silverLow = lower({ width: 380, y: 254, look: 'knob', playLook: 'knob', toggleLook: 'knob', big: 68, mid: 52, toggle: [44, 44], list: 150 });
const silver = skin('silver', 'Silver', 'A portable tape machine: a silver front, two smoked reels, a badge and knurled knobs.', ['reel', 'silver', 'light', 'portable', 'smoked', 'skeuomorphic'], {
  theme: theme({ background: '#d3d4d1', surface: '#ecece9', surfaceRaised: '#ffffff', foreground: '#1e1f1e', muted: '#4d4f4c', accent: '#8f1f17', accentContrast: '#ffffff', border: '#858783', ok: '#0b5a2b', danger: '#8f1f17', focus: '#1f5fbf' }, '"Gill Sans", "Gill Sans MT", "Helvetica Neue", sans-serif', 2),
  width: 380,
  height: silverLow.height,
  resize: silverLow.resize,
  css: `
    body { background: linear-gradient(150deg, #e9e9e6, #c4c5c1 60%, #dadbd8); box-shadow: inset 0 0 0 1px #9d9f9b, inset 0 2px 0 #fff; font-family: "Gill Sans", "Helvetica Neue", sans-serif; }
    .hex { position: absolute; width: 9px; height: 9px; border-radius: 50%; background: radial-gradient(circle, #6d6f6c 0 2px, #f4f4f2 2px 3px, #a9aba7 3px); box-shadow: 0 0 0 1px rgba(0,0,0,.3); }
    .vent { position: absolute; left: 172px; top: 60px; width: 36px; height: 60px; background: radial-gradient(circle, #1e1f1e 2.4px, transparent 2.8px) 0 0 / 12px 12px; opacity: .75; }
    .badge { position: absolute; left: 50px; top: 178px; width: 280px; height: 72px; background: linear-gradient(#f4f4f2, #dcdcd9); clip-path: polygon(6% 0, 94% 0, 100% 50%, 94% 100%, 6% 100%, 0 50%); }
    .badge::after { content: ''; position: absolute; left: 30px; right: 30px; top: 50px; height: 1px; background: #1e1f1e; opacity: .5; }
    .wound { position: absolute; inset: 0; border-radius: 50%; background: repeating-radial-gradient(circle, #5a4a40 0 1.5px, #47392f 1.5px 3px); }
    .smoke { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, transparent 0 66px, rgba(40,42,40,.5) 66px 73px, rgba(20,21,20,.75) 73px 75px);
      box-shadow: inset 0 0 0 75px rgba(60,62,60,.22); filter: drop-shadow(0 3px 4px rgba(0,0,0,.35)); }
    .smoke b { position: absolute; left: 50%; top: 50%; width: 44px; height: 70px; margin-left: -22px; transform-origin: 50% 0; background: rgba(70,72,70,.6); border-radius: 0 0 10px 10px; }
    .smoke i { position: absolute; left: 50%; top: 50%; width: 50px; height: 50px; margin: -25px; border-radius: 50%; background: radial-gradient(circle, #6d6f6c 0 4px, #f4f4f2 4px 12px, #b8bab6 12px 14px, #e2e3e0 14px); box-shadow: 0 0 0 1px #6d6f6c; }
    ${beds('#a9aba7', '#ecece9', true)}
    .face { color: #f4f4f2; } .face svg { width: 17px; height: 17px; }
    .knob { border-radius: 50%; background: repeating-conic-gradient(#4a4c49 0 5deg, #1e1f1e 5deg 10deg); box-shadow: 0 2px 4px rgba(0,0,0,.45), 0 0 0 1px #000, inset 0 0 0 6px #2d2e2c, inset 0 0 0 7px #7f817d; }
    ${STATES}
    .pressed .knob { box-shadow: 0 0 0 1px #000, inset 0 0 0 6px #1c1d1b, inset 0 0 0 7px #7f817d; }
    .active .knob { color: #ff8a80; box-shadow: 0 2px 4px rgba(0,0,0,.45), 0 0 0 1px #000, inset 0 0 0 6px #2d2e2c, inset 0 0 0 7px #d2372b; }
  `,
  art: `<div class="hex" style="left:9px;top:9px"></div><div class="hex" style="right:9px;top:9px"></div><div class="hex" style="left:9px;top:160px"></div><div class="hex" style="right:9px;top:160px"></div>
    <div class="vent"></div><div class="badge"></div>${silverLow.art}`,
  buttons: silverLow.buttons,
  components: [...belowReels({ title: '#1e1f1e', artist: '#8f1f17', muted: '#4d4f4c' }), ...silverLow.components],
  packs: twoPacks,
  spinners: twoReels(silverReel),
});

// ---- "Lever": a grey front with white square keys, a scale and vents

const leverLow = lower({ width: 380, y: 142, look: 'tile', playLook: 'tile dot', toggleLook: 'peg', big: 60, mid: 60, toggle: [44, 44], list: 150 });
const lever = skin('lever', 'Lever', 'A grey front with white square keys, one marked red, a scale with a red pointer and vents.', ['grey', 'light', 'minimal', 'functional', 'keys', 'sixties'], {
  theme: theme({ background: '#b9bbbd', surface: '#e9e9e4', surfaceRaised: '#ffffff', foreground: '#1b1c1d', muted: '#3f4245', accent: '#8c1d12', accentContrast: '#ffffff', border: '#77797c', ok: '#0b5a2b', danger: '#8c1d12', focus: '#1f5fbf' }, HELVETICA, 1),
  width: 380,
  height: leverLow.height,
  resize: leverLow.resize,
  pad: 2,
  css: `
    body { background: linear-gradient(#c3c5c7, #adafb1); font-family: ${HELVETICA}; }
    .vents { position: absolute; right: 24px; top: 20px; width: 60px; height: 44px; background: repeating-linear-gradient(#55585b 0 2px, transparent 2px 6px); }
    .perf { position: absolute; left: 0; top: 0; width: 14px; height: 100%; background: radial-gradient(circle, #6d7073 1.2px, transparent 1.6px) 0 0 / 5px 5px; opacity: .7; }
    .scale { position: absolute; left: 24px; top: 78px; width: 332px; height: 52px; background: #e9e9e4; box-shadow: inset 0 1px 3px rgba(0,0,0,.4), 0 1px 0 rgba(255,255,255,.6); }
    .scale::after { content: ''; position: absolute; left: 10px; right: 10px; bottom: 5px; height: 5px; background: repeating-linear-gradient(90deg, #1b1c1d 0 1px, transparent 1px 8px); opacity: .55; }
    ${beds('#8f9194', '#e9e9e4', true)}
    .face { color: #1b1c1d; } .face svg { width: 20px; height: 20px; }
    .tile { border-radius: 3px; background: linear-gradient(160deg, #ffffff, #e0e0db); box-shadow: 0 0 0 1px #1b1c1d, 0 3px 3px rgba(0,0,0,.3), inset 0 0 0 4px rgba(255,255,255,.6), inset 0 -4px 6px rgba(0,0,0,.08); }
    .tile.dot svg { margin-top: -10px; }
    .tile.dot::after { content: ''; position: absolute; left: 50%; bottom: 9px; width: 8px; height: 8px; margin-left: -4px; border-radius: 50%; background: #c9c9c4; }
    .peg { border-radius: 50%; background: linear-gradient(160deg, #fff, #d2d2cd); box-shadow: 0 0 0 1px #55585b, 0 2px 3px rgba(0,0,0,.3); }
    .peg svg { width: 16px; height: 16px; }
    ${STATES}
    .pressed .tile { box-shadow: 0 0 0 1px #1b1c1d, inset 0 3px 5px rgba(0,0,0,.3); }
    .active .tile.dot::after { background: #d2372b; box-shadow: 0 0 5px rgba(210,55,43,.9); }
    .active .peg { color: #fff; background: linear-gradient(160deg, #3a3c3e, #1b1c1d); box-shadow: 0 0 0 1px #000, 0 2px 3px rgba(0,0,0,.3); }
  `,
  art: `<div class="perf"></div><div class="vents"></div><div class="scale"></div>${leverLow.art}`,
  buttons: leverLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 24, y: 20, width: 260, height: 24, fontSize: 17, color: '#1b1c1d' },
    { type: 'text', source: 'track.artist', x: 24, y: 44, width: 260, height: 18, fontSize: 12, color: '#3f4245' },
    { type: 'time', source: 'position', x: 34, y: 84, width: 90, height: 34, fontSize: 24, color: '#1b1c1d' },
    { type: 'spectrum', x: 130, y: 88, width: 130, height: 28, color: '#8c1d12' },
    { type: 'text', source: 'player.status', x: 262, y: 86, width: 84, height: 14, fontSize: 10, align: 'right', color: '#8c1d12' },
    { type: 'time', source: 'duration', x: 262, y: 102, width: 84, height: 14, fontSize: 11, align: 'right', color: '#3f4245' },
    ...leverLow.components,
  ],
});

// ---- "Keys": a white keypad under a black display with green figures

const keysLow = lower({ width: 340, y: 150, look: 'cap', playLook: 'cap orange', toggleLook: 'cap', big: 60, mid: 60, toggle: [48, 44], list: 150 });
const keysSkin = skin('keys', 'Keys', 'A white keypad under a black display with green figures, and one orange key.', ['calculator', 'keypad', 'white', 'black', 'green', 'orange', 'minimal'], {
  theme: theme({ background: '#141614', surface: '#0c0e0c', surfaceRaised: '#2a2e2a', foreground: '#e9f5e4', muted: '#a3b59c', accent: '#6fe36a', accentContrast: '#031f02', border: '#3a403a', ok: '#6fe36a', danger: '#ff9d94', focus: '#ffd166' }, HELVETICA, 3, '"Menlo", "Consolas", monospace'),
  width: 340,
  height: keysLow.height,
  resize: keysLow.resize,
  pad: 3,
  css: `
    body { background: linear-gradient(170deg, #fbfbfa, #e6e6e3); box-shadow: inset 0 0 0 1px #c4c4c0, inset 0 2px 0 #fff; font-family: ${HELVETICA}; }
    .glass { position: absolute; left: 22px; top: 22px; width: 296px; height: 116px; border-radius: 8px; background: linear-gradient(#101210, #171a17); box-shadow: inset 0 2px 6px #000, 0 0 0 1px #000, 0 1px 0 1px #fff; }
    .tag { position: absolute; left: 34px; top: 30px; font-size: 7.5px; font-weight: 700; letter-spacing: .14em; color: #a3b59c; }
    ${beds('#141614', '#0c0e0c', false)}
    .slot { box-shadow: inset 0 1px 2px #000, 0 1px 0 #fff; } .well { border-radius: 8px; box-shadow: inset 0 2px 6px #000, 0 0 0 1px #000, 0 1px 0 1px #fff; }
    .face { color: #2a2e2a; } .face svg { width: 20px; height: 20px; }
    .cap { border-radius: 9px; background: linear-gradient(#ffffff, #efefec); box-shadow: 0 0 0 1px #b9b9b5, 0 2px 2px rgba(0,0,0,.14); }
    .cap.orange { color: #fff; background: linear-gradient(#ff7a2f, #f25c0a); box-shadow: 0 0 0 1px #b84300, 0 2px 2px rgba(0,0,0,.2); }
    ${STATES}
    .pressed .cap { box-shadow: 0 0 0 1px #b9b9b5, inset 0 2px 4px rgba(0,0,0,.2); }
    .active .cap { color: #0d5a0a; background: linear-gradient(#eafbe8, #cdf3ca); box-shadow: 0 0 0 1px #4fb84a, 0 2px 2px rgba(0,0,0,.14); }
    .active .cap.orange { color: #fff; background: linear-gradient(#ff7a2f, #f25c0a); box-shadow: 0 0 0 1px #b84300, 0 0 0 3px #fff, 0 0 0 4.5px #f25c0a; }
  `,
  art: `<div class="glass"></div><div class="tag">FLAC–1</div>${keysLow.art}`,
  buttons: keysLow.buttons,
  components: [
    { type: 'text', source: 'player.status', x: 200, y: 28, width: 106, height: 14, fontSize: 10, align: 'right', color: '#6fe36a' },
    { type: 'text', source: 'track.title', x: 34, y: 46, width: 272, height: 20, fontSize: 13, align: 'right', color: '#6fe36a' },
    { type: 'text', source: 'track.artist', x: 34, y: 66, width: 272, height: 16, fontSize: 11, align: 'right', color: '#a3b59c' },
    { type: 'spectrum', x: 34, y: 92, width: 120, height: 34, color: '#6fe36a' },
    { type: 'time', source: 'position', x: 160, y: 86, width: 146, height: 44, fontSize: 34, align: 'right', color: '#e9f5e4' },
    ...keysLow.components,
  ],
});

// ---- "Split": half white, half red, a thick black line around it

const splitLow = lower({ width: 380, y: 196, margin: 30, look: 'blob', playLook: 'blob', toggleLook: 'chip', big: 76, mid: 52, toggle: [44, 38], list: 150 });
const split = skin('split', 'Split', 'Half white, half red, a thick black line around it and two heavy black knobs.', ['bold', 'flat', 'red', 'white', 'black', 'graphic', 'light'], {
  theme: theme({ background: '#fbfaf7', surface: '#ffffff', surfaceRaised: '#ffffff', foreground: '#131313', muted: '#505050', accent: '#b5301b', accentContrast: '#ffffff', border: '#131313', ok: '#0b5a2b', danger: '#b5301b', focus: '#1f5fbf' }, '"Avenir Next", "Segoe UI", "Helvetica Neue", sans-serif', 8),
  width: 380,
  height: splitLow.height,
  resize: splitLow.resize,
  css: `
    body { background: linear-gradient(90deg, #fbfaf7 0 50%, #e8452c 50%); font-family: "Avenir Next", "Helvetica Neue", sans-serif; }
    .card { position: absolute; left: 12px; top: 12px; right: 12px; bottom: 4px; border-radius: 26px; box-shadow: inset 0 0 0 4px #131313; }
    .paper { position: absolute; left: 30px; top: 30px; width: 320px; height: 152px; border-radius: 14px; background: #fff; box-shadow: inset 0 0 0 2.5px #131313; }
    .sun { position: absolute; left: 286px; top: 46px; width: 40px; height: 40px; border-radius: 50%; background: #ff3fa0; box-shadow: -14px 10px 0 #ffd91a; mix-blend-mode: multiply; }
    ${beds('#fff', '#fff', true)}
    .slot { box-shadow: inset 0 0 0 2px #131313; } .well { border-radius: 14px; box-shadow: inset 0 0 0 2.5px #131313; }
    .face { color: #fff; } .face svg { width: 38%; height: 38%; }
    .blob { border-radius: 50%; background: radial-gradient(circle at 38% 30%, #4a4a4a, #131313 70%); box-shadow: 0 5px 0 rgba(0,0,0,.25), 0 0 0 3px #fbfaf7, 0 0 0 5px #131313; }
    .chip { border-radius: 10px; color: #131313; background: #fff; box-shadow: inset 0 0 0 2px #131313; }
    .chip svg { width: 17px; height: 17px; }
    .hover .blob { background: radial-gradient(circle at 38% 30%, #666, #222 70%); } .hover .chip { background: #ffe9e4; }
    .pressed .blob { transform: translateY(3px); box-shadow: 0 2px 0 rgba(0,0,0,.25), 0 0 0 3px #fbfaf7, 0 0 0 5px #131313; } .pressed .chip { color: #fff; background: #131313; }
    .active .blob { color: #ffd91a; box-shadow: 0 5px 0 rgba(0,0,0,.25), 0 0 0 3px #ffd91a, 0 0 0 5px #131313; }
    .active .chip { color: #fff; background: #131313; }
  `,
  art: `<div class="card"></div><div class="paper"></div><div class="sun"></div>${splitLow.art}`,
  buttons: splitLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 46, y: 42, width: 230, height: 26, fontSize: 18, color: '#131313' },
    { type: 'text', source: 'track.artist', x: 46, y: 68, width: 230, height: 18, fontSize: 12, color: '#b5301b' },
    { type: 'time', source: 'position', x: 46, y: 104, width: 110, height: 44, fontSize: 32, color: '#131313' },
    { type: 'spectrum', x: 164, y: 112, width: 90, height: 32, color: '#131313' },
    { type: 'text', source: 'player.status', x: 258, y: 112, width: 78, height: 14, fontSize: 10, align: 'right', color: '#b5301b' },
    { type: 'time', source: 'duration', x: 258, y: 130, width: 78, height: 14, fontSize: 11, align: 'right', color: '#505050' },
    ...splitLow.components,
  ],
});

// ---- "Patch": a white synthesiser, five keys in five colours, dotted wires

const patchLow = lower({ width: 380, y: 166, look: 'sq', playLook: 'sq', toggleLook: 'pot', big: 56, mid: 56, toggle: [44, 44], list: 150 });
const PATCH_COLOURS = ['#8b949c', '#f2b91e', '#4fc7c0', '#2f7fe0', '#e8502f'];
patchLow.buttons.slice(0, 5).forEach((b, i) => (b.look = `sq c${i}`));
const patch = skin('patch', 'Patch', 'A white synthesiser: five keys in five colours, small white knobs, grilles and dotted wires.', ['synthesiser', 'white', 'light', 'colourful', 'minimal', 'dots'], {
  theme: theme({ background: '#efefeb', surface: '#ffffff', surfaceRaised: '#ffffff', foreground: '#1a1b1c', muted: '#4c4f52', accent: '#1d5fb8', accentContrast: '#ffffff', border: '#9a9c9e', ok: '#0b5a2b', danger: '#a3231b', focus: '#b83216' }, HELVETICA, 3),
  width: 380,
  height: patchLow.height,
  resize: patchLow.resize,
  pad: 5,
  css: `
    body { background: linear-gradient(170deg, #f7f7f4, #e6e6e2); font-family: ${HELVETICA}; }
    .cone { position: absolute; top: 18px; width: 70px; height: 70px; border-radius: 50%; background: radial-gradient(circle, #2a2b2c 1.5px, transparent 1.9px) 0 0 / 7px 7px, #f7f7f4; box-shadow: inset 0 0 0 1px #c9c9c5; }
    .wire { position: absolute; height: 0; border-top: 2px dotted #1a1b1c; opacity: .7; }
    .drop { position: absolute; width: 0; border-left: 1.5px solid #1a1b1c; opacity: .5; }
    .strip { position: absolute; left: 100px; top: 18px; width: 180px; height: 70px; border-radius: 4px; background: #fff; box-shadow: inset 0 1px 3px rgba(0,0,0,.3), 0 1px 0 #fff; }
    ${beds('#cfcfcb', '#fff', true)}
    .face { color: #fff; } .face svg { width: 20px; height: 20px; filter: drop-shadow(0 1px 0 rgba(0,0,0,.3)); }
    .sq { border-radius: 5px; box-shadow: 0 0 0 1px rgba(0,0,0,.45), 0 3px 3px rgba(0,0,0,.25), inset 0 0 0 3px rgba(255,255,255,.3), inset 0 -5px 6px rgba(0,0,0,.14); }
    ${PATCH_COLOURS.map((c, i) => `.sq.c${i} { background: ${c}; }`).join(' ')}
    .pot { border-radius: 50%; color: #1a1b1c; background: radial-gradient(circle at 40% 30%, #fff, #d6d6d2 75%); box-shadow: 0 0 0 1px #9a9c9e, 0 2px 3px rgba(0,0,0,.25); }
    .pot svg { width: 16px; height: 16px; filter: none; }
    ${STATES}
    .pressed .sq { box-shadow: 0 0 0 1px rgba(0,0,0,.45), inset 0 3px 6px rgba(0,0,0,.35); }
    .active .sq { box-shadow: 0 0 0 1px rgba(0,0,0,.45), 0 0 0 3px #efefeb, 0 0 0 5px #1a1b1c, inset 0 0 0 3px rgba(255,255,255,.3); }
    .active .pot { color: #fff; background: radial-gradient(circle at 40% 30%, #4a8be0, #1d5fb8 75%); box-shadow: 0 0 0 1px #0f3f80, 0 2px 3px rgba(0,0,0,.25); }
  `,
  art: `<div class="cone" style="left:20px"></div><div class="cone" style="right:20px"></div><div class="strip"></div>
    <div class="wire" style="left:24px;top:150px;width:332px"></div>
    ${[78, 134, 190, 246, 302].map((x) => `<div class="drop" style="left:${x}px;top:152px;height:34px"></div>`).join('')}
    ${patchLow.art}`,
  buttons: patchLow.buttons,
  components: [
    { type: 'time', source: 'position', x: 110, y: 22, width: 80, height: 34, fontSize: 24, color: '#1a1b1c' },
    { type: 'text', source: 'player.status', x: 190, y: 26, width: 80, height: 14, fontSize: 10, align: 'right', color: '#1d5fb8' },
    { type: 'time', source: 'duration', x: 190, y: 40, width: 80, height: 14, fontSize: 11, align: 'right', color: '#4c4f52' },
    { type: 'spectrum', x: 110, y: 58, width: 160, height: 24, color: '#1d5fb8' },
    { type: 'text', source: 'track.title', x: 24, y: 98, width: 332, height: 24, fontSize: 17, align: 'center', color: '#1a1b1c' },
    { type: 'text', source: 'track.artist', x: 24, y: 122, width: 332, height: 18, fontSize: 12, align: 'center', color: '#4c4f52' },
    ...patchLow.components,
  ],
});

// ---- "Chrome": a smoke-grey cassette on black, the type in teal

const chromeLow = lower({ width: 400, y: 280, look: 'plate', playLook: 'plate', toggleLook: 'thin', big: 72, mid: 72, toggle: [46, 38], list: 150 });
const chromeSkin = skin('chrome', 'Chrome', 'A smoke-grey cassette on black: the type in teal, hubs with fine teeth, two red eyes.', ['cassette', 'dark', 'grey', 'teal', 'elegant', 'skeuomorphic'], {
  theme: theme({ background: '#161616', surface: '#0d0d0d', surfaceRaised: '#2c2c2b', foreground: '#f1f0ec', muted: '#aeada7', accent: '#49d6b6', accentContrast: '#002019', border: '#000000', ok: '#49d6b6', danger: '#ff9d94', focus: '#ffd166' }, '"Baskerville", "Georgia", "Times New Roman", serif'),
  width: 400,
  height: chromeLow.height,
  resize: chromeLow.resize,
  pad: 2,
  css: `
    body { background: radial-gradient(110% 60% at 50% 20%, #2a2a29, #0f0f0f 75%); font-family: Baskerville, Georgia, serif; }
    .shell { position: absolute; left: 20px; top: 18px; width: 360px; height: 230px; border-radius: 10px; background: linear-gradient(#6a6964, #55544f); box-shadow: 0 6px 12px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.3), inset 0 0 0 1px #2a2a28; }
    .arc { position: absolute; left: 30px; top: 22px; width: 300px; height: 300px; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); -webkit-mask-image: linear-gradient(#000 0 52%, transparent 52%); }
    .label { position: absolute; left: 112px; top: 12px; width: 136px; height: 150px; background: linear-gradient(#262624, #1b1b1a); box-shadow: inset 0 0 0 1px #000; }
    .label::before { content: 'SUPER CHROME'; position: absolute; left: 0; right: 0; top: 8px; text-align: center; font-size: 8px; letter-spacing: .14em; color: #f1f0ec; }
    .label::after { content: 'FLAC'; position: absolute; left: 0; right: 0; top: 18px; text-align: center; font-size: 30px; letter-spacing: .04em; color: #49d6b6; }
    .gapw { position: absolute; left: 86px; top: 108px; width: 188px; height: 60px; border-radius: 30px; background: #161616; box-shadow: inset 0 3px 6px #000, 0 0 0 1px #3a3a38; }
    .gapw::after { content: ''; position: absolute; left: 70px; right: 70px; top: 26px; height: 8px; background: repeating-linear-gradient(90deg, #f1f0ec 0 2px, transparent 2px 5px); }
    .sixty { position: absolute; right: 22px; top: 118px; font-size: 26px; font-style: italic; color: #e3e2dd; }
    .mk { position: absolute; left: 22px; top: 130px; font-size: 9px; letter-spacing: .2em; color: #e3e2dd; }
    .base { position: absolute; left: 60px; bottom: 0; width: 240px; height: 42px; background: #4a4945; clip-path: polygon(5% 0, 95% 0, 100% 100%, 0 100%); }
    .base::after { content: ''; position: absolute; left: 60px; top: 14px; width: 120px; height: 14px; background: radial-gradient(circle, #161616 3px, #d2372b 3.4px 6px, transparent 6.4px) 0 0 / 120px 14px, radial-gradient(circle at 10% 50%, #161616 3px, #d2372b 3.4px 6px, transparent 6.4px), radial-gradient(circle at 90% 50%, #161616 3px, #d2372b 3.4px 6px, transparent 6.4px); }
    .gear { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, #161616 0 9px, transparent 9px), repeating-conic-gradient(#f1f0ec 0 10deg, #161616 10deg 20deg); box-shadow: inset 0 0 0 5px #f1f0ec, 0 0 0 2px #f1f0ec, 0 0 0 3px #161616; }
    ${beds('#0a0a0a', '#0d0d0d', false)}
    .face { color: #f1f0ec; } .face svg { width: 20px; height: 20px; }
    .plate { border-radius: 2px; background: linear-gradient(#3a3a38, #1f1f1e); box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.18); }
    .thin { border-radius: 3px; color: #aeada7; } .thin svg { width: 18px; height: 18px; }
    ${STATES}
    .hover .thin { color: #fff; } .pressed .plate { box-shadow: 0 0 0 1px #000, inset 0 3px 5px rgba(0,0,0,.7); }
    .active .plate { color: #49d6b6; box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.18), inset 0 -3px 0 #49d6b6; }
    .active .thin { color: #49d6b6; box-shadow: inset 0 -2px 0 #49d6b6; }
  `,
  art: `<div class="shell"><div class="arc"></div><div class="label"></div><div class="gapw"></div><div class="mk">STEREO</div><div class="sixty">60</div><div class="base"></div></div>${chromeLow.art}`,
  buttons: chromeLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 20, y: 252, width: 250, height: 24, fontSize: 16, color: '#f1f0ec' },
    { type: 'time', source: 'position', x: 276, y: 252, width: 50, height: 24, fontSize: 13, align: 'right', color: '#49d6b6' },
    { type: 'time', source: 'duration', x: 330, y: 252, width: 50, height: 24, fontSize: 13, align: 'right', color: '#aeada7' },
    { type: 'text', source: 'track.artist', x: 136, y: 84, width: 128, height: 16, fontSize: 10, align: 'center', color: '#aeada7' },
    { type: 'text', source: 'player.status', x: 136, y: 184, width: 128, height: 14, fontSize: 10, align: 'center', color: '#49d6b6' },
    ...chromeLow.components,
  ],
  packs: cassettePacks({ x: 106, y: 126, width: 188, height: 60, radius: 30 }, [[136, 156], [264, 156]], 120, 58),
  spinners: [
    { name: 'hub-left', x: 114, y: 134, width: 44, height: 44, period: 2600, html: '<div class="gear"></div>' },
    { name: 'hub-right', x: 242, y: 134, width: 44, height: 44, period: 2600, html: '<div class="gear"></div>' },
  ],
});

// ---- "Switch": soft white, round keys in cream, red and green, a lever and a rocker

const switchLow = lower({ width: 360, y: 150, look: 'bud', playLook: 'bud red', toggleLook: 'flip', big: 64, mid: 56, toggle: [48, 44], list: 150 });
switchLow.buttons[4].look = 'bud green';
const switchSkin = skin('switch', 'Switch', 'Soft white with round keys in cream, red and green, a lever and a black rocker.', ['white', 'light', 'soft', 'switches', 'minimal', 'sixties'], {
  theme: theme({ background: '#f1f0ec', surface: '#ffffff', surfaceRaised: '#ffffff', foreground: '#1d1d1b', muted: '#52524e', accent: '#a8321a', accentContrast: '#ffffff', border: '#a4a39e', ok: '#2f6a3c', danger: '#a8321a', focus: '#1f5fbf' }, HELVETICA, 3),
  width: 360,
  height: switchLow.height,
  resize: switchLow.resize,
  css: `
    body { background: radial-gradient(120% 80% at 30% 0%, #ffffff, #e9e8e3 70%); font-family: ${HELVETICA}; }
    .tray { position: absolute; left: 22px; top: 20px; width: 232px; height: 118px; border-radius: 6px; background: #fff; box-shadow: inset 0 1px 3px rgba(0,0,0,.3), 0 1px 0 #fff; }
    .leverarm { position: absolute; left: 274px; top: 28px; width: 62px; height: 34px; border-radius: 60% 40% 40% 60% / 50%; background: linear-gradient(#fff, #dcdbd6); box-shadow: 0 4px 6px rgba(0,0,0,.3), inset 0 -3px 5px rgba(0,0,0,.1); transform: rotate(-24deg); }
    .rock { position: absolute; left: 286px; top: 88px; width: 44px; height: 26px; border-radius: 13px 4px 4px 13px; background: linear-gradient(#3a3a38, #151514); box-shadow: 0 4px 5px rgba(0,0,0,.35); }
    .steps { position: absolute; left: 338px; top: 30px; width: 12px; height: 90px; background: repeating-linear-gradient(#1d1d1b 0 1px, transparent 1px 15px); opacity: .6; }
    ${beds('#d6d5d0', '#fff', true)}
    .face { color: #1d1d1b; } .face svg { width: 18px; height: 18px; }
    .bud { border-radius: 50%; background: radial-gradient(circle at 38% 28%, #ffffff, #e2e0d6 70%); box-shadow: 0 0 0 1px #b9b8b2, 0 4px 5px rgba(0,0,0,.2), inset 0 -3px 5px rgba(0,0,0,.08); }
    .bud.red { color: #fff; background: radial-gradient(circle at 38% 28%, #ee6a4c, #c13a1d 70%); box-shadow: 0 0 0 1px #8c2710, 0 4px 5px rgba(0,0,0,.25); }
    .bud.red svg { width: 24px; height: 24px; }
    .bud.green { color: #fff; background: radial-gradient(circle at 38% 28%, #6f9a78, #3f6a4a 70%); box-shadow: 0 0 0 1px #2c4d35, 0 4px 5px rgba(0,0,0,.25); }
    .flip { border-radius: 4px; background: linear-gradient(160deg, #fff, #ecebe5); box-shadow: 0 0 0 1px #8f8e89, 0 2px 3px rgba(0,0,0,.18), inset 0 0 0 3px rgba(255,255,255,.7); }
    .flip svg { width: 16px; height: 16px; margin-top: -8px; }
    .flip::after { content: ''; position: absolute; left: 50%; bottom: 6px; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: #d2d1cb; }
    ${STATES}
    .pressed .bud, .pressed .flip { box-shadow: 0 0 0 1px #8f8e89, inset 0 3px 5px rgba(0,0,0,.25); }
    .active .bud.red { box-shadow: 0 0 0 1px #8c2710, 0 0 0 3px #f1f0ec, 0 0 0 4.5px #c13a1d; }
    .active .flip::after { background: #f2581c; box-shadow: 0 0 4px rgba(242,88,28,.9); }
  `,
  art: `<div class="tray"></div><div class="leverarm"></div><div class="rock"></div><div class="steps"></div>${switchLow.art}`,
  buttons: switchLow.buttons,
  components: display(34, 28, 208, { title: '#1d1d1b', artist: '#a8321a', time: '#1d1d1b', bars: '#52524e', muted: '#52524e' }).filter((c) => c.type !== 'spectrum').concat(switchLow.components),
});

// ---- "Gauge": two round instruments lit in cyan on navy

const gaugeLow = lower({ width: 380, y: 220, look: 'gloss', playLook: 'gloss hot', toggleLook: 'gloss', big: 72, mid: 54, toggle: [46, 46], list: 150 });
const gauge = skin('gauge', 'Gauge', 'Two round instruments lit in cyan on navy, as in a dashboard at night.', ['dashboard', 'instruments', 'dark', 'navy', 'cyan', 'glow'], {
  theme: theme({ background: '#131c2b', surface: '#0a111c', surfaceRaised: '#24324a', foreground: '#eaf3ff', muted: '#9fb2cc', accent: '#5fd8ff', accentContrast: '#001a24', border: '#05090f', ok: '#7fdca0', danger: '#ff9d94', focus: '#ffd166' }, '"Avenir Next", "Segoe UI", "Helvetica Neue", sans-serif', 6),
  width: 380,
  height: gaugeLow.height,
  resize: gaugeLow.resize,
  css: `
    body { background: radial-gradient(120% 70% at 50% 0%, #1f2e47, #0f1724 70%); }
    .dialface { position: absolute; top: 18px; width: 164px; height: 164px; border-radius: 50%; background: radial-gradient(circle, #0a111c 0 62%, #101a2a 62%); box-shadow: inset 0 3px 10px #000, 0 0 0 3px #2a3a55, 0 0 0 4px #05090f, 0 0 18px rgba(95,216,255,.18); }
    .dialface::before { content: ''; position: absolute; inset: 8px; border-radius: 50%; background: repeating-conic-gradient(from 225deg, #5fd8ff 0 1.2deg, transparent 1.2deg 9deg);
      -webkit-mask-image: radial-gradient(circle, transparent 0 62px, #000 62px 72px, transparent 72px), conic-gradient(from 224deg, #000 0 272deg, transparent 272deg); -webkit-mask-composite: source-in; }
    .dialface::after { content: ''; position: absolute; inset: 8px; border-radius: 50%; background: conic-gradient(from 60deg, #ff6b60 0 36deg, transparent 36deg);
      -webkit-mask-image: radial-gradient(circle, transparent 0 66px, #000 66px 72px, transparent 72px); }
    ${beds('#070c14', '#0a111c', false)}
    .face { color: #eaf3ff; } .face svg { width: 18px; height: 18px; }
    .gloss { border-radius: 50%; background: radial-gradient(circle at 50% 18%, #3d5478, #111a29 70%); box-shadow: 0 0 0 1px #05090f, 0 3px 5px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.25); }
    .gloss.hot { color: #ff8a80; box-shadow: 0 0 0 1px #05090f, 0 3px 5px rgba(0,0,0,.6), inset 0 0 0 3px #ff6b60, inset 0 0 0 4px #05090f; }
    .gloss.hot svg { width: 26px; height: 26px; }
    ${STATES}
    .pressed .gloss { box-shadow: 0 0 0 1px #05090f, inset 0 3px 6px rgba(0,0,0,.8); }
    .active .gloss { color: #5fd8ff; box-shadow: 0 0 0 1px #05090f, 0 0 0 2.5px #5fd8ff, 0 0 10px 2px rgba(95,216,255,.5); }
    .active .gloss.hot { color: #fff; box-shadow: 0 0 0 1px #05090f, 0 0 14px 4px rgba(255,107,96,.55), inset 0 0 0 3px #ff6b60, inset 0 0 0 4px #05090f; }
  `,
  art: `<div class="dialface" style="left:22px"></div><div class="dialface" style="left:194px"></div>${gaugeLow.art}`,
  buttons: gaugeLow.buttons,
  components: [
    { type: 'time', source: 'position', x: 44, y: 76, width: 120, height: 44, fontSize: 30, align: 'center', color: '#eaf3ff' },
    { type: 'time', source: 'duration', x: 44, y: 122, width: 120, height: 16, fontSize: 11, align: 'center', color: '#9fb2cc' },
    { type: 'spectrum', x: 226, y: 74, width: 100, height: 44, color: '#5fd8ff' },
    { type: 'text', source: 'player.status', x: 216, y: 124, width: 120, height: 14, fontSize: 10, align: 'center', color: '#9fb2cc' },
    { type: 'text', source: 'track.title', x: 24, y: 186, width: 220, height: 24, fontSize: 16, color: '#eaf3ff' },
    { type: 'text', source: 'track.artist', x: 248, y: 190, width: 108, height: 18, fontSize: 12, align: 'right', color: '#5fd8ff' },
    ...gaugeLow.components,
  ],
});

// ---- "Ember": amber on black, small red keys, lines of segments

const emberLow = lower({ width: 320, y: 118, margin: 14, look: 'nub', playLook: 'nub', toggleLook: 'nub dim', big: 54, mid: 54, toggle: [40, 30], list: 160 });
const ember = skin('ember', 'Ember', 'Amber on black: lines of glowing segments, small red keys and narrow print.', ['dark', 'amber', 'segments', 'compact', 'nineties', 'red'], {
  theme: theme({ background: '#100d09', surface: '#060504', surfaceRaised: '#2a2117', foreground: '#f5c56b', muted: '#b88f47', accent: '#ff5a48', accentContrast: '#1c0300', border: '#3a2c18', ok: '#9fd96a', danger: '#ff8f85', focus: '#7fc4ff' }, '"Menlo", "Consolas", "Courier New", monospace', 1),
  width: 320,
  height: emberLow.height,
  resize: emberLow.resize,
  pad: 2,
  css: `
    body { background: linear-gradient(#17130d, #0c0a07); box-shadow: inset 0 0 0 1px #3a2c18, inset 0 0 0 2px #000; }
    .bar { position: absolute; left: 0; top: 0; width: 100%; height: 14px; background: repeating-linear-gradient(90deg, #b88f47 0 2px, transparent 2px 4px) 30px 5px / 260px 4px no-repeat, #1d170f; box-shadow: 0 1px 0 #000; }
    .pane { position: absolute; left: 12px; top: 22px; width: 296px; height: 86px; background: #060504; box-shadow: inset 0 0 0 1px #3a2c18, inset 0 2px 6px #000; }
    .seg { position: absolute; left: 14px; height: 6px; background: repeating-linear-gradient(90deg, #6b5226 0 3px, transparent 3px 5px); }
    ${beds('#060504', '#060504', false)}
    .slot { border-radius: 1px; box-shadow: inset 0 0 0 1px #3a2c18; } .well { border-radius: 1px; box-shadow: inset 0 0 0 1px #3a2c18, inset 0 2px 6px #000; }
    .face { color: #ff5a48; } .face svg { width: 18px; height: 18px; }
    .nub { border-radius: 2px; background: linear-gradient(#2a1410, #170a08); box-shadow: 0 0 0 1px #5a1f17, inset 0 1px 0 rgba(255,255,255,.12); }
    .nub.dim { color: #b88f47; background: linear-gradient(#221a10, #120e08); box-shadow: 0 0 0 1px #3a2c18; } .nub.dim svg { width: 15px; height: 15px; }
    ${STATES}
    .hover .nub { background: linear-gradient(#3d1c16, #20100c); }
    .pressed .nub { box-shadow: 0 0 0 1px #5a1f17, inset 0 2px 4px #000; }
    .active .nub { color: #1c0300; background: linear-gradient(#ff7b6c, #e23c2a); box-shadow: 0 0 0 1px #5a1f17, 0 0 8px rgba(255,90,72,.6); }
    .active .nub.dim { color: #1c0b00; background: linear-gradient(#f5c56b, #d99a2f); box-shadow: 0 0 0 1px #3a2c18, 0 0 8px rgba(245,197,107,.5); }
  `,
  art: `<div class="bar"></div><div class="pane"></div>${emberLow.art}`,
  buttons: emberLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 20, y: 26, width: 280, height: 18, fontSize: 12, color: '#f5c56b' },
    { type: 'text', source: 'track.artist', x: 20, y: 44, width: 180, height: 14, fontSize: 10, color: '#b88f47' },
    { type: 'text', source: 'player.status', x: 204, y: 44, width: 96, height: 14, fontSize: 10, align: 'right', color: '#ff5a48' },
    { type: 'time', source: 'position', x: 20, y: 62, width: 90, height: 40, fontSize: 28, color: '#f5c56b' },
    { type: 'spectrum', x: 116, y: 68, width: 130, height: 32, color: '#f5c56b' },
    { type: 'time', source: 'duration', x: 250, y: 86, width: 50, height: 14, fontSize: 10, align: 'right', color: '#b88f47' },
    ...emberLow.components,
  ],
});

// ---- "Click": the grey-green display of an early pocket player, and a ring of keys

const click = skin('click', 'Click', 'An early pocket player: a grey-green display with black print, a ring of keys and a button in its middle.', ['pocket player', 'light', 'monochrome', 'ring', 'display', 'two thousand'], {
  ...wheel,
  theme: theme({ background: '#eceded', surface: '#c7cdc0', surfaceRaised: '#e2e6dd', foreground: '#14160f', muted: '#3f4437', accent: '#14160f', accentContrast: '#c7cdc0', border: '#6f7566', ok: '#0b5a2b', danger: '#8f1d16', focus: '#1f5fbf' }, '"Geneva", "Verdana", "Helvetica Neue", sans-serif', 2),
  css: wheel.css
    .replace('linear-gradient(#f4f9fc, #dcebf5)', 'linear-gradient(#c3c9bc, #cdd3c6)')
    .replace('linear-gradient(#f7fafc, #c9dbe8); box-shadow: 0 1px 0 #9fb3c2;', 'none; box-shadow: 0 1.5px 0 #14160f;')
    .replace('linear-gradient(#7fe07a, #2f9a2a); box-shadow: 0 0 0 1px #2a2d30;', 'linear-gradient(90deg, #14160f 0 70%, transparent 70%); box-shadow: 0 0 0 1px #14160f;')
    .replace('linear-gradient(#b9bdc1, #a8acb0)', 'linear-gradient(#fbfbfb, #e4e5e5)')
    .replace("${beds('#cfd3d7', '#e8f1f8', true)}", '')
    .replace('.face { color: #fff; }', '.face { color: #8d9296; } .ringpad { box-shadow: inset 0 0 0 1px #b4b8bc, 0 1px 0 #fff !important; } .well { background: #c7cdc0 !important; }')
    .replace('.active .hub { color: #1a62a8; box-shadow: 0 0 0 1px #1a62a8, 0 0 0 3px rgba(26,98,168,.3); }', '.active .hub { color: #14160f; box-shadow: 0 0 0 1px #6f7566, 0 0 0 3px rgba(20,22,15,.25); }')
    .replace('.active .lite { color: #fff; background: #1a62a8; }', '.active .lite { color: #c7cdc0; background: #14160f; }'),
  components: [
    { type: 'text', source: 'player.status', x: 60, y: 24, width: 220, height: 18, fontSize: 12, align: 'center', color: '#14160f' },
    { type: 'text', source: 'track.title', x: 34, y: 56, width: 272, height: 24, fontSize: 15, color: '#14160f' },
    { type: 'text', source: 'track.artist', x: 34, y: 82, width: 272, height: 20, fontSize: 13, color: '#3f4437' },
    { type: 'spectrum', x: 34, y: 112, width: 272, height: 44, color: '#14160f' },
    ...wheel.components.filter((c) => ['seekbar', 'time', 'volume', 'playlist'].includes(c.type)).map((c) => (c.color ? { ...c, color: '#14160f' } : c)),
  ],
  overlays: undefined,
});
click.folder = 'click';
click.manifest = { id: 'io.github.krocon.click', name: 'Click', description: 'An early pocket player: a grey-green display with black print, a ring of keys and a button in its middle.', theme: click.theme };
click.keywords = ['pocket player', 'light', 'monochrome', 'ring', 'display'];

// ---- "Classic": an olive-grey cassette player, a speaker with the time on it, an orange key

const classicLow = lower({ width: 380, y: 296, look: 'slat', playLook: 'slat', toggleLook: 'tabk', big: 72, mid: 72, toggle: [46, 38], list: 150, seek: false });
const classic = skin('classic', 'Classic', 'An olive-grey cassette player: the time large on its speaker, a cassette with the cover, an orange key.', ['cassette', 'player', 'olive', 'grey', 'dark', 'cover', 'orange'], {
  theme: theme({ background: '#3c3d37', surface: '#0f0f0d', surfaceRaised: '#55564f', foreground: '#f5f5f0', muted: '#c9c9bf', accent: '#ff9a3d', accentContrast: '#221000', border: '#1a1a17', ok: '#9fd96a', danger: '#ffa39b', focus: '#7fc4ff' }, '"Avenir Next", "Segoe UI", "Helvetica Neue", sans-serif', 4),
  width: 380,
  height: classicLow.height,
  resize: classicLow.resize,
  pad: 2,
  css: `
    body { background: linear-gradient(#6a6b63, #55564f); font-family: "Avenir Next", "Helvetica Neue", sans-serif; }
    .speaker { position: absolute; left: 20px; top: 16px; width: 340px; height: 96px; border-radius: 10px; background: radial-gradient(circle, #0f0f0d 1.6px, transparent 2px) 0 0 / 8px 8px, linear-gradient(#34352f, #2a2b26); box-shadow: inset 0 2px 6px rgba(0,0,0,.7), 0 1px 0 rgba(255,255,255,.2); }
    .bayc { position: absolute; left: 20px; top: 122px; width: 340px; height: 122px; border-radius: 8px; background: #1a1a17; box-shadow: inset 0 3px 8px #000, 0 1px 0 rgba(255,255,255,.2); }
    .bayc::before, .bayc::after { content: ''; position: absolute; top: 40px; width: 5px; height: 40px; border-radius: 3px; background: #ff9a3d; }
    .bayc::before { left: 4px; } .bayc::after { right: 4px; }
    .shellc { position: absolute; left: 16px; top: 8px; width: 308px; height: 106px; border-radius: 6px; background: linear-gradient(#4a4b45 0 46%, #efece4 46%); box-shadow: 0 3px 6px rgba(0,0,0,.6), inset 0 0 0 1px #000; }
    .ninety { position: absolute; right: 14px; top: 52px; font-size: 28px; font-weight: 800; color: #6a6b63; }
    .eyec { position: absolute; left: 70px; top: 54px; width: 150px; height: 40px; border-radius: 20px; background: #1a1a17; box-shadow: inset 0 2px 4px #000; }
    .wave { position: absolute; left: 20px; top: 254px; width: 340px; height: 34px; border-radius: 6px; background: #0f0f0d; box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.2); }
    .blank { position: absolute; inset: 0; background: linear-gradient(135deg, #8a8b82, #55564f); display: grid; place-items: center; color: #f5f5f0; }
    .blank svg { width: 22px; height: 22px; }
    ${COG_CSS}
    ${beds('#1a1a17', '#0f0f0d', false)}
    .face { color: #f5f5f0; } .face svg { width: 20px; height: 20px; margin-top: -12px; }
    .slat { border-radius: 2px; background: repeating-linear-gradient(0deg, rgba(0,0,0,.25) 0 2px, transparent 2px 5px) 0 100% / 100% 16px no-repeat, linear-gradient(#77786f, #5a5b54); box-shadow: 0 0 0 1px #1a1a17, inset 0 1px 0 rgba(255,255,255,.25); }
    .tabk { border-radius: 4px; color: #f5f5f0; background: linear-gradient(#55564f, #3c3d37); box-shadow: 0 0 0 1px #1a1a17, inset 0 1px 0 rgba(255,255,255,.2); }
    .tabk svg { width: 17px; height: 17px; margin-top: 0; }
    ${STATES}
    .pressed .slat { transform: translateY(2px); box-shadow: 0 0 0 1px #1a1a17, inset 0 3px 5px rgba(0,0,0,.5); }
    .active .slat { transform: translateY(2px); color: #ffb86b; box-shadow: 0 0 0 1px #1a1a17, inset 0 3px 5px rgba(0,0,0,.45), inset 0 -3px 0 #ff9a3d; }
    .active .tabk { color: #221000; background: linear-gradient(#ffb86b, #f08a24); }
  `,
  art: `<div class="speaker"></div><div class="bayc"><div class="shellc"><div class="eyec"></div><div class="ninety">90</div></div></div><div class="wave"></div>${classicLow.art}`,
  buttons: classicLow.buttons,
  components: [
    { type: 'text', source: 'player.status', x: 34, y: 22, width: 312, height: 16, fontSize: 11, align: 'center', color: '#c9c9bf' },
    { type: 'time', source: 'position', x: 34, y: 36, width: 312, height: 60, fontSize: 48, align: 'center', color: '#f5f5f0' },
    { type: 'time', source: 'duration', x: 290, y: 90, width: 56, height: 16, fontSize: 11, align: 'right', color: '#c9c9bf' },
    { type: 'text', source: 'track.title', x: 90, y: 136, width: 240, height: 20, fontSize: 14, color: '#f5f5f0' },
    { type: 'text', source: 'track.artist', x: 90, y: 156, width: 240, height: 16, fontSize: 11, color: '#ff9a3d' },
    { type: 'spectrum', x: 34, y: 258, width: 312, height: 26, color: '#c3a8f5' },
    ...classicLow.components,
  ],
  overlays: [{ name: 'cover', x: 44, y: 136, width: 38, height: 38, source: 'track.cover', html: NOTE }],
  packs: cassettePacks({ x: 106, y: 184, width: 150, height: 40, radius: 20 }, [[132, 204], [194, 204]], 76, 40),
  spinners: [smallHub('hub-left', 118, 190), smallHub('hub-right', 180, 190)],
});

// ---- "Radar": a silver deck with two speaker cones and a clear cassette

const radarLow = lower({ width: 360, y: 300, look: 'stub', playLook: 'stub', toggleLook: 'stub tiny', big: 60, mid: 60, toggle: [44, 34], list: 150 });
const radar = skin('radar', 'Radar', 'A silver deck with two speaker cones, a green window and a clear cassette.', ['deck', 'silver', 'light', 'speakers', 'cassette', 'skeuomorphic'], {
  theme: theme({ background: '#c9ccd0', surface: '#d6e4c8', surfaceRaised: '#eef5e6', foreground: '#151a12', muted: '#414b3a', accent: '#8c1d12', accentContrast: '#ffffff', border: '#7b8087', ok: '#0b5a2b', danger: '#8c1d12', focus: '#1f5fbf' }, HELVETICA, 2),
  width: 360,
  height: radarLow.height,
  resize: radarLow.resize,
  pad: 2,
  css: `
    body { background: repeating-linear-gradient(0deg, rgba(255,255,255,.2) 0 .5px, rgba(0,0,0,.04) .5px 1px, transparent 1px 2.5px), linear-gradient(#dcdfe2, #b6babf); box-shadow: inset 0 1px 0 #fff; font-family: ${HELVETICA}; }
    .cone { position: absolute; top: 20px; width: 96px; height: 96px; border-radius: 50%; background: radial-gradient(circle, #6d7278 0 12px, #1a1c1f 12px 14px, #3a3d41 14px 30px, #232528 30px 32px, #4a4e53 32px 44px, #1a1c1f 44px 46px, #e9ebed 46px); box-shadow: 0 0 0 1px #6d7278, inset 0 0 0 2px #fff, 0 2px 4px rgba(0,0,0,.3); }
    .lcd { position: absolute; left: 130px; top: 20px; width: 100px; height: 96px; border-radius: 3px; background: linear-gradient(#cfdfc0, #dde9d0); box-shadow: inset 0 2px 5px rgba(0,0,0,.45), 0 0 0 2px #2a2c2f, 0 1px 0 2px #fff; }
    .strip { position: absolute; left: 22px; top: 130px; width: 316px; height: 46px; background: #d6e4c8; box-shadow: inset 0 1px 3px rgba(0,0,0,.4), 0 1px 0 #fff; }
    .clear { position: absolute; left: 40px; top: 188px; width: 280px; height: 100px; border-radius: 6px; background: linear-gradient(rgba(255,255,255,.55), rgba(220,224,228,.5)); box-shadow: inset 0 0 0 1.5px #6d7278, inset 0 1px 0 #fff, 0 3px 5px rgba(0,0,0,.25); }
    .clear::before { content: ''; position: absolute; left: 14px; right: 14px; top: 10px; height: 16px; background: #fff; box-shadow: inset 0 0 0 1px #9a9fa6; background-image: repeating-linear-gradient(90deg, #8c1d12 0 1px, transparent 1px 12px); background-size: 100% 5px; background-repeat: no-repeat; background-position: 0 100%; }
    .clear::after { content: ''; position: absolute; left: 96px; top: 46px; width: 88px; height: 34px; border-radius: 3px; background: linear-gradient(90deg, #3a2417 0 60%, #1a1c1f 60%); box-shadow: inset 0 2px 3px rgba(0,0,0,.6); }
    .wound { position: absolute; inset: 0; border-radius: 50%; background: repeating-radial-gradient(circle, #5a4034 0 1.5px, #47322a 1.5px 3px); }
    ${COG_CSS}
    .cog.big i { left: 16px; top: 3px; height: 30px; background: linear-gradient(#f1ece0 0 8px, transparent 8px 22px, #f1ece0 22px); }
    ${beds('#9aa0a6', '#d6e4c8', true)}
    .face { color: #f1f2f3; } .face svg { width: 18px; height: 18px; }
    .stub { border-radius: 3px; background: linear-gradient(#3a3d41, #1a1c1f); box-shadow: 0 0 0 1px #000, 0 2px 2px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.25); }
    .stub.tiny svg { width: 15px; height: 15px; }
    ${STATES}
    .pressed .stub { transform: translateY(1px); box-shadow: 0 0 0 1px #000, inset 0 2px 4px rgba(0,0,0,.7); }
    .active .stub { color: #ffb0a8; box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.25), inset 0 -3px 0 #e2392b; }
  `,
  art: `<div class="cone" style="left:22px"></div><div class="cone" style="right:22px"></div><div class="lcd"></div><div class="strip"></div><div class="clear"></div>${radarLow.art}`,
  buttons: radarLow.buttons,
  components: [
    { type: 'time', source: 'position', x: 134, y: 28, width: 92, height: 34, fontSize: 24, align: 'center', color: '#151a12' },
    { type: 'spectrum', x: 140, y: 66, width: 80, height: 26, color: '#414b3a' },
    { type: 'time', source: 'duration', x: 134, y: 96, width: 92, height: 14, fontSize: 10, align: 'center', color: '#414b3a' },
    { type: 'text', source: 'track.title', x: 32, y: 134, width: 296, height: 20, fontSize: 14, color: '#151a12' },
    { type: 'text', source: 'track.artist', x: 32, y: 154, width: 200, height: 16, fontSize: 11, color: '#414b3a' },
    { type: 'text', source: 'player.status', x: 236, y: 154, width: 92, height: 16, fontSize: 10, align: 'right', color: '#8c1d12' },
    ...radarLow.components,
  ],
  packs: [
    { name: 'tape-left', x: 64, y: 216, width: 70, height: 70, from: 70, to: 40, html: '<div class="wound"></div>' },
    { name: 'tape-right', x: 226, y: 216, width: 70, height: 70, from: 40, to: 70, html: '<div class="wound"></div>' },
  ],
  spinners: [bigHub('hub-left', 81, 233), bigHub('hub-right', 243, 233)],
});

// ---- "Needle": black leather, one wide white meter whose needle shows the position

const needleLow = lower({ width: 380, y: 178, look: 'lug', playLook: 'lug lime', toggleLook: 'cornerk', big: 76, mid: 54, toggle: [48, 40], list: 150, seek: false });
const needleSkin = skin('needle', 'Needle', 'Black leather and one wide white meter: its needle shows where the track is, and pulling it seeks.', ['meter', 'leather', 'dark', 'needle', 'lime', 'skeuomorphic'], {
  theme: theme({ background: '#1d1e20', surface: '#0c0c0d', surfaceRaised: '#33353a', foreground: '#f4f4f1', muted: '#b4b5b1', accent: '#cfe84a', accentContrast: '#1a1f00', border: '#000000', ok: '#9fd96a', danger: '#ff9d94', focus: '#7fc4ff' }, '"Menlo", "Consolas", "Courier New", monospace', 2),
  width: 380,
  height: needleLow.height,
  resize: needleLow.resize,
  css: `
    body { background: radial-gradient(circle, rgba(255,255,255,.045) .7px, transparent 1px) 0 0 / 4px 4px, radial-gradient(circle, rgba(0,0,0,.45) .7px, transparent 1px) 2px 2px / 4px 4px, linear-gradient(#2a2b2e, #17181a); }
    .frame { position: absolute; left: 20px; top: 16px; width: 340px; height: 152px; border-radius: 6px; background: #0c0c0d; box-shadow: inset 0 0 0 1px #3a3c40, 0 0 0 1px #000, 0 1px 0 1px rgba(255,255,255,.1); }
    .dialw { position: absolute; left: 10px; top: 30px; width: 320px; height: 96px; background: linear-gradient(#ffffff, #ecebe4); box-shadow: inset 0 2px 5px rgba(0,0,0,.35); overflow: hidden; }
    .dialw::before { content: ''; position: absolute; inset: 0; background: repeating-conic-gradient(from -40.3deg at 50% 118%, #17181a 0 .6deg, transparent .6deg 5deg);
      -webkit-mask-image: radial-gradient(circle at 50% 118%, transparent 0 86px, #000 86px 96px, transparent 96px); }
    .dialw::after { content: ''; position: absolute; inset: 0; background: conic-gradient(from 14deg at 50% 118%, #d2372b 0 26deg, transparent 26deg);
      -webkit-mask-image: radial-gradient(circle at 50% 118%, transparent 0 78px, #000 78px 83px, transparent 83px); }
    .humph { position: absolute; left: 132px; top: 98px; width: 56px; height: 56px; border-radius: 50%; background: #17181a; }
    .vu { position: absolute; left: 14px; top: 8px; font: 700 13px "Helvetica Neue", Arial, sans-serif; color: #17181a; }
    .pointer { position: absolute; left: 3px; top: 0; width: 2px; height: 100%; background: #17181a; border-radius: 1px; }
    ${beds('#0c0c0d', '#0c0c0d', false)}
    .face { color: #f4f4f1; } .face svg { width: 18px; height: 18px; }
    .lug { border-radius: 50%; background: radial-gradient(circle at 50% 22%, #6a6d72, #26282b 75%); box-shadow: 0 0 0 1px #000, 0 0 0 4px #1c1d1f, 0 0 0 5px #000, 0 4px 6px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.3); }
    .lug.lime { color: #cfe84a; background: conic-gradient(from 30deg, #e9ebed, #84888d, #dfe1e4, #7a7e83, #e9ebed, #84888d, #dfe1e4, #7a7e83, #e9ebed); }
    .lug.lime svg { width: 28px; height: 28px; color: #2a2d31; }
    .cornerk { border-radius: 6px; background: linear-gradient(#3a3c40, #1f2022); box-shadow: 0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.2); }
    ${STATES}
    .pressed .lug { box-shadow: 0 0 0 1px #000, 0 0 0 4px #1c1d1f, 0 0 0 5px #000, inset 0 3px 6px rgba(0,0,0,.6); }
    .active .lug.lime { box-shadow: 0 0 0 1px #000, 0 0 0 4px #1c1d1f, 0 0 0 6px #cfe84a, 0 0 14px 3px rgba(207,232,74,.45), inset 0 1px 0 rgba(255,255,255,.3); }
    .active .lug.lime svg { color: #4a5a00; }
    .active .cornerk { color: #cfe84a; box-shadow: 0 0 0 1px #000, inset 0 0 0 1.5px #cfe84a; }
  `,
  art: `<div class="frame"><div class="dialw"><div class="vu">VU</div><div class="humph"></div></div></div>${needleLow.art}`,
  buttons: needleLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 32, y: 22, width: 220, height: 20, fontSize: 13, color: '#f4f4f1' },
    { type: 'text', source: 'player.status', x: 256, y: 22, width: 92, height: 20, fontSize: 10, align: 'right', color: '#cfe84a' },
    { type: 'time', source: 'position', x: 32, y: 146, width: 80, height: 18, fontSize: 12, color: '#f4f4f1' },
    { type: 'text', source: 'track.artist', x: 112, y: 146, width: 156, height: 18, fontSize: 11, align: 'center', color: '#b4b5b1' },
    { type: 'time', source: 'duration', x: 268, y: 146, width: 80, height: 18, fontSize: 12, align: 'right', color: '#f4f4f1' },
    ...needleLow.components,
  ],
  needles: [{ name: 'pointer', x: 186, y: 54, width: 8, height: 106, pivotX: 4, pivotY: 106, from: -38, to: 38, rest: -38, html: '<div class="pointer"></div>' }],
});

// ---- "Dub": two white meters in black leather, a turned steel knob in a lime arc
//
// Both needles and the knob show where the track is; pulling a needle or turning the knob seeks.

const dubLow = lower({ width: 380, y: 352, look: 'lug', playLook: 'lug steel', toggleLook: 'lug small', big: 72, mid: 56, toggle: [46, 46], list: 150, seek: false });
const dubMeter = (x, side) => `<div class="frame" style="left:${x}px"><div class="dialw"><div class="vu">VU</div><div class="side">${side}</div><div class="humph"></div></div></div>`;
const dubNeedle = (name, x) => ({ name, x: x + 79, y: 44, width: 6, height: 92, pivotX: 3, pivotY: 92, from: -40, to: 40, rest: -40, html: '<div class="pointer"></div>' });
const dub = skin('dub', 'Dub', 'Two white meters side by side in black leather, a large turned steel knob in a lime arc and round keys below.', ['meter', 'leather', 'dark', 'knob', 'lime', 'steel', 'skeuomorphic'], {
  theme: theme({ background: '#1d1e20', surface: '#0c0c0d', surfaceRaised: '#33353a', foreground: '#f4f4f1', muted: '#b4b5b1', accent: '#cfe84a', accentContrast: '#1a1f00', border: '#000000', ok: '#9fd96a', danger: '#ff9d94', focus: '#7fc4ff' }, HELVETICA, 2, '"Menlo", "Consolas", "Courier New", monospace'),
  width: 380,
  height: dubLow.height,
  resize: dubLow.resize,
  pad: 5,
  css: `
    body { background: radial-gradient(circle, rgba(255,255,255,.05) .7px, transparent 1px) 0 0 / 4px 4px, radial-gradient(circle, rgba(0,0,0,.5) .7px, transparent 1px) 2px 2px / 4px 4px, linear-gradient(#2a2b2e, #17181a); font-family: ${HELVETICA}; }
    .stitch { position: absolute; left: 8px; top: 8px; right: 8px; height: 330px; border-radius: 10px; border: 1px dashed rgba(255,255,255,.16); }
    .frame { position: absolute; top: 18px; width: 164px; height: 110px; border-radius: 7px; background: linear-gradient(#e9eaeb, #8d9094 45%, #c9cbcd); box-shadow: 0 0 0 1px #000, 0 3px 6px rgba(0,0,0,.6); }
    .dialw { position: absolute; left: 5px; top: 5px; width: 154px; height: 100px; border-radius: 3px; background: linear-gradient(#ffffff, #eceae0); box-shadow: inset 0 2px 6px rgba(0,0,0,.4), 0 0 0 1px #3a3c40; overflow: hidden; }
    .dialw::before { content: ''; position: absolute; inset: 0; background: repeating-conic-gradient(from -42.4deg at 50% 121%, #17181a 0 .8deg, transparent .8deg 7deg);
      -webkit-mask-image: radial-gradient(circle at 50% 121%, transparent 0 82px, #000 82px 92px, transparent 92px), conic-gradient(from -44deg at 50% 121%, #000 0 88deg, transparent 88deg); -webkit-mask-composite: source-in; }
    .dialw::after { content: ''; position: absolute; inset: 0; background: conic-gradient(from 16deg at 50% 121%, #d2372b 0 26deg, transparent 26deg);
      -webkit-mask-image: radial-gradient(circle at 50% 121%, transparent 0 74px, #000 74px 79px, transparent 79px); }
    .humph { position: absolute; left: 55px; top: 80px; width: 44px; height: 44px; border-radius: 50%; background: #17181a; }
    .vu { position: absolute; left: 0; right: 0; top: 50px; text-align: center; font: 700 12px ${HELVETICA}; color: #17181a; }
    .side { position: absolute; left: 9px; top: 7px; font: 700 8px ${HELVETICA}; letter-spacing: .1em; color: #55585c; }
    .pointer { position: absolute; left: 2px; top: 0; width: 1.6px; height: calc(100% - 14px); background: #17181a; border-radius: 1px; }
    .arc { position: absolute; left: 108px; top: 188px; width: 164px; height: 164px; border-radius: 50%; background: conic-gradient(from 220deg, #cfe84a 0 280deg, transparent 280deg);
      -webkit-mask-image: radial-gradient(circle, transparent 0 76px, #000 76.5px 80px, transparent 80.5px); filter: drop-shadow(0 0 4px rgba(207,232,74,.55)); }
    .seat { position: absolute; left: 122px; top: 202px; width: 136px; height: 136px; border-radius: 50%; background: #0c0c0d; box-shadow: 0 0 0 1px #000, 0 1px 0 1px rgba(255,255,255,.12), 0 10px 14px rgba(0,0,0,.6); }
    .mini { position: absolute; top: 322px; font: 700 8px ${HELVETICA}; letter-spacing: .12em; color: #b4b5b1; }
    .turn { position: absolute; inset: 0; border-radius: 50%;
      background: repeating-conic-gradient(from 0deg, rgba(0,0,0,.28) 0 2deg, rgba(255,255,255,.2) 2deg 4deg), linear-gradient(#d9dbdd, #7d8185);
      box-shadow: inset 0 0 0 1px #2a2b2e; }
    .turn::before { content: ''; position: absolute; inset: 9px; border-radius: 50%;
      background: conic-gradient(from 0deg, #fdfdfd, #9da0a4 12%, #f1f2f3 25%, #8f9296 37%, #fdfdfd 50%, #9da0a4 62%, #f1f2f3 75%, #8f9296 87%, #fdfdfd);
      box-shadow: 0 0 0 1px #55585c, inset 0 0 0 1px rgba(255,255,255,.7), inset 0 0 0 16px rgba(255,255,255,.1), inset 0 0 0 17px rgba(0,0,0,.14); }
    .turn::after { content: ''; position: absolute; left: 50%; top: 14px; width: 5px; height: 26px; margin-left: -2.5px; border-radius: 3px; background: #b6d42a; box-shadow: inset 0 0 0 1px rgba(0,0,0,.35); }
    ${beds('#0c0c0d', '#0c0c0d', false)}
    .face { color: #f4f4f1; } .face svg { width: 18px; height: 18px; }
    .lug { border-radius: 50%; background: radial-gradient(circle at 50% 22%, #6a6d72, #26282b 75%); box-shadow: 0 0 0 1px #000, 0 0 0 3px #1c1d1f, 0 0 0 4px #000, 0 4px 6px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.3); }
    .lug.steel { background: conic-gradient(from 30deg, #e9ebed, #84888d, #dfe1e4, #7a7e83, #e9ebed, #84888d, #dfe1e4, #7a7e83, #e9ebed); }
    .lug.steel svg { width: 28px; height: 28px; color: #2a2d31; }
    .lug.small svg { width: 15px; height: 15px; }
    ${STATES}
    .pressed .lug { box-shadow: 0 0 0 1px #000, 0 0 0 3px #1c1d1f, 0 0 0 4px #000, inset 0 3px 6px rgba(0,0,0,.6); }
    .active .lug.steel { box-shadow: 0 0 0 1px #000, 0 0 0 3px #1c1d1f, 0 0 0 4.5px #cfe84a, 0 0 12px 2px rgba(207,232,74,.45), inset 0 1px 0 rgba(255,255,255,.3); }
    .active .lug.steel svg { color: #4a5a00; }
    .active .lug.small { color: #cfe84a; box-shadow: 0 0 0 1px #000, 0 0 0 3px #1c1d1f, 0 0 0 4.5px #cfe84a, inset 0 1px 0 rgba(255,255,255,.3); }
  `,
  art: `<div class="stitch"></div>${dubMeter(20, 'L')}${dubMeter(196, 'R')}<div class="arc"></div><div class="seat"></div>
    <div class="mini" style="left:100px">0</div><div class="mini" style="left:268px">END</div>${dubLow.art}`,
  buttons: dubLow.buttons,
  components: [
    { type: 'text', source: 'track.title', x: 24, y: 138, width: 332, height: 22, fontSize: 15, align: 'center', color: '#f4f4f1' },
    { type: 'text', source: 'track.artist', x: 24, y: 160, width: 332, height: 16, fontSize: 11, align: 'center', color: '#b4b5b1' },
    { type: 'time', source: 'position', x: 20, y: 252, width: 84, height: 30, fontSize: 22, align: 'center', color: '#f4f4f1' },
    { type: 'text', source: 'player.status', x: 20, y: 284, width: 84, height: 14, fontSize: 10, align: 'center', color: '#cfe84a' },
    { type: 'time', source: 'duration', x: 276, y: 252, width: 84, height: 30, fontSize: 22, align: 'center', color: '#b4b5b1' },
    { type: 'spectrum', x: 286, y: 284, width: 64, height: 14, color: '#cfe84a' },
    ...dubLow.components,
  ],
  needles: [dubNeedle('pointer-left', 20), dubNeedle('pointer-right', 196), { name: 'knob', x: 126, y: 206, width: 128, height: 128, pivotX: 64, pivotY: 64, from: -140, to: 140, rest: -140, html: '<div class="turn"></div>' }],
});

// What every skin says about itself beyond its looks: words to find it by, and the row of
// its background that is drawn out when the window is made taller (it runs through the playlist).
const MORE = {
  hifi: { keywords: ['hi-fi', 'receiver', 'aluminium', 'amber', 'dark', 'skeuomorphic'], resize: { stretchY: 400 } },
  neon: { keywords: ['neon', 'synthwave', 'retro', 'dark', 'glow', 'eighties'], resize: { stretchY: 410 } },
  tape: { keywords: ['cassette', 'tape', 'light', 'seventies', 'orange', 'skeuomorphic'], resize: { stretchY: 440 } },
  vinyl: { keywords: ['turntable', 'record', 'vinyl', 'dark', 'soft', 'neumorphic', 'landscape'], resize: { stretchY: 475 } },
  panel: { keywords: ['minimal', 'light', 'functional', 'sixties', 'red'], resize: { stretchY: 440 } },
  reel: { keywords: ['reel', 'tape machine', 'light', 'minimal', 'landscape', 'sixties'], resize: { stretchY: 448 } },
  recorder: { keywords: ['recorder', 'pocket', 'dark', 'display', 'red'], resize: { stretchY: 500 } },
  deck: { keywords: ['cassette', 'deck', 'metal', 'dark', 'orange', 'skeuomorphic'], resize: { stretchY: 490 } },
  walk: { keywords: ['cassette', 'portable', 'orange', 'eighties', 'dark'], resize: { stretchY: 480 } },
  meter: { keywords: ['cassette', 'meter', 'steel', 'dark', 'red', 'skeuomorphic'], resize: { stretchY: 550 } },
  ferro: { keywords: ['cassette', 'black', 'dark', 'blue', 'skeuomorphic'], resize: { stretchY: 480 } },
  mixtape: { keywords: ['cassette', 'mixtape', 'light', 'blue', 'handwritten', 'pop'], resize: { stretchY: 490 } },
  system: { keywords: ['minimal', 'black', 'white', 'dots', 'reel', 'graphic'], resize: { stretchY: 500 } },
  console: { keywords: ['console', 'grey', 'light', 'soft', 'neumorphic', 'keys'], resize: { stretchY: 470 } },
  dial: { keywords: ['dial', 'knob', 'aluminium', 'light', 'minimal', 'green'], resize: { stretchY: 590 } },
};

// ---- "Crystal": transparent acrylic and silver cassette player with a petrol-teal Hi-Res cassette

const CRYSTAL_SOURCE = join(ROOT, 'prompts', 'a_highly_detailed_photorealistic_close_up_ui_skin.png');

/**
 * Prepares the processed artwork pieces of "Crystal" from the source PNG into `work`:
 *   - `chassis.png`: exterior white background and bottom shadow removed cleanly; top push buttons
 *     and right knurled wheel lifted out so they depress into the body; placeholder label text
 *     erased along the diagonal glass reflection; tape window cleared to brushed silver; dark
 *     hub cavities opened behind the spinning 6-tooth cogs while keeping the fixed chrome pins.
 *   - `top-btn-0..3.png`, `side-knob.png`: the lifted metallic hardware controls.
 *   - `hub-left.png`, `hub-right.png`: annular 6-tooth cassette hub cogs.
 */
function prepareCrystalAssets(work) {
  const orig = decodePng(readFileSync(CRYSTAL_SOURCE));
  const W = orig.width;
  const H = orig.height;
  const chassis = { width: W, height: H, pixels: Buffer.from(orig.pixels) };
  const get = (img, x, y) => {
    const cx = Math.max(0, Math.min(W - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(H - 1, Math.round(y)));
    const i = (cy * W + cx) * 4;
    return [img.pixels[i], img.pixels[i + 1], img.pixels[i + 2], img.pixels[i + 3]];
  };
  const set = (img, x, y, r, g, b, a = 255) => {
    const i = (y * W + x) * 4;
    img.pixels[i] = r;
    img.pixels[i + 1] = g;
    img.pixels[i + 2] = b;
    img.pixels[i + 3] = a;
  };

  // 1. Exterior white background + bottom drop-shadow-on-white alpha mask (flood-fill from borders)
  const bg = new Uint8Array(W * H);
  const q = [];
  const isBg = (x, y) => {
    if (y >= 988) return true;
    if (y > 963) {
      if (x < 46 && Math.hypot(x - 46, y - 963) > 24.5) return true;
      if (x > 1459 && Math.hypot(x - 1459, y - 963) > 24.5) return true;
    }
    const i = (y * W + x) * 4;
    return orig.pixels[i] >= 242 && orig.pixels[i + 1] >= 242 && orig.pixels[i + 2] >= 242;
  };
  const push = (x, y) => {
    const idx = y * W + x;
    if (!bg[idx] && isBg(x, y)) {
      bg[idx] = 1;
      q.push(idx);
    }
  };
  for (let x = 0; x < W; x++) {
    push(x, 0);
    push(x, H - 1);
  }
  for (let y = 0; y < H; y++) {
    push(0, y);
    push(W - 1, y);
  }
  for (let head = 0; head < q.length; head++) {
    const idx = q[head];
    const x = idx % W;
    const y = (idx - x) / W;
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }
  const distToBg = new Uint8Array(W * H).fill(255);
  for (let i = 0; i < W * H; i++) if (bg[i]) distToBg[i] = 0;
  for (let pass = 1; pass <= 2; pass++) {
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = y * W + x;
        if (distToBg[idx] === 255 && (distToBg[idx - 1] === pass - 1 || distToBg[idx + 1] === pass - 1 || distToBg[idx - W] === pass - 1 || distToBg[idx + W] === pass - 1)) {
          distToBg[idx] = pass;
        }
      }
    }
  }
  // Apply smooth defringed alpha to a copy that still holds the top buttons & right knob
  for (let i = 0; i < W * H; i++) {
    const d = distToBg[i];
    if (d === 0) {
      chassis.pixels[i * 4 + 3] = 0;
    } else if (d === 1) {
      const p = i * 4;
      const lum = (chassis.pixels[p] + chassis.pixels[p + 1] + chassis.pixels[p + 2]) / 3;
      const cov = Math.max(0.15, Math.min(1, (255 - lum) / 70));
      chassis.pixels[p + 3] = Math.round(cov * 215);
      chassis.pixels[p] = Math.round(chassis.pixels[p] * 0.85);
      chassis.pixels[p + 1] = Math.round(chassis.pixels[p + 1] * 0.85);
      chassis.pixels[p + 2] = Math.round(chassis.pixels[p + 2] * 0.85);
    }
  }

  // 2. Lift the 4 machined aluminum top push buttons & the right knurled wheel before removing them from chassis
  const topBoxes = [
    [367, 10, 170, 49],
    [556, 10, 184, 49],
    [762, 10, 180, 49],
    [963, 10, 171, 49],
  ];
  topBoxes.forEach(([x, y, w, h], i) => {
    writeFileSync(join(work, `top-btn-${i}.png`), cut(chassis, x, y, w, h, true));
  });
  const knobBox = [1483, 233, 44, 151];
  writeFileSync(join(work, 'side-knob.png'), cut(chassis, knobBox[0], knobBox[1], knobBox[2], knobBox[3], true));

  // Clear lifted hardware controls from chassis (above top rim y=57, and right of chassis wall x=1483)
  for (let y = 0; y < 57; y++) {
    for (let x = 0; x < W; x++) chassis.pixels[(y * W + x) * 4 + 3] = 0;
  }
  for (let y = 225; y < 392; y++) {
    for (let x = 1484; x < W; x++) chassis.pixels[(y * W + x) * 4 + 3] = 0;
  }

  // 3. Extract the two rotating annular 6-tooth hubs (r=21.5..62.5) & open clean dark cavities behind them
  const hubs = [
    { file: 'hub-left.png', cx: 500.0, cy: 605.5, angle: Math.PI / 6 },
    { file: 'hub-right.png', cx: 1000.0, cy: 605.5, angle: 0 },
  ];
  const rOuter = 62.5;
  const rInner = 21.5;
  const hubSize = 132;
  const half = hubSize / 2;
  for (const h of hubs) {
    const img = { width: hubSize, height: hubSize, pixels: Buffer.alloc(hubSize * hubSize * 4, 0) };
    // Source both cogs from the glare-free right hub so the left hub has no rotating glare streak
    const srcCx = 1000.0;
    const srcCy = 605.5;
    const cos = Math.cos(h.angle);
    const sin = Math.sin(h.angle);
    for (let y = 0; y < hubSize; y++) {
      for (let x = 0; x < hubSize; x++) {
        const dx = x + 0.5 - half;
        const dy = y + 0.5 - half;
        const r = Math.hypot(dx, dy);
        if (r > rOuter + 1.5 || r < rInner - 1.5) continue;
        const rx = dx * cos - dy * sin;
        const ry = dx * sin + dy * cos;
        const [cr, cg, cb] = get(orig, srcCx + rx, srcCy + ry);
        let a = 1;
        if (r > rOuter - 1.5) a = Math.min(a, Math.max(0, (rOuter + 0.5 - r) / 2));
        if (r < rInner + 1.5) a = Math.min(a, Math.max(0, (r - (rInner - 0.5)) / 2));
        const idx = (y * hubSize + x) * 4;
        img.pixels[idx] = cr;
        img.pixels[idx + 1] = cg;
        img.pixels[idx + 2] = cb;
        img.pixels[idx + 3] = Math.round(a * 255);
      }
    }
    writeFileSync(join(work, h.file), cut(img, 0, 0, hubSize, hubSize, true));

    // Paint clean dark recessed hub cavity behind the rotating teeth (r=22.5..61.5) so stationary teeth never ghost
    for (let y = Math.floor(h.cy - 64); y <= Math.ceil(h.cy + 64); y++) {
      for (let x = Math.floor(h.cx - 64); x <= Math.ceil(h.cx + 64); x++) {
        const r = Math.hypot(x - h.cx, y - h.cy);
        if (r > 22.5 && r < 61.5) {
          const edge = Math.min(r - 22.5, 61.5 - r);
          const f = Math.min(1, edge / 2.5);
          const o = get(chassis, x, y);
          set(chassis, x, y, Math.round(o[0] * (1 - f) + 20 * f), Math.round(o[1] * (1 - f) + 24 * f), Math.round(o[2] * (1 - f) + 28 * f), 255);
        }
      }
    }
  }

  // 4. Erase baked-in placeholder cassette label text smoothly along the diagonal glass glare slope (-0.5556)
  const SLOPE = -0.5556;
  const eraseTeal = (x1, x2, y1, y2) => {
    const cleanTop = 710;
    const cleanBot = 824;
    for (let y = y1; y <= y2; y++) {
      const t = Math.max(0, Math.min(1, (y - cleanTop) / (cleanBot - cleanTop)));
      const rowOff = (y - y1) % 12;
      for (let x = x1; x <= x2; x++) {
        const sy1 = cleanTop + rowOff;
        const sx1 = x + (sy1 - y) * SLOPE;
        const sy2 = cleanBot + rowOff;
        const sx2 = x + (sy2 - y) * SLOPE;
        const c1 = get(orig, sx1, sy1);
        const c2 = get(orig, sx2, sy2);
        let r = Math.round(c1[0] * (1 - t) + c2[0] * t);
        let g = Math.round(c1[1] * (1 - t) + c2[1] * t);
        let b = Math.round(c1[2] * (1 - t) + c2[2] * t);
        const edge = Math.min(x - x1, x2 - x, y - y1, y2 - y);
        if (edge < 3) {
          const f = (edge + 1) / 4;
          const o = get(orig, x, y);
          r = Math.round(o[0] * (1 - f) + r * f);
          g = Math.round(o[1] * (1 - f) + g * f);
          b = Math.round(o[2] * (1 - f) + b * f);
        }
        set(chassis, x, y, r, g, b, 255);
      }
    }
  };
  eraseTeal(290, 1095, 725, 767); // "French Music | France Travel Video | Uplifting Instrumental"
  eraseTeal(290, 520, 781, 820);  // "Visual Melodies"
  eraseTeal(1112, 1245, 781, 820); // "PCAS-3447"

  // 5. Clear inner cassette tape window to smooth brushed metallic silver interior (keeping curved white flanges)
  for (let y = 544; y <= 680; y++) {
    // subtle deterministic horizontal brushed grain (zero Moire!)
    const hGrain = (((y * 2654435761) >>> 24) % 7) - 3;
    for (let x = 626; x <= 869; x++) {
      const dL = Math.hypot(x - 500.5, y - 603.2);
      const dR = Math.hypot(x - 999.0, y - 602.2);
      if (dL < 126 || dR < 126) continue;
      const nx = (x - 748) / 120;
      const ny = (y - 612) / 68;
      const glow = Math.exp(-(nx * nx * 2.1 + (ny + 0.08) * (ny + 0.08) * 1.6));
      const vShade = 1 - 0.34 * ny * ny - (ny < -0.68 ? (-ny - 0.68) * 0.95 : 0) - (ny > 0.72 ? (ny - 0.72) * 0.85 : 0);
      const base = Math.round(Math.max(52, Math.min(234, (132 + 86 * glow) * vShade)));
      const r = Math.max(0, Math.min(255, base - 2 + hGrain));
      const g = Math.max(0, Math.min(255, base + hGrain));
      const b = Math.max(0, Math.min(255, base + 5 + hGrain));
      const f = Math.min(1, Math.min(y - 544, 680 - y) / 4, Math.min(x - 626, 869 - x) / 4, Math.min(dL - 126, dR - 126) / 3);
      const o = get(orig, x, y);
      set(chassis, x, y, Math.round(o[0] * (1 - f) + r * f), Math.round(o[1] * (1 - f) + g * f), Math.round(o[2] * (1 - f) + b * f), 255);
    }
  }

  writeFileSync(join(work, 'chassis.png'), cut(chassis, 0, 0, W, H, true));
  return { topBoxes, knobBox };
}

function crystalSkin() {
  const k = 0.41;
  const ox = 11;
  const oy = 4.74;
  const faceW = 1536 * k;
  const faceH = 1024 * k;
  const sx = (x) => ox + x * k;
  const sy = (y) => oy + y * k;

  return {
    folder: 'crystal',
    losslessWebpBackground: true,
    prepare(work) {
      const { topBoxes, knobBox } = prepareCrystalAssets(work);
      const url = (name) => `url('${pathToFileURL(join(work, name)).href}')`;
      const topBtnRule = (i, [bx, by, bw, bh], btnX, btnY) => {
        const dx = (sx(bx) - btnX).toFixed(2);
        const dy = (sy(by) - btnY).toFixed(2);
        const w = (bw * k).toFixed(2);
        const h = (bh * k).toFixed(2);
        return `.topcap.b${i}::before { left:${dx}px; top:${dy}px; width:${w}px; height:${h}px; background-image:${url(`top-btn-${i}.png`)}; }`;
      };
      const topButtons = [
        { action: 'player.previous', icon: 'previous', x: 159, y: 6, width: 73, height: 22, look: 'topcap b0' },
        { action: 'player.togglePlay', icon: 'play', x: 237, y: 6, width: 79, height: 22, look: 'topcap b1', more: PLAY },
        { action: 'player.stop', icon: 'stop', x: 322, y: 6, width: 77, height: 22, look: 'topcap b2' },
        { action: 'player.next', icon: 'next', x: 404, y: 6, width: 74, height: 22, look: 'topcap b3' },
      ];
      const knobBtn = { action: 'window.library', icon: 'none', x: 619, y: 98, width: 20, height: 65, look: 'sideknob', more: TOGGLE };
      const knobDx = (sx(knobBox[0]) - knobBtn.x).toFixed(2);
      const knobDy = (sy(knobBox[1]) - knobBtn.y).toFixed(2);
      const knobW = (knobBox[2] * k).toFixed(2);
      const knobH = (knobBox[3] * k).toFixed(2);

      // Hub spinners centered at exact (216, 253) and (421, 253), matching sx(500), sx(1000), sy(605.5)
      const hubBox = Math.round(132 * k); // 54 px
      const hubHalf = hubBox / 2;
      const packs = cassettePacks({ x: 268, y: 228, width: 99, height: 55, radius: 4 }, [[216, 253], [421, 253]], 226, 124).map((p) => ({
        ...p,
        html: '<div class="crystal-wound"></div>',
      }));

      return {
        ...this,
        css: `
          body {
            background:
              radial-gradient(120% 55% at 50% 0%, #20343e 0%, #16242c 62%, #111c22 100%);
            font-family: ${HELVETICA};
          }
          .chassis {
            position: absolute;
            left: ${ox}px;
            top: ${oy}px;
            width: ${faceW.toFixed(2)}px;
            height: ${faceH.toFixed(2)}px;
            background: ${url('chassis.png')} 0 0 / 100% 100% no-repeat;
            filter: drop-shadow(0 6px 14px rgba(0,0,0,.62)) drop-shadow(0 2px 3px rgba(0,0,0,.45));
          }
          .crystal-wound {
            position: absolute;
            inset: 0;
            border-radius: 50%;
            background:
              radial-gradient(circle, transparent 0 51px, rgba(0,0,0,.55) 51px 53px, transparent 53px),
              repeating-radial-gradient(circle, #1e2022 0 1.2px, #2b2e31 1.2px 2.4px, #191b1d 2.4px 3.4px);
            -webkit-mask: radial-gradient(circle, transparent 0 51px, #000 51.5px);
            mask: radial-gradient(circle, transparent 0 51px, #000 51.5px);
          }
          .glass-pane {
            position: absolute;
            inset: 0;
            border-radius: 4px;
            background:
              linear-gradient(180deg, rgba(0,0,0,.44) 0%, transparent 18%, transparent 82%, rgba(0,0,0,.36) 100%),
              linear-gradient(90deg, rgba(0,0,0,.22) 0%, transparent 7%, transparent 93%, rgba(0,0,0,.22) 100%);
            box-shadow: inset 0 1px 0 rgba(255,255,255,.16), inset 0 0 0 1px rgba(0,0,0,.22);
          }
          /* Top machined aluminum push buttons */
          .btn { overflow: hidden; }
          .topcap {
            inset: 0 !important;
            overflow: hidden;
            transition: none;
          }
          .topcap::before {
            content: '';
            position: absolute;
            background-size: 100% 100%;
            background-repeat: no-repeat;
          }
          ${topButtons.map((b, i) => topBtnRule(i, topBoxes[i], b.x, b.y)).join('\n')}
          .topcap svg {
            position: relative;
            z-index: 2;
            width: 12px;
            height: 12px;
            margin-top: 3px;
            color: rgba(20, 34, 42, .82);
            filter: drop-shadow(0 .6px 0 rgba(255,255,255,.65));
          }
          .hover .topcap::before {
            filter: brightness(1.13) contrast(1.04) drop-shadow(0 0 3px rgba(116,212,235,.55));
          }
          .hover .topcap svg { color: #0c2c38; }
          .pressed .topcap::before {
            transform: translateY(3.5px);
            filter: brightness(.88) contrast(1.06);
          }
          .pressed .topcap svg { transform: translateY(3.5px); color: #0b222c; }
          .active .topcap::before {
            transform: translateY(1.5px);
            filter: brightness(1.04);
          }
          .active .topcap svg { transform: translateY(1.5px); color: #0b3947; }
          .active .topcap::after {
            content: '';
            position: absolute;
            left: 10px;
            right: 10px;
            bottom: 0.5px;
            height: 2.5px;
            border-radius: 2px;
            z-index: 3;
            background: #74d4eb;
            box-shadow: 0 0 7px 1.5px rgba(116,212,235,.95);
          }
          /* Right diamond-knurled library wheel */
          .sideknob { inset: 0 !important; overflow: hidden; }
          .sideknob::before {
            content: '';
            position: absolute;
            left: ${knobDx}px;
            top: ${knobDy}px;
            width: ${knobW}px;
            height: ${knobH}px;
            background: ${url('side-knob.png')} 0 0 / 100% 100% no-repeat;
          }
          .hover .sideknob::before {
            filter: brightness(1.14) drop-shadow(0 0 4px rgba(116,212,235,.6));
          }
          .pressed .sideknob::before {
            transform: translateX(-2.5px);
            filter: brightness(.86);
          }
          .active .sideknob::before {
            filter: brightness(1.08) drop-shadow(0 0 4px rgba(116,212,235,.75));
          }
          .active .sideknob::after {
            content: '';
            position: absolute;
            left: 0;
            top: 8px;
            bottom: 8px;
            width: 2.5px;
            border-radius: 2px;
            background: #74d4eb;
            box-shadow: 0 0 7px 1.5px rgba(116,212,235,.95);
          }
          /* Integrated desktop cradle dock (dead-center 20..620, flush with silver chassis walls) */
          .dock {
            position: absolute;
            left: 20px;
            top: 418px;
            width: 600px;
            height: 70px;
            border-radius: 7px;
            background:
              linear-gradient(180deg, rgba(255,255,255,.06) 0%, transparent 40%),
              linear-gradient(180deg, #22353f 0%, #182830 100%);
            box-shadow:
              inset 0 1px 0 rgba(255,255,255,.16),
              inset 0 -1px 0 rgba(0,0,0,.55),
              0 0 0 1px #0d181e,
              0 3px 8px rgba(0,0,0,.45);
          }
          .spec-win {
            position: absolute;
            left: 368px;
            top: 424px;
            width: 130px;
            height: 24px;
            border-radius: 4px;
            background:
              linear-gradient(118deg, rgba(255,255,255,.08) 0 36%, transparent 36.4%),
              linear-gradient(180deg, #0b161b, #112128);
            box-shadow: inset 0 1px 4px rgba(0,0,0,.85), inset 0 0 0 1px #070e12, 0 1px 0 rgba(255,255,255,.12);
          }
          .readout-win {
            position: absolute;
            left: 220px;
            top: 455px;
            width: 292px;
            height: 24px;
            border-radius: 4px;
            background:
              linear-gradient(118deg, rgba(255,255,255,.05) 0 28%, transparent 28.4%),
              #0e1b21;
            box-shadow: inset 0 1px 3px rgba(0,0,0,.8), inset 0 0 0 1px #070e12, 0 1px 0 rgba(255,255,255,.1);
          }
          .micro {
            position: absolute;
            font-size: 7.5px;
            font-weight: 600;
            letter-spacing: .14em;
            color: #7ea3b0;
            white-space: nowrap;
          }
          ${beds('#0b161b', '#0f1c22', false)}
          .well {
            border-radius: 7px;
            box-shadow: inset 0 2px 6px rgba(0,0,0,.78), 0 0 0 1px #0b151a, 0 1px 0 rgba(255,255,255,.09);
          }
          /* Precision machined dock utility keys */
          .dkey {
            inset: 2px !important;
            border-radius: 4px;
            color: #c8dde5;
            background: linear-gradient(180deg, #324a56 0%, #22353f 52%, #1b2b33 100%);
            box-shadow:
              0 1px 2px rgba(0,0,0,.65),
              0 0 0 1px #0d181e,
              inset 0 1px 0 rgba(255,255,255,.22);
          }
          .dkey svg { width: 14px; height: 14px; }
          .dkey.led svg { margin-top: 4px; }
          .dkey.led::before {
            content: '';
            position: absolute;
            top: 3.5px;
            left: 50%;
            width: 12px;
            height: 2.5px;
            margin-left: -6px;
            border-radius: 2px;
            background: #101f26;
            box-shadow: inset 0 1px 1px rgba(0,0,0,.8);
          }
          .hover .dkey {
            color: #ffffff;
            background: linear-gradient(180deg, #3c5866 0%, #2a404c 52%, #21343d 100%);
            box-shadow: 0 1px 3px rgba(0,0,0,.7), 0 0 0 1px #0d181e, inset 0 1px 0 rgba(255,255,255,.32);
          }
          .pressed .dkey {
            color: #9ec0cc;
            background: linear-gradient(180deg, #1a2a32 0%, #22353f 100%);
            box-shadow: 0 0 0 1px #0a1419, inset 0 2px 4px rgba(0,0,0,.75);
          }
          .pressed .dkey svg { transform: translateY(1px); }
          .active .dkey {
            color: #74d4eb;
            box-shadow: 0 1px 2px rgba(0,0,0,.65), 0 0 0 1px #0d181e, inset 0 1px 0 rgba(116,212,235,.32);
          }
          .active .dkey.led::before {
            background: #74d4eb;
            box-shadow: 0 0 6px 1px rgba(116,212,235,.95);
          }
        `,
        art: `
          <div class="chassis"></div>
          <div class="dock"></div>
          <div class="slot" style="left:30px;top:430px;width:328px;height:14px"></div>
          <div class="spec-win"></div>
          <div class="micro" style="left:505px;top:433px">VOL</div>
          <div class="slot" style="left:528px;top:430px;width:82px;height:14px"></div>
          <div class="readout-win"></div>
          <div class="well" style="left:20px;top:496px;width:600px;height:140px"></div>
        `,
        buttons: [
          ...topButtons.map((b) => button(b.action, b.icon, b.x, b.y, b.width, b.height, b.look, b.more)),
          button(knobBtn.action, knobBtn.icon, knobBtn.x, knobBtn.y, knobBtn.width, knobBtn.height, knobBtn.look, knobBtn.more),
          button('player.open', 'open', 30, 453, 42, 28, 'dkey'),
          button('player.repeat', 'repeat', 76, 453, 42, 28, 'dkey led', TOGGLE),
          button('player.shuffle', 'shuffle', 122, 453, 42, 28, 'dkey led', TOGGLE),
          button('window.equalizer', 'equalizer', 168, 453, 42, 28, 'dkey led', TOGGLE),
          button('app.playlist', 'list', 522, 453, 42, 28, 'dkey led', TOGGLE),
          button('app.skins', 'skins', 568, 453, 42, 28, 'dkey'),
        ],
        components: [
          // Live cassette label display (above & below the crisp white divider line at y=322)
          { type: 'text', source: 'track.title', x: 133, y: 300, width: 314, height: 19, fontSize: 14, color: '#edf4f7' },
          { type: 'time', source: 'position', x: 451, y: 300, width: 64, height: 19, fontSize: 13, align: 'right', color: '#edf4f7' },
          { type: 'text', source: 'track.artist', x: 133, y: 325, width: 224, height: 17, fontSize: 12, color: '#7fd8ee' },
          { type: 'text', source: 'player.status', x: 359, y: 325, width: 92, height: 17, fontSize: 10, align: 'right', color: '#f2cc59' },
          { type: 'time', source: 'duration', x: 455, y: 325, width: 60, height: 17, fontSize: 12, align: 'right', color: '#9dc0cc' },
          // Desktop cradle dock controls
          { type: 'seekbar', x: 32, y: 433, width: 324, height: 8 },
          { type: 'spectrum', x: 374, y: 427, width: 118, height: 18, color: '#74d4eb' },
          { type: 'volume', x: 530, y: 433, width: 78, height: 8 },
          { type: 'text', source: 'track.details', x: 226, y: 458, width: 280, height: 18, fontSize: 11, align: 'center', color: '#9dc0cc' },
          { type: 'playlist', x: 24, y: 500, width: 592, height: 132 },
        ],
        packs,
        spinners: [
          { name: 'hub-left', x: 216 - hubHalf, y: 253 - hubHalf, width: hubBox, height: hubBox, period: 2600, html: `<div style="position:absolute;inset:0;background:${url('hub-left.png')} center / 100% 100% no-repeat"></div>` },
          { name: 'hub-right', x: 421 - hubHalf, y: 253 - hubHalf, width: hubBox, height: hubBox, period: 2600, html: `<div style="position:absolute;inset:0;background:${url('hub-right.png')} center / 100% 100% no-repeat"></div>` },
        ],
        overlays: [
          { name: 'window-glass', x: 267, y: 227, width: 101, height: 57, html: '<div class="glass-pane"></div>' },
        ],
      };
    },
    manifest: {
      id: 'io.github.krocon.crystal',
      name: 'Crystal',
      description: 'A transparent acrylic and brushed silver portable cassette player with a petrol-teal Hi-Res cassette, machined top keys and spinning hubs.',
      theme: theme(
        {
          background: '#17252d',
          surface: '#0f1c22',
          surfaceRaised: '#223640',
          foreground: '#edf4f7',
          muted: '#9dc0cc',
          accent: '#74d4eb',
          accentContrast: '#091c24',
          border: '#37535f',
          ok: '#7be0b0',
          danger: '#ff9e96',
          focus: '#f2cc59',
        },
        HELVETICA,
        4,
        'Menlo, Consolas, monospace',
      ),
    },
    keywords: ['cassette', 'transparent', 'acrylic', 'silver', 'teal', 'hi-res', 'landscape', 'skeuomorphic'],
    width: 640,
    height: 648,
    resize: { stretchY: 566 },
    titleBar: '#152229',
    pad: 0,
  };
}

// ---- "Field": brushed-aluminium miniature reel-to-reel field recorder with green & blue 6-hole reels

const FIELD_SOURCE = join(ROOT, 'prompts', 'nagra', 'flac-commander-reel-deck-skin.png');

/**
 * Prepares the processed artwork pieces of "Field" from the reel-deck PNG into `work`:
 *   - `reel-left.png` (green) and `reel-right.png` (blue): the two anodized 6-hole reels with
 *     cleanly cut transparent cutout windows so the moving brown tape pack and chassis speed
 *     engravings show through as they spin.
 *   - `side-dial.png`: the lifted upper green ribbed Input/Line dial on the left edge.
 *   - `chassis.png`: exterior white background and bottom shadow removed; both reels replaced
 *     with brushed satin aluminium (preserving the right reel's `Tape Speed ips` engravings);
 *     static VU meter needle smoothly erased for the live draggable needle.
 */
function prepareFieldAssets(work) {
  const orig = decodePng(readFileSync(FIELD_SOURCE));
  const W = orig.width;
  const H = orig.height;
  const chassis = { width: W, height: H, pixels: Buffer.from(orig.pixels) };
  const get = (img, x, y) => {
    const cx = Math.max(0, Math.min(W - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(H - 1, Math.round(y)));
    const i = (cy * W + cx) * 4;
    return [img.pixels[i], img.pixels[i + 1], img.pixels[i + 2], img.pixels[i + 3]];
  };
  const set = (img, x, y, r, g, b, a = 255) => {
    const i = (y * W + x) * 4;
    img.pixels[i] = r;
    img.pixels[i + 1] = g;
    img.pixels[i + 2] = b;
    img.pixels[i + 3] = a;
  };

  // 1. Exterior white background + bottom shadow-on-white alpha mask (flood-fill from borders)
  const bg = new Uint8Array(W * H);
  const q = [];
  const isBg = (x, y) => {
    if (y >= 991) return true;
    // Rounded bottom corners of brushed aluminium chassis (left=38, right=1500, bottom=991, r=52)
    if (y > 939) {
      if (x < 90 && Math.hypot(x - 90, y - 939) > 52.5) return true;
      if (x > 1448 && Math.hypot(x - 1448, y - 939) > 52.5) return true;
    }
    const i = (y * W + x) * 4;
    return orig.pixels[i] >= 240 && orig.pixels[i + 1] >= 240 && orig.pixels[i + 2] >= 240;
  };
  const push = (x, y) => {
    const idx = y * W + x;
    if (!bg[idx] && isBg(x, y)) {
      bg[idx] = 1;
      q.push(idx);
    }
  };
  for (let x = 0; x < W; x++) {
    push(x, 0);
    push(x, H - 1);
  }
  for (let y = 0; y < H; y++) {
    push(0, y);
    push(W - 1, y);
  }
  for (let head = 0; head < q.length; head++) {
    const idx = q[head];
    const x = idx % W;
    const y = (idx - x) / W;
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }
  const distToBg = new Uint8Array(W * H).fill(255);
  for (let i = 0; i < W * H; i++) if (bg[i]) distToBg[i] = 0;
  for (let pass = 1; pass <= 2; pass++) {
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = y * W + x;
        if (distToBg[idx] === 255 && (distToBg[idx - 1] === pass - 1 || distToBg[idx + 1] === pass - 1 || distToBg[idx - W] === pass - 1 || distToBg[idx + W] === pass - 1)) {
          distToBg[idx] = pass;
        }
      }
    }
  }
  for (let i = 0; i < W * H; i++) {
    const d = distToBg[i];
    if (d === 0) {
      chassis.pixels[i * 4 + 3] = 0;
    } else if (d === 1) {
      const p = i * 4;
      const lum = (chassis.pixels[p] + chassis.pixels[p + 1] + chassis.pixels[p + 2]) / 3;
      const cov = Math.max(0.15, Math.min(1, (255 - lum) / 70));
      chassis.pixels[p + 3] = Math.round(cov * 215);
    }
  }

  // 2. Lift the upper green ribbed Input/Line dial on the left edge so it depresses inward cleanly
  const dialBox = [24, 170, 22, 240];
  writeFileSync(join(work, 'side-dial.png'), cut(chassis, dialBox[0], dialBox[1], dialBox[2], dialBox[3], true));
  for (let y = 168; y < 414; y++) {
    for (let x = 0; x < 43; x++) chassis.pixels[(y * W + x) * 4 + 3] = 0;
  }

  // 3. Extract both anodized 6-hole reels with transparent circular cutouts
  const extractReel = (cx, cy, R, isFlange, file) => {
    const sz = Math.ceil(R * 2) + 8;
    const half = sz / 2;
    const x0 = Math.round(cx - half);
    const y0 = Math.round(cy - half);
    const cand = new Uint8Array(sz * sz);
    for (let ly = 0; ly < sz; ly++) {
      for (let lx = 0; lx < sz; lx++) {
        const r = Math.hypot(x0 + lx - cx, y0 + ly - cy);
        if (r > 102 && r < R - 16 && !isFlange(get(orig, x0 + lx, y0 + ly))) cand[ly * sz + lx] = 1;
      }
    }
    const holeMask = new Uint8Array(sz * sz);
    const vis = new Uint8Array(sz * sz);
    for (let i = 0; i < sz * sz; i++) {
      if (!cand[i] || vis[i]) continue;
      const hq = [i];
      vis[i] = 1;
      for (let h = 0; h < hq.length; h++) {
        const idx = hq[h];
        const lx = idx % sz;
        const ly = (idx - lx) / sz;
        for (const [nx, ny] of [[lx - 1, ly], [lx + 1, ly], [lx, ly - 1], [lx, ly + 1]]) {
          if (nx >= 0 && nx < sz && ny >= 0 && ny < sz) {
            const ni = ny * sz + nx;
            if (cand[ni] && !vis[ni]) {
              vis[ni] = 1;
              hq.push(ni);
            }
          }
        }
      }
      if (hq.length > 5000) for (const idx of hq) holeMask[idx] = 1;
    }
    const distHole = new Uint8Array(sz * sz).fill(255);
    for (let i = 0; i < sz * sz; i++) if (holeMask[i]) distHole[i] = 0;
    for (let pass = 1; pass <= 3; pass++) {
      for (let ly = 1; ly < sz - 1; ly++) {
        for (let lx = 1; lx < sz - 1; lx++) {
          const idx = ly * sz + lx;
          if (distHole[idx] === 255 && (distHole[idx - 1] === pass - 1 || distHole[idx + 1] === pass - 1 || distHole[idx - sz] === pass - 1 || distHole[idx + sz] === pass - 1)) {
            distHole[idx] = pass;
          }
        }
      }
    }
    const reel = { width: sz, height: sz, pixels: Buffer.alloc(sz * sz * 4, 0) };
    for (let ly = 0; ly < sz; ly++) {
      for (let lx = 0; lx < sz; lx++) {
        const gx = x0 + lx;
        const gy = y0 + ly;
        const r = Math.hypot(gx - cx, gy - cy);
        if (r > R + 1.5) continue;
        const dh = distHole[ly * sz + lx];
        if (dh === 0) continue;
        const [cr, cg, cb] = get(orig, gx, gy);
        let a = 1;
        if (r > R - 1.5) a = Math.min(a, Math.max(0, (R + 0.5 - r) / 2));
        if (dh === 1) a = Math.min(a, 0.35);
        else if (dh === 2) a = Math.min(a, 0.8);
        const p = (ly * sz + lx) * 4;
        reel.pixels[p] = cr;
        reel.pixels[p + 1] = cg;
        reel.pixels[p + 2] = cb;
        reel.pixels[p + 3] = Math.round(a * 255);
      }
    }
    writeFileSync(join(work, file), cut(reel, 0, 0, sz, sz, true));
    return { x0, y0, sz, holeMask };
  };

  // Warm anodized green flange (excludes the deeper teal-blue inner tape core where b >= r)
  const isGreenFlange = ([r, g, b]) => g > r + 15 && g > b + 20 && r > b + 12;
  const isBlueFlange = ([r, g, b]) => b > r + 35 && b > g + 8;
  extractReel(403, 373, 310.5, isGreenFlange, 'reel-left.png');
  const rightInfo = extractReel(1125.5, 378, 309.5, isBlueFlange, 'reel-right.png');

  // 4. Reconstruct clean brushed satin aluminium underneath both reels
  const alumColor = (x, y, cx, cy, R) => {
    const h1 = (((y * 2654435761) >>> 24) % 9) - 4;
    const h2 = ((((y >> 1) * 1597334677) >>> 24) % 5) - 2;
    const gradX = -8 * ((x - 768) / 768);
    const gradY = -10 * ((y - 360) / 500);
    const r = Math.hypot(x - cx, y - cy);
    const underShade = r < R ? -10 * (1 - 0.35 * (r / R)) : 0;
    const base = 216 + gradX + gradY + underShade + h1 * 0.7 + h2 * 0.5;
    return [
      Math.max(0, Math.min(255, Math.round(base + 1))),
      Math.max(0, Math.min(255, Math.round(base - 3))),
      Math.max(0, Math.min(255, Math.round(base - 7))),
    ];
  };

  // Left reel bay (r <= 315 eliminates the thin green outer rim completely)
  for (let y = 52; y <= 696; y++) {
    for (let x = 84; x <= 726; x++) {
      const r = Math.hypot(x - 403, y - 373);
      if (r <= 315) {
        const [ar, ag, ab] = alumColor(x, y, 403, 373, 315);
        const f = Math.min(1, Math.max(0, (315 - r) / 3.5));
        const o = get(orig, x, y);
        set(chassis, x, y, Math.round(o[0] * (1 - f) + ar * f), Math.round(o[1] * (1 - f) + ag * f), Math.round(o[2] * (1 - f) + ab * f), chassis.pixels[(y * W + x) * 4 + 3]);
      }
    }
  }

  // Right reel bay: replace blue spokes, inner hub/teal crescents (r <= 132) & hole-rim shadows,
  // while preserving the authentic `Tape Speed ips` / `3 3/4` / `1 7/8` / `15/16` engravings!
  const { x0: rx0, y0: ry0, sz: rsz, holeMask: rHole } = rightInfo;
  const distNotHole = new Uint8Array(rsz * rsz).fill(255);
  for (let i = 0; i < rsz * rsz; i++) if (!rHole[i]) distNotHole[i] = 0;
  for (let pass = 1; pass <= 14; pass++) {
    for (let ly = 1; ly < rsz - 1; ly++) {
      for (let lx = 1; lx < rsz - 1; lx++) {
        const idx = ly * rsz + lx;
        if (distNotHole[idx] === 255 && (distNotHole[idx - 1] === pass - 1 || distNotHole[idx + 1] === pass - 1 || distNotHole[idx - rsz] === pass - 1 || distNotHole[idx + rsz] === pass - 1)) {
          distNotHole[idx] = pass;
        }
      }
    }
  }
  for (let y = 58; y <= 700; y++) {
    for (let x = 808; x <= 1444; x++) {
      const r = Math.hypot(x - 1125.5, y - 378);
      if (r > 314.5) continue;
      const lx = x - rx0;
      const ly = y - ry0;
      const dIn = lx >= 0 && lx < rsz && ly >= 0 && ly < rsz ? distNotHole[ly * rsz + lx] : 0;
      const [ar, ag, ab] = alumColor(x, y, 1125.5, 378, 314.5);
      const o = get(orig, x, y);
      // Inside inner core radius (r <= 132), cover teal core rings cleanly with brushed aluminium
      let fSpoke = r <= 132 ? 1 : dIn <= 4 ? 1 : dIn < 14 ? Math.max(0, (14 - dIn) / 10) : 0;
      // Preserve crisp dark engravings/ticks inside the outer speed-scale holes even near the edge
      const lum = (o[0] + o[1] + o[2]) / 3;
      if (r > 132 && dIn >= 6 && lum < 115 && !(o[2] > o[0] + 25)) fSpoke *= 0.15;
      const fOuter = Math.min(1, Math.max(0, (314.5 - r) / 3.5));
      const f = fSpoke * fOuter;
      if (f > 0) {
        set(chassis, x, y, Math.round(o[0] * (1 - f) + ar * f), Math.round(o[1] * (1 - f) + ag * f), Math.round(o[2] * (1 - f) + ab * f), chassis.pixels[(y * W + x) * 4 + 3]);
      }
    }
  }

  // 5. Erase the static black VU meter needle smoothly via perpendicular cream-dial interpolation
  const nx1 = 1317;
  const ny1 = 830;
  const nx2 = 1277;
  const ny2 = 791;
  const ndx = nx2 - nx1;
  const ndy = ny2 - ny1;
  const nlen = Math.hypot(ndx, ndy);
  const ux = ndx / nlen;
  const uy = ndy / nlen;
  const pxV = -uy;
  const pyV = ux;
  for (let y = 784; y <= 838; y++) {
    for (let x = 1270; x <= 1326; x++) {
      const proj = (x - nx1) * ux + (y - ny1) * uy;
      const perp = (x - nx1) * pxV + (y - ny1) * pyV;
      if (proj >= -1 && proj <= nlen - 2 && Math.abs(perp) <= 7.5) {
        const s1 = get(orig, x + pxV * 10, y + pyV * 10);
        const s2 = get(orig, x - pxV * 10, y - pyV * 10);
        const mix = (perp + 7.5) / 15;
        const clean = [
          Math.round(s2[0] * (1 - mix) + s1[0] * mix),
          Math.round(s2[1] * (1 - mix) + s1[1] * mix),
          Math.round(s2[2] * (1 - mix) + s1[2] * mix),
        ];
        const f = Math.min(1, Math.max(0, (7.5 - Math.abs(perp)) / 2.2));
        const c = get(orig, x, y);
        set(chassis, x, y, Math.round(c[0] * (1 - f) + clean[0] * f), Math.round(c[1] * (1 - f) + clean[1] * f), Math.round(c[2] * (1 - f) + clean[2] * f), 255);
      }
    }
  }

  writeFileSync(join(work, 'chassis.png'), cut(chassis, 0, 0, W, H, true));
  return { dialBox };
}

function fieldSkin() {
  const k = 0.41;
  const ox = 5;
  const oy = 5;
  const faceW = 1536 * k;
  const faceH = 1024 * k;
  const sx = (x) => ox + x * k;
  const sy = (y) => oy + y * k;
  const INK = '#191c20';
  const BLUE = '#00578a';
  const GREEN = '#1c6b2d';
  const MUTED = '#454b52';

  return {
    folder: 'field',
    losslessWebpBackground: true,
    prepare(work) {
      const { dialBox } = prepareFieldAssets(work);
      const url = (name) => `url('${pathToFileURL(join(work, name)).href}')`;
      const dialBtn = { action: 'window.library', icon: 'none', x: 11, y: 74, width: 14, height: 100, look: 'sidedial', more: TOGGLE };
      const dialDx = (sx(dialBox[0]) - dialBtn.x).toFixed(2);
      const dialDy = (sy(dialBox[1]) - dialBtn.y).toFixed(2);
      const dialW = (dialBox[2] * k).toFixed(2);
      const dialH = (dialBox[3] * k).toFixed(2);

      // Reel centers: left (170, 158), right (466, 160), matching sx(403)/sy(373) and sx(1125.5)/sy(378)
      const reelSize = Math.round(628 * k); // 257 -> use even 256
      const reelBox = 256;
      const reelHalf = reelBox / 2;
      const packBox = 236;
      const packHalf = packBox / 2;

      return {
        ...this,
        css: `
          body {
            background:
              repeating-linear-gradient(0deg, rgba(255,255,255,.12) 0 .5px, rgba(0,0,0,.025) .5px 1px, transparent 1px 2.5px),
              linear-gradient(180deg, #dcdee0 0%, #d2d5d8 424px, #d6d8da 100%);
            font-family: ${HELVETICA};
          }
          .chassis {
            position: absolute;
            left: ${ox}px;
            top: ${oy}px;
            width: ${faceW.toFixed(2)}px;
            height: ${faceH.toFixed(2)}px;
            background: ${url('chassis.png')} 0 0 / 100% 100% no-repeat;
            filter: drop-shadow(0 5px 10px rgba(0,0,0,.32)) drop-shadow(0 1px 2px rgba(0,0,0,.28));
          }
          /* Concentric dark-brown magnetic tape pack with emerald inner core ring */
          .field-tape {
            position: absolute;
            inset: 0;
            border-radius: 50%;
            background:
              radial-gradient(circle, transparent 0 42px, #0b6e4c 42px 46px, rgba(0,0,0,.6) 46px 47.5px, transparent 47.5px),
              repeating-radial-gradient(circle, #352014 0 1px, #4d301f 1px 2.1px, #2b190f 2.1px 3.1px);
            -webkit-mask: radial-gradient(circle, transparent 0 41.5px, #000 42px);
            mask: radial-gradient(circle, transparent 0 41.5px, #000 42px);
            box-shadow: inset 0 0 10px rgba(0,0,0,.45);
          }
          /* Tapered black VU meter pointer needle */
          .vu-needle {
            position: absolute;
            left: 50%;
            top: 2px;
            width: 2.2px;
            height: 41px;
            margin-left: -1.1px;
            background: linear-gradient(180deg, #0d0e10 0%, #232528 85%, #111 100%);
            clip-path: polygon(32% 0%, 68% 0%, 100% 100%, 0% 100%);
            filter: drop-shadow(1px 1px 1.2px rgba(0,0,0,.45));
          }
          /* Lifted left green ribbed Input/Line dial (Library toggle) */
          .btn { overflow: hidden; }
          .sidedial { inset: 0 !important; overflow: hidden; }
          .sidedial::before {
            content: '';
            position: absolute;
            left: ${dialDx}px;
            top: ${dialDy}px;
            width: ${dialW}px;
            height: ${dialH}px;
            background: ${url('side-dial.png')} 0 0 / 100% 100% no-repeat;
          }
          .hover .sidedial::before {
            filter: brightness(1.16) saturate(1.12) drop-shadow(0 0 3px rgba(0,87,138,.55));
          }
          .pressed .sidedial::before {
            transform: translateX(2px);
            filter: brightness(.86);
          }
          .active .sidedial::before {
            filter: brightness(1.1) saturate(1.15);
          }
          .active .sidedial::after {
            content: '';
            position: absolute;
            right: 0.5px;
            top: 8px;
            bottom: 8px;
            width: 2.5px;
            border-radius: 2px;
            background: #0077be;
            box-shadow: 0 0 6px 1px rgba(0,119,190,.85);
          }
          /* Hardware hotspot buttons on the brushed aluminium deck */
          .hw {
            inset: 3px !important;
            border-radius: 6px;
            color: rgba(25, 28, 32, .82);
          }
          .hw svg { width: 17px; height: 17px; filter: drop-shadow(0 .6px 0 rgba(255,255,255,.55)); }
          .hw.round { border-radius: 50%; }
          .hw.flywheel { inset: 5px !important; }
          .hw.flywheel::before {
            content: '';
            position: absolute;
            width: 24px;
            height: 24px;
            border-radius: 50%;
            background: radial-gradient(circle at 38% 34%, #f7f8f9, #d9dcdf 70%, #c8ccd0);
            box-shadow: inset 0 0 0 1px rgba(0,0,0,.12), 0 1px 1px rgba(255,255,255,.65);
          }
          .hw.flywheel svg { position: relative; z-index: 2; width: 17px; height: 17px; color: #191c20; }
          .hw.pad { border-radius: 5px; transform: rotate(7deg); inset: 6px 5px !important; }
          .hw.pad svg { width: 15px; height: 15px; color: rgba(242, 240, 232, .88); filter: drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
          .hw.head1 { transform: rotate(-9deg); inset: 6px 7px !important; }
          .hw.head2 { transform: rotate(-22deg); inset: 7px 8px !important; }
          .hw.slider { inset: 4px 5px !important; border-radius: 4px; align-items: end; padding-bottom: 13px; }
          .hw.slider svg { width: 13px; height: 13px; color: rgba(25, 28, 32, .72); }
          .hover .hw {
            backdrop-filter: brightness(1.14) saturate(1.08);
            box-shadow: 0 0 0 1.5px rgba(255,255,255,.85), 0 0 5px 1px rgba(0,87,138,.45);
          }
          .hover .hw.pad {
            backdrop-filter: brightness(1.3);
            box-shadow: 0 0 0 1.5px rgba(255,255,255,.55);
          }
          .pressed .hw {
            backdrop-filter: brightness(.84);
            box-shadow: inset 0 1px 4px rgba(0,0,0,.35);
          }
          .pressed .hw svg { transform: translateY(1px); }
          .active .hw.flywheel {
            backdrop-filter: brightness(1.08);
            box-shadow: 0 0 0 2px #0077be, 0 0 5px 1px rgba(0,119,190,.65);
          }
          .active .hw.flywheel svg { color: #004e7d; }
          .active .hw.slider {
            box-shadow: inset 0 0 0 1.5px rgba(0,119,190,.75);
          }
          .active .hw.slider svg { color: #00578a; }
          .active .hw.slider::before {
            content: '';
            position: absolute;
            top: 8px;
            left: 50%;
            width: 6px;
            height: 6px;
            margin-left: -3px;
            border-radius: 50%;
            background: #0082cf;
            box-shadow: 0 0 5px 1.5px rgba(0,130,207,.85);
          }
          /* Flush Swiss brushed-aluminium console dock (20..620) */
          .dock {
            position: absolute;
            left: 20px;
            top: 420px;
            width: 600px;
            height: 76px;
            border-radius: 6px;
            background:
              repeating-linear-gradient(0deg, rgba(255,255,255,.16) 0 .5px, rgba(0,0,0,.03) .5px 1px, transparent 1px 2.5px),
              linear-gradient(180deg, #e8eaec 0%, #d4d7da 100%);
            box-shadow:
              inset 0 1px 0 #ffffff,
              inset 0 -1px 0 rgba(0,0,0,.22),
              0 0 0 1px #8c9197,
              0 2px 5px rgba(0,0,0,.18);
          }
          .display-bar {
            position: absolute;
            left: 28px;
            top: 426px;
            width: 584px;
            height: 32px;
            border-radius: 3px;
            background: linear-gradient(180deg, #f5f3ec, #efede4);
            box-shadow: inset 0 1px 3px rgba(0,0,0,.28), inset 0 0 0 1px #9da2a8, 0 1px 0 #ffffff;
          }
          .micro {
            position: absolute;
            font-size: 7.5px;
            font-weight: 700;
            letter-spacing: .12em;
            color: #454b52;
            text-shadow: 0 1px 0 rgba(255,255,255,.75);
            white-space: nowrap;
          }
          ${beds('#a8adb3', '#f2f0e8', true)}
          .well {
            border-radius: 6px;
            box-shadow: inset 0 1px 4px rgba(0,0,0,.25), 0 0 0 1px #8c9197, 0 1px 0 #ffffff;
          }
          /* Brushed-aluminium Swiss dock push-keys */
          .skey {
            inset: 2px !important;
            border-radius: 3px;
            color: #25292e;
            background: linear-gradient(180deg, #f7f8f9 0%, #d9dcdf 58%, #cfd3d7 100%);
            box-shadow:
              0 1px 2px rgba(0,0,0,.38),
              0 0 0 1px #7d838a,
              inset 0 1px 0 #ffffff;
          }
          .skey svg { width: 14px; height: 14px; }
          .skey.led svg { margin-top: 4px; }
          .skey.led::before {
            content: '';
            position: absolute;
            top: 3px;
            left: 50%;
            width: 12px;
            height: 2.5px;
            margin-left: -6px;
            border-radius: 2px;
            background: #9aa0a6;
            box-shadow: inset 0 1px 1px rgba(0,0,0,.45);
          }
          .hover .skey {
            color: #000;
            background: linear-gradient(180deg, #ffffff 0%, #e4e7ea 60%, #dadde0 100%);
          }
          .pressed .skey {
            background: linear-gradient(180deg, #c6cacf 0%, #dce0e3 100%);
            box-shadow: 0 0 0 1px #6e747b, inset 0 2px 3px rgba(0,0,0,.32);
          }
          .pressed .skey svg { transform: translateY(1px); }
          .active .skey {
            color: ${BLUE};
            box-shadow: 0 1px 2px rgba(0,0,0,.38), 0 0 0 1px ${BLUE}, inset 0 1px 0 #ffffff;
          }
          .active .skey.led::before {
            background: #0082cf;
            box-shadow: 0 0 5px 1px rgba(0,130,207,.8);
          }
        `,
        art: `
          <div class="chassis"></div>
          <div class="dock"></div>
          <div class="display-bar"></div>
          <div class="slot" style="left:28px;top:470px;width:268px;height:14px"></div>
          <div class="micro" style="left:304px;top:473px">VOL</div>
          <div class="slot" style="left:328px;top:470px;width:96px;height:14px"></div>
          <div class="well" style="left:20px;top:504px;width:600px;height:140px"></div>
        `,
        buttons: [
          // Hardware controls directly on the brushed-aluminium reel-to-reel deck
          button('player.open', 'none', 38, 311, 56, 56, 'hw round'),
          button('player.stop', 'stop', 129, 325, 72, 50, 'hw pad'),
          button('player.previous', 'previous', 217, 306, 64, 68, 'hw head1'),
          button('player.next', 'next', 293, 285, 66, 68, 'hw head2'),
          button('player.togglePlay', 'play', 417, 295, 60, 60, 'hw round flywheel', PLAY),
          button('window.equalizer', 'equalizer', 303, 42, 34, 118, 'hw slider', TOGGLE),
          button(dialBtn.action, dialBtn.icon, dialBtn.x, dialBtn.y, dialBtn.width, dialBtn.height, dialBtn.look, dialBtn.more),
          // Swiss brushed-aluminium utility keys in the console dock
          button('player.repeat', 'repeat', 432, 463, 42, 28, 'skey led', TOGGLE),
          button('player.shuffle', 'shuffle', 478, 463, 42, 28, 'skey led', TOGGLE),
          button('app.playlist', 'list', 524, 463, 42, 28, 'skey led', TOGGLE),
          button('app.skins', 'skins', 570, 463, 42, 28, 'skey'),
        ],
        components: [
          // Warm-cream recessed instrument readout bar
          { type: 'text', source: 'track.title', x: 34, y: 428, width: 340, height: 16, fontSize: 13, color: INK },
          { type: 'spectrum', x: 382, y: 429, width: 84, height: 14, color: BLUE },
          { type: 'time', source: 'position', x: 472, y: 428, width: 64, height: 16, fontSize: 13, align: 'right', color: INK },
          { type: 'time', source: 'duration', x: 542, y: 428, width: 64, height: 16, fontSize: 13, align: 'right', color: MUTED },
          { type: 'text', source: 'track.artist', x: 34, y: 443, width: 224, height: 14, fontSize: 11, color: BLUE },
          { type: 'text', source: 'track.details', x: 262, y: 443, width: 170, height: 14, fontSize: 10, align: 'right', color: MUTED },
          { type: 'text', source: 'player.status', x: 438, y: 443, width: 168, height: 14, fontSize: 10, align: 'right', color: GREEN },
          // Sliders & playlist
          { type: 'seekbar', x: 30, y: 473, width: 264, height: 8 },
          { type: 'volume', x: 330, y: 473, width: 92, height: 8 },
          { type: 'playlist', x: 24, y: 508, width: 592, height: 132 },
        ],
        packs: [
          { name: 'tape-left', source: 'playlist.position', x: 170 - packHalf, y: 158 - packHalf, width: packBox, height: packBox, from: packBox, to: 104, html: '<div class="field-tape"></div>' },
          { name: 'tape-right', source: 'playlist.position', x: 466 - packHalf, y: 160 - packHalf, width: packBox, height: packBox, from: 104, to: packBox, html: '<div class="field-tape"></div>' },
        ],
        spinners: [
          { name: 'reel-left', x: 170 - reelHalf, y: 158 - reelHalf, width: reelBox, height: reelBox, period: 3200, html: `<div style="position:absolute;inset:0;background:${url('reel-left.png')} center / 100% 100% no-repeat"></div>` },
          { name: 'reel-right', x: 466 - reelHalf, y: 160 - reelHalf, width: reelBox, height: reelBox, period: 3200, html: `<div style="position:absolute;inset:0;background:${url('reel-right.png')} center / 100% 100% no-repeat"></div>` },
        ],
        needles: [
          { name: 'pointer', source: 'player.level', x: 551, y: 315, width: 10, height: 48, pivotX: 5, pivotY: 44, from: -48, to: 46, rest: -48, html: '<div class="vu-needle"></div>' },
        ],
      };
    },
    manifest: {
      id: 'io.github.krocon.field',
      name: 'Field',
      description: 'A brushed-aluminium miniature reel-to-reel field recorder with spinning green and blue 6-hole reels, a live VU meter needle and mechanical transport controls.',
      theme: theme(
        {
          background: '#d6d8da',
          surface: '#f2f0e8',
          surfaceRaised: '#ffffff',
          foreground: INK,
          muted: MUTED,
          accent: BLUE,
          accentContrast: '#ffffff',
          border: '#7d838a',
          ok: GREEN,
          danger: '#9c1f1a',
          focus: BLUE,
        },
        HELVETICA,
        2,
        'Menlo, Consolas, monospace',
      ),
    },
    keywords: ['reel', 'tape machine', 'aluminium', 'field recorder', 'light', 'meter', 'needle', 'landscape', 'skeuomorphic'],
    width: 640,
    height: 656,
    resize: { stretchY: 574 },
    titleBar: '#dcdee0',
    pad: 0,
  };
}

// ---- "Linear": dual-mic handheld Linear PCM recorder (PCM-D100 style)

const LINEAR_SOURCE = join(ROOT, 'prompts', 'pcm100', 'flac-commander-handheld-recorder-skin.png');

/** Removes the exterior white background + bottom shadow of a portrait PNG cleanly via border flood-fill. */
function cutoutWhiteBg(srcFile, bottomCutY, cornerR, leftX, rightX) {
  const orig = decodePng(readFileSync(srcFile));
  const W = orig.width;
  const H = orig.height;
  const out = { width: W, height: H, pixels: Buffer.from(orig.pixels) };
  const bg = new Uint8Array(W * H);
  const q = [];
  const isBg = (x, y) => {
    if (bottomCutY && y >= bottomCutY) return true;
    if (bottomCutY && cornerR && y > bottomCutY - cornerR) {
      if (x < leftX + cornerR && Math.hypot(x - (leftX + cornerR), y - (bottomCutY - cornerR)) > cornerR + 0.5) return true;
      if (x > rightX - cornerR && Math.hypot(x - (rightX - cornerR), y - (bottomCutY - cornerR)) > cornerR + 0.5) return true;
    }
    const i = (y * W + x) * 4;
    return orig.pixels[i] >= 242 && orig.pixels[i + 1] >= 242 && orig.pixels[i + 2] >= 242;
  };
  const push = (x, y) => {
    const idx = y * W + x;
    if (!bg[idx] && isBg(x, y)) {
      bg[idx] = 1;
      q.push(idx);
    }
  };
  for (let x = 0; x < W; x++) {
    push(x, 0);
    push(x, H - 1);
  }
  for (let y = 0; y < H; y++) {
    push(0, y);
    push(W - 1, y);
  }
  for (let head = 0; head < q.length; head++) {
    const idx = q[head];
    const x = idx % W;
    const y = (idx - x) / W;
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }
  const dist = new Uint8Array(W * H).fill(255);
  for (let i = 0; i < W * H; i++) if (bg[i]) dist[i] = 0;
  for (let pass = 1; pass <= 2; pass++) {
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = y * W + x;
        if (dist[idx] === 255 && (dist[idx - 1] === pass - 1 || dist[idx + 1] === pass - 1 || dist[idx - W] === pass - 1 || dist[idx + W] === pass - 1)) {
          dist[idx] = pass;
        }
      }
    }
  }
  for (let i = 0; i < W * H; i++) {
    const d = dist[i];
    if (d === 0) out.pixels[i * 4 + 3] = 0;
    else if (d === 1) {
      const p = i * 4;
      const lum = (out.pixels[p] + out.pixels[p + 1] + out.pixels[p + 2]) / 3;
      out.pixels[p + 3] = Math.round(Math.max(0.15, Math.min(1, (255 - lum) / 70)) * 215);
    }
  }
  return out;
}

function linearSkin() {
  const k = 0.38;
  const ox = -30;
  const oy = 1;
  const faceW = 1024 * k;
  const faceH = 1536 * k;
  const sx = (x) => Math.round(ox + x * k);
  const sy = (y) => Math.round(oy + y * k);
  const box = (x, y, w, h) => ({ x: sx(x), y: sy(y), width: Math.round(w * k), height: Math.round(h * k) });
  const round = (cx, cy, d) => box(cx - d / 2, cy - d / 2, d, d);
  const INK = '#141920';
  const MUTED = '#3c4854';
  const RED = '#b81d18';
  const lcd = box(252, 578, 512, 302);
  const on = (x, y, w, h) => ({ x: lcd.x + x, y: lcd.y + y, width: w, height: h });

  return {
    folder: 'linear',
    losslessWebpBackground: true,
    prepare(work) {
      const body = cutoutWhiteBg(LINEAR_SOURCE, 1514, 72, 134, 876);
      writeFileSync(join(work, 'chassis.png'), cut(body, 0, 0, body.width, body.height, true));
      const url = (name) => `url('${pathToFileURL(join(work, name)).href}')`;
      const key = (action, icon, at, look, more = {}) => button(action, icon, at.x - 3, at.y - 3, at.width + 6, at.height + 6, look, more);
      return {
        ...this,
        css: `
          body {
            background:
              repeating-linear-gradient(0deg, rgba(255,255,255,.15) 0 .5px, rgba(0,0,0,.025) .5px 1px, transparent 1px 2.5px),
              linear-gradient(180deg, #e7eaee 0%, #dce0e5 590px, #dfe3e8 100%);
            font-family: ${HELVETICA};
          }
          .chassis {
            position: absolute;
            left: ${ox}px;
            top: ${oy}px;
            width: ${faceW.toFixed(2)}px;
            height: ${faceH.toFixed(2)}px;
            background: ${url('chassis.png')} 0 0 / 100% 100% no-repeat;
            filter: drop-shadow(0 6px 12px rgba(0,0,0,.35)) drop-shadow(0 2px 3px rgba(0,0,0,.25));
          }
          .lcd {
            position: absolute;
            left: ${lcd.x}px;
            top: ${lcd.y}px;
            width: ${lcd.width}px;
            height: ${lcd.height}px;
            border-radius: 3px;
            background: linear-gradient(180deg, #dee7f0 0%, #cedae4 100%);
            box-shadow: inset 0 1px 5px rgba(0,0,0,.35), 0 0 0 1px #0f1318;
            overflow: hidden;
          }
          .lcd-bar {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            height: 20px;
            background: linear-gradient(180deg, #273746, #1c2a36);
            box-shadow: inset 0 1px 0 rgba(255,255,255,.12);
          }
          .lcd-lbl {
            position: absolute;
            font: 700 7px ${HELVETICA};
            letter-spacing: .06em;
            color: ${INK};
          }
          .lcd-bar-lbl {
            position: absolute;
            left: 6px;
            bottom: 5px;
            font: 700 7.5px ${HELVETICA};
            letter-spacing: .08em;
            color: #c5d6e6;
          }
          ${beds('#9da5ae', '#d6e1ea', true)}
          .well {
            border-radius: 6px;
            box-shadow: inset 0 1px 4px rgba(0,0,0,.3), 0 0 0 1px #8c949d, 0 1px 0 #ffffff;
          }
          .hot { inset: 3px !important; border-radius: 6px; color: rgba(235,242,248,.85); }
          .hot.round { border-radius: 50%; }
          .hot svg { width: 12px; height: 12px; }
          .hover .hot {
            backdrop-filter: brightness(1.32) saturate(1.1);
            box-shadow: 0 0 0 1.5px rgba(255,255,255,.8), 0 0 6px 1px rgba(255,255,255,.35);
          }
          .pressed .hot {
            backdrop-filter: brightness(.72);
            box-shadow: inset 0 1px 4px rgba(0,0,0,.6);
          }
          .pressed .hot svg { transform: translateY(1px); }
          .active .hot {
            backdrop-filter: brightness(1.18);
            box-shadow: 0 0 0 2px #e8322a, 0 0 8px 2px rgba(232,50,42,.65);
          }
          .active .hot svg { color: #ff8e88; }
        `,
        art: `
          <div class="chassis"></div>
          <div class="lcd">
            <div class="lcd-lbl" style="left:5px;top:5px">L</div>
            <div class="lcd-lbl" style="left:5px;top:14px">R</div>
            <div class="lcd-bar"><span class="lcd-bar-lbl">HI-RES · VOL</span></div>
          </div>
          <div class="well" style="left:6px;top:583px;width:336px;height:132px"></div>
        `,
        buttons: [
          key('player.togglePlay', 'none', round(380, 1085, 96), 'hot round', { toggle: true }),
          key('player.previous', 'none', box(264, 1044, 66, 82), 'hot'),
          key('player.next', 'none', box(428, 1044, 66, 82), 'hot'),
          key('player.pause', 'none', round(615, 1012, 92), 'hot round'),
          key('player.stop', 'none', round(615, 1154, 92), 'hot round'),
          key('player.open', 'none', round(755, 1012, 96), 'hot round'),
          key('app.playlist', 'none', round(751, 1164, 86), 'hot round', TOGGLE),
          key('app.skins', 'none', round(251, 1164, 86), 'hot round'),
          key('player.repeat', 'repeat', round(254, 1018, 76), 'hot round', TOGGLE),
          key('player.shuffle', 'shuffle', round(496, 1018, 76), 'hot round', TOGGLE),
          key('window.equalizer', 'equalizer', round(496, 1162, 76), 'hot round', TOGGLE),
          key('window.library', 'none', box(868, 636, 94, 248), 'hot', TOGGLE),
        ],
        components: [
          { type: 'spectrum', ...on(16, 4, 100, 18), color: INK },
          { type: 'text', source: 'player.status', ...on(120, 4, 70, 16), fontSize: 9, align: 'right', color: RED },
          { type: 'time', source: 'position', ...on(6, 24, 122, 28), fontSize: 22, color: INK },
          { type: 'time', source: 'duration', ...on(130, 32, 60, 16), fontSize: 10, align: 'right', color: MUTED },
          { type: 'text', source: 'track.title', ...on(6, 54, 184, 15), fontSize: 11, color: INK },
          { type: 'text', source: 'track.artist', ...on(6, 68, 110, 13), fontSize: 9, color: MUTED },
          { type: 'text', source: 'track.details', ...on(118, 68, 72, 13), fontSize: 8, align: 'right', color: MUTED },
          { type: 'seekbar', ...on(6, 84, 184, 7) },
          { type: 'volume', ...on(104, 101, 86, 7) },
          { type: 'playlist', x: 10, y: 587, width: 328, height: 124 },
        ],
      };
    },
    manifest: {
      id: 'io.github.krocon.linear',
      name: 'Linear',
      description: 'A dual-microphone handheld Linear PCM recorder: backlit monochrome LCD display, red REC ring and tactile deck keys.',
      theme: theme(
        {
          background: '#dfe3e8',
          surface: '#d6e1ea',
          surfaceRaised: '#eef3f7',
          foreground: INK,
          muted: MUTED,
          accent: RED,
          accentContrast: '#ffffff',
          border: '#5a6570',
          ok: '#1e6628',
          danger: RED,
          focus: '#144c8a',
        },
        HELVETICA,
        2,
        'Menlo, Consolas, monospace',
      ),
    },
    keywords: ['recorder', 'pcm', 'handheld', 'microphones', 'lcd', 'light', 'hi-res', 'skeuomorphic'],
    width: 348,
    height: 722,
    resize: { stretchY: 649 },
    titleBar: '#e7eaee',
    pad: 0,
  };
}

// ---- "Onyx": milled black-aluminium and gold audiophile Hi-Res DAP with large album cover art

const ONYX_SOURCE = join(ROOT, 'prompts', 'NWWM1AM2', 'flac-commander-walkman-skin.png');

function onyxSkin() {
  const k = 0.35;
  const ox = 1.3;
  const oy = 2;
  const faceW = 941 * k;
  const faceH = 1672 * k;
  const GOLD = '#f0c864';
  const FG = '#f2f3f5';
  const MUTED = '#a4a8b0';

  return {
    folder: 'onyx',
    losslessWebpBackground: true,
    noCollapse: true,
    prepare(work) {
      const body = cutoutWhiteBg(ONYX_SOURCE, 1666, 66, 26, 915);
      writeFileSync(join(work, 'chassis.png'), cut(body, 0, 0, body.width, body.height, true));
      const url = (name) => `url('${pathToFileURL(join(work, name)).href}')`;
      return {
        ...this,
        css: `
          body {
            background: radial-gradient(110% 45% at 50% 0%, #1d1f24 0%, #111214 68%, #0d0e10 100%);
            font-family: ${HELVETICA};
          }
          .chassis {
            position: absolute;
            left: ${ox}px;
            top: ${oy}px;
            width: ${faceW.toFixed(2)}px;
            height: ${faceH.toFixed(2)}px;
            background: ${url('chassis.png')} 0 0 / 100% 100% no-repeat;
            filter: drop-shadow(0 8px 16px rgba(0,0,0,.7)) drop-shadow(0 2px 4px rgba(0,0,0,.5));
          }
          .oled {
            position: absolute;
            left: 38px;
            top: 60px;
            width: 256px;
            height: 445px;
            border-radius: 3px;
            background:
              linear-gradient(122deg, rgba(255,255,255,.045) 0 38%, transparent 38.4%),
              linear-gradient(180deg, #1b1c20 0%, #141518 65%, #101113 100%);
            box-shadow: inset 0 0 0 1px rgba(255,255,255,.06);
          }
          .cover-frame {
            position: absolute;
            left: 69px;
            top: 106px;
            width: 194px;
            height: 194px;
            border-radius: 10px;
            box-shadow: 0 8px 20px rgba(0,0,0,.65), 0 0 0 1px rgba(240,200,100,.24);
          }
          .cover-fallback {
            position: absolute;
            inset: 0;
            border-radius: 10px;
            background:
              radial-gradient(circle at 50% 50%, #f0c864 0 5px, #16171a 5px 10px, transparent 10px),
              radial-gradient(circle at 50% 50%, transparent 0 42px, rgba(240,200,100,.28) 42px 43.5px, transparent 43.5px),
              radial-gradient(circle at 50% 50%, transparent 0 68px, rgba(240,200,100,.14) 68px 69px, transparent 69px),
              repeating-radial-gradient(circle at 50% 50%, #1a1b1f 0 2px, #131417 2px 4px);
            box-shadow: inset 0 0 24px rgba(0,0,0,.75);
          }
          .cover-fallback::after {
            content: 'HI-RES AUDIO';
            position: absolute;
            left: 0;
            right: 0;
            bottom: 14px;
            text-align: center;
            font: 600 8px ${HELVETICA};
            letter-spacing: .24em;
            color: rgba(240,200,100,.72);
          }
          .hr-badge {
            position: absolute;
            right: 46px;
            top: 309px;
            padding: 1px 4px;
            border: 1px solid rgba(240,200,100,.75);
            border-radius: 2px;
            font: 700 7.5px ${HELVETICA};
            letter-spacing: .06em;
            color: ${GOLD};
          }
          .vol-lbl {
            position: absolute;
            left: 84px;
            top: 484px;
            font: 600 7px ${HELVETICA};
            letter-spacing: .12em;
            color: ${MUTED};
          }
          .okey { inset: 2px !important; border-radius: 50%; color: #e2e4e8; }
          .okey svg { width: 15px; height: 15px; }
          .okey.ring { box-shadow: inset 0 0 0 1.2px rgba(255,255,255,.5); background: rgba(255,255,255,.03); }
          .okey.ring svg { width: 17px; height: 17px; }
          .okey.gold {
            color: #ffffff;
            background: radial-gradient(circle at 50% 35%, #272520, #161513);
            box-shadow: inset 0 0 0 1.8px ${GOLD}, 0 0 10px rgba(240,200,100,.28);
          }
          .okey.gold svg { width: 22px; height: 22px; }
          .okey.flat { border-radius: 6px; color: #b8bcc4; }
          .okey.flat svg { width: 14px; height: 14px; }
          .hover .okey { color: #ffffff; background: rgba(255,255,255,.08); }
          .hover .okey.gold {
            background: radial-gradient(circle at 50% 35%, #342f22, #1c1a15);
            box-shadow: inset 0 0 0 2px #ffe08a, 0 0 12px rgba(240,200,100,.55);
          }
          .pressed .okey { background: rgba(255,255,255,.14); }
          .pressed .okey svg { transform: scale(.93); }
          .active .okey { color: ${GOLD}; }
          .active .okey.flat { color: ${GOLD}; }
          .active .okey.flat::after {
            content: '';
            position: absolute;
            left: 50%;
            bottom: 2px;
            width: 12px;
            height: 2px;
            margin-left: -6px;
            border-radius: 1px;
            background: ${GOLD};
            box-shadow: 0 0 5px rgba(240,200,100,.8);
          }
          .active .okey.gold {
            color: ${GOLD};
            box-shadow: inset 0 0 0 2px ${GOLD}, 0 0 14px rgba(240,200,100,.6);
          }
        `,
        art: `
          <div class="chassis"></div>
          <div class="oled"></div>
          <div class="cover-frame"></div>
          <div class="hr-badge">HR</div>
          <div class="vol-lbl">VOL</div>
        `,
        buttons: [
          // Top OLED utility bar
          button('app.playlist', 'list', 44, 66, 28, 28, 'okey flat', TOGGLE),
          button('window.library', 'library', 200, 66, 28, 28, 'okey flat', TOGGLE),
          button('window.equalizer', 'equalizer', 230, 66, 28, 28, 'okey flat', TOGGLE),
          button('app.skins', 'skins', 260, 66, 28, 28, 'okey flat'),
          // Signature Walkman OLED transport bar
          button('player.repeat', 'repeat', 46, 422, 34, 34, 'okey flat', TOGGLE),
          button('player.previous', 'previous', 88, 418, 42, 42, 'okey ring'),
          button('player.togglePlay', 'play', 139, 412, 54, 54, 'okey gold', PLAY),
          button('player.next', 'next', 202, 418, 42, 42, 'okey ring'),
          button('player.shuffle', 'shuffle', 252, 422, 34, 34, 'okey flat', TOGGLE),
          // Bottom OLED nav bar (Open + Volume + Stop)
          button('player.open', 'open', 48, 472, 30, 28, 'okey flat'),
          button('player.stop', 'stop', 254, 472, 30, 28, 'okey flat'),
        ],
        components: [
          { type: 'text', source: 'player.status', x: 76, y: 72, width: 64, height: 16, fontSize: 9, color: GOLD },
          { type: 'spectrum', x: 142, y: 72, width: 54, height: 15, color: GOLD },
          { type: 'text', source: 'track.details', x: 46, y: 308, width: 214, height: 14, fontSize: 10, color: GOLD },
          { type: 'text', source: 'track.title', x: 46, y: 326, width: 240, height: 22, fontSize: 15, align: 'center', color: FG },
          { type: 'text', source: 'track.artist', x: 46, y: 348, width: 240, height: 17, fontSize: 12, align: 'center', color: MUTED },
          { type: 'time', source: 'position', x: 46, y: 380, width: 60, height: 14, fontSize: 10, color: MUTED },
          { type: 'time', source: 'duration', x: 226, y: 380, width: 60, height: 14, fontSize: 10, align: 'right', color: MUTED },
          { type: 'seekbar', x: 46, y: 398, width: 240, height: 8 },
          { type: 'volume', x: 108, y: 484, width: 138, height: 8 },
          { type: 'playlist', x: 44, y: 102, width: 244, height: 200 },
        ],
        overlays: [
          { name: 'cover', x: 69, y: 106, width: 194, height: 194, source: 'track.cover', html: '<div class="cover-fallback"></div>' },
        ],
      };
    },
    manifest: {
      id: 'io.github.krocon.onyx',
      name: 'Onyx',
      description: 'A milled black-aluminium Hi-Res player with gold trim, an OLED screen that switches between the playlist and album cover art, and a touch deck.',
      theme: theme(
        {
          background: '#111214',
          surface: '#18191c',
          surfaceRaised: '#26282d',
          foreground: FG,
          muted: MUTED,
          accent: GOLD,
          accentContrast: '#141108',
          border: '#383b42',
          ok: '#78db9e',
          danger: '#ff948c',
          focus: GOLD,
        },
        HELVETICA,
        4,
        'Menlo, Consolas, monospace',
      ),
    },
    keywords: ['walkman', 'dap', 'hi-res', 'black', 'gold', 'dark', 'cover', 'oled', 'skeuomorphic'],
    width: 332,
    height: 590,
    titleBar: '#111214',
    pad: 0,
  };
}

// ---- "Master": classic 1970s Hi-Fi 3001/74 stereo open-reel tape recorder

const MASTER_SOURCE = join(ROOT, 'prompts', 'tonbandgeraet', 'flac-commander-tonbandgeraet-skin.png');

function prepareMasterAssets(work) {
  const orig = decodePng(readFileSync(MASTER_SOURCE));
  const W = orig.width;
  const H = orig.height;
  const chassis = cutoutWhiteBg(MASTER_SOURCE, 1004, 0, 42, 1492);
  const get = (img, x, y) => {
    const cx = Math.max(0, Math.min(W - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(H - 1, Math.round(y)));
    const i = (cy * W + cx) * 4;
    return [img.pixels[i], img.pixels[i + 1], img.pixels[i + 2], img.pixels[i + 3]];
  };
  const set = (img, x, y, r, g, b, a = 255) => {
    const i = (y * W + x) * 4;
    img.pixels[i] = r;
    img.pixels[i + 1] = g;
    img.pixels[i + 2] = b;
    img.pixels[i + 3] = a;
  };

  // 1. Extract the two authentic photorealistic reel center hubs (dark left hub + bright orange FLAC right hub)
  const extractHubDisc = (cx, cy, R, file) => {
    const sz = Math.ceil(R * 2) + 4;
    const half = sz / 2;
    const disc = { width: sz, height: sz, pixels: Buffer.alloc(sz * sz * 4, 0) };
    for (let y = 0; y < sz; y++) {
      for (let x = 0; x < sz; x++) {
        const dx = x + 0.5 - half;
        const dy = y + 0.5 - half;
        const r = Math.hypot(dx, dy);
        if (r > R + 1.5) continue;
        const [cr, cg, cb] = get(orig, cx + dx, cy + dy);
        const a = r > R - 1.5 ? Math.max(0, (R + 0.5 - r) / 2) : 1;
        const p = (y * sz + x) * 4;
        disc.pixels[p] = cr;
        disc.pixels[p + 1] = cg;
        disc.pixels[p + 2] = cb;
        disc.pixels[p + 3] = Math.round(a * 255);
      }
    }
    writeFileSync(join(work, file), cut(disc, 0, 0, sz, sz, true));
  };
  extractHubDisc(355, 421, 74, 'hub-left.png');
  extractHubDisc(882, 424, 88, 'hub-right.png');

  // 2. Reconstruct horizontal brushed steel faceplate behind both open reels (leaving the lower black head cover intact!)
  const steelColor = (x, y, cx, cy, R) => {
    const h1 = (((y * 2654435761) >>> 24) % 11) - 5;
    const h2 = ((((y >> 1) * 1597334677) >>> 24) % 7) - 3;
    const gradX = -10 * ((x - 620) / 700);
    const gradY = -14 * ((y - 420) / 420);
    const r = Math.hypot(x - cx, y - cy);
    const shade = r < R ? -8 * (1 - 0.3 * (r / R)) : 0;
    const base = 196 + gradX + gradY + shade + h1 * 0.75 + h2 * 0.55;
    return [
      Math.max(0, Math.min(255, Math.round(base + 3))),
      Math.max(0, Math.min(255, Math.round(base - 1))),
      Math.max(0, Math.min(255, Math.round(base - 8))),
    ];
  };
  // Head cover trapezoid starts around y=648..768, x=402..846; stay above y=645 around the head cover!
  const clearReelBay = (cx, cy, R) => {
    for (let y = Math.floor(cy - R - 4); y <= Math.ceil(cy + R + 4); y++) {
      for (let x = Math.floor(cx - R - 4); x <= Math.ceil(cx + R + 4); x++) {
        // Keep the top chrome lamp bar (y < 190) and bottom black FLAC COMMANDER head cover (y > 642 && x > 400 && x < 845)
        if (y < 165 || (y > 642 && x > 400 && x < 848)) continue;
        const r = Math.hypot(x - cx, y - cy);
        if (r <= R + 3) {
          const [sr, sg, sb] = steelColor(x, y, cx, cy, R);
          const f = Math.min(1, Math.max(0, (R + 3 - r) / 5));
          const o = get(chassis, x, y);
          set(chassis, x, y, Math.round(o[0] * (1 - f) + sr * f), Math.round(o[1] * (1 - f) + sg * f), Math.round(o[2] * (1 - f) + sb * f), chassis.pixels[(y * W + x) * 4 + 3]);
        }
      }
    }
  };
  clearReelBay(355, 421, 240);
  clearReelBay(882, 424, 250);

  // 3. Clean out the static "0 0 0" digits inside the mechanical tape counter drum (x=681..758, y=886..928, below "TAPE COUNTER")
  for (let y = 886; y <= 928; y++) {
    const ny = (y - 907) / 21;
    const v = Math.round(14 + 14 * (1 - ny * ny));
    for (let x = 681; x <= 758; x++) {
      set(chassis, x, y, v, v, v, 255);
    }
  }

  writeFileSync(join(work, 'chassis.png'), cut(chassis, 0, 0, W, H, true));
}

function masterSkin() {
  const k = 600 / 1450; // exact 600px width across body x=42..1492 -> flush 20..620!
  const ox = 20 - 42 * k;
  const oy = 6 - 33 * k;
  const faceW = 1536 * k;
  const faceH = 1024 * k;
  const sx = (x) => Math.round(ox + x * k);
  const sy = (y) => Math.round(oy + y * k);
  const box = (x1, y1, x2, y2) => ({ x: sx(x1), y: sy(y1), width: Math.max(12, sx(x2) - sx(x1)), height: Math.max(12, sy(y2) - sy(y1)) });
  const round = (cx, cy, d) => box(cx - d / 2, cy - d / 2, cx + d / 2, cy + d / 2);
  const AMBER = '#f0a83a';
  const FG = '#f2ece1';
  const MUTED = '#b4aba0';

  return {
    folder: 'master',
    losslessWebpBackground: true,
    prepare(work) {
      prepareMasterAssets(work);
      const url = (name) => `url('${pathToFileURL(join(work, name)).href}')`;
      const key = (action, icon, at, look, more = {}) => button(action, icon, at.x - 2, at.y - 2, at.width + 4, at.height + 4, look, more);

      const leftC = [sx(355), sy(421)];
      const rightC = [sx(882), sy(424)];
      const reelBox = 202;
      const reelHalf = reelBox / 2;
      const packBox = 178;
      const packHalf = packBox / 2;

      const spokeReelHtml = (hubImg, hubSize, dark) => `
        <div class="acrylic-reel ${dark ? 'smoked' : 'clear'}">
          <i class="sp s0"><span>FLAC</span></i>
          <i class="sp s1"></i>
          <i class="sp s2"></i>
          <div class="hub-img" style="width:${hubSize}px;height:${hubSize}px;margin:${-hubSize / 2}px 0 0 ${-hubSize / 2}px;background-image:${url(hubImg)}"></div>
        </div>`;

      return {
        ...this,
        css: `
          body {
            background: linear-gradient(180deg, #1f1d1b 0%, #171614 420px, #191816 100%);
            font-family: ${HELVETICA};
          }
          .chassis {
            position: absolute;
            left: ${ox.toFixed(2)}px;
            top: ${oy.toFixed(2)}px;
            width: ${faceW.toFixed(2)}px;
            height: ${faceH.toFixed(2)}px;
            background: ${url('chassis.png')} 0 0 / 100% 100% no-repeat;
            filter: drop-shadow(0 6px 14px rgba(0,0,0,.65)) drop-shadow(0 2px 3px rgba(0,0,0,.45));
          }
          .master-tape {
            position: absolute;
            inset: 0;
            border-radius: 50%;
            background:
              repeating-radial-gradient(circle, #331f13 0 1px, #492e1d 1px 2px, #29180e 2px 3px);
            -webkit-mask: radial-gradient(circle, transparent 0 30px, #000 30.5px);
            mask: radial-gradient(circle, transparent 0 30px, #000 30.5px);
            box-shadow: inset 0 0 12px rgba(0,0,0,.55);
          }
          .acrylic-reel {
            position: absolute;
            inset: 0;
            border-radius: 50%;
            border: 4px solid rgba(255,255,255,.52);
            box-shadow:
              inset 0 0 0 1.5px rgba(255,255,255,.72),
              inset 0 0 0 6px rgba(255,255,255,.1),
              0 0 0 1px rgba(0,0,0,.35);
          }
          .acrylic-reel.smoked {
            background: radial-gradient(circle, transparent 0 70%, rgba(255,255,255,.08) 92%, rgba(255,255,255,.22) 100%);
          }
          .acrylic-reel.clear {
            border-color: rgba(255,244,220,.65);
            background: radial-gradient(circle, transparent 0 70%, rgba(255,236,196,.1) 92%, rgba(255,240,206,.28) 100%);
          }
          .acrylic-reel .sp {
            position: absolute;
            left: 50%;
            top: 50%;
            width: 24px;
            height: 92px;
            margin-left: -12px;
            margin-top: -92px;
            transform-origin: 50% 100%;
            border-radius: 3px;
            background: linear-gradient(90deg, rgba(255,255,255,.16), rgba(255,255,255,.46) 50%, rgba(255,255,255,.14));
            box-shadow: inset 0 0 0 1px rgba(255,255,255,.48), 0 0 2px rgba(0,0,0,.32);
          }
          .acrylic-reel.smoked .sp {
            background: linear-gradient(90deg, rgba(40,42,46,.32), rgba(140,145,152,.38) 50%, rgba(30,32,36,.32));
          }
          .acrylic-reel .sp.s0 { transform: rotate(-68deg); }
          .acrylic-reel .sp.s1 { transform: rotate(52deg); }
          .acrylic-reel .sp.s2 { transform: rotate(172deg); }
          .acrylic-reel .sp span {
            position: absolute;
            left: 2px;
            right: 2px;
            top: 18px;
            padding: 6px 0;
            text-align: center;
            border-radius: 2px;
            background: linear-gradient(#d8cfbe, #bcae98);
            box-shadow: inset 0 0 0 1px rgba(0,0,0,.35);
            font: 700 7px ${HELVETICA};
            letter-spacing: .08em;
            color: #1c1a18;
            writing-mode: vertical-rl;
            transform: rotate(180deg);
          }
          .acrylic-reel .hub-img {
            position: absolute;
            left: 50%;
            top: 50%;
            border-radius: 50%;
            background-size: 100% 100%;
            background-repeat: no-repeat;
            box-shadow: 0 2px 5px rgba(0,0,0,.45);
          }
          .vu-hand {
            position: absolute;
            left: 50%;
            top: 2px;
            width: 1.8px;
            height: 36px;
            margin-left: -0.9px;
            background: linear-gradient(180deg, #b82418, #1a1512 45%);
            filter: drop-shadow(0 1px 1px rgba(0,0,0,.5));
          }
          .hot { inset: 2px !important; border-radius: 4px; color: rgba(242,236,225,.85); }
          .hot.round { border-radius: 50%; }
          .hot.skins-knob svg { width: 12px; height: 12px; color: rgba(28,26,24,.75); }
          .hover .hot {
            backdrop-filter: brightness(1.22) saturate(1.1);
            box-shadow: 0 0 0 1.5px rgba(240,168,58,.8), 0 0 6px rgba(240,168,58,.4);
          }
          .pressed .hot {
            backdrop-filter: brightness(.76);
            box-shadow: inset 0 2px 4px rgba(0,0,0,.6);
          }
          .active .hot {
            backdrop-filter: brightness(1.15);
            box-shadow: 0 0 0 2px ${AMBER}, 0 0 8px 1px rgba(240,168,58,.7);
          }
          .active .hot.green {
            box-shadow: 0 0 0 2px #7ce072, 0 0 8px 1px rgba(124,224,114,.7);
          }
          .dock {
            position: absolute;
            left: 20px;
            top: 416px;
            width: 600px;
            height: 62px;
            border-radius: 6px;
            background: linear-gradient(180deg, #272522, #1b1917);
            box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 0 0 1px #0d0c0b, 0 2px 6px rgba(0,0,0,.45);
          }
          .micro {
            position: absolute;
            font: 700 7.5px ${HELVETICA};
            letter-spacing: .14em;
            color: ${MUTED};
          }
          ${beds('#0e0d0c', '#121110', false)}
          .well {
            border-radius: 6px;
            box-shadow: inset 0 2px 6px rgba(0,0,0,.8), 0 0 0 1px #0d0c0b, 0 1px 0 rgba(255,255,255,.07);
          }
        `,
        art: `
          <div class="chassis"></div>
          <div class="dock"></div>
          <div class="slot" style="left:30px;top:457px;width:420px;height:14px"></div>
          <div class="micro" style="left:462px;top:460px">VOL</div>
          <div class="slot" style="left:490px;top:457px;width:120px;height:14px"></div>
          <div class="well" style="left:20px;top:486px;width:600px;height:138px"></div>
        `,
        buttons: [
          // 5 black vertical piano transport levers (bottom left)
          key('player.previous', 'none', box(264, 832, 300, 958), 'hot'),
          key('player.stop', 'none', box(316, 832, 352, 958), 'hot'),
          key('player.togglePlay', 'none', box(368, 832, 405, 958), 'hot', { toggle: true }),
          key('player.next', 'none', box(420, 832, 456, 958), 'hot'),
          key('player.pause', 'none', box(472, 832, 508, 958), 'hot'),
          // MONITOR green & red rocker switches
          key('app.playlist', 'none', box(902, 850, 942, 945), 'hot green', TOGGLE),
          key('player.open', 'none', box(958, 850, 998, 945), 'hot'),
          // 4 gold-rimmed round knobs (EQ, Library, Shuffle, Repeat)
          key('window.equalizer', 'none', round(1104, 892, 68), 'hot round', TOGGLE),
          key('window.library', 'none', round(1197, 892, 68), 'hot round', TOGGLE),
          key('player.shuffle', 'none', round(1289, 892, 68), 'hot round', TOGGLE),
          key('player.repeat', 'none', round(1382, 892, 68), 'hot round', TOGGLE),
          // INPUT silver rotary knob -> Skin chooser
          key('app.skins', 'skins', round(1282, 678, 76), 'hot round skins-knob'),
        ],
        components: [
          // Live mechanical tape counter drum
          { type: 'time', source: 'position', x: sx(680), y: sy(888), width: sx(760) - sx(680), height: sy(928) - sy(888), fontSize: 10, align: 'center', color: FG },
          // Lower console info strip
          { type: 'text', source: 'track.title', x: 30, y: 421, width: 310, height: 18, fontSize: 13, color: FG },
          { type: 'spectrum', x: 348, y: 423, width: 120, height: 15, color: AMBER },
          { type: 'text', source: 'player.status', x: 474, y: 422, width: 78, height: 16, fontSize: 10, align: 'right', color: AMBER },
          { type: 'time', source: 'duration', x: 556, y: 422, width: 54, height: 16, fontSize: 12, align: 'right', color: MUTED },
          { type: 'text', source: 'track.artist', x: 30, y: 439, width: 280, height: 15, fontSize: 11, color: AMBER },
          { type: 'text', source: 'track.details', x: 320, y: 439, width: 290, height: 15, fontSize: 10, align: 'right', color: MUTED },
          { type: 'seekbar', x: 32, y: 460, width: 416, height: 8 },
          { type: 'volume', x: 492, y: 460, width: 116, height: 8 },
          { type: 'playlist', x: 24, y: 490, width: 592, height: 130 },
        ],
        packs: [
          { name: 'tape-left', x: leftC[0] - packHalf, y: leftC[1] - packHalf, width: packBox, height: packBox, from: packBox, to: 84, html: '<div class="master-tape"></div>' },
          { name: 'tape-right', x: rightC[0] - packHalf, y: rightC[1] - packHalf, width: packBox, height: packBox, from: 84, to: packBox, html: '<div class="master-tape"></div>' },
        ],
        spinners: [
          { name: 'reel-left', x: leftC[0] - reelHalf, y: leftC[1] - reelHalf, width: reelBox, height: reelBox, period: 3200, html: spokeReelHtml('hub-left.png', 62, true) },
          { name: 'reel-right', x: rightC[0] - reelHalf, y: rightC[1] - reelHalf, width: reelBox, height: reelBox, period: 3200, html: spokeReelHtml('hub-right.png', 74, false) },
        ],
        needles: [
          { name: 'pointer', x: sx(1305) - 4, y: sy(206), width: 8, height: 42, pivotX: 4, pivotY: 38, from: -34, to: 34, rest: -34, html: '<div class="vu-hand"></div>' },
        ],
      };
    },
    manifest: {
      id: 'io.github.krocon.master',
      name: 'Master',
      description: 'A 1970s brushed-steel stereo open-reel tape recorder (Hi-Fi 3001/74) with clear 3-spoke reels, an amber VU needle, a live tape counter and black piano levers.',
      theme: theme(
        {
          background: '#1c1b19',
          surface: '#121110',
          surfaceRaised: '#2a2825',
          foreground: FG,
          muted: MUTED,
          accent: AMBER,
          accentContrast: '#1c1204',
          border: '#4a453f',
          ok: '#88d47e',
          danger: '#ff8e7a',
          focus: AMBER,
        },
        HELVETICA,
        2,
        'Menlo, Consolas, monospace',
      ),
    },
    keywords: ['reel', 'tape machine', 'hi-fi', 'steel', 'amber', 'seventies', 'landscape', 'needle', 'skeuomorphic'],
    width: 640,
    height: 636,
    resize: { stretchY: 556 },
    titleBar: '#1f1d1b',
    pad: 0,
  };
}

// ---- "Ruby": crimson-red and pearl-white 6-hole miniature Swiss reel-to-reel field recorder (nagra2)

const RUBY_SOURCE = join(ROOT, 'prompts', 'nagra2', 'flac-commander-red-reel-skin.png');

function prepareRubyAssets(work) {
  const orig = decodePng(readFileSync(RUBY_SOURCE));
  const W = orig.width;
  const H = orig.height;
  const chassis = cutoutWhiteBg(RUBY_SOURCE, 998, 52, 60, 1480);
  const get = (img, x, y) => {
    const cx = Math.max(0, Math.min(W - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(H - 1, Math.round(y)));
    const i = (cy * W + cx) * 4;
    return [img.pixels[i], img.pixels[i + 1], img.pixels[i + 2], img.pixels[i + 3]];
  };
  const set = (img, x, y, r, g, b, a = 255) => {
    const i = (y * W + x) * 4;
    img.pixels[i] = r;
    img.pixels[i + 1] = g;
    img.pixels[i + 2] = b;
    img.pixels[i + 3] = a;
  };

  // 1. Lift the upper green ribbed side wheel on the left edge (x=42..66, y=194..425)
  const dialBox = [42, 194, 24, 232];
  writeFileSync(join(work, 'side-dial.png'), cut(chassis, dialBox[0], dialBox[1], dialBox[2], dialBox[3], true));
  for (let y = 192; y < 428; y++) {
    for (let x = 0; x < 62; x++) chassis.pixels[(y * W + x) * 4 + 3] = 0;
  }

  // 2. Extract both 6-hole reels (crimson red left, pearl white right) with exact anti-aliased circular cutouts
  const extractReel = (cx, cy, R, holes, file) => {
    const sz = Math.ceil(R * 2) + 8;
    const half = sz / 2;
    const x0 = Math.round(cx - half);
    const y0 = Math.round(cy - half);
    const reel = { width: sz, height: sz, pixels: Buffer.alloc(sz * sz * 4, 0) };
    for (let ly = 0; ly < sz; ly++) {
      for (let lx = 0; lx < sz; lx++) {
        const gx = x0 + lx;
        const gy = y0 + ly;
        const r = Math.hypot(gx - cx, gy - cy);
        if (r > R + 1.5) continue;
        let a = 1;
        if (r > R - 1.5) a = Math.min(a, Math.max(0, (R + 0.5 - r) / 2));
        for (const [hx, hy, hr] of holes) {
          const dh = Math.hypot(gx - hx, gy - hy) - hr;
          if (dh <= -1) {
            a = 0;
            break;
          }
          if (dh < 1) a = Math.min(a, (dh + 1) / 2);
        }
        if (a <= 0) continue;
        const [cr, cg, cb] = get(orig, gx, gy);
        const p = (ly * sz + lx) * 4;
        reel.pixels[p] = cr;
        reel.pixels[p + 1] = cg;
        reel.pixels[p + 2] = cb;
        reel.pixels[p + 3] = Math.round(a * 255);
      }
    }
    writeFileSync(join(work, file), cut(reel, 0, 0, sz, sz, true));
  };

  const redHoles = [
    [610, 404, 83.2],
    [499, 574.5, 84.0],
    [291, 550, 83.2],
    [223.5, 360, 83.2],
    [337.5, 189.5, 83.2],
    [543.5, 213, 83.2],
  ];
  const whiteHoles = [
    [1324.5, 390.5, 83.2],
    [1201, 555, 83.5],
    [1003.5, 556.5, 82.8],
    [908.5, 370, 83.5],
    [1025.5, 206, 85.5],
    [1225, 206, 83.5],
  ];
  extractReel(419, 385.5, 309, redHoles, 'reel-left.png');
  extractReel(1117, 379.5, 319, whiteHoles, 'reel-right.png');

  // 3. Reconstruct clean brushed satin aluminium deck behind both reels
  const alumColor = (x, y, cx, cy, R) => {
    const h1 = (((y * 2654435761) >>> 24) % 9) - 4;
    const h2 = ((((y >> 1) * 1597334677) >>> 24) % 5) - 2;
    const gradX = -8 * ((x - 768) / 768);
    const gradY = -10 * ((y - 360) / 500);
    const r = Math.hypot(x - cx, y - cy);
    const underShade = r < R ? -10 * (1 - 0.35 * (r / R)) : 0;
    const base = 206 + gradX + gradY + underShade + h1 * 0.7 + h2 * 0.5;
    return [
      Math.max(0, Math.min(255, Math.round(base + 1))),
      Math.max(0, Math.min(255, Math.round(base - 1))),
      Math.max(0, Math.min(255, Math.round(base - 3))),
    ];
  };
  for (const [cx, cy, R] of [
    [419, 385.5, 314],
    [1117, 379.5, 324],
  ]) {
    const yMin = Math.max(0, Math.floor(cy - R - 2));
    const yMax = Math.min(H - 1, Math.ceil(cy + R + 2));
    const xMin = Math.max(0, Math.floor(cx - R - 2));
    const xMax = Math.min(W - 1, Math.ceil(cx + R + 2));
    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) {
        const r = Math.hypot(x - cx, y - cy);
        if (r <= R) {
          const [ar, ag, ab] = alumColor(x, y, cx, cy, R);
          const f = Math.min(1, Math.max(0, (R - r) / 3.5));
          const o = get(orig, x, y);
          set(chassis, x, y, Math.round(o[0] * (1 - f) + ar * f), Math.round(o[1] * (1 - f) + ag * f), Math.round(o[2] * (1 - f) + ab * f), chassis.pixels[(y * W + x) * 4 + 3]);
        }
      }
    }
  }

  // 4. Erase the static black/red VU meter needle from the cream dial (runs from (1325,826) up-left to (1276,776))
  const nx1 = 1326;
  const ny1 = 826;
  const nx2 = 1278;
  const ny2 = 777;
  const ndx = nx2 - nx1;
  const ndy = ny2 - ny1;
  const nlen = Math.hypot(ndx, ndy);
  const ux = ndx / nlen;
  const uy = ndy / nlen;
  const pxV = -uy;
  const pyV = ux;
  for (let y = 772; y <= 832; y++) {
    for (let x = 1272; x <= 1332; x++) {
      const proj = (x - nx1) * ux + (y - ny1) * uy;
      const perp = (x - nx1) * pxV + (y - ny1) * pyV;
      if (proj >= -1 && proj <= nlen - 1 && Math.abs(perp) <= 8) {
        const s1 = get(orig, x + pxV * 11, y + pyV * 11);
        const s2 = get(orig, x - pxV * 11, y - pyV * 11);
        const mix = (perp + 8) / 16;
        const clean = [
          Math.round(s2[0] * (1 - mix) + s1[0] * mix),
          Math.round(s2[1] * (1 - mix) + s1[1] * mix),
          Math.round(s2[2] * (1 - mix) + s1[2] * mix),
        ];
        const f = Math.min(1, Math.max(0, (8 - Math.abs(perp)) / 2.2));
        const c = get(orig, x, y);
        set(chassis, x, y, Math.round(c[0] * (1 - f) + clean[0] * f), Math.round(c[1] * (1 - f) + clean[1] * f), Math.round(c[2] * (1 - f) + clean[2] * f), 255);
      }
    }
  }

  writeFileSync(join(work, 'chassis.png'), cut(chassis, 0, 0, W, H, true));
  return { dialBox };
}

function rubySkin() {
  const k = 600 / 1430; // chassis walls 50..1480 -> exact 20..620!
  const ox = 20 - 50 * k;
  const oy = 6 - 18 * k;
  const faceW = 1536 * k;
  const faceH = 1024 * k;
  const sx = (x) => ox + x * k;
  const sy = (y) => oy + y * k;
  const INK = '#191b1e';
  const RED = '#a31d16';
  const MUTED = '#464a50';

  return {
    folder: 'ruby',
    losslessWebpBackground: true,
    prepare(work) {
      const { dialBox } = prepareRubyAssets(work);
      const url = (name) => `url('${pathToFileURL(join(work, name)).href}')`;
      const dialBtn = { action: 'window.library', icon: 'none', x: 15, y: 78, width: 14, height: 100, look: 'sidedial', more: TOGGLE };
      const dialDx = (sx(dialBox[0]) - dialBtn.x).toFixed(2);
      const dialDy = (sy(dialBox[1]) - dialBtn.y).toFixed(2);
      const dialW = (dialBox[2] * k).toFixed(2);
      const dialH = (dialBox[3] * k).toFixed(2);

      const leftC = [Math.round(sx(419)), Math.round(sy(385.5))];
      const rightC = [Math.round(sx(1117)), Math.round(sy(379.5))];
      const leftReelBox = 260;
      const rightReelBox = 270;
      const packBox = 236;
      const packHalf = packBox / 2;

      return {
        ...this,
        css: `
          body {
            background:
              repeating-linear-gradient(0deg, rgba(255,255,255,.12) 0 .5px, rgba(0,0,0,.025) .5px 1px, transparent 1px 2.5px),
              linear-gradient(180deg, #dcdee0 0%, #d2d4d7 424px, #d6d8da 100%);
            font-family: ${HELVETICA};
          }
          .chassis {
            position: absolute;
            left: ${ox.toFixed(2)}px;
            top: ${oy.toFixed(2)}px;
            width: ${faceW.toFixed(2)}px;
            height: ${faceH.toFixed(2)}px;
            background: ${url('chassis.png')} 0 0 / 100% 100% no-repeat;
            filter: drop-shadow(0 5px 10px rgba(0,0,0,.32)) drop-shadow(0 1px 2px rgba(0,0,0,.28));
          }
          .ruby-tape {
            position: absolute;
            inset: 0;
            border-radius: 50%;
            background:
              radial-gradient(circle, transparent 0 42px, #0d7252 42px 46px, rgba(0,0,0,.6) 46px 47.5px, transparent 47.5px),
              repeating-radial-gradient(circle, #191817 0 1px, #2b2927 1px 2.1px, #121110 2.1px 3.1px);
            -webkit-mask: radial-gradient(circle, transparent 0 41.5px, #000 42px);
            mask: radial-gradient(circle, transparent 0 41.5px, #000 42px);
            box-shadow: inset 0 0 10px rgba(0,0,0,.5);
          }
          .vu-needle {
            position: absolute;
            left: 50%;
            top: 2px;
            width: 2.2px;
            height: 41px;
            margin-left: -1.1px;
            background: linear-gradient(180deg, #161616 0 45%, #c9251c 45% 100%);
            clip-path: polygon(32% 0%, 68% 0%, 100% 100%, 0% 100%);
            filter: drop-shadow(1px 1px 1.2px rgba(0,0,0,.45));
          }
          .btn { overflow: hidden; }
          .sidedial { inset: 0 !important; overflow: hidden; }
          .sidedial::before {
            content: '';
            position: absolute;
            left: ${dialDx}px;
            top: ${dialDy}px;
            width: ${dialW}px;
            height: ${dialH}px;
            background: ${url('side-dial.png')} 0 0 / 100% 100% no-repeat;
          }
          .hover .sidedial::before { filter: brightness(1.16) saturate(1.12); }
          .pressed .sidedial::before { transform: translateX(2px); filter: brightness(.86); }
          .active .sidedial::after {
            content: '';
            position: absolute;
            right: 0.5px;
            top: 8px;
            bottom: 8px;
            width: 2.5px;
            border-radius: 2px;
            background: #d92b22;
            box-shadow: 0 0 6px 1px rgba(217,43,34,.85);
          }
          .hw { inset: 3px !important; border-radius: 6px; color: rgba(25,27,30,.82); }
          .hw svg { width: 17px; height: 17px; filter: drop-shadow(0 .6px 0 rgba(255,255,255,.55)); }
          .hw.round { border-radius: 50%; }
          .hw.flywheel { inset: 5px !important; }
          .hw.flywheel::before {
            content: '';
            position: absolute;
            width: 24px;
            height: 24px;
            border-radius: 50%;
            background: radial-gradient(circle at 38% 34%, #f7f8f9, #d9dcdf 70%, #c8ccd0);
            box-shadow: inset 0 0 0 1px rgba(0,0,0,.12), 0 1px 1px rgba(255,255,255,.65);
          }
          .hw.flywheel svg { position: relative; z-index: 2; width: 17px; height: 17px; color: ${INK}; }
          .hw.pad { border-radius: 5px; transform: rotate(7deg); inset: 6px 5px !important; }
          .hw.pad svg { width: 15px; height: 15px; color: rgba(244,242,234,.9); filter: drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
          .hw.head1 { transform: rotate(-9deg); inset: 6px 7px !important; }
          .hw.head2 { transform: rotate(-22deg); inset: 7px 8px !important; }
          .hw.slider { inset: 4px 5px !important; border-radius: 4px; align-items: end; padding-bottom: 13px; }
          .hw.slider svg { width: 13px; height: 13px; color: rgba(25,27,30,.72); }
          .hover .hw { backdrop-filter: brightness(1.14) saturate(1.08); box-shadow: 0 0 0 1.5px rgba(255,255,255,.85), 0 0 5px 1px rgba(163,29,22,.45); }
          .hover .hw.pad { backdrop-filter: brightness(1.3); box-shadow: 0 0 0 1.5px rgba(255,255,255,.55); }
          .pressed .hw { backdrop-filter: brightness(.84); box-shadow: inset 0 1px 4px rgba(0,0,0,.35); }
          .pressed .hw svg { transform: translateY(1px); }
          .active .hw.flywheel { backdrop-filter: brightness(1.08); box-shadow: 0 0 0 2px #d92b22, 0 0 5px 1px rgba(217,43,34,.65); }
          .active .hw.flywheel svg { color: ${RED}; }
          .active .hw.slider { box-shadow: inset 0 0 0 1.5px rgba(217,43,34,.75); }
          .active .hw.slider svg { color: ${RED}; }
          .active .hw.slider::before {
            content: '';
            position: absolute;
            top: 8px;
            left: 50%;
            width: 6px;
            height: 6px;
            margin-left: -3px;
            border-radius: 50%;
            background: #e03228;
            box-shadow: 0 0 5px 1.5px rgba(224,50,40,.85);
          }
          .dock {
            position: absolute;
            left: 20px;
            top: 422px;
            width: 600px;
            height: 76px;
            border-radius: 6px;
            background:
              repeating-linear-gradient(0deg, rgba(255,255,255,.16) 0 .5px, rgba(0,0,0,.03) .5px 1px, transparent 1px 2.5px),
              linear-gradient(180deg, #e8eaec 0%, #d4d7da 100%);
            box-shadow: inset 0 1px 0 #ffffff, inset 0 -1px 0 rgba(0,0,0,.22), 0 0 0 1px #8c9197, 0 2px 5px rgba(0,0,0,.18);
          }
          .display-bar {
            position: absolute;
            left: 28px;
            top: 428px;
            width: 584px;
            height: 32px;
            border-radius: 3px;
            background: linear-gradient(180deg, #f7f5ee, #f0eee5);
            box-shadow: inset 0 1px 3px rgba(0,0,0,.28), inset 0 0 0 1px #9da2a8, 0 1px 0 #ffffff;
          }
          .micro {
            position: absolute;
            font: 700 7.5px ${HELVETICA};
            letter-spacing: .12em;
            color: ${MUTED};
            text-shadow: 0 1px 0 rgba(255,255,255,.75);
          }
          ${beds('#a8adb3', '#f4f2ea', true)}
          .well { border-radius: 6px; box-shadow: inset 0 1px 4px rgba(0,0,0,.25), 0 0 0 1px #8c9197, 0 1px 0 #ffffff; }
          .skey {
            inset: 2px !important;
            border-radius: 3px;
            color: #25292e;
            background: linear-gradient(180deg, #f7f8f9 0%, #d9dcdf 58%, #cfd3d7 100%);
            box-shadow: 0 1px 2px rgba(0,0,0,.38), 0 0 0 1px #7d838a, inset 0 1px 0 #ffffff;
          }
          .skey svg { width: 14px; height: 14px; }
          .skey.led svg { margin-top: 4px; }
          .skey.led::before {
            content: '';
            position: absolute;
            top: 3px;
            left: 50%;
            width: 12px;
            height: 2.5px;
            margin-left: -6px;
            border-radius: 2px;
            background: #9aa0a6;
            box-shadow: inset 0 1px 1px rgba(0,0,0,.45);
          }
          .hover .skey { color: #000; background: linear-gradient(180deg, #ffffff 0%, #e4e7ea 60%, #dadde0 100%); }
          .pressed .skey { background: linear-gradient(180deg, #c6cacf 0%, #dce0e3 100%); box-shadow: 0 0 0 1px #6e747b, inset 0 2px 3px rgba(0,0,0,.32); }
          .pressed .skey svg { transform: translateY(1px); }
          .active .skey { color: ${RED}; box-shadow: 0 1px 2px rgba(0,0,0,.38), 0 0 0 1px ${RED}, inset 0 1px 0 #ffffff; }
          .active .skey.led::before { background: #e03228; box-shadow: 0 0 5px 1px rgba(224,50,40,.8); }
        `,
        art: `
          <div class="chassis"></div>
          <div class="dock"></div>
          <div class="display-bar"></div>
          <div class="slot" style="left:28px;top:472px;width:268px;height:14px"></div>
          <div class="micro" style="left:304px;top:475px">VOL</div>
          <div class="slot" style="left:328px;top:472px;width:96px;height:14px"></div>
          <div class="well" style="left:20px;top:506px;width:600px;height:140px"></div>
        `,
        buttons: [
          button('player.open', 'none', 34, 308, 56, 56, 'hw round'),
          button('player.stop', 'stop', 126, 326, 72, 50, 'hw pad'),
          button('player.previous', 'previous', 216, 309, 64, 68, 'hw head1'),
          button('player.next', 'next', 292, 289, 66, 68, 'hw head2'),
          button('player.togglePlay', 'play', 422, 297, 60, 60, 'hw round flywheel', PLAY),
          button('window.equalizer', 'equalizer', 303, 40, 34, 118, 'hw slider', TOGGLE),
          button(dialBtn.action, dialBtn.icon, dialBtn.x, dialBtn.y, dialBtn.width, dialBtn.height, dialBtn.look, dialBtn.more),
          button('player.repeat', 'repeat', 432, 465, 42, 28, 'skey led', TOGGLE),
          button('player.shuffle', 'shuffle', 478, 465, 42, 28, 'skey led', TOGGLE),
          button('app.playlist', 'list', 524, 465, 42, 28, 'skey led', TOGGLE),
          button('app.skins', 'skins', 570, 465, 42, 28, 'skey'),
        ],
        components: [
          { type: 'text', source: 'track.title', x: 34, y: 430, width: 340, height: 16, fontSize: 13, color: INK },
          { type: 'spectrum', x: 382, y: 431, width: 84, height: 14, color: RED },
          { type: 'time', source: 'position', x: 472, y: 430, width: 64, height: 16, fontSize: 13, align: 'right', color: INK },
          { type: 'time', source: 'duration', x: 542, y: 430, width: 64, height: 16, fontSize: 13, align: 'right', color: MUTED },
          { type: 'text', source: 'track.artist', x: 34, y: 445, width: 224, height: 14, fontSize: 11, color: RED },
          { type: 'text', source: 'track.details', x: 262, y: 445, width: 170, height: 14, fontSize: 10, align: 'right', color: MUTED },
          { type: 'text', source: 'player.status', x: 438, y: 445, width: 168, height: 14, fontSize: 10, align: 'right', color: '#14622b' },
          { type: 'seekbar', x: 30, y: 475, width: 264, height: 8 },
          { type: 'volume', x: 330, y: 475, width: 92, height: 8 },
          { type: 'playlist', x: 24, y: 510, width: 592, height: 132 },
        ],
        packs: [
          { name: 'tape-left', source: 'playlist.position', x: leftC[0] - packHalf, y: leftC[1] - packHalf, width: packBox, height: packBox, from: packBox, to: 104, html: '<div class="ruby-tape"></div>' },
          { name: 'tape-right', source: 'playlist.position', x: rightC[0] - packHalf, y: rightC[1] - packHalf, width: packBox, height: packBox, from: 104, to: packBox, html: '<div class="ruby-tape"></div>' },
        ],
        spinners: [
          { name: 'reel-left', x: leftC[0] - leftReelBox / 2, y: leftC[1] - leftReelBox / 2, width: leftReelBox, height: leftReelBox, period: 3200, html: `<div style="position:absolute;inset:0;background:${url('reel-left.png')} center / 100% 100% no-repeat"></div>` },
          { name: 'reel-right', x: rightC[0] - rightReelBox / 2, y: rightC[1] - rightReelBox / 2, width: rightReelBox, height: rightReelBox, period: 3200, html: `<div style="position:absolute;inset:0;background:${url('reel-right.png')} center / 100% 100% no-repeat"></div>` },
        ],
        needles: [
          { name: 'pointer', source: 'player.level', x: Math.round(sx(1339)) - 5, y: Math.round(sy(842)) - 44, width: 10, height: 48, pivotX: 5, pivotY: 44, from: -46, to: 46, rest: -46, html: '<div class="vu-needle"></div>' },
        ],
      };
    },
    manifest: {
      id: 'io.github.krocon.ruby',
      name: 'Ruby',
      description: 'A brushed-aluminium miniature reel-to-reel recorder with crimson-red and pearl-white 6-hole reels, a red-tipped live VU meter needle and mechanical transport controls.',
      theme: theme(
        {
          background: '#d6d8da',
          surface: '#f4f2ea',
          surfaceRaised: '#ffffff',
          foreground: INK,
          muted: MUTED,
          accent: RED,
          accentContrast: '#ffffff',
          border: '#7d838a',
          ok: '#14622b',
          danger: RED,
          focus: '#145299',
        },
        HELVETICA,
        2,
        'Menlo, Consolas, monospace',
      ),
    },
    keywords: ['reel', 'tape machine', 'red', 'white', 'aluminium', 'light', 'meter', 'needle', 'landscape', 'skeuomorphic'],
    width: 640,
    height: 658,
    resize: { stretchY: 576 },
    titleBar: '#dcdee0',
    pad: 0,
  };
}

// ---- "Memo": retro cream & pebble-leather portable shoebox cassette recorder with 5 tactile piano keys (cplayer)

const MEMO_SOURCE = join(ROOT, 'prompts', 'cplayer', 'flac-commander-cplayer-skin.png');

function prepareMemoAssets(work) {
  const orig = decodePng(readFileSync(MEMO_SOURCE));
  const W = orig.width;
  const H = orig.height;
  const chassis = { width: W, height: H, pixels: Buffer.from(orig.pixels) };
  const get = (img, x, y) => {
    const cx = Math.max(0, Math.min(W - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(H - 1, Math.round(y)));
    const i = (cy * W + cx) * 4;
    return [img.pixels[i], img.pixels[i + 1], img.pixels[i + 2], img.pixels[i + 3]];
  };
  const set = (img, x, y, r, g, b, a = 255) => {
    const i = (y * W + x) * 4;
    img.pixels[i] = r;
    img.pixels[i + 1] = g;
    img.pixels[i + 2] = b;
    img.pixels[i + 3] = a;
  };

  // 1. Erase baked-in placeholder label texts ("24-Feb-2021-10:59:55.flac" & "00:03") preserving paper shading & glass glare
  const erasePaper = (x1, x2, y1, y2, leftRefX, rightRefX) => {
    for (let y = y1; y <= y2; y++) {
      const cL = get(orig, leftRefX, y);
      const cR = get(orig, rightRefX, y);
      for (let x = x1; x <= x2; x++) {
        const t = (x - x1) / Math.max(1, x2 - x1);
        const r = Math.round(cL[0] * (1 - t) + cR[0] * t);
        const g = Math.round(cL[1] * (1 - t) + cR[1] * t);
        const b = Math.round(cL[2] * (1 - t) + cR[2] * t);
        const edge = Math.min(x - x1, x2 - x, y - y1, y2 - y);
        const f = edge < 3 ? (edge + 1) / 4 : 1;
        const o = get(orig, x, y);
        set(chassis, x, y, Math.round(o[0] * (1 - f) + r * f), Math.round(o[1] * (1 - f) + g * f), Math.round(o[2] * (1 - f) + b * f), 255);
      }
    }
  };
  erasePaper(406, 920, 187, 232, 386, 936);
  erasePaper(588, 722, 248, 286, 560, 745);

  // 2. Extract both 6-tooth cassette hubs (annular ring r=18..61, keeping fixed center chrome pins stationary)
  const hubSize = 128;
  const half = hubSize / 2;
  for (const h of [
    { file: 'hub-left.png', cx: 404.8, cy: 418.4, angle: Math.PI / 6 },
    { file: 'hub-right.png', cx: 906.1, cy: 417.7, angle: 0 },
  ]) {
    const img = { width: hubSize, height: hubSize, pixels: Buffer.alloc(hubSize * hubSize * 4, 0) };
    const cos = Math.cos(h.angle);
    const sin = Math.sin(h.angle);
    for (let y = 0; y < hubSize; y++) {
      for (let x = 0; x < hubSize; x++) {
        const dx = x + 0.5 - half;
        const dy = y + 0.5 - half;
        const r = Math.hypot(dx, dy);
        if (r > 62.5 || r < 16.5) continue;
        const rx = dx * cos - dy * sin;
        const ry = dx * sin + dy * cos;
        const [cr, cg, cb] = get(orig, 906.1 + rx, 417.7 + ry);
        let a = 1;
        if (r > 60) a = Math.min(a, Math.max(0, (62 - r) / 2));
        if (r < 19) a = Math.min(a, Math.max(0, (r - 17) / 2));
        const p = (y * hubSize + x) * 4;
        img.pixels[p] = cr;
        img.pixels[p + 1] = cg;
        img.pixels[p + 2] = cb;
        img.pixels[p + 3] = Math.round(a * 255);
      }
    }
    writeFileSync(join(work, h.file), cut(img, 0, 0, hubSize, hubSize, true));
    for (let y = Math.floor(h.cy - 62); y <= Math.ceil(h.cy + 62); y++) {
      for (let x = Math.floor(h.cx - 62); x <= Math.ceil(h.cx + 62); x++) {
        const r = Math.hypot(x - h.cx, y - h.cy);
        if (r > 19 && r < 60) {
          const f = Math.min(1, Math.min(r - 19, 60 - r) / 2.5);
          const o = get(chassis, x, y);
          set(chassis, x, y, Math.round(o[0] * (1 - f) + 18 * f), Math.round(o[1] * (1 - f) + 20 * f), Math.round(o[2] * (1 - f) + 22 * f), 255);
        }
      }
    }
  }

  // 3. Clear central tape window interior (x=514..796, y=354..484) to brushed satin silver cavity
  for (let y = 354; y <= 484; y++) {
    const hG = (((y * 2654435761) >>> 24) % 7) - 3;
    for (let x = 514; x <= 796; x++) {
      const nx = (x - 655) / 140;
      const ny = (y - 419) / 65;
      const glow = Math.exp(-(nx * nx * 1.6 + ny * ny * 1.4));
      const vShade = 1 - 0.36 * ny * ny - (ny < -0.68 ? (-ny - 0.68) * 0.9 : 0);
      const base = Math.round(Math.max(48, Math.min(220, (124 + 68 * glow) * vShade)));
      const f = Math.min(1, Math.min(y - 354, 484 - y) / 4, Math.min(x - 514, 796 - x) / 4);
      const o = get(orig, x, y);
      set(chassis, x, y, Math.round(o[0] * (1 - f) + (base + hG) * f), Math.round(o[1] * (1 - f) + (base + hG) * f), Math.round(o[2] * (1 - f) + (base + 2 + hG) * f), 255);
    }
  }

  writeFileSync(join(work, 'chassis.png'), cut(chassis, 0, 0, W, H, false));
}

function memoSkin() {
  const k = 440 / 1312; // full-bleed 440 × 402 shoebox pebble-leather cassette deck
  const faceW = 440;
  const faceH = Math.round(1199 * k); // 402
  const sx = (x) => Math.round(x * k);
  const sy = (y) => Math.round(y * k);
  const box = (x1, y1, x2, y2) => ({ x: sx(x1), y: sy(y1), width: Math.max(12, sx(x2) - sx(x1)), height: Math.max(12, sy(y2) - sy(y1)) });
  const INK = '#16181a';
  const MUTED = '#4a4e52';
  const RED = '#9e1c18';

  return {
    folder: 'memo',
    losslessWebpBackground: true,
    prepare(work) {
      prepareMemoAssets(work);
      const url = (name) => `url('${pathToFileURL(join(work, name)).href}')`;
      const leftC = [sx(404.8), sy(418.4)];
      const rightC = [sx(906.1), sy(417.7)];
      const hubBox = 42;
      const hubHalf = hubBox / 2;
      const packs = cassettePacks({ x: sx(514), y: sy(354), width: sx(796) - sx(514), height: sy(484) - sy(354), radius: 2 }, [leftC, rightC], 216, 108).map((p) => ({
        ...p,
        html: '<div class="memo-tape"></div>',
      }));
      const pkey = (action, icon, x1, x2, look, more = {}) => {
        const b = box(x1, 862, x2, 1112);
        return button(action, icon, b.x, b.y, b.width, b.height, look, more);
      };

      return {
        ...this,
        css: `
          body {
            background:
              radial-gradient(circle, rgba(255,255,255,.045) .6px, transparent 1px) 0 0 / 3px 3px,
              radial-gradient(circle, rgba(0,0,0,.4) .6px, transparent 1px) 1.5px 1.5px / 3px 3px,
              linear-gradient(180deg, #2b2d2f 0%, #232527 402px, #2b2d2f 100%);
            font-family: ${HELVETICA};
          }
          .chassis {
            position: absolute;
            left: 0;
            top: 0;
            width: ${faceW}px;
            height: ${faceH}px;
            background: ${url('chassis.png')} 0 0 / 100% 100% no-repeat;
            box-shadow: 0 2px 6px rgba(0,0,0,.75);
          }
          .memo-tape {
            position: absolute;
            inset: 0;
            border-radius: 50%;
            background: repeating-radial-gradient(circle, #3d281b 0 1px, #513726 1px 2.1px, #312016 2.1px 3.1px);
            -webkit-mask: radial-gradient(circle, transparent 0 36px, #000 36.5px);
            mask: radial-gradient(circle, transparent 0 36px, #000 36.5px);
          }
          /* Tape window glass with iconic white progress arrow */
          .memo-glass {
            position: absolute;
            inset: 0;
            background:
              linear-gradient(124deg, rgba(255,255,255,.16) 0 55%, transparent 55.4%),
              linear-gradient(180deg, rgba(0,0,0,.44) 0%, transparent 22%, transparent 80%, rgba(0,0,0,.32) 100%);
          }
          .memo-glass svg {
            position: absolute;
            left: 16px;
            bottom: 5px;
            width: 62px;
            height: 14px;
            color: rgba(255,255,255,.88);
            filter: drop-shadow(0 1px 1px rgba(0,0,0,.55));
          }
          /* Backlit vintage pale-silver DUR counter LCD pill (dark ink = WCAG AA on light surface!) */
          .dur-lcd {
            position: absolute;
            left: ${sx(978)}px;
            top: ${sy(683)}px;
            width: ${sx(1190) - sx(978)}px;
            height: ${sy(747) - sy(683)}px;
            border-radius: 9px;
            background: linear-gradient(180deg, #e2e6df 0%, #d4dad1 100%);
            box-shadow: inset 0 1px 4px rgba(0,0,0,.5), 0 0 0 2px #16181a;
          }
          /* Sculpted tactile piano keys */
          .pkey { inset: 1px !important; border-radius: 4px; color: rgba(242,240,234,.75); }
          .pkey svg { width: 16px; height: 16px; margin-top: -8px; filter: drop-shadow(0 1px 1px rgba(0,0,0,.65)); }
          .hover .pkey {
            backdrop-filter: brightness(1.16);
            color: #ffffff;
            box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.35);
          }
          .pressed .pkey {
            backdrop-filter: brightness(.78);
            box-shadow: inset 0 4px 10px rgba(0,0,0,.65);
          }
          .pressed .pkey svg { transform: translateY(3px); }
          .active .pkey {
            backdrop-filter: brightness(.92);
            color: #ff9a92;
            box-shadow: inset 0 3px 0 #e0362b, inset 0 4px 8px rgba(0,0,0,.55);
          }
          /* Top-left perforated metal speaker grille -> EQ */
          .grille-btn { inset: 2px !important; border-radius: 7px; }
          .hover .grille-btn { backdrop-filter: brightness(1.12); box-shadow: 0 0 0 1.5px rgba(255,255,255,.7); }
          .pressed .grille-btn { backdrop-filter: brightness(.85); }
          .active .grille-btn { box-shadow: 0 0 0 2px #c8251e, 0 0 6px rgba(200,37,30,.6); }
          /* Sleek cream console strip below the pebble-leather deck */
          .console {
            position: absolute;
            left: 14px;
            top: 408px;
            width: 412px;
            height: 62px;
            border-radius: 6px;
            background: linear-gradient(180deg, #efeee7 0%, #dedcd3 100%);
            box-shadow: inset 0 1px 0 #ffffff, 0 0 0 1px #141618, 0 2px 5px rgba(0,0,0,.45);
          }
          .micro { position: absolute; font: 700 7px ${HELVETICA}; letter-spacing: .12em; color: ${MUTED}; }
          ${beds('#b8b6ad', '#ecebe4', true)}
          .well { border-radius: 6px; box-shadow: inset 0 1px 4px rgba(0,0,0,.35), 0 0 0 1px #141618; }
          .mkey {
            inset: 1.5px !important;
            border-radius: 3px;
            color: #202224;
            background: linear-gradient(180deg, #f8f7f2 0%, #dcdad1 100%);
            box-shadow: 0 1px 1.5px rgba(0,0,0,.4), 0 0 0 1px #8a887f, inset 0 1px 0 #ffffff;
          }
          .mkey svg { width: 12px; height: 12px; }
          .mkey.led svg { margin-top: 3px; }
          .mkey.led::before {
            content: '';
            position: absolute;
            top: 2.5px;
            left: 50%;
            width: 10px;
            height: 2px;
            margin-left: -5px;
            border-radius: 1px;
            background: #a09e95;
          }
          .hover .mkey { background: linear-gradient(180deg, #ffffff 0%, #e7e5dc 100%); }
          .pressed .mkey { background: linear-gradient(180deg, #cbc9c0 0%, #e0ded5 100%); box-shadow: 0 0 0 1px #6e6c64, inset 0 1px 3px rgba(0,0,0,.3); }
          .active .mkey { color: ${RED}; box-shadow: 0 1px 1.5px rgba(0,0,0,.4), 0 0 0 1px ${RED}, inset 0 1px 0 #ffffff; }
          .active .mkey.led::before { background: #d4261f; box-shadow: 0 0 4px rgba(212,38,31,.8); }
        `,
        art: `
          <div class="chassis"></div>
          <div class="dur-lcd"></div>
          <div class="console"></div>
          <div class="slot" style="left:22px;top:415px;width:214px;height:13px"></div>
          <div class="micro" style="left:322px;top:418px">VOL</div>
          <div class="slot" style="left:344px;top:415px;width:74px;height:13px"></div>
          <div class="well" style="left:14px;top:478px;width:412px;height:136px"></div>
        `,
        buttons: [
          // 5 big sculpted tactile piano keys (REC=open, PLAY, STOP, REW=prev, LOAD=next)
          pkey('player.open', 'open', 118, 320, 'pkey'),
          pkey('player.togglePlay', 'play', 340, 538, 'pkey', PLAY),
          pkey('player.stop', 'stop', 558, 756, 'pkey'),
          pkey('player.previous', 'previous', 776, 974, 'pkey'),
          pkey('player.next', 'next', 992, 1192, 'pkey'),
          // Top-left perforated metal speaker grille -> Equalizer
          button('window.equalizer', 'none', sx(150), sy(690), sx(268) - sx(150), sy(796) - sy(690), 'grille-btn', TOGGLE),
          // 5 cream micro-keys in the console strip
          button('player.repeat', 'repeat', 22, 437, 34, 26, 'mkey led', TOGGLE),
          button('player.shuffle', 'shuffle', 59, 437, 34, 26, 'mkey led', TOGGLE),
          button('window.library', 'library', 96, 437, 34, 26, 'mkey led', TOGGLE),
          button('app.playlist', 'list', 347, 437, 34, 26, 'mkey led', TOGGLE),
          button('app.skins', 'skins', 384, 437, 34, 26, 'mkey'),
        ],
        components: [
          // White cassette paper label readouts (above & below the black rule)
          { type: 'text', source: 'track.title', x: 84, y: 63, width: 300, height: 16, fontSize: 12, align: 'center', color: INK },
          { type: 'text', source: 'track.artist', x: 84, y: 82, width: 176, height: 14, fontSize: 10, color: MUTED },
          { type: 'time', source: 'position', x: 262, y: 82, width: 58, height: 14, fontSize: 11, align: 'center', color: INK },
          { type: 'text', source: 'player.status', x: 322, y: 82, width: 62, height: 14, fontSize: 9, align: 'right', color: RED },
          // Backlit DUR counter LCD pill
          { type: 'time', source: 'duration', x: sx(982), y: sy(686), width: sx(1186) - sx(982), height: sy(744) - sy(686), fontSize: 12, align: 'center', color: INK },
          // Console strip controls
          { type: 'seekbar', x: 24, y: 418, width: 210, height: 7 },
          { type: 'spectrum', x: 244, y: 415, width: 70, height: 13, color: RED },
          { type: 'volume', x: 346, y: 418, width: 70, height: 7 },
          { type: 'text', source: 'track.details', x: 134, y: 442, width: 208, height: 16, fontSize: 10, align: 'center', color: MUTED },
          { type: 'playlist', x: 18, y: 482, width: 404, height: 128 },
        ],
        packs,
        spinners: [
          { name: 'hub-left', x: leftC[0] - hubHalf, y: leftC[1] - hubHalf, width: hubBox, height: hubBox, period: 2600, html: `<div style="position:absolute;inset:0;background:${url('hub-left.png')} center / 100% 100% no-repeat"></div>` },
          { name: 'hub-right', x: rightC[0] - hubHalf, y: rightC[1] - hubHalf, width: hubBox, height: hubBox, period: 2600, html: `<div style="position:absolute;inset:0;background:${url('hub-right.png')} center / 100% 100% no-repeat"></div>` },
        ],
        overlays: [
          {
            name: 'window-glass',
            x: sx(512),
            y: sy(352),
            width: sx(798) - sx(512),
            height: sy(486) - sy(352),
            html: '<div class="memo-glass"><svg viewBox="0 0 64 14"><path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M2 5h42V2l17 5-17 5V9H2z"/></svg></div>',
          },
        ],
      };
    },
    manifest: {
      id: 'io.github.krocon.memo',
      name: 'Memo',
      description: 'A retro cream and pebble-leather shoebox cassette recorder with five sculpted piano keys, spinning hubs, a backlit duration counter and a paper cassette label.',
      theme: theme(
        {
          background: '#dcdad1',
          surface: '#ecebe4',
          surfaceRaised: '#ffffff',
          foreground: INK,
          muted: MUTED,
          accent: RED,
          accentContrast: '#ffffff',
          border: '#7d7b73',
          ok: '#18632d',
          danger: RED,
          focus: '#145299',
        },
        HELVETICA,
        2,
        'Menlo, Consolas, monospace',
      ),
    },
    keywords: ['cassette', 'shoebox', 'piano keys', 'cream', 'leather', 'red', 'retro', 'skeuomorphic'],
    width: 440,
    height: 626,
    resize: { stretchY: 546 },
    titleBar: '#2b2d2f',
    pad: 0,
  };
}

const DESIGNS = [hifi, neon, tape, vinyl, panel, reelDeck, recorder, deck, walk, meter, ferro, mixtape, systemSkin, consoleSkin, dial, pocket, beat, stripe, amp, magnet, studio, crimson, mono, wheel, nano, silver, lever, keysSkin, split, patch, chromeSkin, switchSkin, gauge, ember, click, classic, radar, needleSkin, dub, ...(existsSync(CRYSTAL_SOURCE) ? [crystalSkin()] : []), ...(existsSync(FIELD_SOURCE) ? [fieldSkin()] : []), ...(existsSync(LINEAR_SOURCE) ? [linearSkin()] : []), ...(existsSync(ONYX_SOURCE) ? [onyxSkin()] : []), ...(existsSync(MASTER_SOURCE) ? [masterSkin()] : []), ...(existsSync(RUBY_SOURCE) ? [rubySkin()] : []), ...(existsSync(MEMO_SOURCE) ? [memoSkin()] : [])];

// ---------------------------------------------------------------- rendering

const BASE_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; overflow: hidden; }
  body { position: relative; }
  .btn { position: absolute; }
  .face { position: absolute; display: grid; place-items: center; }
  .wound { position: absolute; inset: 0; border-radius: 50%; background: repeating-radial-gradient(circle, #4a2f1f 0 1.5px, #3a2417 1.5px 3px); }
  svg { display: block; }
`;

function page(design, state, extra = '') {
  const buttons = design.buttons
    .map((b) => {
      // a state a button does not have looks like its normal one
      const shown = state === 'active' && !b.toggle ? 'normal' : state;
      const icon = shown === 'active' && b.activeIcon ? b.activeIcon : b.icon;
      const p = design.pad;
      return `<div class="btn ${shown}" style="left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px">
        <div class="face ${b.look}" style="inset:${p}px">${ICON[icon]}</div></div>`;
    })
    .join('\n');
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
    body { width: ${design.width}px; height: ${design.height}px; }
    ${design.css}</style>${design.art}${state === 'none' ? '' : buttons}${extra}`;
}

/** What the app draws on top: close enough to judge a design, not a copy of the app's CSS. */
function inUse(design) {
  const t = design.manifest.theme;
  const sample = {
    'track.title': 'When In Rome (I Do As The Romans Do)',
    'track.artist': 'Barbra Streisand',
    'track.details': 'FLAC · 44.1 kHz · 16 bit',
    'player.status': 'Playing',
    position: '1:24',
    duration: '3:00',
  };
  const box = (c) => `left:${c.x}px;top:${c.y}px;width:${c.width}px;height:${c.height}px;`;
  const parts = design.components.map((c) => {
    if (c.type === 'text' || c.type === 'time') {
      const font = c.type === 'time' ? t.fontMono : t.fontFamily;
      return `<p class="m" style="${box(c)}line-height:${c.height}px;font-size:${c.fontSize}px;color:${c.color};text-align:${c.align ?? 'left'};font-family:${font.replaceAll('"', "'")};font-variant-numeric:tabular-nums">${sample[c.source]}</p>`;
    }
    if (c.type === 'seekbar' || c.type === 'volume') {
      return `<div class="m" style="${box(c)}background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius}px">
        <div style="position:absolute;left:${c.type === 'volume' ? 60 : 44}%;top:-1px;bottom:-1px;width:10px;background:${t.accent};border:1px solid ${t.accentContrast};border-radius:${t.radius}px"></div></div>`;
    }
    if (c.type === 'spectrum') {
      const bars = Array.from({ length: 24 }, (_, i) => {
        const h = 18 + Math.round(78 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.45)));
        return `<i style="flex:1;height:${h}%;background:${c.color}"></i>`;
      }).join('');
      return `<div class="m" style="${box(c)}display:flex;align-items:flex-end;gap:2px">${bars}</div>`;
    }
    if (c.type === 'playlist') {
      const rows = ['Absent Minded Me', 'When In Rome (I Do As The Romans Do)', 'Fine And Dandy', 'Supper Time', 'Will He Like Me', 'How Does The Wine Taste', "I'm All Smiles", 'Autumn', 'My Lord And Master']
        .map(
          (title, i) =>
            `<div style="display:flex;gap:8px;padding:3px 6px;${i === 1 ? `color:${t.accent};font-weight:600` : ''}"><span style="color:${i === 1 ? t.accent : t.muted};width:18px;text-align:right">${i + 1}.</span><span style="flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Barbra Streisand – ${title}</span><span style="color:${i === 1 ? t.accent : t.muted}">3:0${i}</span></div>`,
        )
        .join('');
      return `<div class="m" style="${box(c)}overflow:hidden;font-size:12px;color:${t.foreground};font-family:${t.fontFamily.replaceAll('"', "'")}">${rows}</div>`;
    }
    return '';
  });
  return `<style>.m { position: absolute; margin: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }</style>${parts.join('\n')}`;
}

/** A needle as it lies in the window, turned by `angle` degrees around its pivot. */
function needleHtml(n, angle) {
  const origin = n.pivotX === undefined ? '50% 50%' : `${n.pivotX}px ${n.pivotY}px`;
  return `<div style="position:absolute;left:${n.x}px;top:${n.y}px;width:${n.width}px;height:${n.height}px;transform-origin:${origin};transform:rotate(${angle}deg)">${n.html}</div>`;
}

function screenshot(html, width, height, scale, work, transparent = false) {
  const source = join(work, 'page.html');
  const target = join(work, 'shot.png');
  writeFileSync(source, html);
  execFileSync(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${join(work, 'profile')}`,
      `--force-device-scale-factor=${scale}`,
      `--window-size=${width},${height}`,
      ...(transparent ? ['--default-background-color=00000000'] : []),
      `--screenshot=${target}`,
      pathToFileURL(source).href,
    ],
    { stdio: 'ignore' },
  );
  return readFileSync(target);
}

// ---------------------------------------------------------------- PNG: read, cut, write

function decodePng(buffer) {
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const colourType = body[9];
      if (body[8] !== 8 || (colourType !== 2 && colourType !== 6) || body[12] !== 0) {
        throw new Error('unexpected PNG flavour from the browser');
      }
      channels = colourType === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      data.push(body);
    }
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(width * height * 4, 255);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = previous[i];
      const c = i >= channels ? previous[i - channels] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = (line[i] + add) & 255;
    }
    for (let x = 0; x < width; x++) {
      line.copy(pixels, (y * width + x) * 4, x * channels, x * channels + channels);
    }
    previous = line;
  }
  return { width, height, pixels };
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function chunk(type, body) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  body.copy(out, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + body.length; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + body.length);
  return out;
}

/** Cuts a rectangle out of a decoded picture and writes it as a PNG, opaque unless `alpha`. */
function cut(image, x, y, width, height, alpha = false) {
  const n = alpha ? 4 : 3;
  const raw = Buffer.alloc(height * (width * n + 1));
  for (let row = 0; row < height; row++) {
    const line = row * (width * n + 1);
    // filter "sub": smooth artwork packs far better than unfiltered
    raw[line] = 1;
    for (let col = 0; col < width; col++) {
      const from = ((y + row) * image.width + x + col) * 4;
      for (let k = 0; k < n; k++) {
        const left = col > 0 ? image.pixels[from - 4 + k] : 0;
        raw[line + 1 + col * n + k] = (image.pixels[from + k] - left) & 255;
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, alpha ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * The colour of the top edge of a picture as `#rrggbb`: the middle one, by brightness, of a
 * row just below any bevel. A texture or a gradient gives its typical colour, not a mixture.
 */
function topEdgeColour(image) {
  const row = 3 * SCALE;
  const colours = Array.from({ length: image.width }, (_, x) => {
    const at = (row * image.width + x) * 4;
    return [image.pixels[at], image.pixels[at + 1], image.pixels[at + 2]];
  }).sort((a, b) => a[0] * 2 + a[1] * 7 + a[2] - (b[0] * 2 + b[1] * 7 + b[2]));
  return `#${colours[colours.length >> 1].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------- one skin

function build(design, mockDir) {
  const work = mkdtempSync(join(tmpdir(), 'fc-skin-'));
  if (design.prepare) design = design.prepare(work);
  const out = design.out ?? join(ROOT, 'skins', design.folder);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'assets'), { recursive: true });
  const shot = (state, extra, scale = SCALE) =>
    decodePng(screenshot(page(design, state, extra), design.width, design.height, scale, work));
  const whole = (image) => cut(image, 0, 0, image.width, image.height);

  const background = shot('none');
  const bgPng = join(out, 'assets/background.png');
  writeFileSync(bgPng, whole(background));
  let backgroundFile = 'assets/background.png';
  if (design.losslessWebpBackground && CWEBP) {
    execFileSync(CWEBP, ['-quiet', '-lossless', '-z', '9', bgPng, '-o', join(out, 'assets/background.webp')]);
    rmSync(bgPng);
    backgroundFile = 'assets/background.webp';
  }
  // the title bar takes the colour of the top edge of the body, unless the design names one
  const titleBar = design.titleBar ?? topEdgeColour(background);

  // without its track list a skin ends just above it (unless the list lives inside the screen)
  const list = design.noCollapse ? null : design.components.find((c) => c.type === 'playlist');
  const collapsedHeight = list ? list.y - 8 : null;

  const states = {};
  for (const state of ['normal', 'hover', 'pressed', 'active']) {
    states[state] = shot(state);
  }
  const components = design.components.map((c) => ({ ...c }));
  const buttons = design.buttons.map((b) => {
    const name = b.action.split('.')[1].replace('togglePlay', 'play');
    const files = {};
    for (const state of ['normal', 'hover', 'pressed', ...(b.toggle ? ['active'] : [])]) {
      const file = `assets/${name}${state === 'normal' ? '' : `-${state}`}.png`;
      const png = cut(states[state], b.x * SCALE, b.y * SCALE, b.width * SCALE, b.height * SCALE);
      writeFileSync(join(out, file), png);
      files[state] = file;
    }
    return { type: 'button', action: b.action, x: b.x, y: b.y, width: b.width, height: b.height, states: files };
  });

  // needles and spinners move: drawn alone on nothing, upright, and cut out with transparency
  const loose = (kind) => (list) =>
    (list ?? []).map((n) => {
      const html = `${page(design, 'none').replace(design.art, '')}<style>html, body { background: none !important; box-shadow: none !important; }</style>${needleHtml(n, 0)}`;
      const image = decodePng(screenshot(html, design.width, design.height, SCALE, work, true));
      const file = `assets/${n.name}.png`;
      writeFileSync(join(out, file), cut(image, n.x * SCALE, n.y * SCALE, n.width * SCALE, n.height * SCALE, true));
      const { name, html: _, ...placed } = n;
      return { type: kind, ...placed, states: { normal: file } };
    });
  const packs = loose('pack')(design.packs);
  const spinners = loose('spinner')(design.spinners);
  // pictures that lie on top of what turns
  const overlays = loose('image')(design.overlays);
  const needles = loose('needle')(design.needles);
  const turned =
    (design.packs ?? [])
      .map((n) => {
        const c = n.clip ?? { x: 0, y: 0, width: n.width, height: n.height };
        const inset = `inset(${c.y}px ${n.width - c.x - c.width}px ${n.height - c.y - c.height}px ${c.x}px round ${c.radius ?? 0}px)`;
        return `<div style="position:absolute;left:${n.x}px;top:${n.y}px;width:${n.width}px;height:${n.height}px;clip-path:${inset}"><div style="position:absolute;inset:0;clip-path:circle(${(n.from + n.to) / 4}px at 50% 50%)">${n.html}</div></div>`;
      })
      .join('') +
    (design.spinners ?? []).map((n) => needleHtml(n, 25)).join('') +
    (design.overlays ?? []).map((n) => needleHtml(n, 0)).join('') +
    (design.needles ?? []).map((n) => needleHtml(n, (n.from + n.to) / 2)).join('');

  // the preview and the mock show the skin in use; one button is "on" to show that state too
  // the preview is large and shown small: WebP where `cwebp` is at hand, else PNG
  const previewPng = join(out, 'preview.png');
  writeFileSync(previewPng, whole(shot('normal', inUse(design) + turned)));
  let preview = 'preview.png';
  if (CWEBP) {
    execFileSync(CWEBP, ['-quiet', '-q', '82', previewPng, '-o', join(out, 'preview.webp')]);
    rmSync(previewPng);
    preview = 'preview.webp';
  }
  if (mockDir) {
    mkdirSync(mockDir, { recursive: true });
    writeFileSync(join(mockDir, `${design.folder}.png`), whole(shot('active', inUse(design) + turned)));
  }

  const manifest = {
    formatVersion: 1,
    ...design.manifest,
    version: '1.0.0',
    author: 'FLAC Commander',
    preview: 'preview.png',
    windows: {
      player: {
        layout: 'absolute',
        width: design.width,
        height: design.height,
        background: backgroundFile,
        titleBar,
        ...(collapsedHeight ? { collapsedHeight } : {}),
        resize: design.resize ?? MORE[design.folder]?.resize,
        components: [...packs, ...spinners, ...overlays, ...components.filter((c) => c.type !== 'playlist'), ...buttons, ...components.filter((c) => c.type === 'playlist'), ...needles],
      },
    },
  };
  // id, name and description first: the order a reader expects
  const { id, name, description, theme } = design.manifest;
  const ordered = { formatVersion: 1, id, name, version: '1.0.0', author: 'FLAC Commander', description, keywords: design.keywords ?? MORE[design.folder]?.keywords, preview, theme, windows: manifest.windows };
  writeFileSync(join(out, 'skin.json'), `${JSON.stringify(ordered, null, 2)}\n`);
  rmSync(work, { recursive: true, force: true });
  console.log(`${design.out ? 'local-skins' : 'skins'}/${design.folder}: ${buttons.length} buttons, ${design.width} × ${design.height}`);
}

// ---------------------------------------------------------------- a skin from a photograph
//
//   node scripts/make-designer-skins.mjs --photo PICTURE.jpg
//
// builds "Nano 2" in two orientations from a photograph of the machine (1200 × 797, seen from
// above, reels on) into local-skins/, each also packed as .fcskin to import. The photograph is
// the face; its own parts are the keys, cut from it and lit when touched; the left reel and
// the right hub turn. Nothing of this is committed: the picture is not ours to publish.

function photoSkin(photo, portrait) {
  const PHOTO = [1200, 797];
  const k = 0.5;
  const picture = portrait ? join(dirname(photo), 'photo-portrait.jpg') : photo;
  if (portrait) {
    execFileSync('sips', ['-r', '90', photo, '--out', picture], { stdio: 'ignore' });
  }
  const [faceWidth, faceHeight] = portrait ? [PHOTO[1] * k, PHOTO[0] * k] : [PHOTO[0] * k, PHOTO[1] * k];
  const width = Math.floor(faceWidth);
  const y0 = Math.floor(faceHeight);
  const image = `url("${pathToFileURL(picture).href}")`;
  // a box in pixels of the photograph as it was taken → CSS pixels in this orientation
  const box = (x, y, w, h) => {
    const [bx, by, bw, bh] = portrait ? [PHOTO[1] - y - h, x, h, w] : [x, y, w, h];
    return { x: Math.round(bx * k), y: Math.round(by * k), width: Math.round(bw * k), height: Math.round(bh * k) };
  };
  const round = (cx, cy, w, h = w) => box(cx - w / 2, cy - h / 2, w, h);
  const grow = (b, by = 3) => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by });
  const key = (action, at, look, more = {}) => {
    const b = grow(at);
    return button(action, 'none', b.x, b.y, b.width, b.height, look, more);
  };
  const cutOut = (name, at, period) => ({
    name,
    ...at,
    period,
    html: `<div style="position:absolute;inset:0;background:${image} ${-at.x}px ${-at.y}px / ${faceWidth}px ${faceHeight}px no-repeat;clip-path:ellipse(50% 50% at 50% 50%)"></div>`,
  });
  const listY = y0 + 72;
  return {
    folder: portrait ? 'nano2-portrait' : 'nano2',
    out: join(ROOT, 'local-skins', portrait ? 'nano2-portrait' : 'nano2'),
    manifest: {
      id: portrait ? 'local.nano2-portrait' : 'local.nano2',
      name: portrait ? 'Nano 2 (upright)' : 'Nano 2',
      description: 'The miniature tape recorder as a photograph: its own parts are the keys, the reel turns.',
      theme: theme({ background: '#d6d8da', surface: '#f3f1ea', surfaceRaised: '#ffffff', foreground: '#1b1d20', muted: '#44484d', accent: '#a31d16', accentContrast: '#ffffff', border: '#7c8188', ok: '#0b5a2b', danger: '#8f1d16', focus: '#1f5fbf' }, HELVETICA, 2),
    },
    keywords: ['reel', 'photograph', 'steel', 'miniature', portrait ? 'upright' : 'landscape'],
    width,
    height: listY + 158,
    resize: { stretchY: listY + 75 },
    titleBar: '#f2f2f2',
    pad: 3,
    css: `
      body { background: ${image} 0 0 / ${faceWidth}px ${faceHeight}px no-repeat, #d6d8da; font-family: ${HELVETICA}; }
      .info { position: absolute; left: 0; top: ${y0}px; width: 100%; height: 64px; background: linear-gradient(#eceded, #cfd1d4); box-shadow: inset 0 1px 0 #fff, 0 -1px 0 rgba(0,0,0,.25), 0 1px 0 rgba(0,0,0,.2); }
      ${beds('#9aa0a6', '#f3f1ea', true)}
      .hot { border-radius: 5px; } .hot.round { border-radius: 50%; }
      .hover .hot { backdrop-filter: brightness(1.2) saturate(1.15); box-shadow: 0 0 0 1.5px rgba(255,255,255,.9), 0 0 7px 2px rgba(255,255,255,.55); }
      .pressed .hot { backdrop-filter: brightness(.76); box-shadow: 0 0 0 1.5px rgba(0,0,0,.35); }
      .active .hot { backdrop-filter: brightness(1.08); box-shadow: 0 0 0 2px #ff3b30, 0 0 9px 3px rgba(255,59,48,.65); }
    `,
    art: `<div class="info"></div>
      <div class="slot" style="left:10px;top:${y0 + 45}px;width:${width - 148}px;height:14px"></div>
      <div class="slot" style="left:${width - 120}px;top:${y0 + 45}px;width:110px;height:14px"></div>
      <div class="well" style="left:8px;top:${listY}px;width:${width - 16}px;height:150px"></div>`,
    buttons: [
      // the parts of the machine, by what they are in the photograph
      key('player.togglePlay', round(213, 592, 92), 'hot round', { toggle: true }), // the white knob "on"
      key('player.stop', round(283, 545, 44), 'hot round'), // the small red knob
      key('player.open', box(318, 565, 84, 75), 'hot'), // the black block
      key('player.previous', box(455, 548, 73, 102), 'hot'), // the first head cover
      key('player.next', box(580, 520, 80, 100), 'hot'), // the second head cover
      key('app.skins', round(826, 576, 84), 'hot round'), // the capstan
      key('player.repeat', round(772, 520, 54), 'hot round', TOGGLE), // the brass post
      key('player.shuffle', round(207, 490, 44), 'hot round', TOGGLE), // the grey post
      key('window.equalizer', round(622, 285, 46), 'hot round', TOGGLE), // the guide between the reels
      key('app.playlist', round(990, 612, 118), 'hot round', TOGGLE), // the meter
    ],
    components: [
      { type: 'text', source: 'track.title', x: 12, y: y0 + 4, width: width - 134, height: 22, fontSize: 14, color: '#1b1d20' },
      { type: 'time', source: 'position', x: width - 116, y: y0 + 2, width: 104, height: 26, fontSize: 19, align: 'right', color: '#1b1d20' },
      { type: 'text', source: 'track.artist', x: 12, y: y0 + 25, width: width - 200, height: 16, fontSize: 11, color: '#a31d16' },
      { type: 'text', source: 'player.status', x: width - 182, y: y0 + 26, width: 80, height: 14, fontSize: 10, align: 'right', color: '#44484d' },
      { type: 'time', source: 'duration', x: width - 96, y: y0 + 27, width: 84, height: 14, fontSize: 11, align: 'right', color: '#44484d' },
      { type: 'seekbar', x: 12, y: y0 + 48, width: width - 152, height: 8 },
      { type: 'volume', x: width - 118, y: y0 + 48, width: 106, height: 8 },
      { type: 'playlist', x: 12, y: listY + 4, width: width - 24, height: 142 },
    ],
    spinners: [cutOut('reel', round(395, 326, 410, 388), 3200), cutOut('hub', round(848, 312, 116, 112), 3200)],
  };
}

// ---- a pocket recorder from a photograph (492 × 800, seen from the front)
//
//   node scripts/make-designer-skins.mjs --recorder PICTURE
//
// The photograph is the machine; its display is painted over and shows the track, the time,
// the level and both sliders; its own keys are the keys. Built into local-skins/, never
// committed.

function recorderPhotoSkin(photo) {
  const PHOTO = [492, 800];
  const k = 0.8;
  const cropLeft = 22;
  const cropRight = 22;
  const [faceWidth, faceHeight] = [PHOTO[0] * k, PHOTO[1] * k];
  const width = Math.floor(faceWidth) - cropLeft - cropRight;
  const y0 = Math.floor(faceHeight);
  const image = `url("${pathToFileURL(photo).href}")`;
  const box = (x, y, w, h) => ({ x: Math.round(x * k) - cropLeft, y: Math.round(y * k), width: Math.round(w * k), height: Math.round(h * k) });
  const round = (cx, cy, w, h = w) => box(cx - w / 2, cy - h / 2, w, h);
  const key = (action, at, look, more = {}) => button(action, 'none', at.x - 3, at.y - 3, at.width + 6, at.height + 6, look, more);
  // the display, in pixels of the photograph
  const lcd = box(106, 297, 256, 181);
  const bar = box(106, 440, 256, 38);
  const on = (x, y, w, h) => box(106 + x, 297 + y, w, h);
  const INK = '#15171a';
  const listY = y0 + 4;
  return {
    folder: 'recorder-pcm',
    out: join(ROOT, 'local-skins', 'recorder-pcm'),
    manifest: {
      id: 'io.github.krocon.recorder-pcm',
      name: 'Recorder (photo)',
      description: 'A pocket recorder as a photograph: its display shows the track, its own keys are the keys.',
      theme: theme({ background: '#ffffff', surface: '#d7dbde', surfaceRaised: '#eceff1', foreground: INK, muted: '#474c52', accent: INK, accentContrast: '#d7dbde', border: '#5d636a', ok: '#0b5a2b', danger: '#8f1d16', focus: '#1f5fbf' }, '"Helvetica Neue", "Arial Narrow", Arial, sans-serif', 1, '"Helvetica Neue", "Arial Narrow", Arial, sans-serif'),
    },
    keywords: ['recorder', 'photograph', 'pocket', 'display', 'upright'],
    width,
    height: listY + 156,
    resize: { stretchY: listY + 75 },
    titleBar: '#ffffff',
    pad: 3,
    css: `
      body { background: ${image} ${-cropLeft}px 0 / ${faceWidth}px ${faceHeight}px no-repeat, #fff; font-family: "Helvetica Neue", Arial, sans-serif; }
      .lcd { position: absolute; left: ${lcd.x}px; top: ${lcd.y}px; width: ${lcd.width}px; height: ${lcd.height}px; border-radius: 2px;
        background: linear-gradient(#dde1e4, #cfd4d8); box-shadow: inset 0 0 6px rgba(0,0,0,.25); }
      .lcdbar { position: absolute; left: ${bar.x}px; top: ${bar.y}px; width: ${bar.width}px; height: ${bar.height}px; border-radius: 0 0 2px 2px; background: linear-gradient(#444b56, #353b45); }
      .lr { position: absolute; left: ${on(4, 2, 0, 0).x}px; font: 700 7px "Helvetica Neue", Arial, sans-serif; color: ${INK}; }
      .well { position: absolute; border-radius: 4px; background: #d7dbde; box-shadow: inset 0 1px 3px rgba(0,0,0,.35); }
      .hot { border-radius: 5px; } .hot.round { border-radius: 50%; }
      .hover .hot { backdrop-filter: brightness(1.45) saturate(1.1); box-shadow: 0 0 0 1.5px rgba(255,255,255,.8), 0 0 7px 2px rgba(255,255,255,.4); }
      .pressed .hot { backdrop-filter: brightness(.7); box-shadow: 0 0 0 1.5px rgba(255,255,255,.3); }
      .active .hot { backdrop-filter: brightness(1.25); box-shadow: 0 0 0 2px #ff3b30, 0 0 9px 3px rgba(255,59,48,.7); }
    `,
    art: `<div class="lcd"></div><div class="lcdbar"></div>
      <div class="lr" style="top:${on(0, 5, 0, 0).y}px">L</div><div class="lr" style="top:${on(0, 19, 0, 0).y}px">R</div>
      <div class="well" style="left:6px;top:${listY}px;width:${width - 12}px;height:150px"></div>`,
    buttons: [
      // the keys of the machine, by what is printed on or beside them
      key('player.togglePlay', round(162, 587, 50), 'hot round', { toggle: true }), // ▶ in the middle
      key('player.previous', box(100, 568, 38, 38), 'hot'), // ⏮
      key('player.next', box(186, 568, 38, 38), 'hot'), // ⏭
      key('player.pause', round(290, 550, 54), 'hot round'), // PAUSE
      key('player.open', round(357, 550, 54), 'hot round'), // REC: takes files in
      key('player.stop', round(290, 623, 54), 'hot round'), // STOP
      key('app.playlist', round(357, 623, 50), 'hot round', TOGGLE), // T-MARK: the track list
      key('player.repeat', round(100, 548, 40), 'hot round', TOGGLE), // F1
      key('player.shuffle', round(225, 548, 40), 'hot round', TOGGLE), // F2
      key('app.skins', round(100, 625, 40), 'hot round'), // HOME/BACK
      key('window.equalizer', round(225, 625, 40), 'hot round', TOGGLE), // OPTION
    ],
    components: [
      { type: 'spectrum', ...on(14, 4, 116, 26), color: INK },
      { type: 'text', source: 'player.status', ...on(140, 6, 108, 20), fontSize: 11, align: 'right', color: INK },
      { type: 'time', source: 'position', ...on(8, 40, 240, 44), fontSize: 30, align: 'right', color: INK },
      { type: 'time', source: 'duration', ...on(150, 86, 98, 18), fontSize: 11, align: 'right', color: INK },
      { type: 'text', source: 'track.title', ...on(8, 104, 240, 22), fontSize: 13, color: INK },
      { type: 'seekbar', ...on(8, 129, 240, 9) },
      // on the light part of the display, beside the duration: the dark bar below is no ground for ink
      { type: 'text', source: 'track.artist', ...on(8, 86, 140, 18), fontSize: 11, color: INK },
      { type: 'volume', ...on(158, 156, 90, 9) },
      { type: 'playlist', x: 10, y: listY + 4, width: width - 20, height: 142 },
    ],
  };
}

// ---- a miniature reel-to-reel recorder from photographs cut apart (seen from above)
//
//   node scripts/make-designer-skins.mjs --nagra FOLDER
//
// FOLDER holds the machine without reels and without the pointer of its meter (1958 × 1286,
// cut out), both reels and the pointer as pictures of their own, and nagra_masse.txt with
// where each of them lies (docs/design/TODO_nagra). The machine is the face; both reels turn,
// the tape goes from the left reel to the right one, the pointer of the meter shows the
// position and can be dragged; parts of the machine are the keys. Built into local-skins/,
// never committed: the photographs are not ours to publish.

function nagraSkin(folder) {
  const PHOTO = [1958, 1286];
  const width = 640;
  const margin = 12;
  const k = (width - 2 * margin) / PHOTO[0];
  const [faceWidth, faceHeight] = [PHOTO[0] * k, PHOTO[1] * k];
  const y0 = Math.ceil(faceHeight) + 2 * margin;
  // single quotes: the pictures are also named inside style="…" attributes
  const url = (name) => `url('${pathToFileURL(join(folder, name)).href}')`;
  // a point of the photograph of the machine → CSS pixels of the window
  const at = (x, y) => [margin + x * k, margin + y * k];
  const box = (x, y, w, h) => ({ x, y, width: w, height: h });
  const round = (cx, cy, w, h = w) => box(Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
  const key = (action, b, look, more = {}) => button(action, 'none', b.x - 3, b.y - 3, b.width + 6, b.height + 6, look, more);
  const picture = (name) => `<div style="position:absolute;inset:0;background:${url(name)} center / 100% 100% no-repeat"></div>`;

  // the reels: centre in the photograph, size of the picture of the reel (nagra_masse.txt)
  const reel = (name, file, cx, cy, size) => {
    const [x, y] = at(cx, cy);
    const side = Math.round(size * k);
    return { name, ...round(Math.floor(x) + (side % 2) / 2, Math.floor(y) + (side % 2) / 2, side), period: 3200, html: picture(file) };
  };
  const left = reel('reel-left', 'nagra_spule_rot.png', 547.1, 470.2, 872);
  const right = reel('reel-right', 'nagra_spule_silber.png', 1508.5, 471.0, 868);
  // the tape: a ring around the hub (radius 133 in the photograph), wound up to radius 258,
  // with the green core of the reel as its innermost turns
  const hub = Math.round(133 * k);
  const wound = `<div style="position:absolute;inset:0;border-radius:50%;
    background: radial-gradient(circle, transparent 0 ${hub}px, #1c8f76 ${hub}px ${hub + 3.5}px, transparent ${hub + 4}px), repeating-radial-gradient(circle, #1b1715 0 1px, #2b2421 1px 2px);
    -webkit-mask: radial-gradient(circle, transparent 0 ${hub - 0.5}px, #000 ${hub}px); mask: radial-gradient(circle, transparent 0 ${hub - 0.5}px, #000 ${hub}px)"></div>`;
  const pack = (name, r, full, empty, toRight) => {
    const side = full + ((r.width - full) % 2);
    const inset = (r.width - side) / 2;
    return { name, x: r.x + inset, y: r.y + inset, width: side, height: side, from: toRight ? empty : side, to: toRight ? side : empty, html: wound };
  };
  const full = Math.round(2 * 258 * k);
  const empty = 2 * hub + 12;
  // the pointer: its picture is 109 × 113 with the pivot at 102, 106; the pivot lies at 1785, 1122
  const [px, py] = at(1785, 1122).map(Math.round);
  const pivot = [33, 34];
  const pointer = {
    name: 'pointer',
    x: px - pivot[0],
    y: py - pivot[1],
    width: 36,
    height: 37,
    pivotX: pivot[0],
    pivotY: pivot[1],
    from: 0,
    to: 86,
    rest: 0,
    html: `<div style="position:absolute;left:${(pivot[0] - 102 * k).toFixed(2)}px;top:${(pivot[1] - 106 * k).toFixed(2)}px;width:${(109 * k).toFixed(2)}px;height:${(113 * k).toFixed(2)}px;background:${url('nagra_zeiger.png')} center / 100% 100% no-repeat"></div>`,
  };
  const listY = y0 + 72;
  const INK = '#1b1d20';
  const RED = '#8c1d24';
  return {
    folder: 'nagra-sn',
    out: join(ROOT, 'local-skins', 'nagra-sn'),
    manifest: {
      id: 'local.nagra-sn',
      name: 'Nagra SN',
      description: 'The miniature reel-to-reel recorder as a photograph: both reels turn, the meter shows the position, its own parts are the keys.',
      theme: theme({ background: '#d6d8da', surface: '#f3f1ea', surfaceRaised: '#ffffff', foreground: INK, muted: '#44484d', accent: RED, accentContrast: '#ffffff', border: '#7c8188', ok: '#0b5a2b', danger: '#8f1d16', focus: '#1f5fbf' }, HELVETICA, 2),
    },
    keywords: ['reel', 'photograph', 'aluminium', 'miniature', 'landscape', 'meter'],
    width,
    height: listY + 158,
    resize: { stretchY: listY + 75 },
    titleBar: '#dcdee0',
    pad: 3,
    css: `
      body { background: linear-gradient(#dcdee0, #cfd1d4 ${y0}px, #d6d8da ${y0}px); font-family: ${HELVETICA}; }
      .machine { position: absolute; left: ${margin}px; top: ${margin}px; width: ${faceWidth.toFixed(2)}px; height: ${faceHeight.toFixed(2)}px;
        background: ${url('nagra_geraet_ohne_spulen_ohne_zeiger.png')} 0 0 / 100% 100% no-repeat; filter: drop-shadow(0 2px 3px rgba(0,0,0,.4)) drop-shadow(0 5px 9px rgba(0,0,0,.22)); }
      .info { position: absolute; left: 0; top: ${y0}px; width: 100%; height: 64px; background: linear-gradient(#eceded, #cfd1d4); box-shadow: inset 0 1px 0 #fff, 0 -1px 0 rgba(0,0,0,.25), 0 1px 0 rgba(0,0,0,.2); }
      ${beds('#9aa0a6', '#f3f1ea', true)}
      .hot { border-radius: 5px; } .hot.round { border-radius: 50%; }
      .hover .hot { backdrop-filter: brightness(1.22) saturate(1.15); box-shadow: 0 0 0 1.5px rgba(255,255,255,.9), 0 0 7px 2px rgba(255,255,255,.55); }
      .pressed .hot { backdrop-filter: brightness(.76); box-shadow: 0 0 0 1.5px rgba(0,0,0,.35); }
      .active .hot { backdrop-filter: brightness(1.08); box-shadow: 0 0 0 2px #ff3b30, 0 0 9px 3px rgba(255,59,48,.65); }
    `,
    art: `<div class="machine"></div><div class="info"></div>
      <div class="slot" style="left:10px;top:${y0 + 45}px;width:${width - 148}px;height:14px"></div>
      <div class="slot" style="left:${width - 120}px;top:${y0 + 45}px;width:110px;height:14px"></div>
      <div class="well" style="left:8px;top:${listY}px;width:${width - 16}px;height:150px"></div>`,
    buttons: [
      // the parts of the machine, in CSS pixels of the window; none of them reaches under a reel
      key('player.togglePlay', round(77, 345, 48), 'hot round', { toggle: true }), // the white pinch roller
      key('player.stop', box(140, 336, 63, 44), 'hot'), // the black pad
      key('player.previous', box(223, 314, 60, 72), 'hot'), // the first head cover
      key('player.next', box(296, 296, 64, 72), 'hot'), // the second head cover
      key('player.open', box(404, 365, 50, 34), 'hot'), // the wedge below the capstan
      key('player.repeat', box(368, 290, 40, 42), 'hot', TOGGLE), // the slanted lever
      key('player.shuffle', round(513, 388, 24), 'hot round', TOGGLE), // the post at the lower edge
      key('window.equalizer', box(324, 46, 24, 116), 'hot', TOGGLE), // the slider between the reels
      key('app.skins', round(467, 335, 48), 'hot round'), // the capstan
      key('app.playlist', box(13, 361, 31, 25), 'hot', TOGGLE), // the toothed lever "REWIND & LOAD"
    ],
    components: [
      { type: 'text', source: 'track.title', x: 12, y: y0 + 4, width: width - 134, height: 22, fontSize: 14, color: INK },
      { type: 'time', source: 'position', x: width - 116, y: y0 + 2, width: 104, height: 26, fontSize: 19, align: 'right', color: INK },
      { type: 'text', source: 'track.artist', x: 12, y: y0 + 25, width: width - 200, height: 16, fontSize: 11, color: RED },
      { type: 'text', source: 'player.status', x: width - 182, y: y0 + 26, width: 80, height: 14, fontSize: 10, align: 'right', color: '#44484d' },
      { type: 'time', source: 'duration', x: width - 96, y: y0 + 27, width: 84, height: 14, fontSize: 11, align: 'right', color: '#44484d' },
      { type: 'seekbar', x: 12, y: y0 + 48, width: width - 152, height: 8 },
      { type: 'volume', x: width - 118, y: y0 + 48, width: 106, height: 8 },
      { type: 'playlist', x: 12, y: listY + 4, width: width - 24, height: 142 },
    ],
    packs: [pack('tape-left', left, full, empty, false), pack('tape-right', right, full, empty, true)],
    spinners: [left, right],
    needles: [pointer],
  };
}

if (!CHROME) {
  console.error('No Chrome found. Set CHROME=/path/to/chrome.');
  process.exit(1);
}
const mockAt = process.argv.indexOf('--mock');
const mockDir = mockAt > 0 ? process.argv[mockAt + 1] : null;
const only = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !['--mock', '--photo', '--recorder', '--nagra'].includes(all[i - 1]));
const packed = (design) => {
  build(design, mockDir);
  rmSync(`${design.out}.fcskin`, { force: true });
  execFileSync('zip', ['-qr', `${design.out}.fcskin`, '.'], { cwd: design.out });
};
const photoAt = process.argv.indexOf('--photo');
const recorderAt = process.argv.indexOf('--recorder');
const nagraAt = process.argv.indexOf('--nagra');
if (nagraAt > 0) {
  packed(nagraSkin(process.argv[nagraAt + 1]));
} else if (recorderAt > 0) {
  packed(recorderPhotoSkin(process.argv[recorderAt + 1]));
} else if (photoAt > 0) {
  // only the skins made from the photograph, each also as an archive to import
  for (const portrait of [false, true]) {
    const design = photoSkin(process.argv[photoAt + 1], portrait);
    build(design, mockDir);
    rmSync(`${design.out}.fcskin`, { force: true });
    execFileSync('zip', ['-qr', `${design.out}.fcskin`, '.'], { cwd: design.out });
  }
} else {
  for (const design of DESIGNS) {
    if (only.length === 0 || only.includes(design.folder)) {
      build(design, mockDir);
    }
  }
}
