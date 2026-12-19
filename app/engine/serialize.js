// engine/serialize.js — ECS scene JSON snapshot + prefab registry.
import { getAllEntities } from '../vendor/bitecs/bitecs.mjs';

/** snapshot all entities that have any of the named components → plain JSON */
export function serializeECS(ecs, names = Object.keys(ecs.components)) {
  const ids = Array.from(getAllEntities(ecs.world));
  const entities = [];
  for (const e of ids) {
    const c = {};
    for (const n of names) {
      const def = ecs.components[n];
      if (!def || !ecs.has(e, n)) continue;
      const o = {};
      for (const k of Object.keys(def)) o[k] = def[k][e];
      c[n] = o;
    }
    if (Object.keys(c).length) entities.push({ e, c });
  }
  return { v: 1, entities };
}

/** recreate entities from a snapshot → Map<old eid, new eid> */
export function deserializeECS(ecs, data) {
  const map = new Map();
  for (const row of data.entities) {
    const names = Object.keys(row.c);
    const e = ecs.spawn(...names);
    for (const [n, o] of Object.entries(row.c)) {
      const def = ecs.components[n];
      for (const k of Object.keys(o)) def[k][e] = o[k];
    }
    map.set(row.e, e);
  }
  return map;
}

export class Prefabs {
  constructor(engine) { this.engine = engine; this.defs = new Map(); }
  /** def = { components: { Pos: {x,y,z}, Spin: 0 }, view?: (engine, eid, opts) => Object3D } */
  define(name, def) { this.defs.set(name, def); return this; }
  spawn(name, opts = {}) {
    const def = this.defs.get(name);
    if (!def) throw new Error('unknown prefab ' + name);
    const ecs = this.engine.ecs;
    const e = ecs.spawn(...Object.keys(def.components || {}));
    for (const [n, o] of Object.entries(def.components || {})) {
      for (const [k, v] of Object.entries(o)) ecs.components[n][k][e] = v;
    }
    if (opts.x !== undefined || opts.y !== undefined || opts.z !== undefined) {
      const P = ecs.components.Pos;
      if (P && P.x) { if (opts.x !== undefined) P.x[e] = opts.x; if (opts.y !== undefined) P.y[e] = opts.y; if (opts.z !== undefined) P.z[e] = opts.z; }
    }
    if (def.view) { const obj = def.view(this.engine, e, opts); if (obj) this.engine.entities.attach(e, obj); }
    return e;
  }
  names() { return [...this.defs.keys()]; }
}