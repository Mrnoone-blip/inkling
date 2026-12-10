/* INKLING - a drop of ink in a world made of words. Three.js 3D render over identical gameplay logic. */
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
      // ambient pad: two soft detuned triangles + a fifth, breathing slowly
      const padGain = AC.createGain(); padGain.gain.value = 0.05; padGain.connect(master);
      [110, 110.7, 165].forEach((f, i) => {
        const o = AC.createOscillator(); o.type = i === 2 ? 'sine' : 'triangle'; o.frequency.value = f;
        const g = AC.createGain(); g.gain.value = i === 2 ? 0.35 : 0.5;
        o.connect(g); g.connect(padGain); o.start();
      });
      const lfo = AC.createOscillator(); lfo.frequency.value = 0.07;
      const lg = AC.createGain(); lg.gain.value = 0.018;
      lfo.connect(lg); lg.connect(padGain.gain); lfo.start();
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


const titleFx = {};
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


/* ---------- 3D render layer (Three.js r147, self-hosted) ---------- */
const K = 0.02;                    // game px -> world units
const WY = y => (520 - y) * K;     // game y (down+) -> world y (up+)
const COL = { paper: '#f4ecdd', ink: '#5b8cff', inkHi: '#a8c1ff', red: '#e14b4b' };
const SERIF = "'Fraunces Display', Georgia, 'Times New Roman', serif";
const SANS = "'Space Grotesk', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
const measureCanvas = document.createElement('canvas');
const ctx = measureCanvas.getContext('2d');
function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
function mixRgb(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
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
  return { top: mixRgb(STAGES[i].top, STAGES[i + 1].top, e), bot: mixRgb(STAGES[i].bot, STAGES[i + 1].bot, e), glow: mixRgb(STAGES[i].glow, STAGES[i + 1].glow, e) };
}

let W = 0, H = 0;
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputEncoding = THREE.sRGBEncoding;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#07070d');
scene.fog = new THREE.Fog('#0e0e19', 6, 30);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 80);

const amb = new THREE.AmbientLight(0x33334d, 0.25);
scene.add(amb);
const key = new THREE.DirectionalLight(0xfff2dd, 0.85);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -6; key.shadow.camera.right = 6;
key.shadow.camera.top = 6; key.shadow.camera.bottom = -4;
key.shadow.camera.far = 30;
key.shadow.bias = -0.002;
scene.add(key); scene.add(key.target);
const dropLight = new THREE.PointLight(0x5b8cff, 0.9, 9);
scene.add(dropLight);
/* cool rim from behind-left so the drop reads against the dark */
const rim = new THREE.DirectionalLight(0x7fa8ff, 0.5);
rim.position.set(-6, 3, -4);
scene.add(rim);

const pageMat = new THREE.MeshStandardMaterial({ color: '#0e0e19', roughness: 0.95, metalness: 0 });
const page = new THREE.Mesh(new THREE.PlaneGeometry(4000, 90), pageMat);
page.rotation.x = -Math.PI / 2;
page.position.set(40, -0.02, -8);
page.receiveShadow = true;
scene.add(page);

