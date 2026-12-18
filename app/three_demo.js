// three_demo.js — load the GLB LOD chain with three.js GLTFLoader and draw it
// with the three.js WebGPURenderer (r187). No custom renderer code at all.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const NAMES = ['chest', 'tree', 'sword', 'vase', 'crate', 'star', 'fence', 'pipe'];
const state = { name: null, lods: null, backend: '', fps: 0 };

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio || 1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
await renderer.init();
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b12);
scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x222233, 2.0));
const sun = new THREE.DirectionalLight(0xffffff, 3.0);
sun.position.set(4, 7, 5);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(3, 2.5, 4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1, 0);

const loader = new GLTFLoader();

// a little canvas checker texture to prove the new TEXCOORD_0 is real
function makeChecker() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#9fb0c8'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(4, 4);
  return t;
}
const checker = makeChecker();
let current = null;

function firstMesh(root) {
  let found = null;
  root.traverse((o) => { if (o.isMesh && !found) found = o; });
  return found;
}

async function loadModel(name) {
  state.name = name;
  const meshes = [];
  for (let i = 0; i < 3; i++) {
    const g = await loader.loadAsync('./exports/' + name + '.lod' + i + '.glb');
    const mm = firstMesh(g.scene);
    mm.material.map = checker; mm.material.needsUpdate = true;
    meshes.push(mm);
  }
  const lod = new THREE.LOD();
  lod.addLevel(meshes[0], 0);
  lod.addLevel(meshes[1], 6);
  lod.addLevel(meshes[2], 12);
  if (current) scene.remove(current);
  scene.add(lod);
  current = lod;
  state.lods = lod;

  const box = new THREE.Box3().setFromObject(lod);
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() * 1.1;
  controls.target.copy(c);
  camera.position.set(c.x + r * 0.55, c.y + r * 0.42, c.z + r * 0.8);
  controls.update();
  document.title = 'three: ' + name;
  window.__threeState = () => ({ name: state.name, backend: state.backend, fps: state.fps, lod: current.getCurrentLevel(), tris: 0 });
}

let frames = 0, t0 = performance.now();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
  frames++;
  const now = performance.now();
  if (now - t0 > 500) {
    state.fps = Math.round(frames * 1000 / (now - t0));
    frames = 0; t0 = now;
    document.getElementById('stat').innerHTML = 'backend <b>' + state.backend + '</b> · <b>' + state.fps + '</b> fps';
  }
});

// backend label
try {
  state.backend = renderer.backend && renderer.backend.isWebGPUBackend ? 'WebGPU' : (renderer.backend && renderer.backend.isWebGLBackend ? 'WebGL' : '?');
} catch { state.backend = '?'; }

const bar = document.getElementById('bar');
for (const n of NAMES) {
  const b = document.createElement('button');
  b.textContent = n;
  b.onclick = () => { loadModel(n).then(() => {
    for (const c of bar.children) c.classList.toggle('on', c.textContent === n);
  }); };
  bar.appendChild(b);
}

const q = new URLSearchParams(location.search).get('model') || 'chest';
await loadModel(q);
for (const c of bar.children) c.classList.toggle('on', c.textContent === q);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.__threeReady = true;
window.__threeLoad = loadModel;