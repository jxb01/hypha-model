// engine/assets.js — model loading cache + synthesized audio helpers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** synthesize a small mono WAV and return it as a data URI (no network request). */
export function makeWav(seconds, fn) {
  const SR = 44100, n = Math.floor(SR * seconds);
  const bytes = new Uint8Array(44 + n * 2); const dv = new DataView(bytes.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { let v = Math.max(-1, Math.min(1, fn(i / SR, i))); dv.setInt16(44 + i * 2, Math.round(v * 32767), true); }
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(bin);
}

export class Assets {
  constructor(base = './') { this.base = base; this.loader = new GLTFLoader(); this._models = new Map(); this._sounds = new Map(); }
  /** load (and cache) a model by short name → ./exports/<name>.lod<lod>.glb, or a full URL */
  model(name, lod = 0) {
    const url = /^(\.?\/|https?:)/.test(name) ? name : this.base + 'exports/' + name + '.lod' + lod + '.glb';
    if (!this._models.has(url)) this._models.set(url, this.loader.loadAsync(url));
    return this._models.get(url);
  }
  /** THREE.LOD from the exported lod0/lod1/lod2 GLB chain (static models) */
  async lodModel(name, distances = [0, 6, 12]) {
    const lod = new THREE.LOD();
    for (let i = 0; i < distances.length; i++) {
      try { const g = await this.model(name, i); lod.addLevel(g.scene.clone(true), distances[i]); } catch (e) { if (i === 0) throw e; }
    }
    return lod;
  }
  /** make a Howl from a synth spec (cached by key) */
  synth(key, seconds, fn, opts = {}) {
    if (!this._sounds.has(key)) this._sounds.set(key, new window.Howl({ src: [makeWav(seconds, fn)], ...opts }));
    return this._sounds.get(key);
  }
  howl(url, opts = {}) { if (!this._sounds.has(url)) this._sounds.set(url, new window.Howl({ src: [url], ...opts })); return this._sounds.get(url); }
}