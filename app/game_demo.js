// game_demo.js — vertical slice: <h-model> → GLB assets + Rapier character controller
// + bitECS entities + three AnimationMixer + Howler SFX + HUD.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createWorld, addEntity, addComponent, query, removeEntity } from './vendor/bitecs/bitecs.mjs';
const RAPIER = (await import('./vendor/rapier/rapier_simd.mjs')).default;
await RAPIER.init();

// ---- in-page WAV synth (no audio requests → no IDM popups) ----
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
const blip = new window.Howl({ src: [wavDataURI(0.12, (t) => Math.sin(2 * Math.PI * (440 + 440 * t / 0.12) * t) * Math.exp(-t * 30) * 0.5)], pool: 8, volume: 0.45 });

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

const loader = new GLTFLoader();
const [waveGltf, starGltf, crateGltf] = await Promise.all([
  loader.loadAsync('./exports/wave.lod0.glb'),
  loader.loadAsync('./exports/star.lod0.glb'),
  loader.loadAsync('./exports/crate.lod0.glb'),
]);

const playerRoot = new THREE.Group();
playerRoot.add(waveGltf.scene);
playerRoot.scale.setScalar(0.82);
scene.add(playerRoot);
const mixer = new THREE.AnimationMixer(waveGltf.scene);
if (waveGltf.animations.length) mixer.clipAction(waveGltf.animations[0]).play();

// ---- Rapier world ---------------------------------------------------------
const FIXED = 1 / 60;
const pworld = new RAPIER.World({ x: 0, y: -24, z: 0 });
pworld.timestep = FIXED;
const groundBody = pworld.createRigidBody(RAPIER.RigidBodyDesc.fixed());
pworld.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0), groundBody);

const CRATES = [[2.6, -2.6], [-3.2, 1.9], [1.8, 3.6], [-2.4, -3.4], [5.5, 3.0]];
for (const [cx, cz] of CRATES) {
  const m = crateGltf.scene.clone(true); m.position.set(cx, 0.45, cz); scene.add(m);
  const b = pworld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 0.45, cz));
  pworld.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.4, 0.5), b);
}

const pos = { x: 0, y: 0.8, z: 0 };
let vx = 0, vy = 0, vz = 0, grounded = true;
const playerBody = pworld.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z));
const playerCol = pworld.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.3), playerBody);
const cc = pworld.createCharacterController(0.02);
cc.enableAutostep(0.45, 0.2, true);
cc.enableSnapToGround(0.5);
cc.setApplyImpulsesToDynamicBodies(true);
cc.setMaxSlopeClimbAngle(50 * Math.PI / 180);

// ---- bitECS world ---------------------------------------------------------
const MAX = 256;
const ecs = createWorld({
  components: {
    Player: { id: new Float32Array(MAX) },
    Pos: { x: new Float32Array(MAX), y: new Float32Array(MAX), z: new Float32Array(MAX) },
    Spin: new Float32Array(MAX),
    Star: { value: new Float32Array(MAX) },
  },
  time: { delta: 0, elapsed: 0, then: performance.now() },
});
const { Player, Pos, Spin, Star } = ecs.components;
const playerEid = addEntity(ecs);
addComponent(ecs, playerEid, Player); addComponent(ecs, playerEid, Pos);

const STAR_COUNT = 12;
const stars = [];
const starByCollider = new Map();
let score = 0, soundPlays = 0, jumps = 0;
const hudScore = document.getElementById('score');
const toastEl = document.getElementById('toast');
let toastTimer = 0;
function showToast(txt, ms) { toastEl.textContent = txt; toastEl.style.opacity = '1'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, ms || 900); }

for (let i = 0; i < STAR_COUNT; i++) {
  const a = i / STAR_COUNT * Math.PI * 2 + 0.3;
  const rr = 5 + (i % 3) * 2.2;
  const x = Math.cos(a) * rr, z = Math.sin(a) * rr, y = 1.15;
  const e = addEntity(ecs);
  addComponent(ecs, e, Pos); addComponent(ecs, e, Spin); addComponent(ecs, e, Star);
  Pos.x[e] = x; Pos.y[e] = y; Pos.z[e] = z; Star.value[e] = 1;
  const mesh = starGltf.scene.clone(true);
  mesh.position.set(x, y, z); mesh.scale.setScalar(0.8); scene.add(mesh);
  const body = pworld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
  const col = pworld.createCollider(RAPIER.ColliderDesc.ball(0.8).setSensor(true)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
    .setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL), body);
  starByCollider.set(col.handle, e);
  stars[e] = { mesh, body, collider: col, collected: false, baseY: y };
}

