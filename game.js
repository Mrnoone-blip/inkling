'use strict';
/* ============================================================
   INKLING - one-touch endless runner
   A drop of living ink sprinting across a world made of words.
   Tap = jump (hold = higher). Double-tap = ink-dash.
   Vanilla JS + Canvas 2D. Zero assets, zero network.
   ============================================================ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize);
resize();

const COL = {
  bg0: '#07070d', bg1: '#0e0e19',
  paper: '#f4ecdd', paperDim: 'rgba(244,236,221,0.4)',
  ink: '#5b8cff', inkHi: '#a8c1ff', red: '#e14b4b',
  faint: 'rgba(244,236,221,0.055)',
  glass: 'rgba(16,16,28,0.78)', glassEdge: 'rgba(244,236,221,0.14)',
};
const SERIF = "'Fraunces Display', Georgia, 'Times New Roman', serif";
const SANS = "'Space Grotesk', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";

/* ---------- ui motion helpers ---------- */
function springIn(t, delay) { const x = Math.max(0, t - delay); return 1 - Math.exp(-5 * x) * Math.cos(9 * x); }
function fadeIn(t, delay, dur) { return Math.max(0, Math.min(1, (t - delay) / (dur || 0.45))); }
function setTrack(px) { try { ctx.letterSpacing = px + 'px'; } catch (e) {} }
function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
function mixRgb(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function rgba(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')'; }
/* atmosphere stages: deep ink blue -> violet -> fever ember, driven by distance */
const STAGES = [
  { top: hexRgb('#07070d'), bot: hexRgb('#0e0e19'), glow: hexRgb('#5b8cff') },
  { top: hexRgb('#0d081d'), bot: hexRgb('#1b0f38'), glow: hexRgb('#8b5cf6') },
  { top: hexRgb('#190b14'), bot: hexRgb('#31131f'), glow: hexRgb('#f08030') },
];
function stageCols() {
  const t = Math.min(1, S.dist / 42000) * 2;
  const i = Math.min(1, Math.floor(t));
  const f = Math.min(1, t - i);
  const e = f * f * (3 - 2 * f);
  return {
    top: mixRgb(STAGES[i].top, STAGES[i + 1].top, e),
    bot: mixRgb(STAGES[i].bot, STAGES[i + 1].bot, e),
    glow: mixRgb(STAGES[i].glow, STAGES[i + 1].glow, e),
  };
}

// procedural paper grain, generated once
let grainPat = null;
try {
  const gc0 = document.createElement('canvas'); gc0.width = gc0.height = 128;
  const g2 = gc0.getContext('2d');
  const img = g2.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 200 + ((Math.random() * 55) | 0);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 13;
  }
  g2.putImageData(img, 0, 0);
  grainPat = ctx.createPattern(gc0, 'repeat');
} catch (e) { grainPat = null; }

/* tuning - spec numbers where the spec owns them */
const GRAV = 2100, APEX_GRAV = 0.85, FALL_CLAMP = 900;
const JUMP_V = 860, JUMP_CUT = 0.45, COYOTE = 0.10, BUFFER = 0.12;
const DASH_SPEED = 720, DASH_T = 0.22, DASH_CD = 0.40, DASH_COST = 8;
const INK_MAX = 100, RUN_DRAIN = 0.5, JUMP_COST = 3, ABSORB = 4, WORD_BONUS = 15;
const FS = 34, LETTER_H = 30;

const WORDS = ['ink','quill','verse','draft','poem','prose','rhyme','script','paper','novel',
  'story','margin','syntax','stanza','pencil','chapter','fable','lyric','scroll','tome',
  'blot','scribe','folio','sonnet','haiku','memoir','journal','doodle','footnote','epic',
  'myth','tale','saga','yarn','plot','theme','motif','irony','ode','elegy','ballad',
  'chorus','preface','glossary','vellum','parchment','inkwell','satire','ballad','refrain'];
const INTRO = ['inkling', 'runs', 'across', 'the', 'quiet', 'page'];

