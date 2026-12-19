// engine_demo.js — uses the Engine layer only: init / input / physics / assets / fixed-step hooks.
import * as THREE from 'three';
import { Engine, ECS } from './engine/index.js';

const engine = await new Engine({ container: 'app', gravity: { x: 0, y: -24, z: 0 } }).init();
window.__engine = engine;

// ---- scene basics via engine.add -----------------------------------------
const groundMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 1, 80), new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.95 }));
groundMesh.position.y = -0.5; engine.add(groundMesh);
engine.add(new THREE.GridHelper(80, 40, 0x2b3a55, 0x1b2740));
engine.physics.addGround({ y: 0, hx: 40, hz: 40 });

// ---- assets.models + static colliders -------------------------------------
const crate = await engine.assets.model('crate');
for (const [cx, cz] of [[2.6, -2.6], [-3.2, 1.9], [1.8, 3.6], [-2.4, -3.4], [5.5, 3.0]]) {
  const m = crate.scene.clone(true); m.position.set(cx, 0.45, cz); engine.add(m);
  engine.physics.addBox({ x: cx, y: 0.45, z: cz, hx: 0.5, hy: 0.4, hz: 0.5 });
}

// ---- 40 dynamic boxes (pure engine.physics) -------------------------------
const NBOX = 40;
const boxMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x4d6bfe, roughness: 0.5 }), NBOX);
boxMesh.frustumCulled = false; engine.add(boxMesh);
const dyn = [];
let s = 987654321; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
for (let i = 0; i < NBOX; i++) {
  const r = engine.physics.addBox({ x: (rnd() - 0.5) * 8, y: 2 + i * 0.35, z: (rnd() - 0.5) * 8, hx: 0.25, hy: 0.25, hz: 0.25, fixed: false });
  dyn.push(r.body);
}
const _m = new THREE.Matrix4();
engine.onUpdate(() => {
  for (let i = 0; i < NBOX; i++) { const t = dyn[i].translation(); _m.makeTranslation(t.x, t.y, t.z); boxMesh.setMatrixAt(i, _m); }
  boxMesh.instanceMatrix.needsUpdate = true;
});

// ---- character controller via engine.physics.addCharacter -------------
const char = engine.physics.addCharacter({ x: 0, y: 0.8, z: 0, radius: 0.3, halfHeight: 0.5 });
const wave = await engine.assets.model('wave');
const playerRoot = new THREE.Group(); playerRoot.add(wave.scene); playerRoot.scale.setScalar(0.82); engine.add(playerRoot);
const mixer = new THREE.AnimationMixer(wave.scene);
if (wave.animations.length) mixer.clipAction(wave.animations[0]).play();

// ---- ECS through the engine: spinning orbs -------------------------------
const MAX = 64;
const ecs = new ECS({
  Pos: { x: new Float32Array(MAX), y: new Float32Array(MAX), z: new Float32Array(MAX) },
  Spin: new Float32Array(MAX),
  Orb: { value: new Float32Array(MAX) },
});
engine.useECS(ecs);
const orbGeo = new THREE.OctahedronGeometry(0.22, 0);
const orbs = [];
for (let i = 0; i < 6; i++) {
  const e = ecs.spawn('Pos', 'Spin', 'Orb');
  ecs.components.Pos.x[e] = Math.cos(i) * 5; ecs.components.Pos.y[e] = 1.4; ecs.components.Pos.z[e] = Math.sin(i) * 5;
  const m = new THREE.Mesh(orbGeo, new THREE.MeshStandardMaterial({ color: 0xffd15c, emissive: 0x553300 })); engine.entities.attach(e, m);
  orbs[e] = m;
}
engine.onFixed((dt) => {
  const q = ecs.query('Orb', 'Spin');
  for (let i = 0; i < q.length; i++) ecs.components.Spin[q[i]] += dt;
  ecs.tick(dt);
});

// ---- input via engine.input ------------------------------------------------
engine.input.bind('forward', 'KeyW').bind('back', 'KeyS').bind('left', 'KeyA').bind('right', 'KeyD').bind('jump', 'Space').bind('sprint', 'ShiftLeft', 'ShiftRight');
let yaw = 0, pitch = 0.32, vx = 0, vy = 0, vz = 0;
engine.renderer.domElement.addEventListener('click', () => engine.input.lock());

engine.onFixed((dt) => {
  const a = engine.input.moveAxes();
  let mx = 0, mz = 0;
  if (a.x || a.y) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    mx = fx * a.y + rx * a.x; mz = fz * a.y + rz * a.x;
    const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
  }
  const speed = engine.input.down('sprint') ? 8 : 4.4;
  const k = 1 - Math.exp(-14 * dt);
  vx += (mx * speed - vx) * k; vz += (mz * speed - vz) * k;
  vy += -24 * dt;
  if (char.grounded && engine.input.down('jump')) vy = 7.6;
  if (char.grounded && vy < 0) vy = 0;
  char.move(vx * dt, vy * dt, vz * dt);
  if (char.grounded && vy < 0) vy = 0;
});

engine.onUpdate((dt) => {
  const mm = engine.input.takeMouse();
  if (engine.input.locked) { yaw -= mm.dx * 0.0022; pitch = Math.max(-0.2, Math.min(0.9, pitch - mm.dy * 0.0022)); }
  playerRoot.position.set(char.pos.x, char.pos.y - 0.8, char.pos.z);
  if (Math.hypot(vx, vz) > 0.3) playerRoot.rotation.y = Math.atan2(vx, vz);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), dist = 5.2;
  engine.camera.position.set(char.pos.x + Math.sin(yaw) * cp * dist, char.pos.y + 0.9 + sp * dist, char.pos.z + Math.cos(yaw) * cp * dist);
  engine.camera.lookAt(char.pos.x, char.pos.y + 0.9, char.pos.z);
  mixer.update(dt);
  const q = ecs.query('Orb', 'Spin');
  for (let i = 0; i < q.length; i++) { const e = q[i], m = orbs[e]; if (!m) continue; m.position.set(ecs.components.Pos.x[e], ecs.components.Pos.y[e], ecs.components.Pos.z[e]); m.rotation.y = ecs.components.Spin[e] * 2; }
  document.getElementById('stat').innerHTML = '<b>' + engine.fps + '</b> fps · bodies <b>' + dyn.length + '</b> · grounded <b>' + char.grounded + '</b> · ECS orbs <b>' + q.length + '</b>';
});

engine.start();
window.__engineState = () => ({ fps: engine.fps, pos: [+char.pos.x.toFixed(2), +char.pos.y.toFixed(2), +char.pos.z.toFixed(2)], grounded: char.grounded, bodies: dyn.length, orbs: ecs.query('Orb').length, frame: engine.frame });
window.__engineReady = true;