#!/usr/bin/env node
// node tools/export_gltf.mjs app/models/chest.html  -> exports/chest.lod0.glb (+ .lod1, .lod2)
// Uses @gltf-transform/core (MIT) to write standard glTF binaries, one per LOD.
import { NodeIO, Document } from '@gltf-transform/core';
import { mkdirSync, copyFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { bakeFile, ROOT } from './bake_lib.mjs';

const path = process.argv[2];
if (!path) { console.error('usage: node tools/export_gltf.mjs <model.html>'); process.exit(2); }
const name = basename(path).replace(/\.html$/, '');
const r = await bakeFile(path, { mesh: true });
if (!r.ok) { console.error(r.error); process.exit(1); }

mkdirSync(join(ROOT, 'exports'), { recursive: true });
const io = new NodeIO();

for (let li = 0; li < r.mesh.length; li++) {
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
  const out = join(ROOT, 'exports', name + '.lod' + li + '.glb');
  await io.write(out, doc);
  console.log('wrote', out, '(tris ' + m.idx.length / 3 + ', verts ' + m.pos.length / 3 + ')');
}
copyFileSync(join(ROOT, 'exports', name + '.lod0.glb'), join(ROOT, 'exports', name + '.glb'));