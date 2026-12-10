'use strict';
/* ============================================================
   INKLING - Stage 0: movement + ink economy + one test level
   A drop of living ink in a world made of words.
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

/* palette: dark paper / ink-wash */
const COL = {
  bg0: '#0a0a12', bg1: '#12121e',
  paper: '#f2ead8', paperDim: 'rgba(242,234,216,0.38)',
  ink: '#4d7cfe', inkHi: '#8fb0ff', red: '#e04b4b',
  faint: 'rgba(242,234,216,0.07)',
};
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "'Avenir Next','Segoe UI',system-ui,sans-serif";

/* tuning (spec numbers) */
const GRAV = 2300, APEX_GRAV = 0.85;
const MOVE_ACC = 2600, AIR_ACC = 1900, FRICTION = 2600, MAX_RUN = 235;
const JUMP_V = 760, JUMP_CUT = 0.45, COYOTE = 0.10, BUFFER = 0.12;
const DASH_SPEED = 640, DASH_T = 0.16, DASH_CD = 0.40, DASH_COST = 8;
const WALL_SLIDE = 130, WALLJUMP_X = 330, WALLJUMP_Y = 730;
const INK_MAX = 100, MOVE_DRAIN = 0.5, JUMP_COST = 3, ABSORB = 4, WORD_BONUS = 15;
const FALL_CLAMP = 900;

/* the test level: "First Draft" */
const FS = 34, LETTER_H = 30, WALL_H = 78;
const LEVEL = {
  name: 'First Draft',
  width: 2700, height: 760,
  spawn: { x: 80, y: 470 },
  par: 45,
  words: [
    { t: 'inkling', x: 50,   y: 520 },
    { t: 'wakes',   x: 350,  y: 520 },
    { t: 'and',     x: 600,  y: 496 },
    { t: 'INK',     x: 790,  y: 530, wall: true },
    { t: 'QUILL',   x: 1010, y: 480, wall: true },
    { t: 'above',   x: 1230, y: 380 },
    { t: 'the',     x: 1470, y: 430 },
    { t: 'blank',   x: 1610, y: 470 },
    { t: 'across',  x: 1932, y: 470 },
    { t: 'the',     x: 2260, y: 450 },
    { t: 'page',    x: 2410, y: 470 },
  ],
  floats: [
    { t: 'ink',     x: 380,  y: 440 },
    { t: 'sip',     x: 1760, y: 400 },
    { t: 'glisten', x: 2210, y: 340 },
  ],
  hints: [
    { t: 'arrows to move', x: 60,   y: 430 },
    { t: 'space to jump',  x: 580,  y: 420 },
    { t: 'wall jump up',   x: 790,  y: 330 },
    { t: 'shift to dash',  x: 1620, y: 390 },
  ],
  checkpoints: [
    { x: 1490, y: 396 },  // semicolon after the shaft, before the dash gap
  ],
  exit: { x: 2610, y: 452 },
};

function buildLevel() {
  ctx.font = '700 ' + FS + 'px ' + SERIF;
  for (const w of LEVEL.words) {
    w.letters = [];
    let cx = w.x;
    for (const ch of w.t) {
      const lw = ctx.measureText(ch).width + 4;
      const h = w.wall ? WALL_H : LETTER_H;
      w.letters.push({ ch, x: cx, w: lw, top: w.y - h, base: w.y, h });
      cx += lw;
    }
    w.w = cx - w.x;
    w.wob = 0; w.wobV = 0;
  }
  ctx.font = '700 28px ' + SERIF;
  for (const f of LEVEL.floats) {
    f.letters = [];
    let cx = f.x;
    for (const ch of f.t) {
      const lw = ctx.measureText(ch).width + 6;
      f.letters.push({ ch, x: cx, y: f.y, w: lw, got: false });
      cx += lw;
    }
    f.done = false;
  }
  ctx.font = '700 ' + FS + 'px ' + SERIF;
}

