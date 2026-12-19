// engine/physics.js — Rapier world wrapper: colliders, contact events, character controller, raycast.
export class Character {
  constructor(physics, { x = 0, y = 1, z = 0, radius = 0.3, halfHeight = 0.5, offset = 0.02 } = {}) {
    const R = physics.R;
    this.physics = physics;
    this.radius = radius; this.halfHeight = halfHeight;
    this.pos = { x, y, z };
    this.grounded = false;
    this.body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
    this.collider = physics.world.createCollider(R.ColliderDesc.capsule(halfHeight, radius), this.body);
    this.controller = physics.world.createCharacterController(offset);
    this.controller.enableAutostep(0.45, 0.2, true);
    this.controller.enableSnapToGround(0.5);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setMaxSlopeClimbAngle(50 * Math.PI / 180);
  }
  /** apply a desired translation for this step; returns the corrected movement */
  move(dx, dy, dz) {
    this.controller.computeColliderMovement(this.collider, { x: dx, y: dy, z: dz });
    const m = this.controller.computedMovement();
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    this.grounded = this.controller.computedGrounded();
    this.body.setNextKinematicTranslation(this.pos);
    return m;
  }
  teleport(x, y, z) { this.pos.x = x; this.pos.y = y; this.pos.z = z; this.body.setTranslation({ x, y, z }, true); }
}

export class Physics {
  static async create(gravity = { x: 0, y: -24, z: 0 }, timestep = 1 / 60) {
    const R = (await import('../vendor/rapier/rapier_simd.mjs')).default;
    await R.init();
    const p = new Physics();
    p.R = R; p.world = new R.World(gravity); p.world.timestep = timestep;
    p.events = new R.EventQueue(true);
    p.tags = new Map();
    p.onContact = null;
    p.contactCount = 0;
    return p;
  }
  step() {
    this.world.step(this.events);
    this.events.drainCollisionEvents((h1, h2, started) => {
      this.contactCount++;
      if (this.onContact) this.onContact(this.tags.get(h1), this.tags.get(h2), started, h1, h2);
    });
  }
  tag(obj, data) { const h = obj.handle !== undefined ? obj.handle : obj; this.tags.set(h, data); return obj; }
  addGround({ y = 0, hx = 40, hz = 40, h = 1 } = {}) {
    const R = this.R;
    const body = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, y - h / 2, 0));
    const col = this.world.createCollider(R.ColliderDesc.cuboid(hx, h / 2, hz), body);
    return { body, collider: col };
  }
  addBox({ x = 0, y = 0, z = 0, hx = 0.5, hy = 0.5, hz = 0.5, fixed = true, sensor = false, tag = null } = {}) {
    const R = this.R;
    const desc = fixed ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic();
    const body = this.world.createRigidBody(desc.setTranslation(x, y, z));
    let cd = R.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.6).setRestitution(0.1);
    if (sensor) cd = cd.setSensor(true).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS).setActiveCollisionTypes(R.ActiveCollisionTypes.ALL);
    const col = this.world.createCollider(cd, body);
    if (tag !== null) this.tags.set(col.handle, tag);
    return { body, collider: col };
  }
  addSphere({ x = 0, y = 0, z = 0, radius = 0.5, fixed = true, sensor = false, tag = null } = {}) {
    const R = this.R;
    const desc = fixed ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic();
    const body = this.world.createRigidBody(desc.setTranslation(x, y, z));
    let cd = R.ColliderDesc.ball(radius);
    if (sensor) cd = cd.setSensor(true).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS).setActiveCollisionTypes(R.ActiveCollisionTypes.ALL);
    const col = this.world.createCollider(cd, body);
    if (tag !== null) this.tags.set(col.handle, tag);
    return { body, collider: col };
  }
  addCharacter(opts) { return new Character(this, opts); }
  remove(body) { try { this.world.removeRigidBody(body); } catch {} }
  raycast(origin, dir, maxToi = 100) {
    const R = this.R;
    const ray = new R.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.world.castRay(ray, maxToi, true);
    if (!hit) return null;
    return { toi: hit.timeOfImpact, collider: hit.collider, tag: this.tags.get(hit.collider.handle) };
  }
}