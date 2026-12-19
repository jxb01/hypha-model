// batched_demo.js — three.js BatchedMesh: one geometry, N instances, one draw call.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
await renderer.init();
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b12);
scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x222233, 2.0));
const sun = new THREE.DirectionalLight(0xffffff, 3.0); sun.position.set(6, 10, 5); scene.add(sun);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 500);
camera.position.set(22, 18, 26);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(0, 1, 0); orbit.enableDamping = true;

const gltf = await new GLTFLoader().loadAsync('./exports/chest.lod0.glb');
let geo = null, mat = null;
gltf.scene.traverse((o) => { if (o.isMesh && !geo) { geo = o.geometry; mat = o.material; } });
const vcount = geo.attributes.position.count, icount = geo.index.count;

let batch = null, count = 0;
const state = { count: 0, fps: 0, instances: 0, vertices: 0, culled: false, ready: false };
window.__batchState = () => state;
window.__batchSetCount = (n) => build(n);

function build(n) {
  if (batch) { scene.remove(batch); batch.dispose(); }
  count = n;
  batch = new THREE.BatchedMesh(n, vcount, icount, mat);
  batch.perObjectFrustumCulled = true;
  const gid = batch.addGeometry(geo);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3(), s = new THREE.Vector3(0.45, 0.45, 0.45);
  const side = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const id = batch.addInstance(gid);
    const ix = i % side, iz = Math.floor(i / side);
    p.set((ix - side / 2) * 2.2, 0, (iz - side / 2) * 2.2);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i % 7) * 0.7);
    m.compose(p, q, s);
    batch.setMatrixAt(id, m);
  }
  scene.add(batch);
  state.count = n; state.instances = n; state.vertices = vcount; state.fps = 0;
  for (const b of document.querySelectorAll('#bar button')) b.classList.toggle('on', +b.dataset.n === n);
}

let frames = 0, t0 = performance.now();
renderer.setAnimationLoop(() => {
  orbit.update();
  renderer.render(scene, camera);
  frames++;
  const now = performance.now();
  if (now - t0 > 500) {
    state.fps = Math.round(frames * 1000 / (now - t0));
    let draws = '?';
    try { draws = renderer.info.render.drawCalls ?? renderer.info.render.calls ?? '?'; } catch (e) {}
    document.getElementById('stat').innerHTML = '<b>' + count + '</b> instances · geometry <b>' + vcount + '</b> verts reused · <b>' + state.fps + '</b> fps · drawCalls <b>' + draws + '</b>';
    frames = 0; t0 = now;
  }
});

for (const n of [250, 1000, 4000]) {
  const b = document.createElement('button'); b.textContent = String(n); b.dataset.n = n; b.onclick = () => build(n);
  document.getElementById('bar').appendChild(b);
}
build(+(new URLSearchParams(location.search).get('n') || 1000));
window.__batchReady = true;