// physics_demo.js — Rapier (WASM) boxes on a ground, rendered with one InstancedMesh.
// Performance: fixed 60 Hz timestep, no per-step allocations in the hot path,
// one InstancedMesh draw call, sleeping left on, colliders are plain cuboids.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
// SIMD build by default (measured ~1.5-1.8x faster stepping); ?simd=0 picks the scalar build
const useSimd = new URLSearchParams(location.search).get('simd') !== '0';
const RAPIER = (await import(useSimd ? './vendor/rapier/rapier_simd.mjs' : './vendor/rapier/rapier.mjs')).default;

await RAPIER.init();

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
camera.position.set(11, 9, 14);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 2, 0); controls.enableDamping = true;

const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.timestep = 1 / 60;

const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setFriction(0.7), groundBody);
const gmesh = new THREE.Mesh(new THREE.BoxGeometry(80, 1, 80), new THREE.MeshStandardMaterial({ color: 0x1a2230 }));
gmesh.position.set(0, -0.5, 0); scene.add(gmesh);

const boxGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
const boxMat = new THREE.MeshStandardMaterial({ color: 0x6ea8ff, roughness: 0.55 });

let inst = null;
let bodies = [];
let count = 0;

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function build(n) {
  for (const b of bodies) world.removeRigidBody(b);
  bodies = [];
  if (inst) { scene.remove(inst); inst.dispose(); inst = null; }
  count = n;
  inst = new THREE.InstancedMesh(boxGeo, boxMat, n);
  inst.frustumCulled = false;
  scene.add(inst);
  const rnd = mulberry32(12345);
  const side = Math.ceil(Math.cbrt(n));
  for (let i = 0; i < n; i++) {
    const ix = i % side, iy = Math.floor(i / side) % side, iz = Math.floor(i / (side * side));
    const x = (ix - side / 2) * 0.7 + (rnd() - 0.5) * 0.2;
    const y = 1.5 + iy * 0.7 + i * 0.0004;
    const z = (iz - side / 2) * 0.7 + (rnd() - 0.5) * 0.2;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.25, 0.25, 0.25).setDensity(1).setFriction(0.6).setRestitution(0.05), body);
    bodies.push(body);
  }
  state.count = n; state.stepMs = 0; state.fps = 0;
  for (const b of document.querySelectorAll('#bar button')) b.classList.toggle('on', +b.dataset.n === n);
}

const state = { count: 0, stepMs: 0, fps: 0, stepsPerSec: 0, awake: 0 };
window.__physicsState = () => state;
window.__physicsSetCount = (n) => build(n);

let acc = 0, last = performance.now();
let stepTime = 0, stepCount = 0, winT = performance.now(), frames = 0;
const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);

renderer.setAnimationLoop(() => {
  const now = performance.now();
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  acc += dt;
  while (acc >= world.timestep) {
    const t0 = performance.now();
    world.step();
    stepTime += performance.now() - t0; stepCount++;
    acc -= world.timestep;
  }
  for (let i = 0; i < count; i++) {
    const t = bodies[i].translation(), r = bodies[i].rotation();
    p.set(t.x, t.y, t.z); q.set(r.x, r.y, r.z, r.w);
    m.compose(p, q, s); inst.setMatrixAt(i, m);
  }
  inst.instanceMatrix.needsUpdate = true;
  controls.update();
  renderer.render(scene, camera);
  frames++;
  if (now - winT >= 500) {
    state.fps = Math.round(frames * 1000 / (now - winT));
    state.stepMs = stepCount ? +(stepTime / stepCount).toFixed(2) : 0;
    state.stepsPerSec = Math.round(stepCount * 1000 / (now - winT));
    let awake = 0; for (let i = 0; i < count; i++) if (!bodies[i].isSleeping()) awake++;
    state.awake = awake;
    document.getElementById('stat').innerHTML = '<b>' + count + '</b> boxes · step <b>' + state.stepMs + '</b> ms · ' + state.stepsPerSec + ' steps/s · <b>' + state.fps + '</b> fps · awake ' + awake;
    frames = 0; stepTime = 0; stepCount = 0; winT = now;
  }
});

for (const n of [500, 1000, 2000, 4000]) {
  const b = document.createElement('button');
  b.textContent = String(n); b.dataset.n = n;
  b.onclick = () => build(n);
  document.getElementById('bar').appendChild(b);
}
const qn = +(new URLSearchParams(location.search).get('n') || 2000);
build(qn);
window.__physicsReady = true;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});