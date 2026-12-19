// meshlet_demo.js — Engine + bake API + TSL meshlet GPU culling.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Engine } from './engine/index.js';
import { bakeUrl } from './engine/bake.js';
import { createMeshletMesh } from './engine/meshlet.js';

const engine = await new Engine({ container: 'app', gravity: { x: 0, y: -24, z: 0 } }).init();
window.__engine = engine;

const baked = await bakeUrl('./models/chest.html');
const mm = createMeshletMesh(baked, 0);
engine.add(mm.mesh);

const controls = new OrbitControls(engine.camera, engine.renderer.domElement);
controls.enableDamping = true; controls.target.set(0, 1.2, 0);
engine.camera.position.set(3.2, 2.6, 4.2); controls.update();

let vis = mm.count;
engine.onUpdate(() => {
  controls.update();
  mm.update(engine.camera);
  vis = mm.countVisible(engine.camera);
  document.getElementById('stat').innerHTML = '<b>' + engine.fps + '</b> fps · meshlets <b>' + vis + ' / ' + mm.count + '</b> · tris ' + mm.triangles;
});
engine.start();

window.__meshletState = () => ({ fps: engine.fps, meshlets: mm.count, visible: vis, triangles: mm.triangles, maxV: mm.maxV });
window.__meshletFar = () => { engine.camera.position.set(20, 14, 20); controls.update(); };
window.__meshletNear = () => { engine.camera.position.set(0.4, 1.2, 1.4); controls.update(); };
window.__meshletReady = true;