/* state */
const S = {
  mode: 'play', deaths: 0, time: 0, titleT: 0,
  slow: 0, completeT: 0, score: 0,
  cam: { x: 0, y: 0 }, shake: 0,
  respawnAt: null,
};
const P = {
  x: 0, y: 0, vx: 0, vy: 0, w: 18, h: 24,
  face: 1, grounded: false, coyote: 0, buffer: 0,
  dashT: 0, dashCD: 0, wallDir: 0, ink: INK_MAX,
  sx: 1, sy: 1,
};
let particles = [], trail = [], popups = [];
let best = 0;
try { best = parseInt(localStorage.getItem('inkling_best0') || '0', 10) || 0; } catch (e) {}

function spawn() {
  P.x = LEVEL.spawn.x; P.y = LEVEL.spawn.y;
  P.vx = 0; P.vy = 0; P.face = 1;
  P.ink = INK_MAX; P.dashT = 0; P.dashCD = 0;
  S.time = 0; S.mode = 'play'; S.titleT = 0;
  S.respawnAt = null;
  particles = []; trail = []; popups = [];
  buildLevel();
}
function respawn() {
  const rp = S.respawnAt || LEVEL.spawn;
  P.x = rp.x; P.y = rp.y;
  P.vx = 0; P.vy = 0; P.ink = 50;
  S.mode = 'play';
  particles = []; trail = [];
  buildLevel();
}

/* input */
const keys = { left: false, right: false, jump: false, dash: false };
let jumpPressed = false, dashPressed = false;

function pressJump() { if (!keys.jump) { keys.jump = true; jumpPressed = true; } }
function releaseJump() { keys.jump = false; if (P.vy < 0) P.vy *= JUMP_CUT; }
function pressDash() { dashPressed = true; }

window.addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = true;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = true;
  else if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') { pressJump(); e.preventDefault(); }
  else if (k === 'Shift') pressDash();
  else if (k === 'r' || k === 'R') { if (S.mode === 'complete') spawn(); else { S.deaths++; respawn(); } }
});
window.addEventListener('keyup', e => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
  else if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') releaseJump();
  else if (k === 'Shift') keys.dash = false;
});

/* touch buttons */
const touchBtns = [];
function layoutTouch() {
  touchBtns.length = 0;
  const r = Math.max(34, Math.min(46, W * 0.055));
  const pad = 18, by = H - r - pad;
  touchBtns.push({ id: 'left',  x: pad + r,       y: by, r, label: '<' });
  touchBtns.push({ id: 'right', x: pad + r * 3.2, y: by, r, label: '>' });
  touchBtns.push({ id: 'jump',  x: W - pad - r,   y: by, r: r * 1.15, label: 'JUMP' });
  touchBtns.push({ id: 'dash',  x: W - pad - r * 3.4, y: by - r * 0.6, r, label: 'DASH' });
}
const ptrs = new Map();
function btnAt(p) { return touchBtns.find(b => (p.x - b.x) ** 2 + (p.y - b.y) ** 2 <= (b.r * 1.15) ** 2); }
canvas.addEventListener('pointerdown', e => {
  const r = canvas.getBoundingClientRect();
  const p = { x: e.clientX - r.left, y: e.clientY - r.top };
  const b = btnAt(p);
  if (b) {
    ptrs.set(e.pointerId, b.id);
    if (b.id === 'left') keys.left = true;
    else if (b.id === 'right') keys.right = true;
    else if (b.id === 'jump') pressJump();
    else if (b.id === 'dash') pressDash();
  } else if (S.mode === 'complete') spawn();
});
function ptrEnd(e) {
  const id = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
  if (!id) return;
  const still = new Set(ptrs.values());
  if (id === 'left' && !still.has('left')) keys.left = false;
  if (id === 'right' && !still.has('right')) keys.right = false;
  if (id === 'jump' && !still.has('jump')) releaseJump();
}
canvas.addEventListener('pointerup', ptrEnd);
canvas.addEventListener('pointercancel', ptrEnd);

