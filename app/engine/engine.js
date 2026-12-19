// engine/engine.js — the shared runtime: renderer + camera + fixed-step loop + input + assets + physics.
import * as THREE from 'three';
import { Input } from './input.js';
import { Assets } from './assets.js';
import { Physics } from './physics.js';
import { EntityScene } from './scene.js';
import { AudioBus } from './audio.js';
import { UI } from './ui.js';
import { Prefabs, serializeECS, deserializeECS } from './serialize.js';

export class Engine {
  constructor({ container, background = 0x070b12, gravity = { x: 0, y: -24, z: 0 }, fov = 55 } = {}) {
    this.container = typeof container === 'string' ? document.getElementById(container) : container;
    this.background = background; this.gravity = gravity; this.fov = fov;
    this._fixed = []; this._update = []; this._resize = [];
    this.running = false; this.fps = 0; this.frame = 0;
    this.time = { dt: 0, elapsed: 0 };
    this._acc = 0; this._last = 0; this._fpsFrames = 0; this._fpsT = 0;
  }
  async init() {
    const renderer = this.renderer = new THREE.WebGPURenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    await renderer.init();
    this.container.appendChild(renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.background);
    this.scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x222233, 2.1));
    this.sun = new THREE.DirectionalLight(0xffffff, 2.6); this.sun.position.set(8, 14, 6); this.scene.add(this.sun);
    this.camera = new THREE.PerspectiveCamera(this.fov, window.innerWidth / window.innerHeight, 0.05, 300);

    this.input = new Input(renderer.domElement);
    this.assets = new Assets('./');
    this.ui = new UI();
    this.audio = new AudioBus();
    this.entities = new EntityScene(this.scene);
    this.ecs = null;
    this.prefabs = new Prefabs(this);
    this.physics = await Physics.create(this.gravity);
    if (this.physics) this.physics.onContact = (a, b, started) => { this._contacts.push([a, b, started]); };
    this._contacts = [];

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight; this.camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      for (const f of this._resize) f();
    });
    return this;
  }
  add(obj) { this.scene.add(obj); return obj; }
  /** bind an ECS world to this engine (enables serialize / prefabs / entities.sync) */
  useECS(ecs) { this.ecs = ecs; return this; }
  serialize() { return serializeECS(this.ecs); }
  restore(data) { return deserializeECS(this.ecs, data); }
  onFixed(fn) { this._fixed.push(fn); return this; }
  onUpdate(fn) { this._update.push(fn); return this; }
  onResize(fn) { this._resize.push(fn); return this; }
  start() {
    if (this.running) return this;
    this.running = true; this._last = performance.now(); this._fpsT = this._last;
    this.renderer.setAnimationLoop(this._tick);
    return this;
  }
  stop() { this.running = false; this.renderer.setAnimationLoop(null); }
  _tick = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this._last) / 1000); this._last = now;
    this.time.dt = dt; this.time.elapsed += dt; this.frame++;
    this._acc += dt;
    let n = 0;
    const step = this.physics ? this.physics.world.timestep : 1 / 60;
    while (this._acc >= step && n < 5) {
      this._acc -= step; n++;
      for (const f of this._fixed) f(step);
      if (this.physics) this.physics.step();
    }
    if (n >= 5) this._acc = 0;
    for (const f of this._update) f(dt);
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
    this._contacts.length = 0;
    this._fpsFrames++;
    if (now - this._fpsT >= 500) { this.fps = Math.round(this._fpsFrames * 1000 / (now - this._fpsT)); this._fpsFrames = 0; this._fpsT = now; }
  };
}