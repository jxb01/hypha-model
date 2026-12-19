// game_demo.js — 星尘收集 v2 content example, rebuilt on the engine layer.
// Uses: Engine (loop/render), ECS, Physics, Input, AudioBus, UI, Assets, EntityScene.
import * as THREE from 'three';
import { Engine, ECS } from './engine/index.js';

const engine = await new Engine({ container: 'app', gravity: { x: 0, y: -24, z: 0 } }).init();
window.__engine = engine;
const scene = engine.scene, camera = engine.camera, ui = engine.ui, physics = engine.physics;
scene.fog = new THREE.FogExp2(0x070b12, 0.014);

engine.input.bind('forward', 'KeyW').bind('back', 'KeyS').bind('left', 'KeyA').bind('right', 'KeyD')
  .bind('jump', 'Space').bind('sprint', 'ShiftLeft', 'ShiftRight');

// ---- audio via the engine audio bus (synth → Howl) -------------------------
const blip = engine.assets.synth('blip', 0.12, (t) => Math.sin(2 * Math.PI * (440 + 440 * t / 0.12) * t) * Math.exp(-t * 30) * 0.5, { pool: 8, volume: 0.4 });
const hurtSfx = engine.assets.synth('hurt', 0.22, (t) => (Math.sin(2 * Math.PI * 80 * t) + Math.sin(t * 900) * 0.3) * Math.exp(-t * 16) * 0.8, { volume: 0.55 });
const healSfx = engine.assets.synth('heal', 0.2, (t) => Math.sin(2 * Math.PI * (660 + 440 * t * 3) * t) * Math.exp(-t * 14) * 0.5, { volume: 0.45 });
const winSfx = engine.assets.synth('win', 0.5, (t) => (Math.sin(2 * Math.PI * 523 * t) + Math.sin(2 * Math.PI * 659 * t) + Math.sin(2 * Math.PI * 784 * t)) * Math.exp(-t * 4) * 0.3, { volume: 0.5 });
let soundPlays = 0;

// ---- scene basics ----------------------------------------------------------
const ground = new THREE.Mesh(new THREE.BoxGeometry(80, 1, 80), new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.95 }));
ground.position.set(0, -0.5, 0); engine.add(ground);
const grid = new THREE.GridHelper(80, 40, 0x2b3a55, 0x1b2740); grid.position.y = 0.01; engine.add(grid);
physics.addGround({ y: 0, hx: 40, hz: 40 });
const levelRoot = new THREE.Group(); engine.add(levelRoot);

const [waveGltf, starGltf, crateGltf, wispGltf] = await Promise.all([
  engine.assets.model('wave'), engine.assets.model('star'), engine.assets.model('crate'), engine.assets.model('wisp'),
]);
const playerRoot = new THREE.Group();
playerRoot.add(waveGltf.scene); playerRoot.scale.setScalar(0.82); engine.add(playerRoot);
const mixer = new THREE.AnimationMixer(waveGltf.scene);
if (waveGltf.animations.length) mixer.clipAction(waveGltf.animations[0]).play();

