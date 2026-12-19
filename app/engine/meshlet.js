// engine/meshlet.js — GPU-driven meshlet culling for three WebGPURenderer via TSL.
// Vertex pulling: one InstancedBufferGeometry, instance = meshlet, vertexIndex → meshlet vertex-id table
// → position/normal/color storage buffers. Per-instance visibility is evaluated on the GPU
// (6 frustum plane uniforms) inside the vertex stage; hidden meshlets collapse to a clip-out point.
import * as THREE from 'three';
import { storage, Fn, instanceIndex, vertexIndex, vec3, vec4, float, uniform, dot } from 'three/tsl';

export function createMeshletMesh(baked, lod = 0) {
  const m = baked.lods[lod], ml = baked.meshlets;
  if (!ml) throw new Error('baked model has no meshlets (bake a LOD0 model)');
  const count = ml.count;
  let maxV = 0;
  for (let i = 0; i < count; i++) maxV = Math.max(maxV, ml.parts[i][1]);

  const vids = new Uint32Array(count * maxV);
  const centers = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const st = ml.parts[i][0], cnt = ml.parts[i][1];
    for (let k = 0; k < cnt; k++) vids[i * maxV + k] = ml.idx[st + k];
    for (let k = cnt; k < maxV; k++) vids[i * maxV + k] = ml.idx[st];
    const b = ml.bounds[i]; centers[i * 4] = b.centerX; centers[i * 4 + 1] = b.centerY; centers[i * 4 + 2] = b.centerZ; centers[i * 4 + 3] = b.radius;
  }

  const posBuf = storage(new THREE.StorageInstancedBufferAttribute(m.pos, 3), 'vec3');
  const nrmBuf = storage(new THREE.StorageInstancedBufferAttribute(m.nrm, 3), 'vec3');
  const colBuf = storage(new THREE.StorageInstancedBufferAttribute(m.col, 3), 'vec3');
  const vidBuf = storage(new THREE.StorageInstancedBufferAttribute(vids, 1), 'uint');
  const cenBuf = storage(new THREE.StorageInstancedBufferAttribute(centers, 4), 'vec4');
  const planes = Array.from({ length: 6 }, () => uniform(new THREE.Vector4(0, 0, 0, 1000)));

  const gidAt = () => vidBuf.element(instanceIndex.mul(maxV).add(vertexIndex));
  const visible = Fn(() => {
    const c = cenBuf.element(instanceIndex);
    let ok = float(1.0);
    for (const pl of planes) ok = ok.mul(dot(pl.xyz, c.xyz).add(pl.w).add(c.w).greaterThan(0).select(1.0, 0.0));
    return ok.greaterThan(0.5);
  })();

  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0 });
  mat.positionNode = Fn(() => visible.select(posBuf.element(gidAt()), vec3(1e6, 1e6, 1e6)))();
  mat.normalNode = Fn(() => nrmBuf.element(gidAt()))();
  mat.colorNode = Fn(() => colBuf.element(gidAt()))();

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxV * 3), 3));
  geo.instanceCount = count;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = (baked.name || 'meshlet') + '-meshlets';

  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  function update(camera) {
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(vp);
    for (let i = 0; i < 6; i++) { const p = frustum.planes[i]; planes[i].value.set(p.normal.x, p.normal.y, p.normal.z, p.constant); }
  }
  /** CPU count only for stats/testing (never used for culling) */
  function countVisible(camera) {
    update(camera); let n = 0;
    for (let i = 0; i < count; i++) {
      const cx = centers[i * 4], cy = centers[i * 4 + 1], cz = centers[i * 4 + 2], r = centers[i * 4 + 3];
      let vis = true;
      for (let k = 0; k < 6; k++) { const p = frustum.planes[k]; if (p.normal.x * cx + p.normal.y * cy + p.normal.z * cz + p.constant < -r) { vis = false; break; } }
      if (vis) n++;
    }
    return n;
  }
  return { mesh, update, countVisible, count, maxV, triangles: m.idx.length / 3 };
}