/* helpers */
function burst(x, y, n, col, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.3 + Math.random() * 0.7) * (spd || 160);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.5 + Math.random() * 0.4, col, size: 2 + Math.random() * 3 });
  }
}
function popup(x, y, text, col) { popups.push({ x, y, text, col, life: 1 }); }
function die() {
  if (S.mode !== 'play') return;
  S.mode = 'dead'; S.deaths++; S.slow = 0.3; S.shake = 5;
  burst(P.x + P.w / 2, P.y + P.h / 2, 40, COL.ink, 260);
}
function complete() {
  if (S.mode !== 'play') return;
  S.mode = 'complete'; S.completeT = 0;
  const timeBonus = Math.max(0, Math.round((LEVEL.par * 2 - S.time) * 5));
  S.score = Math.round(P.ink) + timeBonus;
  if (S.score > best) { best = S.score; try { localStorage.setItem('inkling_best0', String(best)); } catch (e) {} }
  burst(P.x + P.w / 2, P.y + P.h / 2, 50, COL.paper, 300);
}

function wallBoxes() {
  const boxes = [];
  for (const w of LEVEL.words) {
    if (!w.wall) continue;
    for (const L of w.letters) boxes.push({ x: L.x, y: L.top, w: L.w, h: L.h });
  }
  return boxes;
}