/* glyph textures, generated once per character in the embedded Fraunces */
const glyphCache = {};
function glyphTex(ch, color, glow) {
  const k = ch + '|' + color;
  if (glyphCache[k]) return glyphCache[k];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const b = c.getContext('2d');
  b.font = '600 88px ' + SERIF;
  b.textAlign = 'center'; b.textBaseline = 'middle';
  if (glow) { b.shadowColor = glow; b.shadowBlur = 22; }
  b.fillStyle = color;
  b.fillText(ch, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  glyphCache[k] = t;
  return t;
}
/* word baked at the exact aspect of the face it maps to: crisp, no blur-out */
function faceTex(word, faceW, faceH, bg, fg, glow) {
  const cw = Math.max(64, Math.round(faceW * 170)), chh = Math.max(32, Math.round(faceH * 170));
  const c = document.createElement('canvas');
  c.width = cw; c.height = chh;
  const b = c.getContext('2d');
  b.fillStyle = bg; b.fillRect(0, 0, cw, chh);
  let fs = chh * 0.62;
  b.font = '600 ' + fs + 'px ' + SERIF;
  const tw = b.measureText(word).width;
  if (tw > cw * 0.88) { fs *= (cw * 0.88) / tw; b.font = '600 ' + fs + 'px ' + SERIF; }
  b.textAlign = 'center'; b.textBaseline = 'middle';
  if (glow) { b.shadowColor = glow; b.shadowBlur = chh * 0.16; }
  b.fillStyle = fg;
  b.fillText(word, cw / 2, chh / 2 + fs * 0.05);
  b.shadowBlur = 0;
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}
/* transparent ghost word for the parallax field */
function ghostTex(word) {
  ctx.font = '600 ' + FS + 'px ' + SERIF;
  const wpx = Math.ceil(ctx.measureText(word).width) + 24;
  const c = document.createElement('canvas');
  c.width = wpx * 2; c.height = FS * 2 + 24;
  const b = c.getContext('2d');
  b.font = '600 ' + FS * 2 + 'px ' + SERIF;
  b.textAlign = 'center'; b.textBaseline = 'middle';
  b.fillStyle = '#ffffff';
  b.fillText(word, c.width / 2, c.height / 2 + 3);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

const sideMat = new THREE.MeshStandardMaterial({ color: '#16204a', roughness: 0.7 });
const sideMat2 = new THREE.MeshStandardMaterial({ color: '#101838', roughness: 0.75 });
const PLAT_D = 1.25;                 // slab depth: chunky enough to read as 3D
const platGroups = new Map();
function makePlatGroup(p) {
  const g = new THREE.Group();
  const wU = p.w * K, hU = LETTER_H * K;
  const frontTex = faceTex(p.word, wU, hU, '#141b40', p.alt ? '#f4ecdd' : '#e6dcc4', 'rgba(91,140,255,0.5)');
  const topTex = faceTex(p.word, wU, PLAT_D, '#e9e2d0', '#232c52', null);
  const front = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.65 });
  const top = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.85 });
  const geo = new THREE.BoxGeometry(wU, hU, PLAT_D);
  const m = new THREE.Mesh(geo, [sideMat, sideMat, top, sideMat2, front, sideMat]);
  m.castShadow = true;
  g.add(m);
  g.position.set((p.x + p.w / 2) * K, WY(p.y) + LETTER_H * K / 2, 0);
  scene.add(g);
  return { g, front, top, geo, frontTex, topTex };
}
function dropPlatGroup(rec) {
  scene.remove(rec.g);
  rec.geo.dispose(); rec.front.dispose(); rec.top.dispose(); rec.frontTex.dispose(); rec.topTex.dispose();
}

/* the Inkling: glossy lathe drop, emissive, point-lit */
const dropPts = [
  new THREE.Vector2(0, 0), new THREE.Vector2(0.13, 0.02), new THREE.Vector2(0.185, 0.14),
  new THREE.Vector2(0.15, 0.3), new THREE.Vector2(0.06, 0.44), new THREE.Vector2(0, 0.5),
];
const dropMat = new THREE.MeshPhysicalMaterial({
  color: '#0a1e66', emissive: '#3d74ff', emissiveIntensity: 0.85,
  roughness: 0.3, metalness: 0.1, clearcoat: 0.8, clearcoatRoughness: 0.3,
});
dropMat.toneMapped = false;   // keep the hero saturated; ACES washes emissive to white
const dropMesh = new THREE.Mesh(new THREE.LatheGeometry(dropPts, 26), dropMat);
dropMesh.castShadow = true;
scene.add(dropMesh);

/* trail + burst particles as additive points */
const dotTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const b = c.getContext('2d');
  const g = b.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  b.fillStyle = g; b.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
function makePoints(n, size) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const mat = new THREE.PointsMaterial({ size, map: dotTex, alphaTest: 0.01, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return pts;
}
const trailPts = makePoints(80, 0.14);
const burstPts = makePoints(320, 0.09);

/* absorb rings pool */
const ringPool = [];
for (let i = 0; i < 5; i++) {
  const rm = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48),
    new THREE.MeshBasicMaterial({ color: '#a8c1ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
  scene.add(rm);
  ringPool.push(rm);
}

/* parallax drifting word field */
const paraWords = [];
const paraList = ['story', 'fable', 'myth', 'verse', 'prose', 'rhyme', 'epic', 'draft', 'ink', 'quill'];
for (let i = 0; i < 14; i++) {
  const depth = 7 + (i % 5) * 3.8;
  const t = ghostTex(paraList[i % paraList.length]);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(7 + (i % 3) * 3.2, 2.0),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.16 + (i % 3) * 0.06, depthWrite: false, blending: THREE.AdditiveBlending, color: '#5b8cff' }));
  m.position.set(i * 6 - 14, 0.7 + ((i * 37) % 100) / 100 * 3.8, -depth);
  scene.add(m);
  paraWords.push({ m, depth, sp: 0.12 + (i % 4) * 0.05 });
}