// ---- level data ------------------------------------------------------------
function ring(n, r0, dr, off) {
  const out = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + off; const r = r0 + (i % 3) * dr; out.push([Math.cos(a) * r, Math.sin(a) * r]); }
  return out;
}
const LEVELS = [
  { name: '1 · 星尘草原', stars: ring(10, 4.5, 1.7, 0.3),
    crates: [[2.6, -2.6], [-3.2, 1.9], [1.8, 3.6], [-2.4, -3.4], [5.5, 3.0]],
    enemies: [{ x: 8.5, z: 0.2, speed: 1.3 }], hearts: [[0, -7.2]] },
  { name: '2 · 星灵回廊', stars: ring(12, 5.5, 1.8, 0.5),
    crates: [[0, 3], [0, -3], [4.5, 0], [-4.5, 0], [3.4, 3.4], [-3.4, -3.4]],
    enemies: [{ x: 7.5, z: 5.5, speed: 1.5 }, { x: 7, z: -4, speed: 1.5 }, { x: -7, z: 4, speed: 1.5 }], hearts: [[0, 6.8]] },
  { name: '3 · 暗影星界', stars: ring(12, 7, 2.1, 0.2),
    crates: [[2.6, -2.6], [-3.2, 1.9], [1.8, 3.6], [-2.4, -3.4], [5.5, 3.0]],
    enemies: [{ x: 5, z: 5, speed: 1.9 }, { x: -5, z: -5, speed: 1.9 }, { x: 5, z: -5, speed: 1.9 }, { x: -5, z: 5, speed: 1.9 }, { x: 8, z: 0.5, speed: 2.1 }],
    hearts: [[0, -6], [0, 6]] },
];

// ---- game state + save ------------------------------------------------------
const game = { phase: 'menu', level: 0, hp: 3, maxHp: 5, score: 0, time: 0, invuln: 0 };
let starsTotal = 0;
const SAVE_KEY = 'hypha.game.save.v1';
function freshSave() { return { unlocked: 1, best: {} }; }
function loadSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && s.unlocked ? s : freshSave(); } catch { return freshSave(); } }
let save = loadSave();
function storeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} }

// ---- character via engine.physics.addCharacter -----------------------------
const char = physics.addCharacter({ x: 0, y: 0.8, z: 0, radius: 0.3, halfHeight: 0.5 });
const pos = char.pos;
let vx = 0, vy = 0, vz = 0, jumps = 0;

// ---- ECS world (rebuilt per level) -----------------------------------------
const MAX = 256;
let ecs = null, comp = null, playerEid = -1;
let stars = [], enemyMeshes = [], heartMeshes = [];
let levelBodies = [];
const heartGeo = new THREE.OctahedronGeometry(0.26, 0);
const heartMat = new THREE.MeshStandardMaterial({ color: 0xff4d6d, emissive: 0x7a1230, emissiveIntensity: 1.2, roughness: 0.4 });

physics.onContact = (a, b, started) => {
  if (!started) return;
  if (a && a.star !== undefined) collectStar(a.star);
  if (b && b.star !== undefined) collectStar(b.star);
};

function clearLevel() {
  for (const body of levelBodies) physics.remove(body);
  levelBodies = [];
  while (levelRoot.children.length) levelRoot.remove(levelRoot.children[0]);
  engine.entities.clear();
  stars = []; enemyMeshes = []; heartMeshes = [];
}