/* physics step (fixed 1/60) */
function step(dt) {
  S.time += dt; S.titleT += dt;

  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (dir) P.face = dir;

  P.dashCD = Math.max(0, P.dashCD - dt);
  if (dashPressed) {
    if (P.dashCD <= 0 && P.dashT <= 0 && P.ink >= DASH_COST) {
      P.dashT = DASH_T; P.dashCD = DASH_CD;
      P.ink -= DASH_COST; P.vy = 0; P.vx = P.face * DASH_SPEED;
      S.shake = Math.max(S.shake, 2.5);
      burst(P.x + P.w / 2, P.y + P.h / 2, 10, COL.inkHi, 140);
    }
    dashPressed = false;
  }

  const dashing = P.dashT > 0;
  if (dashing) {
    P.dashT -= dt; P.vx = P.face * DASH_SPEED; P.vy = 0;
  } else if (dir) {
    P.vx += dir * (P.grounded ? MOVE_ACC : AIR_ACC) * dt;
    P.vx = Math.max(-MAX_RUN, Math.min(MAX_RUN, P.vx));
  } else if (P.grounded) {
    const f = FRICTION * dt;
    P.vx = Math.abs(P.vx) <= f ? 0 : P.vx - Math.sign(P.vx) * f;
  } else {
    P.vx *= (1 - 0.6 * dt);
  }

  P.buffer = Math.max(0, P.buffer - dt);
  P.coyote = Math.max(0, P.coyote - dt);
  if (jumpPressed) { P.buffer = BUFFER; jumpPressed = false; }
  if (P.buffer > 0) {
    if (P.grounded || P.coyote > 0) {
      P.buffer = 0; P.coyote = 0; P.grounded = false;
      P.vy = -JUMP_V; P.ink -= JUMP_COST;
      P.sy = 1.3; P.sx = 0.8;
      burst(P.x + P.w / 2, P.y + P.h, 6, COL.ink, 90);
    } else if (P.wallDir) {
      P.buffer = 0;
      P.vy = -WALLJUMP_Y; P.vx = -P.wallDir * WALLJUMP_X; P.face = -P.wallDir;
      P.ink -= JUMP_COST; P.sy = 1.3; P.sx = 0.8;
      burst(P.x + P.w / 2, P.y + P.h / 2, 8, COL.ink, 120);
    }
  }

  if (P.wallDir && !P.grounded && P.vy > 0 && !dashing) {
    P.vy = Math.min(P.vy, WALL_SLIDE);
    if (Math.random() < 0.3) particles.push({ x: P.x + (P.wallDir > 0 ? P.w : 0), y: P.y + P.h * Math.random(), vx: -P.wallDir * 30, vy: 40, life: 0.3, col: COL.inkHi, size: 2 });
  }

  if (!dashing) {
    const g = Math.abs(P.vy) < 120 ? GRAV * APEX_GRAV : GRAV;
    P.vy = Math.min(FALL_CLAMP, P.vy + g * dt);
  }

  const prevY = P.y, prevX = P.x;
  P.x += P.vx * dt;
  P.y += P.vy * dt;
  P.grounded = false; P.wallDir = 0;

  if (P.vy >= 0) {
    const landed = () => {
      P.grounded = true; P.coyote = COYOTE;
      P.sy = 0.72; P.sx = 1.25;
      burst(P.x + P.w / 2, P.y + P.h, 8, COL.ink, 120);
    };
    for (const w of LEVEL.words) {
      if (w.wall) continue;
      for (const L of w.letters) {
        if (P.x + P.w > L.x + 2 && P.x < L.x + L.w - 2 &&
            prevY + P.h <= L.top + 4 && P.y + P.h >= L.top) {
          P.y = L.top - P.h; P.vy = 0;
          if (!P.grounded) { landed(); w.wobV += 3; }
        }
      }
    }
    for (const b of wallBoxes()) {
      if (P.x + P.w > b.x + 2 && P.x < b.x + b.w - 2 &&
          prevY + P.h <= b.y + 4 && P.y + P.h >= b.y) {
        P.y = b.y - P.h; P.vy = 0;
        if (!P.grounded) landed();
      }
    }
  }
  if (P.grounded) P.coyote = COYOTE;

  for (const b of wallBoxes()) {
    if (P.y + P.h > b.y + 6 && P.y < b.y + b.h) {
      if (prevX + P.w <= b.x && P.x + P.w > b.x) { P.x = b.x - P.w; P.vx = Math.min(0, P.vx); if (!P.grounded && keys.right) P.wallDir = 1; }
      else if (prevX >= b.x + b.w && P.x < b.x + b.w) { P.x = b.x + b.w; P.vx = Math.max(0, P.vx); if (!P.grounded && keys.left) P.wallDir = -1; }
    }
  }

  if (Math.abs(P.vx) > 20) P.ink -= MOVE_DRAIN * dt;
  P.ink = Math.min(INK_MAX, P.ink);

  for (const f of LEVEL.floats) {
    if (f.done) continue;
    let all = true;
    for (const L of f.letters) {
      if (L.got) continue;
      const cx = L.x + L.w / 2, cy = L.y - 10 + Math.sin(S.time * 2 + L.x) * 3;
      if (Math.abs(P.x + P.w / 2 - cx) < 26 && Math.abs(P.y + P.h / 2 - cy) < 30) {
        L.got = true; P.ink = Math.min(INK_MAX, P.ink + ABSORB);
        burst(cx, cy, 8, COL.paper, 110);
        popup(cx, cy - 14, '+' + ABSORB, COL.paper);
      }
      if (!L.got) all = false;
    }
    if (all) {
      f.done = true; P.ink = Math.min(INK_MAX, P.ink + WORD_BONUS);
      popup(P.x + P.w / 2, P.y - 20, '"' + f.t + '" +' + WORD_BONUS, COL.inkHi);
      burst(P.x + P.w / 2, P.y, 14, COL.inkHi, 160);
    }
  }

  for (const c of LEVEL.checkpoints) {
    const cdx = P.x + P.w / 2 - c.x, cdy = P.y + P.h / 2 - c.y;
    if (!c.hit && cdx * cdx + cdy * cdy < 30 * 30) {
      c.hit = true;
      S.respawnAt = { x: c.x - 30, y: c.y - 60 };
      popup(c.x, c.y - 24, 'checkpoint', COL.inkHi);
      burst(c.x, c.y, 10, COL.inkHi, 120);
    }
  }

  const dx = P.x + P.w / 2 - LEVEL.exit.x, dy = P.y + P.h / 2 - LEVEL.exit.y;
  if (dx * dx + dy * dy < 34 * 34) complete();

  if (P.y > LEVEL.height || P.ink <= 0) { P.ink = Math.max(0, P.ink); die(); }

  P.sx += (1 - P.sx) * Math.min(1, 14 * dt);
  P.sy += (1 - P.sy) * Math.min(1, 14 * dt);

  for (const w of LEVEL.words) {
    w.wobV += -w.wob * 180 * dt - w.wobV * 8 * dt;
    w.wob += w.wobV * dt;
  }

  if (Math.abs(P.vx) > 40 || dashing) {
    trail.push({ x: P.x + P.w / 2, y: P.y + P.h / 2, life: dashing ? 0.5 : 0.3, w: dashing ? 7 : 4 });
  }
  for (const t of trail) t.life -= dt;
  trail = trail.filter(t => t.life > 0);

  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt; }
  particles = particles.filter(p => p.life > 0);
  for (const p of popups) { p.y -= 40 * dt; p.life -= dt * 0.8; }
  popups = popups.filter(p => p.life > 0);

  const tx = Math.max(0, Math.min(LEVEL.width - W, P.x - W * 0.38 + P.face * 40));
  const ty = Math.max(0, Math.min(LEVEL.height - H, P.y - H * 0.55));
  S.cam.x += (tx - S.cam.x) * Math.min(1, 8 * dt);
  S.cam.y += (ty - S.cam.y) * Math.min(1, 8 * dt);
  S.shake = Math.max(0, S.shake - 20 * dt);
}

