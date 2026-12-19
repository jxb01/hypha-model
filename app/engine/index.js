// hypha-model engine layer — public entry.
export { Engine } from './engine.js';
export { Input } from './input.js';
export { Assets, makeWav } from './assets.js';
export { Physics, Character } from './physics.js';
export { ECS } from './ecs.js';
export { bake, bakeUrl, bakeToObject, toGeometry, toMaterial, toMesh } from './bake.js';
export { EntityScene } from './scene.js';
export { AudioBus } from './audio.js';
export { UI } from './ui.js';
export { Prefabs, serializeECS, deserializeECS } from './serialize.js';
export * as bitECS from '../vendor/bitecs/bitecs.mjs';