function buildLevel(idx) {
  clearLevel();
  const L = LEVELS[idx];
  ecs = new ECS({
    Player: { id: new Float32Array(MAX) },
    Pos: { x: new Float32Array(MAX), y: new Float32Array(MAX), z: new Float32Array(MAX) },
    Spin: new Float32Array(MAX),
    Star: { value: new Float32Array(MAX) },
    Enemy: { speed: new Float32Array(MAX), homeX: new Float32Array(MAX), homeZ: new Float32Array(MAX), phase: new Float32Array(MAX) },
    Heart: { value: new Float32Array(MAX) },
  });
  engine.useECS(ecs);
  comp = ecs.components;
  playerEid = ecs.spawn('Player', 'Pos');

  for (const [cx, cz] of L.crates) {
    const m = crateGltf.scene.clone(true); m.position.set(cx, 0.45, cz); levelRoot.add(m);
    const b = physics.addBox({ x: cx, y: 0.45, z: cz, hx: 0.5, hy: 0.4, hz: 0.5 });
    levelBodies.push(b.body);
  }

  for (const [sx, sz] of L.stars) {
    const e = ecs.spawn('Pos', 'Spin', 'Star');
    comp.Pos.x[e] = sx; comp.Pos.y[e] = 1.15; comp.Pos.z[e] = sz; comp.Star.value[e] = 1;
    const mesh = starGltf.scene.clone(true); mesh.position.set(sx, 1.15, sz); mesh.scale.setScalar(0.8); engine.entities.attach(e, mesh);
    const sr = physics.addSphere({ x: sx, y: 1.15, z: sz, radius: 0.8, fixed: true, sensor: true, tag: { star: e } });
    levelBodies.push(sr.body);
    stars[e] = { mesh, body: sr.body, collider: sr.collider, collected: false, baseY: 1.15 };
  }

  for (const en of L.enemies) {
    const e = ecs.spawn('Pos', 'Enemy');
    comp.Pos.x[e] = en.x; comp.Pos.y[e] = 0.55; comp.Pos.z[e] = en.z;
    comp.Enemy.speed[e] = en.speed; comp.Enemy.homeX[e] = en.x; comp.Enemy.homeZ[e] = en.z; comp.Enemy.phase[e] = e * 0.7;
    const mesh = wispGltf.scene.clone(true); mesh.position.set(en.x, 0.3, en.z); mesh.scale.setScalar(0.9); engine.entities.attach(e, mesh);
    enemyMeshes[e] = mesh;
  }

  for (const [hx, hz] of L.hearts) {
    const e = ecs.spawn('Pos', 'Heart');
    comp.Pos.x[e] = hx; comp.Pos.y[e] = 0.9; comp.Pos.z[e] = hz;
    const mesh = new THREE.Mesh(heartGeo, heartMat); mesh.position.set(hx, 0.9, hz); engine.entities.attach(e, mesh);
    heartMeshes[e] = mesh;
  }

  starsTotal = L.stars.length;
  vx = 0; vy = 0; vz = 0; char.teleport(0, 0.8, 0); char.grounded = true;
  game.time = 0; game.hp = 3; game.invuln = 0; game.score = 0;
  updateHud();
}

// ---- HUD / UI via engine.ui ------------------------------------------------
function updateHud() {
  ui.setHud('<span>' + LEVELS[game.level].name + '</span><span style="color:#ff5c7a;letter-spacing:2px">' +
    '❤️'.repeat(Math.max(0, game.hp)) + '🖤'.repeat(Math.max(0, game.maxHp - game.hp)) + '</span><span>⭐ <b style="color:#ffd15c;font-size:18px">' +
    game.score + '</b> / ' + starsTotal + '</span><span style="color:#8a94a6">' + game.time.toFixed(1) + 's</span>');
}

function showMenu() {
  game.phase = 'menu';
  const btns = LEVELS.map((l, i) => {
    const un = i < save.unlocked; const best = save.best[i];
    return '<button class="hy-btn ' + (un ? 'primary' : '') + '" data-level="' + i + '"' + (un ? '' : ' disabled') + '>' + l.name + (best ? ' · ' + best.toFixed(1) + 's' : '') + (un ? '' : ' 🔒') + '</button>';
  }).join('');
  ui.showOverlay('<div class="card"><h2>星尘收集</h2><p>收集全部 ⭐ · 躲开星灵 · 吃 ❤ 回血</p><div class="levels">' + btns + '</div><p class="hy-small">WASD 移动 · 鼠标 视角 · 空格 跳 · Shift 冲刺 · Esc 暂停</p></div>');
  ui.overlayEl.querySelectorAll('button[data-level]').forEach((b) => { b.onclick = () => startLevel(+b.dataset.level); });
}

function startLevel(idx) {
  game.level = idx;
  buildLevel(idx);
  game.phase = 'playing';
  ui.hideOverlay();
  ui.toastEl.style.opacity = '0';
  updateHud();
  engine.input.lock();
}