/* render */
function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, COL.bg0); g.addColorStop(1, COL.bg1);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  const shx = (Math.random() - 0.5) * S.shake, shy = (Math.random() - 0.5) * S.shake;
  ctx.save();
  ctx.translate(-S.cam.x + shx, -S.cam.y + shy);

  ctx.strokeStyle = COL.faint; ctx.lineWidth = 1;
  for (let y = 120; y < LEVEL.height; y += 90) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(LEVEL.width, y); ctx.stroke();
  }

  ctx.font = '400 20px ' + SANS; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  for (const h of LEVEL.hints) {
    ctx.fillStyle = 'rgba(242,234,216,' + (0.30 + Math.sin(S.time * 1.5 + h.x) * 0.08) + ')';
    ctx.fillText(h.t, h.x, h.y);
  }

  ctx.font = '700 ' + FS + 'px ' + SERIF;
  for (const w of LEVEL.words) {
    ctx.save();
    const midX = w.x + w.w / 2;
    ctx.translate(midX, w.y);
    ctx.rotate(w.wob * 0.02);
    ctx.translate(-midX, -w.y);
    ctx.fillStyle = COL.paper;
    ctx.shadowColor = 'rgba(242,234,216,0.35)'; ctx.shadowBlur = 8;
    for (const L of w.letters) ctx.fillText(L.ch, L.x, L.base);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  ctx.font = '700 28px ' + SERIF;
  for (const f of LEVEL.floats) {
    for (const L of f.letters) {
      if (L.got) continue;
      const bob = Math.sin(S.time * 2 + L.x) * 3;
      ctx.fillStyle = COL.inkHi;
      ctx.shadowColor = COL.ink; ctx.shadowBlur = 12;
      ctx.fillText(L.ch, L.x, L.y + bob);
      ctx.shadowBlur = 0;
    }
  }

  ctx.font = '700 34px ' + SERIF;
  for (const c of LEVEL.checkpoints) {
    const bob = Math.sin(S.time * 2 + c.x) * 3;
    ctx.fillStyle = c.hit ? COL.paperDim : COL.inkHi;
    ctx.shadowColor = COL.ink; ctx.shadowBlur = c.hit ? 4 : 14;
    ctx.textAlign = 'center';
    ctx.fillText(';', c.x, c.y + bob);
    ctx.textAlign = 'left'; ctx.shadowBlur = 0;
  }

  const e = LEVEL.exit, pr = 10 + Math.sin(S.time * 3) * 2;
  ctx.beginPath(); ctx.arc(e.x, e.y, pr, 0, Math.PI * 2);
  ctx.fillStyle = COL.paper;
  ctx.shadowColor = '#fff'; ctx.shadowBlur = 24;
  ctx.fill(); ctx.shadowBlur = 0;
  ctx.font = '400 16px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.textAlign = 'center'; ctx.fillText('the end', e.x, e.y - 30); ctx.textAlign = 'left';

  for (const t of trail) {
    ctx.beginPath(); ctx.arc(t.x, t.y, t.w * (t.life / 0.5), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(77,124,254,' + (t.life * 0.8) + ')';
    ctx.fill();
  }

  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
    ctx.fillStyle = p.col;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (S.mode !== 'dead') {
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

  ctx.font = '700 16px ' + SANS;
  for (const p of popups) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.col;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  drawHUD();
  if ('ontouchstart' in window || navigator.maxTouchPoints > 0) drawTouch();
  if (S.mode === 'complete') drawComplete();
}

function drawHUD() {
  const gx = 22, gy = 22, gw = 150, gh = 14;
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
  ctx.lineTo(gx + gw + 18, gy + 2);
  ctx.lineTo(gx + gw + 18, gy + gh - 2);
  ctx.closePath(); ctx.fill();
  ctx.font = '600 12px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.fillText('INK', gx, gy + gh + 16);
  if (S.deaths) ctx.fillText('deaths ' + S.deaths, gx + 40, gy + gh + 16);
  ctx.restore();

  if (S.titleT < 3.5) {
    const a = S.titleT < 3 ? 1 : (3.5 - S.titleT) * 2;
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = '700 26px ' + SERIF;
    ctx.fillStyle = COL.paper;
    ctx.shadowColor = 'rgba(242,234,216,0.5)'; ctx.shadowBlur = 10;
    ctx.fillText(LEVEL.name, W / 2, 44);
    ctx.shadowBlur = 0;
    ctx.font = '400 13px ' + SANS; ctx.fillStyle = COL.paperDim;
    ctx.fillText('stage 0 - feel test', W / 2, 64);
    ctx.textAlign = 'left'; ctx.globalAlpha = 1;
  }
}

function drawTouch() {
  layoutTouch();
  ctx.save();
  for (const b of touchBtns) {
    const on = (b.id === 'left' && keys.left) || (b.id === 'right' && keys.right) ||
               (b.id === 'jump' && keys.jump) || (b.id === 'dash' && keys.dash);
    ctx.globalAlpha = on ? 0.55 : 0.22;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(242,234,216,0.25)'; ctx.fill();
    ctx.strokeStyle = COL.paper; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.globalAlpha = on ? 0.9 : 0.5;
    ctx.fillStyle = COL.paper;
    ctx.font = '700 ' + Math.round(b.r * 0.34) + 'px ' + SANS;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(b.label, b.x, b.y);
  }
  ctx.restore();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

function drawComplete() {
  ctx.fillStyle = 'rgba(10,10,18,0.72)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '700 42px ' + SERIF;
  ctx.fillStyle = COL.paper;
  ctx.shadowColor = 'rgba(242,234,216,0.6)'; ctx.shadowBlur = 16;
  ctx.fillText('FIRST DRAFT COMPLETE', W / 2, H / 2 - 60);
  ctx.shadowBlur = 0;
  ctx.font = '400 18px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.fillText('ink left ' + Math.round(P.ink) + '  ·  time ' + S.time.toFixed(1) + 's  ·  deaths ' + S.deaths, W / 2, H / 2 - 16);
  ctx.font = '700 30px ' + SANS; ctx.fillStyle = COL.inkHi;
  ctx.fillText('eloquence ' + S.score, W / 2, H / 2 + 26);
  ctx.font = '400 15px ' + SANS; ctx.fillStyle = COL.paperDim;
  ctx.fillText('best ' + best + '  ·  press R or tap to replay', W / 2, H / 2 + 62);
  ctx.textAlign = 'left';
}

/* main loop: fixed 60Hz, slow-mo on death, pause when hidden */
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
    if (S.slow <= 0 && S.mode === 'dead') respawn();
  }
  acc += dt * scale;
  while (acc >= STEP) {
    acc -= STEP;
    if (S.mode === 'play') step(STEP);
  }
  draw();
}

spawn();
requestAnimationFrame(frame);
window.__inkling = { S, P, LEVEL, keys };
