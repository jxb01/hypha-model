// engine/scene.js — entity ↔ Object3D binding (the scene-graph glue).
export class EntityScene {
  constructor(scene) { this.scene = scene; this.views = new Map(); }
  attach(eid, obj, { position } = {}) {
    this.views.set(eid, obj);
    this.scene.add(obj);
    if (position) obj.position.set(position[0], position[1], position[2]);
    return obj;
  }
  get(eid) { return this.views.get(eid); }
  detach(eid) { const o = this.views.get(eid); if (o) { this.scene.remove(o); this.views.delete(eid); } }
  clear() { for (const o of this.views.values()) this.scene.remove(o); this.views.clear(); }
  get size() { return this.views.size; }
  /** copy ECS Pos (x,y,z) and optional Spin → object.position / rotation.y */
  sync(ecs, { pos = 'Pos', spin = 'Spin' } = {}) {
    const c = ecs.components, P = c[pos];
    if (!P || !P.x) return 0;
    let n = 0;
    for (const [e, o] of this.views) {
      if (!Object.prototype.hasOwnProperty.call(P.x, e)) continue;
      o.position.set(P.x[e], P.y[e], P.z[e]);
      if (spin && c[spin]) o.rotation.y = c[spin][e];
      n++;
    }
    return n;
  }
}