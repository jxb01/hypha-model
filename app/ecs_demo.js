// ecs_demo.js — bitECS 0.4: N entities, SoA components, a query-driven system,
// rendered with ONE InstancedMesh (matrix filled straight from the component arrays).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWorld, addEntity, addComponent, query, deleteWorld } from './vendor/bitecs/bitecs.mjs';

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
await renderer.init();
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b12);
scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x222233, 2.0));
const sun = new THREE.DirectionalLight(0xffffff, 3.0);
sun.position.set(6, 10, 5); scene.add(sun);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 400);
camera.position.set(12, 9, 14);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0); controls.enableDamping = true;

const LIMIT = 5;
let world = null, eids = null, count = 0, inst = null;
let Color = null;
const state = { count: 0, ecsMs: 0, fps: 0 };
window.__ecsState = () => state;
window.__ecsSetCount = (n) => build(n);

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function build(n) {
  if (world) { try { deleteWorld(world); } catch (e) {} }
  if (inst) { scene.remove(inst); inst.dispose(); inst = null; }
  count = n;

  world = createWorld({
    components: {
      Position: { x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n) },
      Velocity: { x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n) },
      Size: new Float32Array(n),
      Color: { r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n) },
    },
    time: { delta: 0, elapsed: 0, then: performance.now() },
  });
  const { Position, Velocity, Size } = world.components;
  Color = world.components.Color;

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  inst = new THREE.InstancedMesh(geo, mat, n);
  inst.frustumCulled = false;
  scene.add(inst);
  const col = new THREE.Color();
  const rnd = mulberry32(42);
  eids = new Uint32Array(n);

  for (let i = 0; i < n; i++) {
    const e = addEntity(world);
    addComponent(world, e, Position); addComponent(world, e, Velocity);
    addComponent(world, e, Size); addComponent(world, e, Color);
    eids[i] = e;
    Position.x[e] = (rnd() - 0.5) * 2 * LIMIT;
    Position.y[e] = (rnd() - 0.5) * 2 * LIMIT;
    Position.z[e] = (rnd() - 0.5) * 2 * LIMIT;
    Velocity.x[e] = (rnd() - 0.5) * 4;
    Velocity.y[e] = (rnd() - 0.5) * 4;
    Velocity.z[e] = (rnd() - 0.5) * 4;
    Size[e] = 0.08 + rnd() * 0.12;
    Color.r[e] = 0.3 + rnd() * 0.5; Color.g[e] = 0.5 + rnd() * 0.4; Color.b[e] = 0.8 + rnd() * 0.2;
    col.setRGB(Color.r[e], Color.g[e], Color.b[e]);
    inst.setColorAt(i, col);
  }
  inst.instanceColor.needsUpdate = true;
  state.count = n; state.ecsMs = 0; state.fps = 0;
  for (const b of document.querySelectorAll('#bar button')) b.classList.toggle('on', +b.dataset.n === n);
}

// the ECS system: integrate + bounce inside the cube, reading/writing component arrays only
function stepECS(dt) {
  const { Position, Velocity } = world.components;
  const q = query(world, [Position, Velocity]);
  for (let i = 0; i < q.length; i++) {
    const e = q[i];
    let x = Position.x[e] + Velocity.x[e] * dt;
    let y = Position.y[e] + Velocity.y[e] * dt;
    let z = Position.z[e] + Velocity.z[e] * dt;
    if (x > LIMIT) { x = LIMIT; Velocity.x[e] = -Velocity.x[e]; } else if (x < -LIMIT) { x = -LIMIT; Velocity.x[e] = -Velocity.x[e]; }
    if (y > LIMIT) { y = LIMIT; Velocity.y[e] = -Velocity.y[e]; } else if (y < -LIMIT) { y = -LIMIT; Velocity.y[e] = -Velocity.y[e]; }
    if (z > LIMIT) { z = LIMIT; Velocity.z[e] = -Velocity.z[e]; } else if (z < -LIMIT) { z = -LIMIT; Velocity.z[e] = -Velocity.z[e]; }
    Position.x[e] = x; Position.y[e] = y; Position.z[e] = z;
  }
}

let last = performance.now(), winT = performance.now(), frames = 0, ecsSum = 0;

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  world.time.delta = dt;
  world.time.elapsed += dt;

  const t0 = performance.now();
  stepECS(dt);
  const ecsMs = performance.now() - t0;
  ecsSum += ecsMs;

  const { Position, Size } = world.components;
  const arr = inst.instanceMatrix.array;
  for (let i = 0; i < count; i++) {
    const e = eids[i], o = i * 16, s = Size[e];
    arr[o] = s; arr[o + 5] = s; arr[o + 10] = s;
    arr[o + 12] = Position.x[e]; arr[o + 13] = Position.y[e]; arr[o + 14] = Position.z[e];
  }
  inst.instanceMatrix.needsUpdate = true;

  controls.update();
  renderer.render(scene, camera);
  frames++;
  if (now - winT >= 500) {
    state.fps = Math.round(frames * 1000 / (now - winT));
    state.ecsMs = +(ecsSum / frames).toFixed(2);
    document.getElementById('stat').innerHTML = '<b>' + count.toLocaleString('en-US') + '</b> entities · ECS <b>' + state.ecsMs + '</b> ms/frame · <b>' + state.fps + '</b> fps';
    frames = 0; ecsSum = 0; winT = now;
  }
});

for (const n of [5000, 20000, 50000, 100000]) {
  const b = document.createElement('button');
  b.textContent = n.toLocaleString('en-US'); b.dataset.n = n;
  b.onclick = () => build(n);
  document.getElementById('bar').appendChild(b);
}
build(+(new URLSearchParams(location.search).get('n') || 20000));
window.__ecsReady = true;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});