function pauseGame() {
  if (game.phase !== 'playing') return;
  game.phase = 'paused';
  ui.showOverlay('<div class="card"><h2>已暂停</h2><p>' + LEVELS[game.level].name + ' · ⭐ ' + game.score + ' / ' + starsTotal + ' · ' + game.time.toFixed(1) + 's</p><div class="row"><button class="hy-btn primary" id="bResume">继续</button><button class="hy-btn" id="bRetry">重开本关</button><button class="hy-btn" id="bMenu">主菜单</button></div></div>');
  ui.on('#bResume', () => { ui.hideOverlay(); game.phase = 'playing'; engine.input.lock(); });
  ui.on('#bRetry', () => startLevel(game.level));
  ui.on('#bMenu', () => showMenu());
}

function levelClear() {
  game.phase = 'levelclear';
  const i = game.level;
  const prev = save.best[i];
  save.best[i] = prev == null ? game.time : Math.min(prev, game.time);
  save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, i + 2));
  storeSave();
  soundPlays++; engine.audio.play(winSfx);
  if (document.pointerLockElement) document.exitPointerLock();
  const last = i === LEVELS.length - 1;
  ui.showOverlay('<div class="card"><h2>' + (last ? '🎉 全部通关!' : '✅ 过关!') + '</h2><p>' + LEVELS[i].name + ' · 用时 ' + game.time.toFixed(1) + ' s · 生命 ' + game.hp + ' / ' + game.maxHp + '</p><div class="row">' + (last ? '' : '<button class="hy-btn primary" id="bNext">下一关 →</button>') + '<button class="hy-btn" id="bRetry">重玩</button><button class="hy-btn" id="bMenu">主菜单</button></div></div>');
  if (!last) ui.on('#bNext', () => startLevel(i + 1));
  ui.on('#bRetry', () => startLevel(i));
  ui.on('#bMenu', () => showMenu());
}

function gameOver() {
  game.phase = 'gameover';
  if (document.pointerLockElement) document.exitPointerLock();
  ui.showOverlay('<div class="card"><h2>💀 被星灵击倒了</h2><p>' + LEVELS[game.level].name + ' · 收集 ' + game.score + ' / ' + starsTotal + '</p><div class="row"><button class="hy-btn primary" id="bRetry">再来一次</button><button class="hy-btn" id="bMenu">主菜单</button></div></div>');
  ui.on('#bRetry', () => startLevel(game.level));
  ui.on('#bMenu', () => showMenu());
}

// ---- input wiring -----------------------------------------------------------
let yaw = 0, pitch = 0.32;
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && game.phase === 'playing') pauseGame(); });
document.addEventListener('pointerlockchange', () => { if (!engine.input.locked && game.phase === 'playing') pauseGame(); });
engine.renderer.domElement.addEventListener('click', () => { if (game.phase === 'playing' && !engine.input.locked) engine.input.lock(); });

// ---- fixed-step game logic --------------------------------------------------
function hurtPlayer(ex, ez) {
  game.hp -= 1; game.invuln = 1.2; soundPlays++;
  engine.audio.play(hurtSfx); ui.flash();
  ui.toast('💥 被星灵撞到 -1 ❤');
  if (game.hp <= 0) gameOver();
}

function collectStar(e) {
  const s = stars[e];
  if (!s || s.collected) return;
  s.collected = true; s.mesh.visible = false;
  physics.remove(s.body);
  { const bi = levelBodies.indexOf(s.body); if (bi >= 0) levelBodies.splice(bi, 1); }
  if (s.collider) physics.tags.delete(s.collider.handle);
  s.body = null;
  ecs.destroy(e);
  game.score++; soundPlays++;
  engine.audio.play(blip, { rate: 0.85 + game.score * 0.04 });
  ui.toast('+1 星尘  ' + game.score + ' / ' + starsTotal);
  updateHud();
  if (game.score >= starsTotal) levelClear();
}