/* ---------- audio: procedural, soft ---------- */
let AC = null, master = null, muted = false;
try { muted = localStorage.getItem('inkling_muted') === '1'; } catch (e) {}
function audio() {
  if (!AC) {
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      master = AC.createGain(); master.gain.value = 0.13; master.connect(AC.destination);
    } catch (e) { AC = null; }
  }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(f, dur, type, vol, slideTo) {
  if (muted || !audio()) return;
  const t = AC.currentTime;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.5, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function swish() {
  if (muted || !audio()) return;
  const t = AC.currentTime, len = 0.14;
  const buf = AC.createBuffer(1, AC.sampleRate * len, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = AC.createBufferSource(); src.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.8;
  const g = AC.createGain(); g.gain.value = 0.5;
  src.connect(f); f.connect(g); g.connect(master); src.start(t);
}
const sfx = {
  jump: () => tone(320, 0.12, 'sine', 0.35, 520),
  dash: () => swish(),
  absorb: () => tone(880, 0.09, 'sine', 0.3, 1180),
  word: () => { tone(660, 0.1, 'sine', 0.3); tone(990, 0.16, 'sine', 0.25); },
  launch: () => tone(240, 0.2, 'square', 0.22, 900),
  checkpoint: () => tone(520, 0.25, 'triangle', 0.35, 780),
  death: () => tone(220, 0.5, 'sawtooth', 0.3, 60),
};

/* ---------- state ---------- */
const S = {
  mode: 'title',            // title | play | dead | over
  time: 0, slow: 0, shake: 0,
  cam: { x: 0 }, dist: 0, speed: 200,
  words: 0,                 // whole words absorbed
  deaths: 0,
  checkpoint: null,         // {x, y, used}
  score: 0, best: 0,
  hintDash: false,
};
const P = {
  x: 0, y: 0, vx: 0, vy: 0, w: 18, h: 24,
  grounded: false, coyote: 0, buffer: 0,
  dashT: 0, dashCD: 0, ink: INK_MAX,
  sx: 1, sy: 1,
};
let plats = [], floats = [], punct = [], particles = [], trail = [], popups = [], rings = [], titleParts = [];
try { S.best = parseInt(localStorage.getItem('inkling_runner_best') || '0', 10) || 0; } catch (e) {}

/* ---------- generator ---------- */
let nextX = 0, curY = 520, introI = 0, platCount = 0, prevGap = 0;
function phase() {
  const x = nextX; // generation-ahead position, not player x
  if (x < 2200) return 0;   // safe intro: flat, no gaps
  if (x < 6000) return 1;   // small gaps, gentle steps
  if (x < 12000) return 2;  // real gaps, launchers
  return 3;                 // dash gaps, everything
}
function measure(ch, size) { ctx.font = '600 ' + size + 'px ' + SERIF; return ctx.measureText(ch).width; }
function makePlat(word, x, y) {
  ctx.font = '600 ' + FS + 'px ' + SERIF;
  const p = { word, x, y, letters: [], wob: 0, wobV: 0 };
  let cx = x;
  for (const ch of word) {
    const lw = ctx.measureText(ch).width + 4;
    p.letters.push({ ch, x: cx, w: lw, top: y - LETTER_H, base: y });
    cx += lw;
  }
  p.w = cx - x;
  bakePlat(p);
  return p;
}
/* bake the word as an extruded 3D letterform plate: cast shadow, depth faces, lit face */
function bakePlat(p) {
  try {
    const BS = 2, MX = 26, MT = 56;
    const bw = p.w + MX + 40, bh = LETTER_H + MT + 46;
    const c = document.createElement('canvas');
    c.width = Math.ceil(bw * BS); c.height = Math.ceil(bh * BS);
    const b = c.getContext('2d');
    b.scale(BS, BS);
    b.font = '600 ' + FS + 'px ' + SERIF;
    // cast shadow on the page, down-right
    b.fillStyle = 'rgba(2,3,8,0.4)';
    b.shadowColor = 'rgba(2,3,8,0.55)'; b.shadowBlur = 12;
    for (const L of p.letters) b.fillText(L.ch, L.x - p.x + MX + 10, L.base - p.y + MT + 17);
    b.shadowBlur = 0;
    // extrusion, down-left, light from top-right
    for (let i = 7; i >= 1; i--) {
      b.fillStyle = rgba(mixRgb(hexRgb('#0a0f24'), hexRgb('#2c4285'), i / 7), 1);
      for (const L of p.letters) b.fillText(L.ch, L.x - p.x + MX - i * 1.6, L.base - p.y + MT + i * 2.0);
    }
    // lit face
    b.shadowColor = 'rgba(244,236,221,0.28)'; b.shadowBlur = 10;
    for (const L of p.letters) {
      b.fillStyle = p.alt ? '#f4ecdd' : 'rgba(242,234,216,0.6)';
      b.fillText(L.ch, L.x - p.x + MX, L.base - p.y + MT);
    }
    p.baked = { c, ox: MX, oy: MT };
  } catch (e) { p.baked = null; }
}
function genChunk() {
  const ph = phase();

  // height steps only happen after a real gap (you can jump them); chained ground stays level
  const oldY = curY;
  let dy = 0;
  if (ph === 1) dy = (Math.random() - 0.5) * 40;
  else if (ph === 2) dy = (Math.random() - 0.5) * 90;
  else if (ph === 3) dy = (Math.random() - 0.5) * 120;
  if (prevGap > 0) curY = Math.max(400, Math.min(560, curY + dy));
  if (ph === 0) curY = 520;
  const stepUp = Math.max(0, oldY - curY);

  // a landing strip: 1-3 adjacent word platforms, wide enough to land + react on
  const minStrip = ph === 0 ? 0 : (ph === 1 ? 180 : 240);
  let chainW = 0, stripFirst = null;
  do {
    const word = introI < INTRO.length ? INTRO[introI++] : WORDS[Math.floor(Math.random() * WORDS.length)];
    const p = makePlat(word, nextX, curY);
    p.alt = platCount % 2; // alternate word shade so boundaries read
    plats.push(p); platCount++;
    if (!stripFirst) stripFirst = p;
    chainW += p.w; nextX += p.w;
  } while (chainW < minStrip);

  // float word to absorb: letters spread along the strip at head height
  if (ph > 0 && Math.random() < 0.55) {
    const fw = WORDS[Math.floor(Math.random() * WORDS.length)];
    const fl = { word: fw, letters: [], done: false };
    const step = Math.max(28, (chainW - 20) / fw.length);
    for (let i = 0; i < fw.length; i++) {
      fl.letters.push({ ch: fw[i], x: stripFirst.x + 14 + i * step, y: stripFirst.y - 16, got: false });
    }
    floats.push(fl);
  }

  // punctuation spice
  if (ph >= 2 && Math.random() < 0.18) {
    punct.push({ kind: '!', x: stripFirst.x + chainW / 2, y: stripFirst.y - LETTER_H - 14, used: false });
  }
  if (ph >= 2 && platCount % 14 === 0) {
    punct.push({ kind: ';', x: stripFirst.x + chainW / 2, y: stripFirst.y - LETTER_H - 40 });
  }

  // gap after this strip, capped so a slow player (0.38s early jump) can always clear flat gaps;
  // up-steps eat into the gap so the total jump never exceeds reach
  const cap = Math.max(50, (0.84 - 0.38) * S.speed);
  let gap = 0;
  if (ph === 1) gap = Math.min(cap * 0.8, nextX < 2600 ? 40 + Math.random() * 8 : 40 + Math.random() * 50); // first gap trivial
  else if (ph === 2) gap = Math.min(cap * 0.85, 70 + Math.random() * 60);
  else if (ph === 3) {
    gap = Math.min(cap * 0.82, 90 + Math.random() * 70);
    if (platCount % 5 === 0 && nextX > 17000) { gap = cap * 1.55 + Math.random() * 30; S.hintDash = true; } // dash gap: beyond jump reach
  }
  if (stepUp > 0 && ph >= 1) gap = Math.max(36, gap - stepUp * 1.4);
  prevGap = gap;
  nextX += gap;
}

/* ---------- run lifecycle ---------- */
function newRun() {
  plats = []; floats = []; punct = []; particles = []; trail = []; popups = []; rings = [];
  S.flash = 0;
  nextX = 60; curY = 520; introI = 0; platCount = 0; prevGap = 0;
  P.x = 80; P.y = 470; P.vx = 0; P.vy = 0;
  P.ink = INK_MAX; P.dashT = 0; P.dashCD = 0;
  P.sx = 1; P.sy = 1; P.grounded = false; P.coyote = 0; P.buffer = 0;
  S.time = 0; S.slow = 0; S.shake = 0; S.dist = 0; S.speed = 200;
  S.words = 0; S.checkpoint = null; S.score = 0; S.hintDash = false;
  S.cam.x = 0;
  while (nextX < 60 + 4000) genChunk();
  S.mode = 'play';
}
function die() {
  if (S.mode !== 'play') return;
  S.deaths++;
  S.slow = 0.35; S.shake = 5;
  sfx.death();
  burst(P.x + P.w / 2, P.y + P.h / 2, 40, COL.ink, 260);
  if (S.checkpoint && !S.checkpoint.used) {
    S.mode = 'dead'; // revive after slow-mo
  } else {
    S.mode = 'dying'; // then game over
  }
}
function revive() {
  const c = S.checkpoint; c.used = true;
  P.x = c.x; P.y = c.y; P.vx = 0; P.vy = 0; P.ink = 50;
  P.dashT = 0; P.dashCD = 0;
  S.mode = 'play';
  particles = []; trail = [];
  popup(P.x, P.y - 30, 'checkpoint', COL.inkHi);
}
function gameOver() {
  S.score = Math.floor(S.dist / 40) + S.words * 25;
  if (S.score > S.best) { S.best = S.score; try { localStorage.setItem('inkling_runner_best', String(S.best)); } catch (e) {} }
  S.mode = 'over';
}

/* ---------- input: one thumb ---------- */
let jumpQueued = false, dashQueued = false, jumpHeld = false;
let lastTap = -1;
function tapDown() {
  audio();
  const now = performance.now();
  const dbl = lastTap > 0 && (now - lastTap) < 280;
  lastTap = now;
  if (S.mode === 'title') { newRun(); return; }
  if (S.mode === 'over') { newRun(); return; }
  if (S.mode !== 'play') return;
  jumpQueued = true; jumpHeld = true;
  if (dbl && !P.grounded) dashQueued = true; // dash is an air move; grounded double-tap just jumps again
}
function tapUp() {
  jumpHeld = false;
  if (P.vy < 0) P.vy *= JUMP_CUT;
}
window.addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key;
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') { tapDown(); e.preventDefault(); }
  else if (k === 'Shift') { if (S.mode === 'play') dashQueued = true; else tapDown(); }
  else if (k === 'm' || k === 'M') toggleMute();
  else if (k === 'r' || k === 'R') { if (S.mode === 'over' || S.mode === 'title') newRun(); }
});
window.addEventListener('keyup', e => {
  const k = e.key;
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') tapUp();
});
function muteBtnRect() { return { x: W - 46, y: 14, r: 18 }; }
canvas.addEventListener('pointerdown', e => {
  const r = canvas.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  const m = muteBtnRect();
  if ((px - m.x) ** 2 + (py - m.y) ** 2 < (m.r + 10) ** 2) { toggleMute(); return; }
  tapDown();
});
canvas.addEventListener('pointerup', tapUp);
canvas.addEventListener('pointercancel', tapUp);
function toggleMute() {
  muted = !muted;
  try { localStorage.setItem('inkling_muted', muted ? '1' : '0'); } catch (e) {}
}

