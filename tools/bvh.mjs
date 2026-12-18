#!/usr/bin/env node
// node tools/bvh.mjs app/models/chest.html
// Builds a three-mesh-bvh (MIT) over the baked LOD0 and runs a raycast.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { bakeFile } from './bake_lib.mjs';

const path = process.argv[2];
if (!path) { console.error('usage: node tools/bvh.mjs <model.html>'); process.exit(2); }
const r = await bakeFile(path, { mesh: true });
if (!r.ok) { console.error(r.error); process.exit(1); }
const m = r.mesh[0];
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.pos), 3));
geo.setIndex(new THREE.BufferAttribute(new Uint32Array(m.idx), 1));
geo.computeBoundingBox();
const t0 = performance.now();
const bvh = new MeshBVH(geo);
const ms = performance.now() - t0;
const box = geo.boundingBox;

// shoot a ray straight at the centre of the box from above-left-front
const centre = new THREE.Vector3().addVectors(box.min, box.max).multiplyScalar(0.5);
const dir = new THREE.Vector3(0.3, -1, 0.2).normalize();
const origin = centre.clone().addScaledVector(dir, -10);
const ray = new THREE.Ray(origin, dir);
const hits = bvh.raycast(ray, THREE.DoubleSide);

console.log(JSON.stringify({
  model: r.report.name, tris: r.report.weldedTris, bvhMs: +ms.toFixed(2),
  bounds: [box.min.toArray(), box.max.toArray()],
  rayHits: hits.length, first: hits[0] ? { distance: +hits[0].distance.toFixed(4), faceIndex: hits[0].faceIndex } : null,
}));