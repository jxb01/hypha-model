import { readFileSync, statSync, readdirSync } from 'node:fs';
const t = readFileSync('node_modules/@gltf-transform/core/dist/index.js', 'utf8');
const m = [...t.matchAll(/from ['"]([^'"]+)['"]/g)].map(x => x[1]);
console.log('gltf imports', [...new Set(m)].slice(0, 10), statSync('node_modules/@gltf-transform/core/dist/index.js').size);
const p = JSON.parse(readFileSync('node_modules/three-mesh-bvh/package.json', 'utf8'));
console.log('bvh entry', p.module || p.main, p.version);
console.log(readdirSync('node_modules/three-mesh-bvh/build').slice(0, 10));