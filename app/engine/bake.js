// engine/bake.js — the <h-model> bake pipeline (parse → weld → UV → CSG → LOD) as an engine API.
import * as THREE from 'three';
import { bakeModel } from '../models_bake.js';

/** bake <h-model> source text → { name, lods, report, rig, weights, anims, meshlets, enc } */
export function bake(src) { return bakeModel(src); }

/** async: fetch a model html file (e.g. './models/chest.html') and bake it */
export async function bakeUrl(url) { const r = await fetch(url); if (!r.ok) throw new Error('fetch ' + url + ' ' + r.status); return bakeModel(await r.text()); }

/** baked lod { pos, nrm, col, uv, idx } → THREE.BufferGeometry (all 44-byte vertex data kept) */
export function toGeometry(lod) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(lod.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(lod.nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(lod.col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(lod.uv, 2));
  g.setIndex(new THREE.BufferAttribute(lod.idx, 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

export function toMaterial({ roughness = 0.8, metalness = 0 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness });
  m.vertexColors = true;
  return m;
}

/** baked model → THREE.Mesh at the given LOD index (default 0 = full detail) */
export function toMesh(baked, lod = 0) {
  const m = new THREE.Mesh(toGeometry(baked.lods[lod]), toMaterial());
  m.name = baked.name;
  return m;
}

/** one-call: source → { baked, mesh, report } */
export function bakeToObject(src, { lod = 0 } = {}) {
  const baked = bakeModel(src);
  return { baked, mesh: toMesh(baked, lod), report: baked.report };
}