// editor.js — the editor slice: three WebGPURenderer + TransformControls gizmo + Tweakpane panel.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Pane } from './vendor/tweakpane/tweakpane.js';

const NAMES = ['chest', 'wave', 'tree', 'sword', 'vase', 'crate', 'star', 'fence', 'pipe'];
const state = { model: 'chest', mode: 'translate', exposure: 1.0, light: 3.0, wireframe: false };

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = state.exposure;
await renderer.init();
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b12);
scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x222233, 2.0));
const sun = new THREE.DirectionalLight(0xffffff, state.light);
sun.position.set(4, 7, 5); scene.add(sun);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(3, 2.5, 4);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true; orbit.target.set(0, 1, 0);

const tc = new TransformControls(camera, renderer.domElement);
tc.addEventListener('dragging-changed', (e) => { orbit.enabled = !e.value; });
tc.setMode('translate');
scene.add(tc.getHelper());

const loader = new GLTFLoader();
let current = null;

async function loadModel(name) {
  state.model = name;
  if (current) { tc.detach(); scene.remove(current); }
  const g = await loader.loadAsync('./exports/' + name + '.lod0.glb');
  current = g.scene;
  scene.add(current);
  tc.attach(current);
  const box = new THREE.Box3().setFromObject(current);
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() * 1.1;
  orbit.target.copy(c);
  camera.position.set(c.x + r * 0.55, c.y + r * 0.42, c.z + r * 0.8);
  orbit.update();
  document.title = 'editor: ' + name;
  return current;
}

// ---- Tweakpane panel -----------------------------------------------------
const pane = new Pane({ container: document.getElementById('panel') });
pane.addBinding(state, 'model', { options: Object.fromEntries(NAMES.map(n => [n, n])) }).on('change', (ev) => loadModel(ev.value));
pane.addBinding(state, 'mode', { options: { 移动: 'translate', 旋转: 'rotate', 缩放: 'scale' } }).on('change', (ev) => tc.setMode(ev.value));

const look = pane.addFolder({ title: '光照' });
look.addBinding(state, 'exposure', { min: 0.2, max: 3, step: 0.01 }).on('change', (ev) => { renderer.toneMappingExposure = ev.value; });
look.addBinding(state, 'light', { min: 0, max: 8, step: 0.1 }).on('change', (ev) => { sun.intensity = ev.value; });

const obj = pane.addFolder({ title: '物体' });
obj.addBinding(state, 'wireframe').on('change', (ev) => {
  if (!current) return;
  current.traverse((o) => { if (o.isMesh && o.material) o.material.wireframe = ev.value; });
});
pane.addButton({ title: '重置变换' }).on('click', () => {
  if (current) { current.position.set(0, 0, 0); current.rotation.set(0, 0, 0); current.scale.set(1, 1, 1); }
});

window.__editorState = () => ({
  model: state.model, mode: state.mode, exposure: state.exposure, light: state.light, wireframe: state.wireframe,
  loaded: !!current,
  pos: current ? current.position.toArray().map(v => +v.toFixed(3)) : null,
  rot: current ? [current.rotation.x, current.rotation.y, current.rotation.z].map(v => +v.toFixed(3)) : null,
  scale: current ? current.scale.toArray().map(v => +v.toFixed(3)) : null,
});
window.__editorLoad = loadModel;
window.__editorMove = (x, y, z) => { if (current) current.position.set(x, y, z); };
window.__editorSetMode = (m) => { state.mode = m; tc.setMode(m); };

let frames = 0, t0 = performance.now();
renderer.setAnimationLoop(() => {
  orbit.update();
  renderer.render(scene, camera);
  frames++;
  const now = performance.now();
  if (now - t0 > 500) {
    const pos = current ? current.position.toArray().map(v => v.toFixed(2)).join(', ') : '-';
    document.getElementById('stat').innerHTML = 'backend <b>' + (renderer.backend && renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL') + '</b> · <b>' + Math.round(frames * 1000 / (now - t0)) + '</b> fps · pos <b>' + pos + '</b>';
    frames = 0; t0 = now;
  }
});

await loadModel(new URLSearchParams(location.search).get('model') || 'chest');
window.__editorReady = true;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});