/* ---------- helpers ---------- */
function burst(x, y, n, col, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.3 + Math.random() * 0.7) * (spd || 160);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.5 + Math.random() * 0.4, col, size: 2 + Math.random() * 3 });
  }
}
function popup(x, y, text, col) { popups.push({ x, y, text, col, life: 1 }); }

/* ---------- physics step (fixed 1/60) ---------- */
function step(dt) {
  S.time += dt;
  S.speed = Math.min(380, 200 + P.x * 0.008);

  // dash
  P.dashCD = Math.max(0, P.dashCD - dt);
  if (dashQueued) {
    if (P.dashCD <= 0 && P.dashT <= 0 && P.ink >= DASH_COST) {
      P.dashT = DASH_T; P.dashCD = DASH_CD;
      P.ink -= DASH_COST; P.vy = 0;
      S.shake = Math.max(S.shake, 2.5);
      S.hintDash = false;
      sfx.dash();
      burst(P.x + P.w / 2, P.y + P.h / 2, 10, COL.inkHi, 140);
    }
    dashQueued = false;
  }
  const dashing = P.dashT > 0;
  if (dashing) { P.dashT -= dt; P.vx = DASH_SPEED; P.vy = 0; }
  else P.vx = S.speed;

  // jump
  P.buffer = Math.max(0, P.buffer - dt);
  P.coyote = Math.max(0, P.coyote - dt);
  if (jumpQueued) { P.buffer = BUFFER; jumpQueued = false; }
  if (P.buffer > 0 && (P.grounded || P.coyote > 0)) {
    P.buffer = 0; P.coyote = 0; P.grounded = false;
    P.vy = -JUMP_V; P.ink -= JUMP_COST;
    P.sy = 1.3; P.sx = 0.8;
    sfx.jump();
    burst(P.x + P.w / 2, P.y + P.h, 6, COL.ink, 90);
  }

  if (!dashing) {
    const g = Math.abs(P.vy) < 120 ? GRAV * APEX_GRAV : GRAV;
    P.vy = Math.min(FALL_CLAMP, P.vy + g * dt);
  }

  const prevY = P.y;
  P.x += P.vx * dt;
  P.y += P.vy * dt;
  S.dist = Math.max(S.dist, P.x - 80);
  P.grounded = false;

  // land on letter tops
  if (P.vy >= 0) {
    for (const p of plats) {
      if (P.x + P.w < p.x || P.x > p.x + p.w) continue;
      for (const L of p.letters) {
        if (P.x + P.w > L.x + 2 && P.x < L.x + L.w - 2 &&
            prevY + P.h <= L.top + 4 && P.y + P.h >= L.top) {
          P.y = L.top - P.h; P.vy = 0;
          if (!P.grounded) {
            P.grounded = true; P.coyote = COYOTE;
            P.sy = 0.72; P.sx = 1.25;
            p.wobV += 3;
            burst(P.x + P.w / 2, P.y + P.h, 5, COL.ink, 100);
          }
        }
      }
    }
  }
  if (P.grounded) P.coyote = COYOTE;

  // ink drain
  P.ink -= RUN_DRAIN * dt;
  P.ink = Math.min(INK_MAX, P.ink);

  // absorb float letters
  for (const f of floats) {
    if (f.done) continue;
    let all = true;
    for (const L of f.letters) {
      if (L.got) continue;
      const cy = L.y - 10 + Math.sin(S.time * 2 + L.x) * 3;
      if (Math.abs(P.x + P.w / 2 - (L.x + 8)) < 26 && Math.abs(P.y + P.h / 2 - cy) < 30) {
        L.got = true; P.ink = Math.min(INK_MAX, P.ink + ABSORB);
        sfx.absorb();
        rings.push({ x: L.x + 8, y: cy, life: 0.45, maxL: 0.45, max: 30 });
        S.flash = Math.min(0.5, (S.flash || 0) + 0.08);
        burst(L.x + 8, cy, 6, COL.paper, 100);
        popup(L.x, cy - 14, '+' + ABSORB, COL.paper);
      }
      if (!L.got) all = false;
    }
    if (all) {
      f.done = true; S.words++;
      P.ink = Math.min(INK_MAX, P.ink + WORD_BONUS);
      sfx.word();
      rings.push({ x: P.x + P.w / 2, y: P.y + P.h / 2, life: 0.6, maxL: 0.6, max: 72 });
      S.flash = Math.min(0.5, (S.flash || 0) + 0.22);
      popup(P.x + P.w / 2, P.y - 20, '"' + f.word + '" +' + WORD_BONUS, COL.inkHi);
      burst(P.x + P.w / 2, P.y, 14, COL.inkHi, 160);
    }
  }

  // punctuation
  for (const c of punct) {
    const dx = P.x + P.w / 2 - c.x, dy = P.y + P.h / 2 - c.y;
    if (c.kind === '!' && !c.used && dx * dx + dy * dy < 30 * 30) {
      c.used = true;
      P.vy = -1300; P.grounded = false;
      sfx.launch();
      S.shake = Math.max(S.shake, 2);
      rings.push({ x: c.x, y: c.y, life: 0.5, maxL: 0.5, max: 54 });
      burst(c.x, c.y, 16, COL.paper, 200);
      popup(c.x, c.y - 24, '!', COL.paper);
    } else if (c.kind === ';' && !c.hit && dx * dx + dy * dy < 30 * 30) {
      c.hit = true;
      S.checkpoint = { x: c.x - 20, y: c.y - 80, used: false };
      sfx.checkpoint();
      popup(c.x, c.y - 24, 'checkpoint', COL.inkHi);
      burst(c.x, c.y, 10, COL.inkHi, 120);
    }
  }

  // death
  if (P.y > 900 || P.ink <= 0) { S.deathBy = P.ink <= 0 ? 'ink' : 'fall'; P.ink = Math.max(0, P.ink); die(); }

  // squash & stretch spring
  P.sx += (1 - P.sx) * Math.min(1, 14 * dt);
  P.sy += (1 - P.sy) * Math.min(1, 14 * dt);

  for (const p of plats) {
    p.wobV += -p.wob * 180 * dt - p.wobV * 8 * dt;
    p.wob += p.wobV * dt;
  }

  // trail, particles, popups
  if (P.grounded || dashing) {
    trail.push({ x: P.x + P.w / 2, y: P.y + P.h - 2, life: dashing ? 0.5 : 0.3, w: dashing ? 7 : 4 });
  }
  for (const t of trail) t.life -= dt;
  trail = trail.filter(t => t.life > 0);
  for (const r of rings) r.life -= dt;
  rings = rings.filter(r => r.life > 0);
  for (const pt of particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 500 * dt; pt.life -= dt; }
  particles = particles.filter(pt => pt.life > 0);
  for (const p of popups) { p.y -= 40 * dt; p.life -= dt * 0.8; }
  popups = popups.filter(p => p.life > 0);

  // generate ahead, prune behind (never prune away the ground under an unused checkpoint)
  while (nextX < P.x + W + 600) genChunk();
  let behind = S.cam.x - 300;
  if (S.checkpoint && !S.checkpoint.used) behind = Math.min(behind, S.checkpoint.x - 200);
  plats = plats.filter(p => p.x + p.w > behind);
  floats = floats.filter(f => !f.done && f.letters[f.letters.length - 1].x > behind);
  punct = punct.filter(c => c.x > behind && !(c.kind === '!' && c.used));
  if (punct.length > 40) punct = punct.slice(-40);

  // camera + shake
  const tx = Math.max(0, P.x - W * 0.30);
  S.cam.x += (tx - S.cam.x) * Math.min(1, 10 * dt);
  S.shake = Math.max(0, S.shake - 20 * dt);
}

