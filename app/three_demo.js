// three_demo.js — load the GLB LOD chain with three.js GLTFLoader and draw it
// with the three.js WebGPURenderer (r187). No custom renderer code at all.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { uv, vec3, attribute, mix, floor, mod } from 'three/tsl';

const NAMES = ['chest', 'wave', 'tree', 'sword', 'vase', 'crate', 'star', 'fence', 'pipe'];
const state = { name: null, lods: null, backend: '', fps: 0, anim: null };
let mixer = null;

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

// TSL node material (three shading language): procedural checker from uv() times the vertex color
let useTsl = false;
const tslMaterial = new THREE.MeshStandardNodeMaterial();
{
  const g8 = floor(uv().mul(8));
  const pat = mix(vec3(0.55, 0.64, 0.78), vec3(1, 1, 1), mod(g8.x.add(g8.y), 2));
  tslMaterial.colorNode = attribute('color', 'vec3').mul(pat);
  tslMaterial.roughness = 0.8; tslMaterial.metalness = 0;
}
function applyTsl() {
  if (!current) return;
  current.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.userData.baseMat) o.userData.baseMat = o.material;
    o.material = useTsl ? tslMaterial : o.userData.baseMat;
  });
}

function firstMesh(root) {
  let found = null;
  root.traverse((o) => { if (o.isMesh && !found) found = o; });
  return found;
}

async function loadModel(name) {
  state.name = name;
  state.anim = null;
  const g0 = await loader.loadAsync('./exports/' + name + '.lod0.glb');
  const m0 = firstMesh(g0.scene);
  m0.material.map = checker; m0.material.needsUpdate = true;

  if (current) scene.remove(current);
  if (mixer) { mixer.stopAllAction(); mixer = null; }

  if (g0.animations && g0.animations.length) {
    // skinned model: glTF skin + animation clips, played by AnimationMixer
    current = g0.scene;
    scene.add(current);
    mixer = new THREE.AnimationMixer(g0.scene);
    for (const clip of g0.animations) mixer.clipAction(clip).play();
    state.anim = g0.animations.map(c => c.name).join(',');
  } else {
    const meshes = [m0];
    for (let i = 1; i < 3; i++) {
      const g = await loader.loadAsync('./exports/' + name + '.lod' + i + '.glb');
      const mm = firstMesh(g.scene);
      mm.material.map = checker; mm.material.needsUpdate = true;
      meshes.push(mm);
    }
    const lod = new THREE.LOD();
    lod.addLevel(meshes[0], 0);
    lod.addLevel(meshes[1], 6);
    lod.addLevel(meshes[2], 12);
    current = lod;
    scene.add(lod);
    state.lods = lod;
  }

  const box = new THREE.Box3().setFromObject(current);
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() * 1.1;
  controls.target.copy(c);
  camera.position.set(c.x + r * 0.55, c.y + r * 0.42, c.z + r * 0.8);
  controls.update();
  document.title = 'three: ' + name;
  applyTsl();
  window.__threeState = () => ({ name: state.name, backend: state.backend, fps: state.fps, lod: current.getCurrentLevel ? current.getCurrentLevel() : -1, anim: state.anim, skinned: !!mixer, time: mixer ? +mixer.time.toFixed(3) : 0, tsl: useTsl });
}

let frames = 0, t0 = performance.now();
let lastT = performance.now();
renderer.setAnimationLoop(() => {
  const nowT = performance.now();
  const dt = Math.min(0.05, (nowT - lastT) / 1000); lastT = nowT;
  if (mixer) mixer.update(dt);
  controls.update();
  renderer.render(scene, camera);
  frames++;
  if (nowT - t0 > 500) {
    state.fps = Math.round(frames * 1000 / (nowT - t0));
    frames = 0; t0 = nowT;
    document.getElementById('stat').innerHTML = 'backend <b>' + state.backend + '</b> · <b>' + state.fps + '</b> fps' + (state.anim ? ' · anim <b>' + state.anim + '</b>' : '');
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

const tslBtn = document.createElement('button');
tslBtn.textContent = 'TSL 材质: off';
tslBtn.onclick = () => {
  useTsl = !useTsl; applyTsl();
  tslBtn.textContent = 'TSL 材质: ' + (useTsl ? 'on' : 'off');
  tslBtn.classList.toggle('on', useTsl);
};
bar.appendChild(tslBtn);
window.__threeSetTsl = (on) => { useTsl = !!on; applyTsl(); tslBtn.textContent = 'TSL 材质: ' + (useTsl ? 'on' : 'off'); tslBtn.classList.toggle('on', useTsl); };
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