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
  bg0: '#0a0a12', bg1: '#12121e',
  paper: '#f2ead8', paperDim: 'rgba(242,234,216,0.38)',
  ink: '#4d7cfe', inkHi: '#8fb0ff', red: '#e04b4b',
  faint: 'rgba(242,234,216,0.07)',
};
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "'Avenir Next','Segoe UI',system-ui,sans-serif";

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
let plats = [], floats = [], punct = [], particles = [], trail = [], popups = [];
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
function measure(ch, size) { ctx.font = '700 ' + size + 'px ' + SERIF; return ctx.measureText(ch).width; }
function makePlat(word, x, y) {
  ctx.font = '700 ' + FS + 'px ' + SERIF;
  const p = { word, x, y, letters: [], wob: 0, wobV: 0 };
  let cx = x;
  for (const ch of word) {
    const lw = ctx.measureText(ch).width + 4;
    p.letters.push({ ch, x: cx, w: lw, top: y - LETTER_H, base: y });
    cx += lw;
  }
  p.w = cx - x;
  return p;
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
  plats = []; floats = []; punct = []; particles = []; trail = []; popups = [];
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
        burst(L.x + 8, cy, 6, COL.paper, 100);
        popup(L.x, cy - 14, '+' + ABSORB, COL.paper);
      }
      if (!L.got) all = false;
    }
    if (all) {
      f.done = true; S.words++;
      P.ink = Math.min(INK_MAX, P.ink + WORD_BONUS);
      sfx.word();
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
  if (P.y > 900 || P.ink <= 0) { P.ink = Math.max(0, P.ink); die(); }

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
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, COL.bg0); g.addColorStop(1, COL.bg1);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  const camX = S.cam.x;
  const yOff = groundScreenY() - 520 + ((Math.random() - 0.5) * S.shake);
  const shx = (Math.random() - 0.5) * S.shake;

  ctx.save();
  ctx.translate(-camX * 0.35, 0);
  // parallax ghost words
  ctx.font = '700 90px ' + SERIF;
  ctx.fillStyle = 'rgba(242,234,216,0.045)';
  const gw = ['story', 'ink', 'verse', 'draft', 'prose', 'rhyme'];
  const tile = 700;
  const start = Math.floor((camX * 0.35) / tile) - 1;
  for (let i = 0; i < 6; i++) {
    const k = start + i;
    ctx.fillText(gw[((k % gw.length) + gw.length) % gw.length], k * tile, groundScreenY() - 180 - (i % 3) * 60);
  }
  ctx.restore();

  ctx.save();
  ctx.translate(-camX + shx, yOff);

  // ruled lines
  ctx.strokeStyle = COL.faint; ctx.lineWidth = 1;
  for (let y = 380; y < 900; y += 90) {
    ctx.beginPath(); ctx.moveTo(camX - 20, y); ctx.lineTo(camX + W + 20, y); ctx.stroke();
  }

  // terrain words
  ctx.font = '700 ' + FS + 'px ' + SERIF;
  for (const p of plats) {
    if (p.x + p.w < camX - 40 || p.x > camX + W + 40) continue;
    ctx.save();
    const midX = p.x + p.w / 2;
    ctx.translate(midX, p.y);
    ctx.rotate(p.wob * 0.02);
    ctx.translate(-midX, -p.y);
    ctx.fillStyle = p.alt ? COL.paper : 'rgba(242,234,216,0.6)';
    ctx.shadowColor = 'rgba(242,234,216,0.35)'; ctx.shadowBlur = 8;
    for (const L of p.letters) ctx.fillText(L.ch, L.x, L.base);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // float letters
  ctx.font = '700 26px ' + SERIF;
  for (const f of floats) {
    for (const L of f.letters) {
      if (L.got || L.x < camX - 40 || L.x > camX + W + 40) continue;
      const bob = Math.sin(S.time * 2 + L.x) * 3;
      ctx.fillStyle = COL.inkHi;
      ctx.shadowColor = COL.ink; ctx.shadowBlur = 12;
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
      ctx.font = '700 38px ' + SERIF;
      ctx.fillStyle = c.used ? COL.paperDim : COL.paper;
      ctx.shadowColor = '#fff'; ctx.shadowBlur = c.used ? 0 : 16;
      ctx.fillText('!', c.x, c.y + bob);
    } else {
      ctx.font = '700 34px ' + SERIF;
      ctx.fillStyle = c.hit ? COL.paperDim : COL.inkHi;
      ctx.shadowColor = COL.ink; ctx.shadowBlur = c.hit ? 4 : 14;
      ctx.fillText(';', c.x, c.y + bob);
    }
    ctx.shadowBlur = 0; ctx.textAlign = 'left';
  }

  // dash-gap hint
  if (S.hintDash && S.mode === 'play') {
    ctx.font = '400 18px ' + SANS;
    ctx.fillStyle = 'rgba(242,234,216,0.55)';
    ctx.fillText('double-tap to dash', P.x - 60, 330);
  }

  // trail
  for (const t of trail) {
    ctx.beginPath(); ctx.arc(t.x, t.y, t.w * (t.life / 0.5), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(77,124,254,' + (t.life * 0.8) + ')';
    ctx.fill();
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
    ctx.save();
    ctx.translate(cx, P.y + P.h);
    ctx.scale(P.sx, P.sy);
    ctx.translate(-cx, -(P.y + P.h));
    ctx.beginPath();
    ctx.moveTo(cx, P.y - 6);
    ctx.quadraticCurveTo(P.x + P.w + 4, P.y + P.h * 0.5, cx, P.y + P.h);
    ctx.quadraticCurveTo(P.x - 4, P.y + P.h * 0.5, cx, P.y - 6);
    ctx.fillStyle = COL.ink;
    ctx.shadowColor = COL.ink; ctx.shadowBlur = 18;
    ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(cx - 3, P.y + P.h * 0.4, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = COL.inkHi; ctx.fill();
    ctx.restore();
  }

  // popups
  ctx.font = '700 16px ' + SANS;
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
}

function drawHUD() {
  // quill ink gauge
  const gx = 22, gy = 22, gw = 140, gh = 14;
  ctx.save();
  ctx.fillStyle = 'rgba(242,234,216,0.12)';
  ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 7); ctx.fill();
  const frac = P.ink / INK_MAX;
  const low = P.ink < 25;
  ctx.fillStyle = low ? COL.red : COL.ink;
  ctx.shadowColor = low ? COL.red : COL.ink; ctx.shadowBlur = low ? 14 : 8;
  if (frac > 0) { ctx.beginPath(); ctx.roundRect(gx, gy, Math.max(gh, gw * frac), gh, 7); ctx.fill(); }
  ctx.shadowBlur = 0;
  ctx.fillStyle = COL.paper;
  ctx.beginPath();
  ctx.moveTo(gx + gw + 6, gy + gh / 2);
  ctx.lineTo(gx + gw + 16, gy + 2);
  ctx.lineTo(gx + gw + 16, gy + gh - 2);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // score
  ctx.textAlign = 'center';
  ctx.font = '700 24px ' + SANS;
  ctx.fillStyle = COL.paper;
  ctx.fillText(Math.floor(S.dist / 40) + 'm', W / 2, 40);
  ctx.font = '400 12px ' + SANS; ctx.fillStyle = COL.paperDim;
  if (S.words) ctx.fillText(S.words + (S.words === 1 ? ' word' : ' words'), W / 2, 58);
  ctx.textAlign = 'left';

  // mute
  const m = muteBtnRect();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = COL.paper;
  ctx.font = '700 18px ' + SANS; ctx.textAlign = 'center';
  ctx.fillText(muted ? '×)' : '♪', m.x, m.y + 6);
  ctx.textAlign = 'left'; ctx.globalAlpha = 1;
}

function drawTitle() {
  ctx.fillStyle = 'rgba(10,10,18,0.45)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '700 56px ' + SERIF;
  ctx.fillStyle = COL.paper;
  ctx.shadowColor = 'rgba(242,234,216,0.6)'; ctx.shadowBlur = 18;
  ctx.fillText('INKLING', W / 2, H * 0.36);
  ctx.shadowBlur = 0;
  ctx.font = '400 18px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.fillText('a drop of ink in a world made of words', W / 2, H * 0.36 + 34);
  const a = 0.55 + Math.sin(S.time * 3) * 0.35;
  ctx.globalAlpha = a;
  ctx.font = '600 20px ' + SANS; ctx.fillStyle = COL.paper;
  ctx.fillText('tap to run', W / 2, H * 0.50);
  ctx.globalAlpha = 1;
  ctx.font = '400 14px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.fillText('tap = jump · hold = higher · double-tap = dash', W / 2, H * 0.50 + 28);
  ctx.fillText('ink is life - absorb letters, don\'t run dry', W / 2, H * 0.50 + 48);
  if (S.best) ctx.fillText('best ' + S.best, W / 2, H * 0.50 + 70);
  ctx.textAlign = 'left';
}

function drawOver() {
  ctx.fillStyle = 'rgba(10,10,18,0.72)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '700 44px ' + SERIF;
  ctx.fillStyle = COL.paper;
  ctx.shadowColor = 'rgba(242,234,216,0.6)'; ctx.shadowBlur = 16;
  ctx.fillText('OUT OF INK', W / 2, H * 0.38);
  ctx.shadowBlur = 0;
  ctx.font = '400 18px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.fillText(Math.floor(S.dist / 40) + 'm  ·  ' + S.words + ' words absorbed', W / 2, H * 0.38 + 36);
  ctx.font = '700 32px ' + SANS; ctx.fillStyle = COL.inkHi;
  ctx.fillText('eloquence ' + S.score, W / 2, H * 0.38 + 76);
  ctx.font = '400 15px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.fillText('best ' + S.best + '  ·  tap to run again', W / 2, H * 0.38 + 112);
  ctx.textAlign = 'left';
}

/* ---------- main loop ---------- */
let last = performance.now(), acc = 0, hidden = false;
document.addEventListener('visibilitychange', () => { hidden = document.hidden; last = performance.now(); });
const STEP = 1 / 60;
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
  acc += dt * scale;
  while (acc >= STEP) {
    acc -= STEP;
    if (S.mode === 'play') step(STEP);
    else S.time += STEP;
  }
  draw();
}

/* title screen behind: build a world to look at */
newRun(); S.mode = 'title';
requestAnimationFrame(frame);
window.__inkling = { S, P, get plats() { return plats; }, get floats() { return floats; }, get punct() { return punct; }, tapDown, tapUp, newRun, step, revive, gameOver };
