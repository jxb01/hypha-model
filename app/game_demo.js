// game_demo.js — 星尘收集 v2: content layer (3 levels, wisp enemies, hearts, pause/menus, save).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createWorld, addEntity, addComponent, query, removeEntity } from './vendor/bitecs/bitecs.mjs';
const RAPIER = (await import('./vendor/rapier/rapier_simd.mjs')).default;
await RAPIER.init();

// ---- in-page WAV synth (no audio requests) ----
function wavDataURI(seconds, fn) {
  const SR = 44100, n = Math.floor(SR * seconds);
  const bytes = new Uint8Array(44 + n * 2); const dv = new DataView(bytes.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { let v = Math.max(-1, Math.min(1, fn(i / SR, i))); dv.setInt16(44 + i * 2, Math.round(v * 32767), true); }
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(bin);
}
const blip = new window.Howl({ src: [wavDataURI(0.12, (t) => Math.sin(2 * Math.PI * (440 + 440 * t / 0.12) * t) * Math.exp(-t * 30) * 0.5)], pool: 8, volume: 0.4 });
const hurtSfx = new window.Howl({ src: [wavDataURI(0.22, (t) => (Math.sin(2 * Math.PI * 80 * t) + Math.sin(t * 900) * 0.3) * Math.exp(-t * 16) * 0.8)], volume: 0.55 });
const healSfx = new window.Howl({ src: [wavDataURI(0.2, (t) => Math.sin(2 * Math.PI * (660 + 440 * t * 3) * t) * Math.exp(-t * 14) * 0.5)], volume: 0.45 });
const winSfx = new window.Howl({ src: [wavDataURI(0.5, (t) => (Math.sin(2 * Math.PI * 523 * t) + Math.sin(2 * Math.PI * 659 * t) + Math.sin(2 * Math.PI * 784 * t)) * Math.exp(-t * 4) * 0.3)], volume: 0.5 });
let soundPlays = 0;

// ---- renderer / scene -----------------------------------------------------
const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
await renderer.init();
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b12);
scene.fog = new THREE.FogExp2(0x070b12, 0.014);
scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x222233, 2.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.6); sun.position.set(8, 14, 6); scene.add(sun);
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 300);

const ground = new THREE.Mesh(new THREE.BoxGeometry(80, 1, 80), new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.95 }));
ground.position.set(0, -0.5, 0); scene.add(ground);
const grid = new THREE.GridHelper(80, 40, 0x2b3a55, 0x1b2740); grid.position.y = 0.01; scene.add(grid);
const levelRoot = new THREE.Group(); scene.add(levelRoot);

const loader = new GLTFLoader();
const [waveGltf, starGltf, crateGltf, wispGltf] = await Promise.all([
  loader.loadAsync('./exports/wave.lod0.glb'),
  loader.loadAsync('./exports/star.lod0.glb'),
  loader.loadAsync('./exports/crate.lod0.glb'),
  loader.loadAsync('./exports/wisp.lod0.glb'),
]);

const playerRoot = new THREE.Group();
playerRoot.add(waveGltf.scene);
playerRoot.scale.setScalar(0.82);
scene.add(playerRoot);
const mixer = new THREE.AnimationMixer(waveGltf.scene);
if (waveGltf.animations.length) mixer.clipAction(waveGltf.animations[0]).play();

// ---- level data -----------------------------------------------------------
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

// ---- game state + save -----------------------------------------------------
const game = { phase: 'menu', level: 0, hp: 3, maxHp: 5, score: 0, time: 0, invuln: 0 };
let starsTotal = 0;
const SAVE_KEY = 'hypha.game.save.v1';
function freshSave() { return { unlocked: 1, best: {} }; }
function loadSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && s.unlocked ? s : freshSave(); } catch { return freshSave(); } }
let save = loadSave();
function storeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} }

