#!/usr/bin/env node
// node tools/export_gltf.mjs app/models/chest.html  -> exports/chest.lod0.glb (+ .lod1, .lod2)
// Skinned models (h-rig + h-anim) export only LOD0, with a glTF skin + animation clips.
import { NodeIO, Document } from '@gltf-transform/core';
import { mkdirSync, copyFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { bakeFile, ROOT } from './bake_lib.mjs';

const path = process.argv[2];
if (!path) { console.error('usage: node tools/export_gltf.mjs <model.html>'); process.exit(2); }
const name = basename(path).replace(/\.html$/, '');
const r = await bakeFile(path, { mesh: true, skin: true });
if (!r.ok) { console.error(r.error); process.exit(1); }

mkdirSync(join(ROOT, 'exports'), { recursive: true });
const io = new NodeIO();
const hasSkin = !!(r.skin && r.skin.rig);
const lodCount = hasSkin ? 1 : r.mesh.length;

function colMajor(flat, off) {
  const o = new Float32Array(16);
  for (let rr = 0; rr < 4; rr++) for (let cc = 0; cc < 4; cc++) o[cc*4+rr] = flat[off + rr*4 + cc];
  return o;
}
function quatMul(a, b) {
  return [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
          a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
          a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
          a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
}
// our localMatrix is T * Ry * Rx * Rz * S (row-major), degrees
function quatFromEulerDeg(rx, ry, rz) {
  const hx = rx * Math.PI / 360, hy = ry * Math.PI / 360, hz = rz * Math.PI / 360;
  const qx = [Math.sin(hx), 0, 0, Math.cos(hx)];
  const qy = [0, Math.sin(hy), 0, Math.cos(hy)];
  const qz = [0, 0, Math.sin(hz), Math.cos(hz)];
  return quatMul(quatMul(qy, qx), qz);
}
function sampleKeys(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i + 1 < keys.length; i++) {
    if (t <= keys[i+1][0]) {
      const a = keys[i], b = keys[i+1];
      const u = (t - a[0]) / ((b[0] - a[0]) || 1);
      return a[1] + (b[1] - a[1]) * u;
    }
  }
  return keys[keys.length - 1][1];
}

for (let li = 0; li < lodCount; li++) {
  const m = r.mesh[li];
  const doc = new Document();
  const buffer = doc.createBuffer();
  const posAcc = doc.createAccessor('POSITION').setType('VEC3').setArray(new Float32Array(m.pos)).setBuffer(buffer);
  const nrmAcc = doc.createAccessor('NORMAL').setType('VEC3').setArray(new Float32Array(m.nrm)).setBuffer(buffer);
  const colAcc = doc.createAccessor('COLOR_0').setType('VEC3').setArray(new Float32Array(m.col)).setBuffer(buffer);
  const uvAcc = doc.createAccessor('TEXCOORD_0').setType('VEC2').setArray(new Float32Array(m.uv)).setBuffer(buffer);
  const idxAcc = doc.createAccessor('indices').setType('SCALAR').setArray(new Uint32Array(m.idx)).setBuffer(buffer);
  const mat = doc.createMaterial('mat').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(0.8);
  const prim = doc.createPrimitive().setAttribute('POSITION', posAcc).setAttribute('NORMAL', nrmAcc).setAttribute('COLOR_0', colAcc).setAttribute('TEXCOORD_0', uvAcc).setIndices(idxAcc).setMaterial(mat);

  const mesh = doc.createMesh(name + '_lod' + li).addPrimitive(prim);
  const node = doc.createNode(name + '_lod' + li).setMesh(mesh);
  const scene = doc.createScene('scene').addChild(node);
  doc.getRoot().setDefaultScene(scene);

  if (hasSkin) {
    const rig = r.skin.rig;
    const jointNodes = rig.names.map((nm, i) => doc.createNode(nm).setMatrix(colMajor(rig.local, i * 16)));
    for (let i = 0; i < rig.names.length; i++) {
      const p = rig.parent[i];
      if (p >= 0) jointNodes[p].addChild(jointNodes[i]); else scene.addChild(jointNodes[i]);
    }
    const ibm = new Float32Array(rig.ibm.length);
    for (let i = 0; i < rig.names.length; i++) ibm.set(colMajor(rig.ibm, i * 16), i * 16);
    const ibmAcc = doc.createAccessor('inverseBindMatrices').setType('MAT4').setArray(ibm).setBuffer(buffer);
    const skin = doc.createSkin('rig').setInverseBindMatrices(ibmAcc);
    for (const jn of jointNodes) skin.addJoint(jn);
    node.setSkin(skin);

    const jAcc = doc.createAccessor('JOINTS_0').setType('VEC4').setArray(new Uint16Array(r.skin.weights.joints)).setBuffer(buffer);
    const wAcc = doc.createAccessor('WEIGHTS_0').setType('VEC4').setArray(new Float32Array(r.skin.weights.weights)).setBuffer(buffer);
    prim.setAttribute('JOINTS_0', jAcc).setAttribute('WEIGHTS_0', wAcc);

    for (const a of r.skin.anims || []) {
      const anim = doc.createAnimation(a.name);
      const byBone = new Map();
      for (const tr of a.tracks) {
        if (!byBone.has(tr.bone)) byBone.set(tr.bone, { x: null, y: null, z: null });
        byBone.get(tr.bone)[tr.axis] = tr.keys;
      }
      for (const [bi, ax] of byBone) {
        const ts = new Set();
        for (const k of ['x','y','z']) if (ax[k]) for (const p of ax[k]) ts.add(p[0]);
        const times = [...ts].sort((u, v) => u - v);
        const q = new Float32Array(times.length * 4);
        for (let i = 0; i < times.length; i++) {
          const rx = ax.x ? sampleKeys(ax.x, times[i]) : 0;
          const ry = ax.y ? sampleKeys(ax.y, times[i]) : 0;
          const rz = ax.z ? sampleKeys(ax.z, times[i]) : 0;
          q.set(quatFromEulerDeg(rx, ry, rz), i * 4);
        }
        const inAcc = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times)).setBuffer(buffer);
        const outAcc = doc.createAccessor().setType('VEC4').setArray(q).setBuffer(buffer);
        const sampler = doc.createAnimationSampler().setInput(inAcc).setOutput(outAcc).setInterpolation('LINEAR');
        const ch = doc.createAnimationChannel().setTargetNode(jointNodes[bi]).setTargetPath('rotation').setSampler(sampler);
        anim.addSampler(sampler).addChannel(ch);
      }
      anim.setName(a.name);
    }
  }

  const out = join(ROOT, 'exports', name + '.lod' + li + '.glb');
  await io.write(out, doc);
  console.log('wrote', out, '(tris ' + m.idx.length / 3 + ', verts ' + m.pos.length / 3 + (hasSkin ? ', skin+anim' : '') + ')');
}
copyFileSync(join(ROOT, 'exports', name + '.lod0.glb'), join(ROOT, 'exports', name + '.glb'));