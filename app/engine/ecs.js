// engine/ecs.js — thin convenience layer over bitECS 0.4 (raw API still exported).
import { createWorld, addEntity, addComponent, removeComponent, removeEntity, query, hasComponent } from '../vendor/bitecs/bitecs.mjs';

export class ECS {
  constructor(components) {
    this.world = createWorld({ components, time: { delta: 0, elapsed: 0, then: performance.now() } });
    this.components = this.world.components;
  }
  spawn(...names) { const e = addEntity(this.world); for (const n of names) addComponent(this.world, e, this.components[n]); return e; }
  add(e, ...names) { for (const n of names) addComponent(this.world, e, this.components[n]); return e; }
  remove(e, ...names) { for (const n of names) removeComponent(this.world, e, this.components[n]); return e; }
  destroy(e) { removeEntity(this.world, e); }
  query(...names) { return query(this.world, names.map((n) => this.components[n])); }
  has(e, name) { return hasComponent(this.world, e, this.components[name]); }
  tick(dt) { this.world.time.delta = dt; this.world.time.elapsed += dt; }
}

export { createWorld, addEntity, addComponent, removeComponent, removeEntity, query, hasComponent };