// ---- Rapier world ----------------------------------------------------------
const FIXED = 1 / 60;
const pworld = new RAPIER.World({ x: 0, y: -24, z: 0 });
pworld.timestep = FIXED;
const groundBody = pworld.createRigidBody(RAPIER.RigidBodyDesc.fixed());
pworld.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0), groundBody);

const pos = { x: 0, y: 0.8, z: 0 };
let vx = 0, vy = 0, vz = 0, grounded = true, jumps = 0;
const playerBody = pworld.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z));
const playerCol = pworld.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.3), playerBody);
const cc = pworld.createCharacterController(0.02);
cc.enableAutostep(0.45, 0.2, true);
cc.enableSnapToGround(0.5);
cc.setApplyImpulsesToDynamicBodies(true);
cc.setMaxSlopeClimbAngle(50 * Math.PI / 180);
const events = new RAPIER.EventQueue(true);

// ---- ECS world (rebuilt per level) ----------------------------------------
const MAX = 256;
let ecs = null, comp = null, playerEid = -1;
let stars = [], starByCollider = new Map(), enemyMeshes = [], heartMeshes = [];
let levelBodies = [];
const heartGeo = new THREE.OctahedronGeometry(0.26, 0);
const heartMat = new THREE.MeshStandardMaterial({ color: 0xff4d6d, emissive: 0x7a1230, emissiveIntensity: 1.2, roughness: 0.4 });

function clearLevel() {
  for (const b of levelBodies) { try { pworld.removeRigidBody(b); } catch {} }
  levelBodies = [];
  while (levelRoot.children.length) levelRoot.remove(levelRoot.children[0]);
  starByCollider.clear(); stars = []; enemyMeshes = []; heartMeshes = [];
}

function buildLevel(idx) {
  clearLevel();
  const L = LEVELS[idx];
  ecs = createWorld({
    components: {
      Player: { id: new Float32Array(MAX) },
      Pos: { x: new Float32Array(MAX), y: new Float32Array(MAX), z: new Float32Array(MAX) },
      Spin: new Float32Array(MAX),
      Star: { value: new Float32Array(MAX) },
      Enemy: { speed: new Float32Array(MAX), homeX: new Float32Array(MAX), homeZ: new Float32Array(MAX), phase: new Float32Array(MAX) },
      Heart: { value: new Float32Array(MAX) },
    },
    time: { delta: 0, elapsed: 0, then: performance.now() },
  });
  comp = ecs.components;
  playerEid = addEntity(ecs);
  addComponent(ecs, playerEid, comp.Player); addComponent(ecs, playerEid, comp.Pos);

  for (const [cx, cz] of L.crates) {
    const m = crateGltf.scene.clone(true); m.position.set(cx, 0.45, cz); levelRoot.add(m);
    const b = pworld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 0.45, cz));
    pworld.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.4, 0.5), b);
    levelBodies.push(b);
  }

  for (const [sx, sz] of L.stars) {
    const e = addEntity(ecs);
    addComponent(ecs, e, comp.Pos); addComponent(ecs, e, comp.Spin); addComponent(ecs, e, comp.Star);
    comp.Pos.x[e] = sx; comp.Pos.y[e] = 1.15; comp.Pos.z[e] = sz; comp.Star.value[e] = 1;
    const mesh = starGltf.scene.clone(true); mesh.position.set(sx, 1.15, sz); mesh.scale.setScalar(0.8); levelRoot.add(mesh);
    const body = pworld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(sx, 1.15, sz));
    const col = pworld.createCollider(RAPIER.ColliderDesc.ball(0.8).setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS).setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL), body);
    starByCollider.set(col.handle, e);
    levelBodies.push(body);
    stars[e] = { mesh, body, collider: col, collected: false, baseY: 1.15 };
  }

  for (const en of L.enemies) {
    const e = addEntity(ecs);
    addComponent(ecs, e, comp.Pos); addComponent(ecs, e, comp.Enemy);
    comp.Pos.x[e] = en.x; comp.Pos.y[e] = 0.55; comp.Pos.z[e] = en.z;
    comp.Enemy.speed[e] = en.speed; comp.Enemy.homeX[e] = en.x; comp.Enemy.homeZ[e] = en.z; comp.Enemy.phase[e] = e * 0.7;
    const mesh = wispGltf.scene.clone(true); mesh.position.set(en.x, 0.3, en.z); mesh.scale.setScalar(0.9); levelRoot.add(mesh);
    enemyMeshes[e] = mesh;
  }

  for (const [hx, hz] of L.hearts) {
    const e = addEntity(ecs);
    addComponent(ecs, e, comp.Pos); addComponent(ecs, e, comp.Heart);
    comp.Pos.x[e] = hx; comp.Pos.y[e] = 0.9; comp.Pos.z[e] = hz;
    const mesh = new THREE.Mesh(heartGeo, heartMat); mesh.position.set(hx, 0.9, hz); levelRoot.add(mesh);
    heartMeshes[e] = mesh;
  }

  starsTotal = L.stars.length;
  pos.x = 0; pos.y = 0.8; pos.z = 0; vx = 0; vy = 0; vz = 0; grounded = true;
  playerBody.setTranslation({ x: 0, y: 0.8, z: 0 }, true);
  game.time = 0; game.hp = 3; game.invuln = 0; game.score = 0;
  updateHud();
}