/* float letter sprites */
const floatSprites = new Map();
function floatSprite(ch) {
  const sm = new THREE.SpriteMaterial({ map: glyphTex(ch, '#a8c1ff', '#5b8cff'), transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(sm);
  sp.scale.set(0.5, 0.5, 1);
  scene.add(sp);
  return sp;
}
const punctSprites = new Map();
function punctSprite(kind) {
  const col = kind === '!' ? '#f4ecdd' : '#a8c1ff';
  const sm = new THREE.SpriteMaterial({ map: glyphTex(kind, col, kind === '!' ? '#ffffff' : '#5b8cff'), transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(sm);
  sp.scale.set(0.58, 0.58, 1);
  scene.add(sp);
  return sp;
}

/* ---------- DOM UI ---------- */
const $ = id => document.getElementById(id);
const ui = {
  hud: $('hud'), gaugeFill: $('gaugeFill'), gauge: $('gauge'), dist: $('dist'), mute: $('muteBtn'),
  title: $('titleOv'), over: $('overOv'), overTitle: $('overTitle'), overScore: $('overScore'),
  overStats: $('overStats'), best: $('bestLine'), popLayer: $('popups'),
};
function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  ui.mute.classList.toggle('muted', muted);
}
ui.mute.addEventListener('pointerdown', e => { e.stopPropagation(); toggleMute(); });

const popDivs = [];
for (let i = 0; i < 10; i++) {
  const d = document.createElement('div');
  d.className = 'pop';
  ui.popLayer.appendChild(d);
  popDivs.push(d);
}

function showOverlay(el, on) { el.classList.toggle('show', on); }
let titleShown = false;

function updateUI() {
  const pct = Math.max(0, Math.min(1, P.ink / INK_MAX));
  ui.gaugeFill.style.width = (pct * 100).toFixed(1) + '%';
  ui.gauge.classList.toggle('low', pct < 0.25);
  ui.dist.textContent = Math.floor(S.dist / 40) + ' M';
  showOverlay(ui.hud, S.mode !== 'title');
  const isTitle = S.mode === 'title';
  if (isTitle && !titleShown) {
    ui.title.classList.remove('show');
    void ui.title.offsetWidth;   // restart the entrance animation
    ui.best.textContent = S.best ? 'BEST ' + S.best : '';
  }
  titleShown = isTitle;
  showOverlay(ui.title, isTitle);
  if (S.mode === 'over') {
    ui.overTitle.textContent = S.deathBy === 'fall' ? 'Off the page.' : 'Out of ink.';
    ui.overScore.textContent = String(S.score);
    const d = Math.floor(S.dist / 40) + ' M';
    const wds = S.words + (S.words === 1 ? ' WORD' : ' WORDS');
    ui.overStats.textContent = d + '   ·   ' + wds + '   ·   BEST ' + S.best;
  }
  showOverlay(ui.over, S.mode === 'over');
}

/* ---------- sync game state -> 3D scene ---------- */
const tmpV = new THREE.Vector3();
let camLean = 0, fovKick = 0, lastFlash = 0;
const MILESTONES = [[50, '50 M - finding your voice'], [100, '100 M - in the flow'], [200, '200 M - unwritten no more'], [350, '350 M - a novel pace'], [500, '500 M - pure eloquence']];
function sync3d(dt) {
  const sc = stageCols();
  const fogC = mixRgb(sc.top, sc.bot, 0.25);
  scene.background.setRGB(sc.top[0] / 255, sc.top[1] / 255, sc.top[2] / 255);
  scene.fog.color.setRGB(fogC[0] / 255, fogC[1] / 255, fogC[2] / 255);
  pageMat.color.setRGB(sc.bot[0] / 255 * 0.10, sc.bot[1] / 255 * 0.10, sc.bot[2] / 255 * 0.10);

  const pcx = (P.x + P.w / 2) * K;

  // platforms
  for (const p of plats) {
    if (!platGroups.has(p)) platGroups.set(p, makePlatGroup(p));
    const rec = platGroups.get(p);
    rec.g.rotation.z = p.wob * 0.02;
  }
  for (const [p, rec] of platGroups) {
    if (!plats.includes(p)) { dropPlatGroup(rec); platGroups.delete(p); }
  }

  // floats
  const seenF = new Set();
  for (const f of floats) {
    for (const L of f.letters) {
      if (L.got) continue;
      seenF.add(L);
      let sp = floatSprites.get(L);
      if (!sp) { sp = floatSprite(L.ch); floatSprites.set(L, sp); }
      const bob = Math.sin(S.time * 2 + L.x) * 3;
      sp.position.set((L.x + 8) * K, WY(L.y - 10) + bob * K, 0.72);
    }
  }
  for (const [L, sp] of floatSprites) {
    if (!seenF.has(L)) { scene.remove(sp); sp.material.dispose(); floatSprites.delete(L); }
  }

  // punctuation
  const seenC = new Set();
  for (const c of punct) {
    seenC.add(c);
    let sp = punctSprites.get(c);
    if (!sp) { sp = punctSprite(c.kind); punctSprites.set(c, sp); }
    const bob = Math.sin(S.time * 2.5 + c.x) * 3;
    sp.position.set(c.x * K, WY(c.y - 10) + bob * K, 0.72);
    const dim = (c.kind === '!' && c.used) || (c.kind === ';' && c.hit);
    sp.material.opacity = dim ? 0.3 : 1;
  }
  for (const [c, sp] of punctSprites) {
    if (!seenC.has(c)) { scene.remove(sp); sp.material.dispose(); punctSprites.delete(c); }
  }

  // player
  const visible = S.mode === 'play' || S.mode === 'title' || S.mode === 'over' || S.mode === 'dead' || S.mode === 'dying';
  dropMesh.visible = visible;
  dropMesh.position.set(pcx, WY(P.y + P.h), 0.72);
  dropMesh.scale.set(P.sx * 1.18, P.sy * 1.18, P.sx * 1.18);
  dropLight.position.set(pcx, WY(P.y + P.h) + 0.35, 1.3);

  // key light follows
  key.position.set(pcx + 3.5, 7, 5);
  key.target.position.set(pcx, 0, 0);
  key.target.updateMatrixWorld();

  // trail
  {
    const pos = trailPts.geometry.attributes.position.array;
    const col = trailPts.geometry.attributes.color.array;
    const n = Math.min(trail.length, 80);
    for (let i = 0; i < 80; i++) {
      const t = i < n ? trail[trail.length - 1 - i] : null;
      const a = t ? Math.min(1, t.life / 0.5) : 0;
      pos[i * 3] = t ? t.x * K : 0; pos[i * 3 + 1] = t ? WY(t.y) : -50; pos[i * 3 + 2] = 0.7;
      col[i * 3] = 0.36 * a; col[i * 3 + 1] = 0.51 * a; col[i * 3 + 2] = 1.0 * a;
    }
    trailPts.geometry.attributes.position.needsUpdate = true;
    trailPts.geometry.attributes.color.needsUpdate = true;
  }

  // burst particles
  {
    const pos = burstPts.geometry.attributes.position.array;
    const col = burstPts.geometry.attributes.color.array;
    const n = Math.min(particles.length, 320);
    const tc = new THREE.Color();
    for (let i = 0; i < 320; i++) {
      const p = i < n ? particles[i] : null;
      pos[i * 3] = p ? p.x * K : 0; pos[i * 3 + 1] = p ? WY(p.y) : -50; pos[i * 3 + 2] = 0.7;
      if (p) {
        try { tc.set(p.col); } catch (e) { tc.set('#5b8cff'); }
        const a = Math.max(0, Math.min(1, p.life * 2));
        col[i * 3] = tc.r * a; col[i * 3 + 1] = tc.g * a; col[i * 3 + 2] = tc.b * a;
      } else { col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; }
    }
    burstPts.geometry.attributes.position.needsUpdate = true;
    burstPts.geometry.attributes.color.needsUpdate = true;
  }

  // absorb rings
  for (let i = 0; i < ringPool.length; i++) {
    const rm = ringPool[i];
    const r = rings[i];
    if (r) {
      const p = 1 - r.life / r.maxL;
      rm.position.set(r.x * K, WY(r.y), 0.75);
      const rad = (6 + r.max * p) * K;
      rm.scale.set(rad, rad, 1);
      rm.material.opacity = (1 - p) * 0.55;
    } else rm.material.opacity = 0;
  }

  // parallax word field: drift + wrap around camera
  for (const pw of paraWords) {
    pw.m.position.x -= pw.sp * dt;
    if (pw.m.position.x < pcx - 26) pw.m.position.x = pcx + 30 + Math.random() * 8;
    pw.m.material.color.setRGB(sc.glow[0] / 255 * 1.1, sc.glow[1] / 255 * 1.1, sc.glow[2] / 255 * 1.1);
  }

  // page follows
  page.position.x = pcx;

  // milestone payoffs (render-layer watch, logic untouched)
  for (const m of MILESTONES) {
    const th = m[0] * 40;
    if (S.dist >= th && !m.hit) { m.hit = true; popup(P.x + P.w / 2, P.y - 46, m[1], '#a8c1ff'); sfx.word(); }
    if (S.dist < th) m.hit = false;
  }
  // reward punch: word-absorb flash nudges the lens
  fovKick = Math.max(0, fovKick - dt * 34);
  if ((S.flash || 0) > lastFlash + 0.1) fovKick = Math.min(9, fovKick + 6);
  lastFlash = S.flash || 0;
  camera.fov = 55 + fovKick + (P.dashT > 0 ? 6 : 0);
  camera.updateProjectionMatrix();
  // camera: low side angle, leads the run, leans on jump/dash, breathes a little
  const targetLean = (P.dashT > 0 ? -0.09 : 0) + Math.max(-0.05, Math.min(0.05, -P.vy * 0.00004));
  camLean += (targetLean - camLean) * Math.min(1, 8 * dt);
  const swayX = Math.sin(S.time * 0.9) * 0.05, swayY = Math.sin(S.time * 1.3 + 1) * 0.035;
  const asp = camera.aspect || 1;
  const lead = Math.max(0.45, Math.min(1.8, 2.4 * asp - 0.55));
  const back = Math.max(0.4, Math.min(1.2, 1.3 * asp));
  camera.position.set(pcx - back + swayX, 1.85 + swayY, 4.9);
  camera.lookAt(pcx + lead, 0.35, 0);
  camera.rotation.z += camLean;

  // popups projected to DOM
  for (let i = 0; i < popDivs.length; i++) {
    const d = popDivs[i];
    const p = popups[i];
    if (!p) { d.style.opacity = '0'; continue; }
    tmpV.set(p.x * K, WY(p.y), 0).project(camera);
    d.style.left = ((tmpV.x * 0.5 + 0.5) * 100) + '%';
    d.style.top = ((-tmpV.y * 0.5 + 0.5) * 100) + '%';
    d.style.opacity = Math.max(0, Math.min(1, p.life * 2));
    if (d.textContent !== p.text) d.textContent = p.text;
    d.style.color = p.col;
  }
}

/* ---------- input wiring ---------- */
canvas.addEventListener('pointerdown', e => { e.preventDefault(); tapDown(); });
window.addEventListener('pointerup', tapUp);
window.addEventListener('pointercancel', tapUp);
window.addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key;
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') tapDown();
});
window.addEventListener('keyup', e => {
  const k = e.key;
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') tapUp();
});

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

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
  sync3d(dt);
  updateUI();
  renderer.render(scene, camera);
}

/* boot: fonts first so word textures measure in Fraunces, then lift the veil */
function boot() {
  newRun(); S.mode = 'title';
  requestAnimationFrame(frame);
  const veil = document.getElementById('veil');
  if (veil && veil.style) { veil.style.opacity = '0'; setTimeout(() => veil.remove(), 700); }
}
if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
  Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1600))]).then(boot);
} else boot();
window.__dbg = { scene, camera, renderer, platGroups, page };
window.__inkling = { S, P, get plats() { return plats; }, get floats() { return floats; }, get punct() { return punct; }, tapDown, tapUp, newRun, step, revive, gameOver };