function stepGame(dt) {
  if (game.phase !== 'playing') return;
  const a = engine.input.moveAxes();
  const f = a.y, s = a.x;
  let mx = 0, mz = 0;
  if (f || s) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    mx = fx * f + rx * s; mz = fz * f + rz * s;
    const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
  }
  const speed = engine.input.down('sprint') ? 8.0 : 4.4;
  const k = 1 - Math.exp(-14 * dt);
  vx += (mx * speed - vx) * k; vz += (mz * speed - vz) * k;

  vy += -24 * dt;
  if (char.grounded && engine.input.down('jump')) { vy = 7.6; jumps++; }
  if (char.grounded && vy < 0) vy = 0;

  char.move(vx * dt, vy * dt, vz * dt);
  if (char.grounded && vy < 0) vy = 0;

  game.time += dt;
  if (game.invuln > 0) game.invuln -= dt;

  // enemy AI: chase inside 8m, otherwise patrol a small circle around home
  const eq = ecs.query('Enemy', 'Pos');
  for (let i = 0; i < eq.length; i++) {
    const e = eq[i];
    let ex = comp.Pos.x[e], ez = comp.Pos.z[e];
    const dx = char.pos.x - ex, dz = char.pos.z - ez;
    const d = Math.hypot(dx, dz) || 1e-4;
    const sp = comp.Enemy.speed[e];
    if (d < 8) {
      ex += dx / d * sp * dt; ez += dz / d * sp * dt;
      ex = Math.max(-24, Math.min(24, ex)); ez = Math.max(-24, Math.min(24, ez));
      comp.Pos.x[e] = ex; comp.Pos.z[e] = ez;
    } else {
      comp.Enemy.phase[e] += dt * 0.6;
      comp.Pos.x[e] = comp.Enemy.homeX[e] + Math.cos(comp.Enemy.phase[e]) * 1.6;
      comp.Pos.z[e] = comp.Enemy.homeZ[e] + Math.sin(comp.Enemy.phase[e]) * 1.6;
    }
    comp.Enemy.phase[e] += dt;
    if (d < 1.05 && game.invuln <= 0) hurtPlayer(ex, ez);
  }
  if (game.phase !== 'playing') return;

  // hearts: heal when not at max hp
  const hq = ecs.query('Heart', 'Pos');
  for (let i = hq.length - 1; i >= 0; i--) {
    const e = hq[i];
    const dx = char.pos.x - comp.Pos.x[e], dz = char.pos.z - comp.Pos.z[e];
    if (dx * dx + dz * dz < 0.64 && game.hp < game.maxHp) {
      game.hp++; soundPlays++; engine.audio.play(healSfx);
      heartMeshes[e].visible = false; ecs.destroy(e);
      ui.toast('❤ +1 生命'); updateHud();
    }
  }

  const sq = ecs.query('Star', 'Spin');
  for (let i = 0; i < sq.length; i++) comp.Spin[sq[i]] += dt * 1.5;

  comp.Pos.x[playerEid] = char.pos.x; comp.Pos.y[playerEid] = char.pos.y; comp.Pos.z[playerEid] = char.pos.z;
  ecs.tick(dt);
}