// ---- HUD / UI --------------------------------------------------------------
const lvEl = document.getElementById('lv'), heartsEl = document.getElementById('hearts');
const starsEl = document.getElementById('stars'), timerEl = document.getElementById('timer');
const overlay = document.getElementById('overlay'), toastEl = document.getElementById('toast');
const flashEl = document.getElementById('flash');
let toastTimer = 0;
function showToast(txt, ms) { toastEl.textContent = txt; toastEl.style.opacity = '1'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, ms || 900); }
function flash() { flashEl.style.opacity = '0.3'; setTimeout(() => { flashEl.style.opacity = '0'; }, 120); }
function updateHud() {
  lvEl.textContent = LEVELS[game.level].name;
  heartsEl.textContent = '❤️'.repeat(Math.max(0, game.hp)) + '🖤'.repeat(Math.max(0, game.maxHp - game.hp));
  starsEl.innerHTML = '⭐ <b>' + game.score + '</b> / ' + starsTotal;
  timerEl.textContent = game.time.toFixed(1) + 's';
}
function showOverlay(html) { overlay.innerHTML = html; overlay.classList.add('show'); }
function hideOverlay() { overlay.classList.remove('show'); overlay.innerHTML = ''; }

function showMenu() {
  game.phase = 'menu';
  const btns = LEVELS.map((l, i) => {
    const un = i < save.unlocked;
    const best = save.best[i];
    return '<button class="btn ' + (un ? 'primary' : '') + '" data-level="' + i + '"' + (un ? '' : ' disabled') + '>' + l.name + (best ? ' · ' + best.toFixed(1) + 's' : '') + (un ? '' : ' 🔒') + '</button>';
  }).join('');
  showOverlay('<div class="card"><h2>星尘收集</h2><p>收集全部 ⭐ · 躲开星灵 · 吃 ❤ 回血</p><div class="levels">' + btns + '</div><p class="small">WASD 移动 · 鼠标 视角 · 空格 跳 · Shift 冲刺 · Esc 暂停</p></div>');
  overlay.querySelectorAll('button[data-level]').forEach((b) => { b.onclick = () => startLevel(+b.dataset.level); });
}