const events = new RAPIER.EventQueue(true);

function collectStar(e) {
  const s = stars[e];
  if (!s || s.collected) return;
  s.collected = true; s.mesh.visible = false;
  starByCollider.delete(s.collider.handle);
  pworld.removeRigidBody(s.body);
  removeEntity(ecs, e);
  score++; soundPlays++;
  blip.rate(0.85 + score * 0.04); blip.play();
  hudScore.textContent = String(score);
  showToast('+1 星尘  ' + score + ' / ' + STAR_COUNT);
  if (score === STAR_COUNT) showToast('🎉 全部收集完成!', 3000);
}

// ---- input ---------------------------------------------------------------
const keys = Object.create(null);
window.addEventListener('keydown', (e) => { if (e.code === 'Space') e.preventDefault(); keys[e.code] = true; });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
let yaw = 0, pitch = 0.32, locked = false;
const overlay = document.getElementById('overlay');
renderer.domElement.addEventListener('click', () => { if (!locked) renderer.domElement.requestPointerLock(); });
overlay.addEventListener('click', () => renderer.domElement.requestPointerLock());
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  overlay.style.display = locked ? 'none' : 'flex';
});
document.addEventListener('mousemove', (e) => {
  if (!locked) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-0.2, Math.min(0.9, pitch - e.movementY * 0.0022));
});

// ---- fixed timestep: character controller + ECS + collision events -------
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

  // ECS star spin system
  const q = query(ecs, [Star, Spin]);
  for (let i = 0; i < q.length; i++) Spin[q[i]] += dt * 1.5;

  Pos.x[playerEid] = pos.x; Pos.y[playerEid] = pos.y; Pos.z[playerEid] = pos.z;
  ecs.time.delta = dt; ecs.time.elapsed += dt;
}

function updateVisuals(dt) {
  playerRoot.position.set(pos.x, pos.y - 0.8, pos.z);
  if (Math.hypot(vx, vz) > 0.3) playerRoot.rotation.y = Math.atan2(vx, vz);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), dist = 5.2;
  camera.position.set(pos.x + Math.sin(yaw) * cp * dist, pos.y + 0.9 + sp * dist, pos.z + Math.cos(yaw) * cp * dist);
  camera.lookAt(pos.x, pos.y + 0.9, pos.z);
  const q = query(ecs, [Star, Spin]);
  for (let i = 0; i < q.length; i++) {
    const e = q[i], st = stars[e];
    if (!st) continue;
    st.mesh.rotation.y = Spin[e];
    st.mesh.position.y = st.baseY + Math.sin(Spin[e] * 0.8) * 0.2;
  }
}

let last = performance.now(), acc = 0, fps = 0, frames = 0, fpsT = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  acc += dt;
  let n = 0;
  while (acc >= FIXED && n < 5) { stepGame(FIXED); acc -= FIXED; n++; }
  updateVisuals(dt);
  mixer.update(dt);
  renderer.render(scene, camera);
  frames++;
  if (now - fpsT > 500) {
    fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now;
    document.getElementById('stat').innerHTML = '<b>' + fps + '</b> fps · grounded <b>' + grounded + '</b> · speed ' + Math.hypot(vx, vz).toFixed(1);
  }
});

window.__gameState = () => ({ ready: true, score, total: STAR_COUNT, pos: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)], grounded, yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2), speed: +Math.hypot(vx, vz).toFixed(2), fps, sounds: soundPlays, jumps, starsLeft: STAR_COUNT - score });
window.__gameSetKey = (code, down) => { keys[code] = !!down; };
window.__gameTeleport = (x, z) => { pos.x = x; pos.z = z; pos.y = 0.9; vy = 0; vx = 0; vz = 0; playerBody.setTranslation({ x, y: pos.y, z }, true); };
window.__gameLook = (dx, dy) => { yaw -= dx * 0.0022; pitch = Math.max(-0.2, Math.min(0.9, pitch - dy * 0.0022)); };
window.__gameStarPositions = () => { const out = []; const q = query(ecs, [Star, Pos]); for (let i = 0; i < q.length; i++) { const e = q[i]; out.push([+Pos.x[e].toFixed(2), +Pos.y[e].toFixed(2), +Pos.z[e].toFixed(2)]); } return out; };
window.__gameReady = true;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});