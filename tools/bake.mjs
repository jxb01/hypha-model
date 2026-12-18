#!/usr/bin/env node
// node tools/bake.mjs models/chest.html
// -> prints the bake report as JSON; writes shots/<name>.png (the canvas screenshot)
import { bakeFile } from './bake_lib.mjs';

const path = process.argv[2];
if (!path) { console.error('usage: node tools/bake.mjs <model.html>'); process.exit(2); }
const r = await bakeFile(path);
if (!r.ok) { console.error(r.error); process.exit(1); }
console.log(JSON.stringify({ report: r.report, shot: r.shot }, null, 2));