function lockPointer() {
  try { const p = renderer.domElement.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {}
}

function startLevel(idx) {
  game.level = idx;
  buildLevel(idx);
  game.phase = 'playing';
  hideOverlay();
  toastEl.style.opacity = '0';
  updateHud();
  lockPointer();
}

function pauseGame() {
  if (game.phase !== 'playing') return;
  game.phase = 'paused';
  showOverlay('<div class="card"><h2>已暂停</h2><p>' + LEVELS[game.level].name + ' · ⭐ ' + game.score + ' / ' + starsTotal + ' · ' + game.time.toFixed(1) + 's</p><div class="row"><button class="btn primary" id="bResume">继续</button><button class="btn" id="bRetry">重开本关</button><button class="btn" id="bMenu">主菜单</button></div></div>');
  document.getElementById('bResume').onclick = () => { hideOverlay(); game.phase = 'playing'; lockPointer(); };
  document.getElementById('bRetry').onclick = () => startLevel(game.level);
  document.getElementById('bMenu').onclick = () => showMenu();
}

function levelClear() {
  game.phase = 'levelclear';
  const i = game.level;
  const prev = save.best[i];
  save.best[i] = prev == null ? game.time : Math.min(prev, game.time);
  save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, i + 2));
  storeSave();
  winSfx.play(); soundPlays++;
  if (document.pointerLockElement) document.exitPointerLock();
  const last = i === LEVELS.length - 1;
  showOverlay('<div class="card"><h2>' + (last ? '🎉 全部通关!' : '✅ 过关!') + '</h2><p>' + LEVELS[i].name + ' · 用时 ' + game.time.toFixed(1) + ' s · 生命 ' + game.hp + ' / ' + game.maxHp + '</p><div class="row">' + (last ? '' : '<button class="btn primary" id="bNext">下一关 →</button>') + '<button class="btn" id="bRetry">重玩</button><button class="btn" id="bMenu">主菜单</button></div></div>');
  if (!last) document.getElementById('bNext').onclick = () => startLevel(i + 1);
  document.getElementById('bRetry').onclick = () => startLevel(i);
  document.getElementById('bMenu').onclick = () => showMenu();
}

function gameOver() {
  game.phase = 'gameover';
  if (document.pointerLockElement) document.exitPointerLock();
  showOverlay('<div class="card"><h2>💀 被星灵击倒了</h2><p>' + LEVELS[game.level].name + ' · 收集 ' + game.score + ' / ' + starsTotal + '</p><div class="row"><button class="btn primary" id="bRetry">再来一次</button><button class="btn" id="bMenu">主菜单</button></div></div>');
  document.getElementById('bRetry').onclick = () => startLevel(game.level);
  document.getElementById('bMenu').onclick = () => showMenu();
}

// ---- input ---------------------------------------------------------------
const keys = Object.create(null);
window.addEventListener('keydown', (e) => { if (e.code === 'Space') e.preventDefault(); keys[e.code] = true; if (e.code === 'Escape' && game.phase === 'playing') pauseGame(); });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
let yaw = 0, pitch = 0.32, locked = false;
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (!locked && game.phase === 'playing') pauseGame();
});
document.addEventListener('mousemove', (e) => {
  if (!locked) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-0.2, Math.min(0.9, pitch - e.movementY * 0.0022));
});

// ---- fixed-step game logic ------------------------------------------------
function hurtPlayer(ex, ez) {
  game.hp -= 1; game.invuln = 1.2; soundPlays++;
  hurtSfx.play(); flash();
  showToast('💥 被星灵撞到 -1 ❤');
  if (game.hp <= 0) gameOver();
}

function collectStar(e) {
  const s = stars[e];
  if (!s || s.collected) return;
  s.collected = true; s.mesh.visible = false;
  starByCollider.delete(s.collider.handle);
  pworld.removeRigidBody(s.body);
  { const bi = levelBodies.indexOf(s.body); if (bi >= 0) levelBodies.splice(bi, 1); }
  s.body = null;
  removeEntity(ecs, e);
  game.score++; soundPlays++;
  blip.rate(0.85 + game.score * 0.04); blip.play();
  showToast('+1 星尘  ' + game.score + ' / ' + starsTotal);
  updateHud();
  if (game.score >= starsTotal) levelClear();
}

