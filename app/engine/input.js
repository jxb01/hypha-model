// engine/input.js — keyboard + pointer-lock mouse input with named actions.
export class Input {
  constructor(domElement) {
    this.dom = domElement;
    this.keys = Object.create(null);
    this.justDown = new Set();
    this.actions = new Map();
    this.mouse = { dx: 0, dy: 0 };
    this.locked = false;
    this._onKeyDown = (e) => { if (!this.keys[e.code]) this.justDown.add(e.code); this.keys[e.code] = true; };
    this._onKeyUp = (e) => { this.keys[e.code] = false; };
    this._onMouseMove = (e) => { if (this.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } };
    this._onLock = () => { this.locked = document.pointerLockElement === this.dom; };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('pointerlockchange', this._onLock);
  }
  /** bind an action name to one or more KeyboardEvent.code values */
  bind(action, ...codes) { this.actions.set(action, codes); return this; }
  down(a) {
    const codes = this.actions.get(a);
    if (codes) return codes.some((c) => this.keys[c]);
    return !!this.keys[a];
  }
  pressed(a) {
    const codes = this.actions.get(a);
    if (codes) return codes.some((c) => this.justDown.has(c));
    return this.justDown.has(a);
  }
  /** movement axes: x = D−A, y = W−S (or bound actions) */
  moveAxes() {
    return { x: (this.down('right') ? 1 : 0) - (this.down('left') ? 1 : 0), y: (this.down('forward') ? 1 : 0) - (this.down('back') ? 1 : 0) };
  }
  lock() { try { const p = this.dom.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} }
  unlock() { try { document.exitPointerLock && document.exitPointerLock(); } catch {} }
  /** returns accumulated mouse delta and resets it */
  takeMouse() { const m = { dx: this.mouse.dx, dy: this.mouse.dy }; this.mouse.dx = 0; this.mouse.dy = 0; return m; }
  endFrame() { this.justDown.clear(); }
  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    document.removeEventListener('mousemove', this._onMouseMove);
    document.removeEventListener('pointerlockchange', this._onLock);
  }
}