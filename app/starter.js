// starter.js — minimal Hypha Engine game template. Copy me and start building.
// The whole engine API is documented in docs/ENGINE.md.
import * as THREE from 'three';
import { Engine, ECS } from './engine/index.js';

const engine = await new Engine({ container: 'app' }).init();
window.__engine = engine;
const ui = engine.ui;

// ---- world ----------------------------------------------------------------
const ground = new THREE.Mesh(new THREE.BoxGeometry(40, 1, 40), new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.95 }));
ground.position.y = -0.5; engine.add(ground);
engine.physics.addGround({ y: 0, hx: 20, hz: 20 });

// ---- player: capsule character controller ----------------------------------
const player = engine.physics.addCharacter({ x: 0, y: 0.8, z: 0, radius: 0.3, halfHeight: 0.5 });
const bodyMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.0, 4, 12), new THREE.MeshStandardMaterial({ color: 0x7f9bc4 }));
engine.add(bodyMesh);
engine.input.bind('forward', 'KeyW').bind('back', 'KeyS').bind('left', 'KeyA').bind('right', 'KeyD')
  .bind('jump', 'Space').bind('sprint', 'ShiftLeft', 'ShiftRight');
engine.renderer.domElement.addEventListener('click', () => engine.input.lock());

// ---- ECS: spinning coins ------------------------------------------------
const MAX = 64;
const ecs = new ECS({
  Pos: { x: new Float32Array(MAX), y: new Float32Array(MAX), z: new Float32Array(MAX) },
  Spin: new Float32Array(MAX),
  Coin: { value: new Float32Array(MAX) },
});
engine.useECS(ecs);
const coinMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), new THREE.MeshStandardMaterial({ color: 0xffd15c, emissive: 0x553300 }));
for (let i = 0; i < 6; i++) {
  const e = ecs.spawn('Pos', 'Spin', 'Coin');
  ecs.components.Pos.x[e] = Math.cos(i) * 4; ecs.components.Pos.y[e] = 1; ecs.components.Pos.z[e] = Math.sin(i) * 4;
  const m = coinMesh.clone(); m.position.set(ecs.components.Pos.x[e], 1, ecs.components.Pos.z[e]);
  engine.entities.attach(e, m);
}

// ---- input → movement (fixed 1/60 step) ------------------------------------
let yaw = 0, pitch = 0.32, vx = 0, vy = 0, vz = 0;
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
  if (player.grounded && engine.input.down('jump')) vy = 7.6;
  if (player.grounded && vy < 0) vy = 0;
  player.move(vx * dt, vy * dt, vz * dt);
  if (player.grounded && vy < 0) vy = 0;
  const q = ecs.query('Coin', 'Spin');
  for (let i = 0; i < q.length; i++) ecs.components.Spin[q[i]] += dt * 1.5;
  ecs.tick(dt);
});

engine.onUpdate((dt) => {
  const mm = engine.input.takeMouse();
  if (engine.input.locked) { yaw -= mm.dx * 0.0022; pitch = Math.max(-0.2, Math.min(0.9, pitch - mm.dy * 0.0022)); }
  bodyMesh.position.set(player.pos.x, player.pos.y, player.pos.z);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), dist = 5;
  engine.camera.position.set(player.pos.x + Math.sin(yaw) * cp * dist, player.pos.y + 0.9 + sp * dist, player.pos.z + Math.cos(yaw) * cp * dist);
  engine.camera.lookAt(player.pos.x, player.pos.y + 0.5, player.pos.z);
  engine.entities.sync(ecs);   // Pos → position, Spin → rotation.y
  ui.setStat('<b>' + engine.fps + '</b> fps · grounded <b>' + player.grounded + '</b>');
});

engine.start();
window.__starterReady = true;