function updateVisuals(dt) {
  const mm = engine.input.takeMouse();
  if (engine.input.locked) {
    yaw -= mm.dx * 0.0022;
    pitch = Math.max(-0.2, Math.min(0.9, pitch - mm.dy * 0.0022));
  }
  playerRoot.position.set(char.pos.x, char.pos.y - 0.8, char.pos.z);
  if (Math.hypot(vx, vz) > 0.3) playerRoot.rotation.y = Math.atan2(vx, vz);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), dist = 5.2;
  camera.position.set(char.pos.x + Math.sin(yaw) * cp * dist, char.pos.y + 0.9 + sp * dist, char.pos.z + Math.cos(yaw) * cp * dist);
  camera.lookAt(char.pos.x, char.pos.y + 0.9, char.pos.z);
  if (!ecs) return;
  let q = ecs.query('Star', 'Spin');
  for (let i = 0; i < q.length; i++) {
    const e = q[i], st = stars[e]; if (!st) continue;
    st.mesh.rotation.y = comp.Spin[e];
    st.mesh.position.y = st.baseY + Math.sin(comp.Spin[e] * 0.8) * 0.2;
  }
  q = ecs.query('Enemy', 'Pos');
  for (let i = 0; i < q.length; i++) {
    const e = q[i], em = enemyMeshes[e]; if (!em) continue;
    em.position.set(comp.Pos.x[e], 0.3 + Math.sin(comp.Enemy.phase[e] * 2.4) * 0.12, comp.Pos.z[e]);
    const dx = char.pos.x - comp.Pos.x[e], dz = char.pos.z - comp.Pos.z[e];
    if (dx * dx + dz * dz < 100) em.rotation.y = Math.atan2(dx, dz);
  }
  q = ecs.query('Heart');
  for (let i = 0; i < q.length; i++) {
    const e = q[i], hm = heartMeshes[e]; if (!hm) continue;
    hm.rotation.y += dt * 2.2;
    hm.position.y = 0.9 + Math.sin(performance.now() * 0.003 + e) * 0.15;
  }
}

engine.onFixed(stepGame);
let hudT = 0;
engine.onUpdate((dt) => {
  updateVisuals(dt);
  mixer.update(dt);
  hudT += dt;
  if (hudT > 0.1) {
    hudT = 0;
    if (game.phase === 'playing') updateHud();
    ui.setStat('<b>' + engine.fps + '</b> fps · grounded <b>' + char.grounded + '</b> · speed ' + Math.hypot(vx, vz).toFixed(1));
  }
});
engine.start();

// ---- test hooks -------------------------------------------------------------
window.__gameState = () => ({
  phase: game.phase, level: game.level, hp: game.hp, maxHp: game.maxHp, score: game.score, total: starsTotal, time: +game.time.toFixed(2),
  pos: [+char.pos.x.toFixed(2), +char.pos.y.toFixed(2), +char.pos.z.toFixed(2)], grounded: char.grounded, invuln: +game.invuln.toFixed(2),
  yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2), speed: +Math.hypot(vx, vz).toFixed(2), fps: engine.fps, sounds: soundPlays, jumps,
  enemies: ecs.query('Enemy', 'Pos').length, hearts: ecs.query('Heart').length,
  unlocked: save.unlocked, best: save.best,
});
window.__gameStart = (i) => startLevel(i || 0);
window.__gameMenu = () => showMenu();
window.__gameSetKey = (code, down) => { engine.input.keys[code] = !!down; };
window.__gameTeleport = (x, z) => { char.teleport(x, 0.9, z); vy = 0; vx = 0; vz = 0; };
window.__gameLook = (dx, dy) => { yaw -= dx * 0.0022; pitch = Math.max(-0.2, Math.min(0.9, pitch - dy * 0.0022)); };
window.__gameStarPositions = () => { const out = []; const q = ecs.query('Star', 'Pos'); for (let i = 0; i < q.length; i++) { const e = q[i]; out.push([+comp.Pos.x[e].toFixed(2), +comp.Pos.y[e].toFixed(2), +comp.Pos.z[e].toFixed(2)]); } return out; };
window.__gameEnemyPositions = () => { const out = []; const q = ecs.query('Enemy', 'Pos'); for (let i = 0; i < q.length; i++) { const e = q[i]; out.push([+comp.Pos.x[e].toFixed(2), +comp.Pos.z[e].toFixed(2)]); } return out; };
window.__gameHeartPositions = () => { const out = []; const q = ecs.query('Heart', 'Pos'); for (let i = 0; i < q.length; i++) { const e = q[i]; out.push([+comp.Pos.x[e].toFixed(2), +comp.Pos.z[e].toFixed(2)]); } return out; };
window.__gameResetSave = () => { save = freshSave(); storeSave(); };

await buildLevel(0);
showMenu();
window.__gameReady = true;