function stepGame(dt) {
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  let mx = 0, mz = 0;
  if (f || s) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    mx = fx * f + rx * s; mz = fz * f + rz * s;
    const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
  }
  const speed = (keys.ShiftLeft || keys.ShiftRight) ? 8.0 : 4.4;
  const k = 1 - Math.exp(-14 * dt);
  vx += (mx * speed - vx) * k; vz += (mz * speed - vz) * k;

  vy += -24 * dt;
  if (grounded && keys.Space) { vy = 7.6; grounded = false; jumps++; }
  if (grounded && vy < 0) vy = 0;

  cc.computeColliderMovement(playerCol, { x: vx * dt, y: vy * dt, z: vz * dt });
  const m = cc.computedMovement();
  pos.x += m.x; pos.y += m.y; pos.z += m.z;
  grounded = cc.computedGrounded();
  if (grounded && vy < 0) vy = 0;

  playerBody.setNextKinematicTranslation(pos);
  pworld.step(events);
  events.drainCollisionEvents((h1, h2, started) => {
    if (!started) return;
    const e1 = starByCollider.get(h1), e2 = starByCollider.get(h2);
    if (e1 !== undefined) collectStar(e1);
    if (e2 !== undefined) collectStar(e2);
  });

  if (game.phase !== 'playing') return;
  game.time += dt;
  if (game.invuln > 0) game.invuln -= dt;

  // enemy AI: chase inside 8m, otherwise patrol a small circle around home
  const eq = query(ecs, [comp.Enemy, comp.Pos]);
  for (let i = 0; i < eq.length; i++) {
    const e = eq[i];
    let ex = comp.Pos.x[e], ez = comp.Pos.z[e];
    const dx = pos.x - ex, dz = pos.z - ez;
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
  const hq = query(ecs, [comp.Heart, comp.Pos]);
  for (let i = hq.length - 1; i >= 0; i--) {
    const e = hq[i];
    const dx = pos.x - comp.Pos.x[e], dz = pos.z - comp.Pos.z[e];
    if (dx * dx + dz * dz < 0.64 && game.hp < game.maxHp) {
      game.hp++; soundPlays++; healSfx.play();
      heartMeshes[e].visible = false; removeEntity(ecs, e);
      showToast('❤ +1 生命'); updateHud();
    }
  }

  const sq = query(ecs, [comp.Star, comp.Spin]);
  for (let i = 0; i < sq.length; i++) comp.Spin[sq[i]] += dt * 1.5;

  comp.Pos.x[playerEid] = pos.x; comp.Pos.y[playerEid] = pos.y; comp.Pos.z[playerEid] = pos.z;
  ecs.time.delta = dt; ecs.time.elapsed += dt;
}

function updateVisuals(dt) {
  playerRoot.position.set(pos.x, pos.y - 0.8, pos.z);
  if (Math.hypot(vx, vz) > 0.3) playerRoot.rotation.y = Math.atan2(vx, vz);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), dist = 5.2;
  camera.position.set(pos.x + Math.sin(yaw) * cp * dist, pos.y + 0.9 + sp * dist, pos.z + Math.cos(yaw) * cp * dist);
  camera.lookAt(pos.x, pos.y + 0.9, pos.z);
  if (!ecs) return;
  let q = query(ecs, [comp.Star, comp.Spin]);
  for (let i = 0; i < q.length; i++) {
    const e = q[i], st = stars[e]; if (!st) continue;
    st.mesh.rotation.y = comp.Spin[e];
    st.mesh.position.y = st.baseY + Math.sin(comp.Spin[e] * 0.8) * 0.2;
  }
  q = query(ecs, [comp.Enemy, comp.Pos]);
  for (let i = 0; i < q.length; i++) {
    const e = q[i], mm = enemyMeshes[e]; if (!mm) continue;
    mm.position.set(comp.Pos.x[e], 0.3 + Math.sin(comp.Enemy.phase[e] * 2.4) * 0.12, comp.Pos.z[e]);
    const dx = pos.x - comp.Pos.x[e], dz = pos.z - comp.Pos.z[e];
    if (dx * dx + dz * dz < 100) mm.rotation.y = Math.atan2(dx, dz);
  }
  q = query(ecs, [comp.Heart]);
  for (let i = 0; i < q.length; i++) {
    const e = q[i], hm = heartMeshes[e]; if (!hm) continue;
    hm.rotation.y += dt * 2.2;
    hm.position.y = 0.9 + Math.sin(performance.now() * 0.003 + e) * 0.15;
  }
}