/* ---------- render ---------- */
function groundScreenY() { return H * 0.62; }

function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const sc = stageCols();
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgba(sc.top, 1)); g.addColorStop(1, rgba(sc.bot, 1));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // atmosphere: breathing horizon glow, tinted by stage
  const gy = groundScreenY();
  const breathe = 0.10 + Math.min(0.08, S.speed / 380 * 0.08) + Math.sin(S.time * 0.8) * 0.015 + (S.mode === 'title' ? 0.05 : 0);
  const ag = ctx.createRadialGradient(W * 0.5, gy, 40, W * 0.5, gy, Math.max(W, H) * 0.75);
  ag.addColorStop(0, rgba(sc.glow, breathe)); ag.addColorStop(1, rgba(sc.glow, 0));
  ctx.fillStyle = ag; ctx.fillRect(0, 0, W, H);
  if (grainPat) { ctx.fillStyle = grainPat; ctx.fillRect(0, 0, W, H); }

  const camX = S.cam.x;
  const yOff = groundScreenY() - 520 + ((Math.random() - 0.5) * S.shake);
  const shx = (Math.random() - 0.5) * S.shake;

  // layered drifting parallax words, two depths
  const gw = ['story', 'ink', 'verse', 'draft', 'prose', 'rhyme', 'fable', 'myth'];
  const layers = [
    { f: 0.16, size: 150, alpha: 0.05, tile: 900, drift: 14, ys: [-0.34, -0.02, -0.24] },
    { f: 0.42, size: 66, alpha: 0.075, tile: 620, drift: 26, ys: [-0.12, -0.44, -0.2] },
  ];
  for (const L of layers) {
    ctx.save();
    ctx.translate(-camX * L.f, 0);
    ctx.font = '600 ' + L.size + 'px ' + SERIF;
    ctx.fillStyle = rgba(mixRgb(hexRgb('#f4ecdd'), sc.glow, 0.35), L.alpha);
    const start = Math.floor((camX * L.f) / L.tile) - 1;
    const n = Math.ceil(W / L.tile) + 2;
    for (let i = 0; i < n; i++) {
      const k = start + i;
      const w = gw[((k % gw.length) + gw.length) % gw.length];
      const y = gy + H * L.ys[((k % 3) + 3) % 3] + Math.sin(S.time * 0.35 + k * 1.7) * L.drift;
      ctx.fillText(w, k * L.tile, y);
    }
    ctx.restore();
  }
  // drifting ink motes
  for (let i = 0; i < 24; i++) {
    let px = (((i * 733 + 137) % 1000) / 1000 * (W + 120) - camX * 0.3) % (W + 120);
    if (px < 0) px += W + 120;
    const y = ((i * 389 + 61) % 1000) / 1000 * H + Math.sin(S.time * 0.5 + i) * 8;
    const tw = 0.05 + 0.05 * (0.5 + 0.5 * Math.sin(S.time * (0.6 + (i % 5) * 0.23) + i * 2.1));
    ctx.fillStyle = i % 3 ? 'rgba(244,236,221,' + tw.toFixed(3) + ')' : rgba(sc.glow, tw * 1.4);
    ctx.beginPath(); ctx.arc(px, y, i % 4 === 0 ? 1.8 : 1.2, 0, Math.PI * 2); ctx.fill();
  }
  // horizon haze + plane lines converging to a vanishing point
  const hy = H * 0.30;
  const fg = ctx.createLinearGradient(0, hy - 70, 0, hy + 190);
  fg.addColorStop(0, rgba(sc.glow, 0)); fg.addColorStop(0.45, rgba(sc.glow, 0.14)); fg.addColorStop(1, rgba(sc.glow, 0));
  ctx.fillStyle = fg; ctx.fillRect(0, hy - 70, W, 260);
  ctx.strokeStyle = 'rgba(244,236,221,0.045)'; ctx.lineWidth = 1;
  const vpX = W * 0.72;
  for (let i = -2; i <= 6; i++) {
    ctx.beginPath(); ctx.moveTo(vpX + i * W * 0.16, H + 20); ctx.lineTo(vpX, hy); ctx.stroke();
  }

  ctx.save();
  ctx.translate(-camX + shx, yOff);

  // ruled lines
  ctx.strokeStyle = COL.faint; ctx.lineWidth = 1;
  for (let y = 380; y < 900; y += 90) {
    ctx.beginPath(); ctx.moveTo(camX - 20, y); ctx.lineTo(camX + W + 20, y); ctx.stroke();
  }

  // terrain words: baked 3D-extruded plates
  ctx.font = '600 ' + FS + 'px ' + SERIF;
  for (const p of plats) {
    if (p.x + p.w < camX - 40 || p.x > camX + W + 40) continue;
    ctx.save();
    const midX = p.x + p.w / 2;
    ctx.translate(midX, p.y);
    ctx.rotate(p.wob * 0.02);
    ctx.translate(-midX, -p.y);
    if (p.baked) {
      ctx.drawImage(p.baked.c, p.x - p.baked.ox, p.y - p.baked.oy, p.baked.c.width / 2, p.baked.c.height / 2);
    } else {
      ctx.fillStyle = p.alt ? COL.paper : 'rgba(242,234,216,0.6)';
      ctx.shadowColor = 'rgba(244,236,221,0.28)'; ctx.shadowBlur = 10;
      for (const L of p.letters) ctx.fillText(L.ch, L.x, L.base);
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  // float letters
  ctx.font = '600 26px ' + SERIF;
  for (const f of floats) {
    for (const L of f.letters) {
      if (L.got || L.x < camX - 40 || L.x > camX + W + 40) continue;
      const bob = Math.sin(S.time * 2 + L.x) * 3;
      ctx.fillStyle = 'rgba(16,24,52,0.9)';
      ctx.fillText(L.ch, L.x - 5, L.y + bob + 6);
      ctx.fillText(L.ch, L.x - 2.5, L.y + bob + 3);
      ctx.fillStyle = COL.inkHi;
      ctx.shadowColor = COL.ink; ctx.shadowBlur = 14;
      ctx.fillText(L.ch, L.x, L.y + bob);
      ctx.shadowBlur = 0;
    }
  }

  // punctuation
  for (const c of punct) {
    if (c.x < camX - 40 || c.x > camX + W + 40) continue;
    const bob = Math.sin(S.time * 2.5 + c.x) * 3;
    ctx.textAlign = 'center';
    if (c.kind === '!') {
      ctx.font = '600 38px ' + SERIF;
      ctx.fillStyle = c.used ? COL.paperDim : COL.paper;
      ctx.shadowColor = '#fff'; ctx.shadowBlur = c.used ? 0 : 16;
      ctx.fillText('!', c.x, c.y + bob);
    } else {
      ctx.font = '600 34px ' + SERIF;
      ctx.fillStyle = c.hit ? COL.paperDim : COL.inkHi;
      ctx.shadowColor = COL.ink; ctx.shadowBlur = c.hit ? 4 : 14;
      ctx.fillText(';', c.x, c.y + bob);
    }
    ctx.shadowBlur = 0; ctx.textAlign = 'left';
  }

  // dash-gap hint
  if (S.hintDash && S.mode === 'play') {
    const hy = 330;
    ctx.font = '500 12px ' + SANS;
    setTrack(2);
    const label = 'DOUBLE-TAP IN AIR TO DASH';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = COL.glass;
    ctx.strokeStyle = COL.glassEdge; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(P.x + P.w / 2 - tw / 2 - 12, hy - 20, tw + 24, 28, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(244,236,221,0.85)';
    ctx.textAlign = 'center';
    ctx.fillText(label, P.x + P.w / 2, hy - 2);
    ctx.textAlign = 'left';
    setTrack(0);
  }

  // light trail
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const t of trail) {
    const a = Math.min(1, t.life / 0.5);
    ctx.beginPath(); ctx.arc(t.x, t.y, t.w * a + 1, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(77,124,254,' + (a * 0.55).toFixed(3) + ')';
    ctx.fill();
    ctx.beginPath(); ctx.arc(t.x, t.y, t.w * 0.45 * a + 0.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(220,232,255,' + (a * 0.5).toFixed(3) + ')';
    ctx.fill();
  }
  ctx.restore();

  // absorb rings
  if (rings.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of rings) {
      const p = 1 - r.life / r.maxL;
      ctx.globalAlpha = (1 - p) * 0.55;
      ctx.strokeStyle = COL.inkHi; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(r.x, r.y, 6 + r.max * p, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // particles
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
    ctx.fillStyle = p.col;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // the inkling
  if (S.mode === 'play' || S.mode === 'title' || S.mode === 'over') {
    const cx = P.x + P.w / 2;
    // cast shadow on the page
    const psh = Math.max(0, Math.min(1, 1 - (520 - (P.y + P.h)) / 420));
    if (psh > 0.02) {
      ctx.fillStyle = 'rgba(2,3,8,' + (0.34 * psh).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(cx, 528, 16 + (1 - psh) * 16, 5, 0, 0, Math.PI * 2); ctx.fill();
    }
    // luminous halo
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(cx, P.y + P.h / 2, 4, cx, P.y + P.h / 2, 86);
    halo.addColorStop(0, 'rgba(91,140,255,0.44)'); halo.addColorStop(1, 'rgba(91,140,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, P.y + P.h / 2, 86, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(cx, P.y + P.h);
    ctx.scale(P.sx * 1.18, P.sy * 1.18);
    ctx.translate(-cx, -(P.y + P.h));
    ctx.beginPath();
    ctx.moveTo(cx, P.y - 6);
    ctx.quadraticCurveTo(P.x + P.w + 4, P.y + P.h * 0.5, cx, P.y + P.h);
    ctx.quadraticCurveTo(P.x - 4, P.y + P.h * 0.5, cx, P.y - 6);
    const dg = ctx.createRadialGradient(cx - 4, P.y + 6, 2, cx, P.y + P.h * 0.5, P.h);
    dg.addColorStop(0, COL.inkHi); dg.addColorStop(0.55, COL.ink); dg.addColorStop(1, '#2c4fb8');
    ctx.fillStyle = dg;
    ctx.shadowColor = COL.ink; ctx.shadowBlur = 28;
    ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.ellipse(cx - 3.5, P.y + P.h * 0.34, 3, 4.5, -0.3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
    // bright rim light on the upper-right edge
    ctx.beginPath();
    ctx.moveTo(cx + 1.5, P.y - 3);
    ctx.quadraticCurveTo(P.x + P.w + 2.5, P.y + P.h * 0.42, cx + 2.5, P.y + P.h - 5);
    ctx.strokeStyle = 'rgba(228,238,255,0.8)'; ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // popups
  ctx.font = '600 13px ' + SANS;
  for (const p of popups) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.col;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  drawHUD();
  if (S.mode === 'title') drawTitle();
  if (S.mode === 'over') drawOver();

  // absorb flash
  if (S.flash > 0) {
    S.flash = Math.max(0, S.flash - 0.02);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = rgba(sc.glow, (S.flash * 0.12).toFixed(3));
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // title splash particles (screen space)
  if (titleParts.length) {
    const dtp = Math.min(0.05, Math.max(0.001, S.time - (titleFx.pt || 0)));
    titleFx.pt = S.time;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of titleParts) { p.x += p.vx * dtp; p.y += p.vy * dtp; p.vy += 620 * dtp; p.life -= dtp; }
    titleParts = titleParts.filter(p => p.life > 0);
    for (const p of titleParts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.fillStyle = 'rgba(140,175,255,0.85)';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

function drawHUD() {
  const frac = P.ink / INK_MAX;
  const low = P.ink < 25;

  // ink gauge: small-caps label over a slim bar
  const gx = 20, gy = 30, gw = 128, gh = 7;
  ctx.save();
  ctx.font = '500 9px ' + SANS;
  setTrack(2.5);
  ctx.fillStyle = 'rgba(244,236,221,0.45)';
  ctx.fillText('INK', gx, gy - 9);
  setTrack(0);
  ctx.fillStyle = 'rgba(244,236,221,0.1)';
  ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, gh / 2); ctx.fill();
  if (frac > 0) {
    const fg = ctx.createLinearGradient(gx, 0, gx + gw, 0);
    if (low) { fg.addColorStop(0, COL.red); fg.addColorStop(1, '#ff7a6b'); }
    else { fg.addColorStop(0, COL.ink); fg.addColorStop(1, COL.inkHi); }
    ctx.fillStyle = fg;
    ctx.shadowColor = low ? COL.red : COL.ink;
    ctx.shadowBlur = low ? 12 + Math.sin(S.time * 8) * 5 : 7;
    ctx.beginPath(); ctx.roundRect(gx, gy, Math.max(gh, gw * frac), gh, gh / 2); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();

  // distance, centered, tabular
  ctx.textAlign = 'center';
  ctx.font = '600 21px ' + SANS;
  ctx.fillStyle = COL.paper;
  const dist = Math.floor(S.dist / 40);
  const num = String(dist);
  const nw = ctx.measureText(num).width;
  ctx.fillText(num, W / 2 - 8, 38);
  ctx.font = '500 10px ' + SANS;
  ctx.fillStyle = 'rgba(244,236,221,0.5)';
  setTrack(2);
  ctx.fillText('M', W / 2 - 8 + nw / 2 + 9, 38);
  if (S.words) {
    ctx.fillText(S.words + (S.words === 1 ? ' WORD' : ' WORDS'), W / 2, 55);
  }
  setTrack(0);
  ctx.textAlign = 'left';

  // mute: glass circle with an eighth note
  const m = muteBtnRect();
  ctx.save();
  ctx.fillStyle = 'rgba(244,236,221,0.06)';
  ctx.strokeStyle = COL.glassEdge; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(m.x, m.y, m.r - 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = ctx.fillStyle = muted ? 'rgba(244,236,221,0.3)' : 'rgba(244,236,221,0.85)';
  ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.ellipse(m.x - 3.5, m.y + 4.5, 2.6, 2, -0.35, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(m.x - 1, m.y + 3.5); ctx.lineTo(m.x - 1, m.y - 5.5);
  ctx.quadraticCurveTo(m.x + 5.5, m.y - 4, m.x + 4.5, m.y + 1); ctx.stroke();
  if (muted) {
    ctx.strokeStyle = 'rgba(244,236,221,0.5)';
    ctx.beginPath(); ctx.moveTo(m.x - 8, m.y - 8); ctx.lineTo(m.x + 8, m.y + 8); ctx.stroke();
  }
  ctx.restore();
}

const titleFx = { splashed: false };

function drawDropGlyph(cx, by, size, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(cx, by - size * 1.6);
  ctx.quadraticCurveTo(cx + size, by - size * 0.4, cx, by);
  ctx.quadraticCurveTo(cx - size, by - size * 0.4, cx, by - size * 1.6);
  const dg = ctx.createRadialGradient(cx - size * 0.3, by - size, 1, cx, by - size * 0.6, size * 1.7);
  dg.addColorStop(0, COL.inkHi); dg.addColorStop(0.6, COL.ink); dg.addColorStop(1, '#2c4fb8');
  ctx.fillStyle = dg;
  ctx.shadowColor = COL.ink; ctx.shadowBlur = 16;
  ctx.fill();
  ctx.restore();
}

function drawTitle() {
  const t = S.modeT || 0;
  ctx.fillStyle = 'rgba(7,7,13,0.42)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  const cx = W / 2;
  const titleY = H * 0.34;
  const ts = Math.max(46, Math.min(84, W * 0.15));

  // intro: a drop falls, then splashes into the title
  if (t < 0.55) {
    const p = Math.min(1, t / 0.45);
    drawDropGlyph(cx, 24 + (titleY - 130) * (p * p), 13, 1);
  } else if (!titleFx.splashed) {
    titleFx.splashed = true;
    titleFx.ringT = S.time;
    titleFx.pt = S.time;
    burst(cx, titleY - 28, 22, COL.ink, 190);
    for (let i = 0; i < 42; i++) {
      const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 320;
      titleParts.push({ x: cx, y: titleY - 24, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, r: 1 + Math.random() * 2.6, life: 0.7 + Math.random() * 0.5 });
    }
  }
  // splash shockwave
  if (titleFx.ringT) {
    const rt = S.time - titleFx.ringT;
    if (rt < 0.7) {
      ctx.globalAlpha = (1 - rt / 0.7) * 0.6;
      ctx.strokeStyle = COL.inkHi; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, titleY - 20, 20 + rt * 420, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    } else titleFx.ringT = 0;
  }

  // overline
  ctx.globalAlpha = fadeIn(t, 0.5);
  ctx.font = '500 11px ' + SANS;
  setTrack(3.5);
  ctx.fillStyle = 'rgba(244,236,221,0.55)';
  ctx.fillText('A DROP OF INK IN A WORLD MADE OF WORDS', cx, titleY - 64);
  setTrack(0);

  // wordmark with spring entrance; the period is the ink
  const sc = Math.max(0.01, springIn(t, 0.55));
  ctx.save();
  ctx.translate(cx, titleY);
  ctx.scale(sc, sc);
  ctx.font = '600 ' + ts + 'px ' + SERIF;
  const ww = ctx.measureText('Inkling').width;
  const pw = ctx.measureText('.').width;
  const totalW = ww + pw;
  ctx.shadowColor = 'rgba(244,236,221,0.3)'; ctx.shadowBlur = 26;
  ctx.fillStyle = COL.paper;
  ctx.fillText('Inkling', -totalW / 2 + ww / 2, 0);
  ctx.shadowBlur = 0;
  ctx.fillStyle = COL.ink;
  ctx.fillText('.', -totalW / 2 + ww + pw / 2, 0);
  ctx.restore();

  // hairline rule
  ctx.globalAlpha = fadeIn(t, 0.8) * 0.5;
  ctx.strokeStyle = COL.paper; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - 56, titleY + 30); ctx.lineTo(cx + 56, titleY + 30); ctx.stroke();

  // cta pill
  const py = H * 0.54;
  const pulse = 1 + Math.sin(S.time * 2.6) * 0.025;
  const pa = 0.6 + Math.sin(S.time * 2.6) * 0.3;
  ctx.globalAlpha = fadeIn(t, 0.95) * pa;
  ctx.font = '600 14px ' + SANS;
  setTrack(3);
  const label = 'TAP TO RUN';
  const lw = ctx.measureText(label).width + 27;
  ctx.save();
  ctx.translate(cx, py); ctx.scale(pulse, pulse);
  ctx.fillStyle = 'rgba(91,140,255,0.13)';
  ctx.strokeStyle = 'rgba(91,140,255,0.55)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(-lw / 2 - 22, -19, lw + 44, 38, 19); ctx.fill(); ctx.stroke();
  ctx.fillStyle = COL.paper;
  ctx.fillText(label, 0, 5);
  ctx.restore();
  setTrack(0);

  // microcopy
  ctx.globalAlpha = fadeIn(t, 1.1) * 0.62;
  ctx.font = '400 10.5px ' + SANS;
  setTrack(2);
  ctx.fillStyle = COL.paper;
  ctx.fillText('TAP TO JUMP   \u00b7   HOLD FOR HIGHER   \u00b7   DOUBLE-TAP IN AIR TO DASH', cx, py + 48);
  ctx.fillText('INK IS LIFE   \u00b7   ABSORB LETTERS   \u00b7   DON\'T RUN DRY', cx, py + 68);
  if (S.best) ctx.fillText('BEST ' + S.best, cx, py + 96);
  setTrack(0);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

function drawOver() {
  const t = S.modeT || 0;
  ctx.fillStyle = 'rgba(7,7,13,' + (0.72 * fadeIn(t, 0, 0.4)).toFixed(3) + ')';
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2;
  const pw = Math.min(380, W - 40), ph = 262;
  const px = cx - pw / 2, py = H * 0.5 - ph / 2 - 20;
  const sc = Math.max(0.01, springIn(t, 0.06));
  ctx.save();
  ctx.translate(cx, py + ph / 2); ctx.scale(sc, sc); ctx.translate(-cx, -(py + ph / 2));

  // glass panel
  ctx.fillStyle = COL.glass;
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 42; ctx.shadowOffsetY = 18;
  ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 20); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = COL.glassEdge; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 20); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.font = '600 31px ' + SERIF;
  ctx.fillStyle = COL.paper;
  ctx.fillText(S.deathBy === 'fall' ? 'Off the page.' : 'Out of ink.', cx, py + 56);

  ctx.strokeStyle = 'rgba(244,236,221,0.16)';
  ctx.beginPath(); ctx.moveTo(cx - 40, py + 76); ctx.lineTo(cx + 40, py + 76); ctx.stroke();

  ctx.font = '600 42px ' + SANS;
  ctx.fillStyle = COL.inkHi;
  ctx.fillText(String(S.score), cx, py + 124);
  ctx.font = '500 9px ' + SANS;
  setTrack(3);
  ctx.fillStyle = 'rgba(244,236,221,0.5)';
  ctx.fillText('ELOQUENCE', cx, py + 143);

  ctx.font = '500 11px ' + SANS;
  setTrack(2);
  ctx.fillStyle = 'rgba(244,236,221,0.75)';
  const d = Math.floor(S.dist / 40) + ' M';
  const wds = S.words + (S.words === 1 ? ' WORD' : ' WORDS');
  ctx.fillText(d + '    \u00b7    ' + wds + '    \u00b7    BEST ' + S.best, cx, py + 174);

  const pulse = 0.6 + Math.sin(S.time * 2.6) * 0.3;
  ctx.globalAlpha = pulse;
  ctx.font = '600 12px ' + SANS;
  const label = 'TAP TO RUN AGAIN';
  const lw = ctx.measureText(label).width + 22;
  ctx.fillStyle = 'rgba(91,140,255,0.13)';
  ctx.strokeStyle = 'rgba(91,140,255,0.55)';
  ctx.beginPath(); ctx.roundRect(cx - lw / 2 - 20, py + 196, lw + 40, 34, 17); ctx.fill(); ctx.stroke();
  ctx.fillStyle = COL.paper;
  ctx.fillText(label, cx, py + 217);
  ctx.globalAlpha = 1;
  setTrack(0);
  ctx.restore();
  ctx.textAlign = 'left';
}

/* ---------- main loop ---------- */
let last = performance.now(), acc = 0, hidden = false;
document.addEventListener('visibilitychange', () => { hidden = document.hidden; last = performance.now(); });
const STEP = 1 / 60;
let lastMode = '';
function frame(now) {
  requestAnimationFrame(frame);
  if (hidden) { last = now; return; }
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  const scale = S.slow > 0 ? 0.25 : 1;
  if (S.slow > 0) {
    S.slow -= dt;
    if (S.slow <= 0) {
      if (S.mode === 'dead') revive();
      else if (S.mode === 'dying') gameOver();
    }
  }
  if (S.mode !== lastMode) {
    lastMode = S.mode; S.modeT = 0;
    if (S.mode === 'title') { titleFx.splashed = false; titleFx.ringT = 0; }
  }
  S.modeT = (S.modeT || 0) + dt;
  acc += dt * scale;
  while (acc >= STEP) {
    acc -= STEP;
    if (S.mode === 'play') step(STEP);
    else S.time += STEP;
  }
  draw();
}

/* boot: fonts first so terrain is measured in Fraunces, then lift the veil */
function boot() {
  newRun(); S.mode = 'title';
  requestAnimationFrame(frame);
  const veil = document.getElementById('veil');
  if (veil && veil.style) { veil.style.opacity = '0'; setTimeout(() => veil.remove(), 700); }
}
if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
  Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1600))]).then(boot);
} else boot();
window.__inkling = { S, P, get plats() { return plats; }, get floats() { return floats; }, get punct() { return punct; }, tapDown, tapUp, newRun, step, revive, gameOver };