let last = performance.now(), acc = 0, fps = 0, frames = 0, fpsT = performance.now(), hudT = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (game.phase === 'playing') {
    acc += dt; let n = 0;
    while (acc >= FIXED && n < 5) { stepGame(FIXED); acc -= FIXED; n++; }
    if (n >= 5) acc = 0;
  } else acc = 0;
  updateVisuals(dt);
  mixer.update(dt);
  renderer.render(scene, camera);
  frames++;
  if (now - fpsT > 500) { fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; }
  if (now - hudT > 100) { hudT = now; if (game.phase === 'playing') updateHud(); document.getElementById('stat').innerHTML = '<b>' + fps + '</b> fps · grounded <b>' + grounded + '</b> · speed ' + Math.hypot(vx, vz).toFixed(1); }
});

// ---- test hooks ------------------------------------------------------------
window.__gameState = () => ({
  phase: game.phase, level: game.level, hp: game.hp, maxHp: game.maxHp, score: game.score, total: starsTotal, time: +game.time.toFixed(2),
  pos: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)], grounded, invuln: +game.invuln.toFixed(2),
  yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2), speed: +Math.hypot(vx, vz).toFixed(2), fps, sounds: soundPlays, jumps,
  enemies: query(ecs, [comp.Enemy, comp.Pos]).length, hearts: query(ecs, [comp.Heart]).length,
  unlocked: save.unlocked, best: save.best,
});
window.__gameStart = (i) => startLevel(i || 0);
window.__gameMenu = () => showMenu();
window.__gameSetKey = (code, down) => { keys[code] = !!down; };
window.__gameTeleport = (x, z) => { pos.x = x; pos.z = z; pos.y = 0.9; vy = 0; vx = 0; vz = 0; playerBody.setTranslation({ x, y: pos.y, z }, true); };
window.__gameLook = (dx, dy) => { yaw -= dx * 0.0022; pitch = Math.max(-0.2, Math.min(0.9, pitch - dy * 0.0022)); };
window.__gameStarPositions = () => { const out = []; const q = query(ecs, [comp.Star, comp.Pos]); for (let i = 0; i < q.length; i++) { const e = q[i]; out.push([+comp.Pos.x[e].toFixed(2), +comp.Pos.y[e].toFixed(2), +comp.Pos.z[e].toFixed(2)]); } return out; };
window.__gameEnemyPositions = () => { const out = []; const q = query(ecs, [comp.Enemy, comp.Pos]); for (let i = 0; i < q.length; i++) { const e = q[i]; out.push([+comp.Pos.x[e].toFixed(2), +comp.Pos.z[e].toFixed(2)]); } return out; };
window.__gameHeartPositions = () => { const out = []; const q = query(ecs, [comp.Heart, comp.Pos]); for (let i = 0; i < q.length; i++) { const e = q[i]; out.push([+comp.Pos.x[e].toFixed(2), +comp.Pos.z[e].toFixed(2)]); } return out; };
window.__gameResetSave = () => { save = freshSave(); storeSave(); };

await buildLevel(0);
showMenu();
window.__gameReady = true;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});