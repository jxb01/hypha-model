import * as THREE from 'three';
import { toCreasedNormals } from './vendor/three/utils/BufferGeometryUtils.js';
import earcut from './vendor/earcut.js';
import { MeshoptSimplifier } from './vendor/meshopt_simplifier.js';
import { MeshoptEncoder } from './vendor/meshopt_encoder.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.mjs';
import { MeshoptClusterizer } from './vendor/meshopt_clusterizer.js';
import ManifoldModule from './vendor/manifold.js';

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptClusterizer.ready;
const manifold = await ManifoldModule();
manifold.setup();

// models_bake.js — 'model as HTML': parse <h-model>, build geometry, optimize, report.
// Pure JS, no dependencies. Runs in the browser (DOMParser) or a worker.

const DEG = Math.PI / 180;

// ---- 4x4 row-major helpers (bake-time transforms only) --------------------
const m4id = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
function m4mul(a, b) {
  const o = new Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[r*4+k] * b[k*4+c];
    o[r*4+c] = s;
  }
  return o;
}
const m4t = (x,y,z) => [1,0,0,x, 0,1,0,y, 0,0,1,z, 0,0,0,1];
const m4s = (x,y,z) => [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1];
function m4rx(d) { const c=Math.cos(d*DEG), s=Math.sin(d*DEG); return [1,0,0,0, 0,c,-s,0, 0,s,c,0, 0,0,0,1]; }
function m4ry(d) { const c=Math.cos(d*DEG), s=Math.sin(d*DEG); return [c,0,s,0, 0,1,0,0, -s,0,c,0, 0,0,0,1]; }
function m4rz(d) { const c=Math.cos(d*DEG), s=Math.sin(d*DEG); return [c,-s,0,0, s,c,0,0, 0,0,1,0, 0,0,0,1]; }

function m4point(m, p) {
  const [x,y,z] = p;
  return [m[0]*x+m[1]*y+m[2]*z+m[3], m[4]*x+m[5]*y+m[6]*z+m[7], m[8]*x+m[9]*y+m[10]*z+m[11]];
}
// cofactor 3x3 = det(A) * A^-T, the correct transform for normals
function m4normal(m, n) {
  const a=m[0],b=m[1],c=m[2], d=m[4],e=m[5],f=m[6], g=m[8],h=m[9],i=m[10];
  const [x,y,z] = n;
  const nx = (e*i - f*h)*x + (c*h - b*i)*y + (b*f - c*e)*z;
  const ny = (f*g - d*i)*x + (a*i - c*g)*y + (c*d - a*f)*z;
  const nz = (d*h - e*g)*x + (b*g - a*h)*y + (a*e - b*d)*z;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx/l, ny/l, nz/l];
}

const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
function v3(s, d) {
  if (s == null) return d.slice();
  const t = String(s).trim().split(/\s+/).map(parseFloat);
  if (t.length === 1) return [t[0], t[0], t[0]];
  return [t[0] ?? d[0], t[1] ?? d[1], t[2] ?? d[2]];
}
function parseColor(s, d = [0.75, 0.75, 0.75]) {
  if (!s) return d;
  s = s.trim();
  if (s[0] === '#') {
    if (s.length === 4) return [0,1,2].map(i => parseInt(s[i+1]+s[i+1], 16)/255);
    return [0,1,2].map(i => parseInt(s.slice(1+i*2, 3+i*2), 16)/255);
  }
  const t = s.split(/\s+/).map(Number);
  return t.length === 3 ? t : d;
}

// ---- primitives: { pos:[], nrm:[], idx:[] } ------------------------------
function geoBox(w, h, d) {
  const x=w/2, y=h/2, z=d/2;
  const faces = [
    { n:[1,0,0],  c:[[x,-y,-z],[x,y,-z],[x,y,z],[x,-y,z]] },
    { n:[-1,0,0], c:[[-x,-y,z],[-x,y,z],[-x,y,-z],[-x,-y,-z]] },
    { n:[0,1,0],  c:[[-x,y,-z],[-x,y,z],[x,y,z],[x,y,-z]] },
    { n:[0,-1,0], c:[[-x,-y,z],[-x,-y,-z],[x,-y,-z],[x,-y,z]] },
    { n:[0,0,1],  c:[[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]] },
    { n:[0,0,-1], c:[[x,-y,-z],[-x,-y,-z],[-x,y,-z],[x,y,-z]] },
  ];
  const g = { pos: [], nrm: [], uv: [], idx: [] };
  for (const f of faces) {
    const b = g.pos.length / 3;
    for (const p of f.c) { g.pos.push(...p); g.nrm.push(...f.n); }
    g.uv.push(0,0, 0,1, 1,1, 1,0);
    g.idx.push(b, b+1, b+2, b, b+2, b+3);
  }
  return g;
}

function geoSphere(r, seg = 24, rings = 16) {
  const g = { pos: [], nrm: [], uv: [], idx: [] };
  for (let i = 0; i <= rings; i++) {
    const lat = -Math.PI/2 + Math.PI * i / rings;
    for (let j = 0; j <= seg; j++) {
      const lon = 2 * Math.PI * j / seg;
      const nx = Math.cos(lat) * Math.cos(lon), ny = Math.sin(lat), nz = Math.cos(lat) * Math.sin(lon);
      g.pos.push(nx*r, ny*r, nz*r); g.nrm.push(nx, ny, nz); g.uv.push(j / seg, i / rings);
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i*(seg+1) + j, b = a + seg + 1;
    g.idx.push(a, b, a+1, a+1, b, b+1);
  }
  return g;
}

function geoCylinder(r, h, seg = 20) {
  const g = { pos: [], nrm: [], uv: [], idx: [] };
  for (let i = 0; i < seg; i++) {
    const a0 = 2*Math.PI*i/seg, a1 = 2*Math.PI*(i+1)/seg;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const b = g.pos.length / 3;
    g.pos.push(r*c0,-h/2,r*s0, r*c1,-h/2,r*s1, r*c1,h/2,r*s1, r*c0,h/2,r*s0);
    g.nrm.push(c0,0,s0, c1,0,s1, c1,0,s1, c0,0,s0);
    g.uv.push(i/seg,0, (i+1)/seg,0, (i+1)/seg,1, i/seg,1);
    g.idx.push(b, b+2, b+1, b, b+3, b+2);
  }
  // caps
  for (const top of [true, false]) {
    const yy = top ? h/2 : -h/2, ny = top ? 1 : -1;
    const b = g.pos.length / 3;
    g.pos.push(0, yy, 0); g.nrm.push(0, ny, 0); g.uv.push(0.5, 0.5);
    for (let i = 0; i <= seg; i++) {
      const a = 2*Math.PI*i/seg;
      g.pos.push(r*Math.cos(a), yy, r*Math.sin(a)); g.nrm.push(0, ny, 0);
      g.uv.push(0.5 + 0.5*Math.cos(a), 0.5 + 0.5*Math.sin(a));
    }
    for (let i = 0; i < seg; i++) {
      if (top) g.idx.push(b, b+2+i, b+1+i); else g.idx.push(b, b+1+i, b+2+i);
    }
  }
  return g;
}

function geoCone(r, h, seg = 20) {
  const g = { pos: [], nrm: [], uv: [], idx: [] };
  for (let i = 0; i < seg; i++) {
    const a0 = 2*Math.PI*i/seg, a1 = 2*Math.PI*(i+1)/seg;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const nl = Math.hypot(h, r);
    const n0 = [c0*h/nl, r/nl, s0*h/nl], n1 = [c1*h/nl, r/nl, s1*h/nl];
    const b = g.pos.length / 3;
    g.pos.push(r*c0,-h/2,r*s0, 0,h/2,0, r*c1,-h/2,r*s1);
    g.nrm.push(...n0, ...n1, ...n1);
    g.uv.push(i/seg, 0, (i+0.5)/seg, 1, (i+1)/seg, 0);
    g.idx.push(b, b+1, b+2);
  }
  const b = g.pos.length / 3;
  g.pos.push(0,-h/2,0); g.nrm.push(0,-1,0); g.uv.push(0.5, 0.5);
  for (let i = 0; i <= seg; i++) {
    const a = 2*Math.PI*i/seg;
    g.pos.push(r*Math.cos(a), -h/2, r*Math.sin(a)); g.nrm.push(0,-1,0);
    g.uv.push(0.5 + 0.5*Math.cos(a), 0.5 + 0.5*Math.sin(a));
  }
  for (let i = 0; i < seg; i++) g.idx.push(b, b+1+i, b+2+i);
  return g;
}

function geoTorus(R, r, segU = 28, segV = 14) {
  const g = { pos: [], nrm: [], uv: [], idx: [] };
  for (let i = 0; i <= segU; i++) for (let j = 0; j <= segV; j++) {
    const u = 2*Math.PI*i/segU, v = 2*Math.PI*j/segV;
    const cu = Math.cos(u), su = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v);
    g.pos.push((R + r*cv)*cu, r*sv, (R + r*cv)*su);
    g.nrm.push(cv*cu, sv, cv*su);
    g.uv.push(i / segU, j / segV);
  }
  for (let i = 0; i < segU; i++) for (let j = 0; j < segV; j++) {
    const a = i*(segV+1)+j, b = a + segV + 1;
    g.idx.push(a, b, a+1, a+1, b, b+1);
  }
  return g;
}

function pairs(s) {
  const t = String(s || '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
  const out = [];
  for (let i = 0; i + 1 < t.length; i += 2) out.push([t[i], t[i + 1]]);
  return out;
}
function area2(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}
function triArea2(a, b, c) { return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]); }

// earcut (mapbox, ISC) does the polygon triangulation now — handles concave shapes and holes.
function triangulate2D(pts) {
  const flat = new Float64Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) { flat[i * 2] = pts[i][0]; flat[i * 2 + 1] = pts[i][1]; }
  const idx = earcut(flat);
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    let a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (triArea2(pts[a], pts[b], pts[c]) < 0) { const t = b; b = c; c = t; }
    tris.push([a, b, c]);
  }
  return tris;
}

// h-extrude: points are (x,z) pairs, extruded along Y by depth (centred).
function geoExtrude(points, depth) {
  let pts = points.slice();
  if (area2(pts) < 0) pts.reverse();
  const tris = triangulate2D(pts);
  const h = depth / 2;
  let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
  for (const p of pts) { if (p[0]<u0) u0=p[0]; if (p[0]>u1) u1=p[0]; if (p[1]<v0) v0=p[1]; if (p[1]>v1) v1=p[1]; }
  const du = (u1-u0)||1, dv = (v1-v0)||1;
  const cu = p => (p[0]-u0)/du, cv = p => (p[1]-v0)/dv;
  const g = { pos: [], nrm: [], uv: [], idx: [] };
  for (const [i0, i1, i2] of tris) {
    const a = pts[i0], b = pts[i1], c = pts[i2];
    const bot = g.pos.length / 3;
    g.pos.push(a[0], -h, a[1], b[0], -h, b[1], c[0], -h, c[1]);
    g.nrm.push(0, -1, 0, 0, -1, 0, 0, -1, 0);
    g.uv.push(cu(a), cv(a), cu(b), cv(b), cu(c), cv(c));
    g.idx.push(bot, bot + 1, bot + 2);
    const top = g.pos.length / 3;
    g.pos.push(a[0], h, a[1], b[0], h, b[1], c[0], h, c[1]);
    g.nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    g.uv.push(cu(a), cv(a), cu(b), cv(b), cu(c), cv(c));
    g.idx.push(top, top + 2, top + 1);
  }
  // side walls
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    const nx = dz / l, nz = -dx / l;
    const base = g.pos.length / 3;
    g.pos.push(a[0], -h, a[1],  b[0], -h, b[1],  b[0], h, b[1],  a[0], h, a[1]);
    g.nrm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    g.uv.push(i/pts.length, 0, (i+1)/pts.length, 0, (i+1)/pts.length, 1, i/pts.length, 1);
    g.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return g;
}

// h-revolve: profile is (r,y) pairs, rotated around the Y axis.
function geoRevolve(prof, seg = 24) {
  const g = { pos: [], nrm: [], uv: [], idx: [] };
  for (let i = 0; i < prof.length - 1; i++) {
    const r0 = prof[i][0], y0 = prof[i][1], r1 = prof[i+1][0], y1 = prof[i+1][1];
    const dr = r1 - r0, dy = y1 - y0;
    const l = Math.hypot(dr, dy) || 1;
    const nr = dy / l, ny = -dr / l;
    for (let j = 0; j < seg; j++) {
      const a0 = 2 * Math.PI * j / seg, a1 = 2 * Math.PI * (j + 1) / seg;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b = g.pos.length / 3;
      g.pos.push(r0*c0,y0,r0*s0, r0*c1,y0,r0*s1, r1*c1,y1,r1*s1, r1*c0,y1,r1*s0);
      g.nrm.push(nr*c0,ny,nr*s0, nr*c1,ny,nr*s1, nr*c1,ny,nr*s1, nr*c0,ny,nr*s0);
      g.uv.push(j/seg, i/(prof.length-1), (j+1)/seg, i/(prof.length-1), (j+1)/seg, (i+1)/(prof.length-1), j/seg, (i+1)/(prof.length-1));
      g.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
  }
  return g;
}
// ---- walk the <h-model> tree ----------------------------------------------
function localMatrix(el) {
  const x = num(el.getAttribute('x'), 0), y = num(el.getAttribute('y'), 0), z = num(el.getAttribute('z'), 0);
  const rx = num(el.getAttribute('rx'), 0), ry = num(el.getAttribute('ry'), 0), rz = num(el.getAttribute('rz'), 0);
  const s = v3(el.getAttribute('scale'), [1,1,1]);
  const sx = num(el.getAttribute('sx'), s[0]), sy = num(el.getAttribute('sy'), s[1]), sz = num(el.getAttribute('sz'), s[2]);
  let m = m4t(x, y, z);
  m = m4mul(m, m4ry(ry)); m = m4mul(m, m4rx(rx)); m = m4mul(m, m4rz(rz));
  m = m4mul(m, m4s(sx, sy, sz));
  return m;
}

function emit(mesh, g, m, color) {
  const base = mesh.pos.length / 3;
  for (let i = 0; i < g.pos.length; i += 3) {
    const p = m4point(m, [g.pos[i], g.pos[i+1], g.pos[i+2]]);
    const n = m4normal(m, [g.nrm[i], g.nrm[i+1], g.nrm[i+2]]);
    mesh.pos.push(...p); mesh.nrm.push(...n); mesh.col.push(...color);
    const vi = i / 3;
    mesh.uv.push(g.uv[vi*2], g.uv[vi*2+1]);
  }
  for (let i = 0; i < g.idx.length; i++) mesh.idx.push(base + g.idx[i]);
}

// ---- CSG via manifold-3d (Apache-2.0) -------------------------------------
// manifold needs a watertight, position-welded topology: drop degenerate tris,
// merge vertices by position (normals/colors are rebuilt afterwards).
function posWeld(raw) {
  const map = new Map(), outPos = [], remap = new Uint32Array(raw.pos.length / 3);
  for (let i = 0; i < remap.length; i++) {
    const k = Math.round(raw.pos[i*3]*1e5) + ',' + Math.round(raw.pos[i*3+1]*1e5) + ',' + Math.round(raw.pos[i*3+2]*1e5);
    let w = map.get(k);
    if (w === undefined) { w = outPos.length / 3; map.set(k, w); outPos.push(raw.pos[i*3], raw.pos[i*3+1], raw.pos[i*3+2]); }
    remap[i] = w;
  }
  const idx = [];
  for (let i = 0; i < raw.idx.length; i += 3) {
    const a = remap[raw.idx[i]], b = remap[raw.idx[i+1]], c = remap[raw.idx[i+2]];
    if (a === b || b === c || a === c) continue;
    idx.push(a, b, c);
  }
  return { pos: Float32Array.from(outPos), idx: Uint32Array.from(idx) };
}

function toManifold(raw) {
  const pw = posWeld(raw);
  if (!pw.idx.length) throw new Error('CSG child has no solid geometry');
  return new manifold.Manifold({ numProp: 3, vertProperties: pw.pos, triVerts: pw.idx });
}

function appendManifoldMesh(out, mm, color, colors) {
  const np = mm.numProp, vp = mm.vertProperties;
  const n = vp.length / np, tv = mm.triVerts;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { pos[i*3] = vp[i*np]; pos[i*3+1] = vp[i*np+1]; pos[i*3+2] = vp[i*np+2]; }
  let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity,w0=Infinity,w1=-Infinity;
  for (let i=0;i<n;i++){ const x=pos[i*3],y=pos[i*3+1],z=pos[i*3+2]; if(x<u0)u0=x; if(x>u1)u1=x; if(y<v0)v0=y; if(y>v1)v1=y; if(z<w0)w0=z; if(z>w1)w1=z; }
  const du=(u1-u0)||1, dv=(v1-v0)||1, dw=(w1-w0)||1;
  // area-weighted vertex normals from the boolean result
  for (let t = 0; t < tv.length; t += 3) {
    const a = tv[t]*3, b = tv[t+1]*3, c = tv[t+2]*3;
    const ux = pos[b]-pos[a], uy = pos[b+1]-pos[a+1], uz = pos[b+2]-pos[a+2];
    const vx = pos[c]-pos[a], vy = pos[c+1]-pos[a+1], vz = pos[c+2]-pos[a+2];
    const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    for (const q of [a, b, c]) { nrm[q] += nx; nrm[q+1] += ny; nrm[q+2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(nrm[i*3], nrm[i*3+1], nrm[i*3+2]) || 1;
    nrm[i*3] /= l; nrm[i*3+1] /= l; nrm[i*3+2] /= l;
    col[i*3] = color[0]; col[i*3+1] = color[1]; col[i*3+2] = color[2];
    const ax=Math.abs(nrm[i*3]), ay=Math.abs(nrm[i*3+1]), az=Math.abs(nrm[i*3+2]);
    if (ay >= ax && ay >= az) { uv[i*2] = (pos[i*3]-u0)/du; uv[i*2+1] = (pos[i*3+2]-w0)/dw; }
    else if (ax >= az) { uv[i*2] = (pos[i*3+2]-w0)/dw; uv[i*2+1] = (pos[i*3+1]-v0)/dv; }
    else { uv[i*2] = (pos[i*3]-u0)/du; uv[i*2+1] = (pos[i*3+1]-v0)/dv; }
  }
  // per-run original colour: manifold keeps runOriginalID for every run after a boolean
  if (colors && colors.size && mm.runOriginalID && mm.runOriginalID.length) {
    const ro = mm.runOriginalID, ri = mm.runIndex, tv = mm.triVerts;
    for (let r = 0; r < ro.length; r++) {
      const from = ri ? ri[r] : 0;
      const to = ri && (r + 1) < ri.length ? ri[r + 1] : tv.length;
      const c = colors.get(ro[r]) || color;
      for (let k = from; k < to; k++) { const v = tv[k]; col[v*3] = c[0]; col[v*3+1] = c[1]; col[v*3+2] = c[2]; }
    }
  }

  const base = out.pos.length / 3;
  for (let i = 0; i < pos.length; i++) { out.pos.push(pos[i]); out.nrm.push(nrm[i]); out.col.push(col[i]); }
  for (let i = 0; i < n; i++) out.uv.push(uv[i*2], uv[i*2+1]);
  for (let i = 0; i < tv.length; i++) out.idx.push(base + tv[i]);
}

function walk(el, parent, mesh, stats) {
  for (const child of el.children) {
    const tag = child.tagName.toLowerCase();
    if (tag === 'h-instances') {
      const cnt = v3(child.getAttribute('count'), [1,1,1]).map(v => Math.max(1, Math.round(v)));
      const step = v3(child.getAttribute('step'), [0,0,0]);
      for (let i = 0; i < cnt[0]; i++) for (let j = 0; j < cnt[1]; j++) for (let k = 0; k < cnt[2]; k++) {
        const off = m4t(i*step[0], j*step[1], k*step[2]);
        walk(child, m4mul(parent, off), mesh, stats);
      }
      continue;
    }
    const m = m4mul(parent, localMatrix(child));
    const color = parseColor(child.getAttribute('color'), [0.72, 0.72, 0.72]);
    if (tag === 'h-subtract' || tag === 'h-union' || tag === 'h-intersect') {
      if (!child.children.length) throw new Error(tag + ' needs children (first = base)');
      const mans = [], colors = new Map();
      for (const c of child.children) {
        const tmp = { pos: [], nrm: [], col: [], uv: [], idx: [] };
        walk({ children: [c] }, m, tmp, stats);
        if (tmp.idx.length) {
          const mm = toManifold(tmp).asOriginal();
          colors.set(mm.originalID(), parseColor(c.getAttribute('color'), color));
          mans.push(mm);
        }
      }
      if (!mans.length) throw new Error(tag + ' has no solid children');
      let res = mans[0];
      for (let i = 1; i < mans.length; i++) {
        if (tag === 'h-union') res = res.add(mans[i]);
        else if (tag === 'h-subtract') res = res.subtract(mans[i]);
        else res = res.intersect(mans[i]);
      }
      appendManifoldMesh(mesh, res.getMesh(), color, colors);
      stats.parts++;
      continue;
    }
    let g = null;
    if (tag === 'h-box') { const a = v3(child.getAttribute('size'), [1,1,1]); g = geoBox(a[0], a[1], a[2]); }
    else if (tag === 'h-sphere') g = geoSphere(num(child.getAttribute('radius'), 0.5));
    else if (tag === 'h-cylinder') g = geoCylinder(num(child.getAttribute('radius'), 0.3), num(child.getAttribute('height'), 1));
    else if (tag === 'h-cone') g = geoCone(num(child.getAttribute('radius'), 0.3), num(child.getAttribute('height'), 1));
    // NB: HTML lowercases attribute names, so R/r would collide: use radius/tube.
    else if (tag === 'h-torus') g = geoTorus(num(child.getAttribute('radius'), 0.5), num(child.getAttribute('tube'), 0.15));
    else if (tag === 'h-extrude') g = geoExtrude(pairs(child.getAttribute('points')), num(child.getAttribute('depth'), 0.2));
    else if (tag === 'h-revolve') g = geoRevolve(pairs(child.getAttribute('profile')), Math.max(3, Math.round(num(child.getAttribute('seg'), 24))));
    if (g) { emit(mesh, g, m, color); stats.parts++; }
    if (child.children.length) walk(child, m, mesh, stats);
  }
}

// ---- optimizers -----------------------------------------------------------
function weld(mesh) {
  const map = new Map(), ni = new Uint32Array(mesh.idx.length);
  const pos = [], nrm = [], col = [], uv = [];
  for (let i = 0; i < mesh.idx.length; i++) {
    const v = mesh.idx[i] * 3, t = mesh.idx[i] * 2;
    const k = mesh.pos[v].toFixed(5) + ',' + mesh.pos[v+1].toFixed(5) + ',' + mesh.pos[v+2].toFixed(5) + '|' +
      mesh.nrm[v].toFixed(4) + ',' + mesh.nrm[v+1].toFixed(4) + ',' + mesh.nrm[v+2].toFixed(4) + '|' +
      mesh.col[v].toFixed(3) + ',' + mesh.col[v+1].toFixed(3) + ',' + mesh.col[v+2].toFixed(3) + '|' +
      mesh.uv[t].toFixed(4) + ',' + mesh.uv[t+1].toFixed(4);
    let w = map.get(k);
    if (w === undefined) {
      w = pos.length / 3; map.set(k, w);
      pos.push(mesh.pos[v], mesh.pos[v+1], mesh.pos[v+2]);
      nrm.push(mesh.nrm[v], mesh.nrm[v+1], mesh.nrm[v+2]);
      col.push(mesh.col[v], mesh.col[v+1], mesh.col[v+2]);
      uv.push(mesh.uv[t], mesh.uv[t+1]);
    }
    ni[i] = w;
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), uv: Float32Array.from(uv), idx: ni };
}

// vertex clustering (grid) decimation — cheap, deterministic, good enough for LOD
function lodCluster(mesh, cells) {
  const n = mesh.pos.length / 3;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const v = mesh.pos[i*3+k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v;
  }
  const size = Math.max(mx[0]-mn[0], mx[1]-mn[1], mx[2]-mn[2]) || 1;
  const cell = size / cells;
  const map = new Map();
  const of = new Uint32Array(n);
  const acc = [];
  for (let i = 0; i < n; i++) {
    const cx = Math.floor((mesh.pos[i*3]-mn[0])/cell), cy = Math.floor((mesh.pos[i*3+1]-mn[1])/cell), cz = Math.floor((mesh.pos[i*3+2]-mn[2])/cell);
    const k = cx + ',' + cy + ',' + cz;
    let id = map.get(k);
    if (id === undefined) { id = acc.length; map.set(k, id); acc.push([0,0,0,0,0,0,0,0,0,0,0,0,0]); }
    of[i] = id;
    const a = acc[id];
    a[0]+=mesh.pos[i*3]; a[1]+=mesh.pos[i*3+1]; a[2]+=mesh.pos[i*3+2];
    a[3]+=mesh.nrm[i*3]; a[4]+=mesh.nrm[i*3+1]; a[5]+=mesh.nrm[i*3+2];
    a[6]+=mesh.col[i*3]; a[7]+=mesh.col[i*3+1]; a[8]+=mesh.col[i*3+2]; a[9]++;
    a[10]+=mesh.uv[i*2]; a[11]+=mesh.uv[i*2+1];
  }
  const pos = new Float32Array(acc.length*3), nrm = new Float32Array(acc.length*3), col = new Float32Array(acc.length*3), uv = new Float32Array(acc.length*2);
  for (let i = 0; i < acc.length; i++) {
    const a = acc[i], c = a[9];
    pos[i*3]=a[0]/c; pos[i*3+1]=a[1]/c; pos[i*3+2]=a[2]/c;
    let l = Math.hypot(a[3], a[4], a[5]) || 1;
    nrm[i*3]=a[3]/l; nrm[i*3+1]=a[4]/l; nrm[i*3+2]=a[5]/l;
    col[i*3]=a[6]/c; col[i*3+1]=a[7]/c; col[i*3+2]=a[8]/c;
    uv[i*2]=a[10]/c; uv[i*2+1]=a[11]/c;
  }
  const idx = [];
  for (let i = 0; i < mesh.idx.length; i += 3) {
    const a = of[mesh.idx[i]], b = of[mesh.idx[i+1]], c = of[mesh.idx[i+2]];
    if (a === b || b === c || a === c) continue;
    // drop zero-area slivers
    const ax=pos[a*3], ay=pos[a*3+1], az=pos[a*3+2], bx=pos[b*3], by=pos[b*3+1], bz=pos[b*3+2], cx=pos[c*3], cy=pos[c*3+1], cz=pos[c*3+2];
    const ux=bx-ax, uy=by-ay, uz=bz-az, vx=cx-ax, vy=cy-ay, vz=cz-az;
    const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
    if (nx*nx+ny*ny+nz*nz < 1e-16) continue;
    idx.push(a, b, c);
  }
  return { pos, nrm, col, uv, idx: Uint32Array.from(idx) };
}

// pick the clustering that lands closest to the target triangle ratio without
// collapsing the mesh to nothing (thin geometry can disappear at coarse grids).
function pickLod(mesh, targetRatio) {
  const base = mesh.idx.length / 3;
  let best = null, bestErr = Infinity;
  for (const cells of [40, 32, 24, 18, 14, 10, 7, 5]) {
    const m = weld(lodCluster(mesh, cells));
    const t = m.idx.length / 3;
    if (t === 0) continue;
    const err = Math.abs(t - base * targetRatio);
    if (err < bestErr) { bestErr = err; best = m; }
    if (t <= base * targetRatio * 1.25 && t >= base * targetRatio * 0.5) return m;
  }
  return best;
}

function aabbOf(mesh) {
  let mn = [Infinity,Infinity,Infinity], mx = [-Infinity,-Infinity,-Infinity];
  for (let i = 0; i < mesh.pos.length; i += 3) for (let k = 0; k < 3; k++) {
    if (mesh.pos[i+k] < mn[k]) mn[k] = mesh.pos[i+k];
    if (mesh.pos[i+k] > mx[k]) mx[k] = mesh.pos[i+k];
  }
  return { min: mn, max: mx };
}

// DOMParser('text/html') does NOT treat <h-box .../> as self-closing (that is only
// true for foreign elements). Left as-is, every following sibling becomes a child
// of the box and transforms accumulate. Rewrite self-closing h-tags to a pair.
function normalizeSelfClosing(src) {
  return src.replace(/<h-([a-z0-9-]+)((?:[^<>"']|"[^"]*"|'[^']*')*?)\/>/gi, (m, tag, attrs) =>
    '<h-' + tag + attrs + '></h-' + tag + '>');
}

// meshoptimizer's simplifier (MIT) replaces the hand-rolled vertex clustering.
function compactByIndex(mesh, idx) {
  const map = new Map(), outIdx = new Uint32Array(idx.length);
  const pos = [], nrm = [], col = [], uv = [];
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i];
    let w = map.get(v);
    if (w === undefined) {
      w = pos.length / 3; map.set(v, w);
      pos.push(mesh.pos[v*3], mesh.pos[v*3+1], mesh.pos[v*3+2]);
      nrm.push(mesh.nrm[v*3], mesh.nrm[v*3+1], mesh.nrm[v*3+2]);
      col.push(mesh.col[v*3], mesh.col[v*3+1], mesh.col[v*3+2]);
      uv.push(mesh.uv[v*2], mesh.uv[v*2+1]);
    }
    outIdx[i] = w;
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), uv: Float32Array.from(uv), idx: outIdx };
}

function simplifyLod(mesh, ratio) {
  const base = mesh.idx.length / 3;
  const target = Math.max(3, Math.floor(base * ratio) * 3);
  try {
    const [idx] = MeshoptSimplifier.simplify(mesh.idx, mesh.pos, 3, target, 0.05, []);
    if (idx && idx.length > 0 && idx.length < mesh.idx.length) return compactByIndex(mesh, idx);
  } catch (e) { /* fall through */ }
  return null;
}

// ---- crease-angle smoothing via three's toCreasedNormals (three.js MIT) ----
function creaseSmooth(mesh, deg) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(mesh.nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(mesh.col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(mesh.uv, 2));
  g.setIndex(new THREE.BufferAttribute(mesh.idx, 1));
  const out = toCreasedNormals(g, deg * Math.PI / 180);
  const n = out.getAttribute('position').count;
  const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i;
  return weld({ pos: Float32Array.from(out.getAttribute('position').array), nrm: Float32Array.from(out.getAttribute('normal').array),
                col: Float32Array.from(out.getAttribute('color').array), uv: Float32Array.from(out.getAttribute('uv').array), idx });
}

// ---- skeleton / skinning / animation (all authored as <h-rig> / <h-anim>) ---

function invert4(m) {
  const a = m.slice();
  const inv = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  for (let i = 0; i < 4; i++) {
    let piv = i;
    for (let j = i + 1; j < 4; j++) if (Math.abs(a[j*4+i]) > Math.abs(a[piv*4+i])) piv = j;
    if (Math.abs(a[piv*4+i]) < 1e-12) return null;
    if (piv !== i) for (let k = 0; k < 4; k++) { const t = a[i*4+k]; a[i*4+k] = a[piv*4+k]; a[piv*4+k] = t; const u = inv[i*4+k]; inv[i*4+k] = inv[piv*4+k]; inv[piv*4+k] = u; }
    const d = a[i*4+i];
    for (let k = 0; k < 4; k++) { a[i*4+k] /= d; inv[i*4+k] /= d; }
    for (let j = 0; j < 4; j++) if (j !== i) { const f = a[j*4+i]; if (f) for (let k = 0; k < 4; k++) { a[j*4+k] -= f * a[i*4+k]; inv[j*4+k] -= f * inv[i*4+k]; } }
  }
  return inv;
}

function parseRig(model) {
  const rigEl = model.querySelector('h-rig');
  if (!rigEl) return null;
  const names = [], parent = [], local = [];
  const add = (el, p) => {
    for (const c of el.children) {
      if (c.tagName.toLowerCase() !== 'h-bone') continue;
      const i = names.length;
      names.push(c.getAttribute('name') || ('bone' + i));
      parent.push(p);
      local.push(...localMatrix(c));
      add(c, i);
    }
  };
  add(rigEl, -1);
  if (!names.length) return null;
  const world = [];
  for (let i = 0; i < names.length; i++) {
    const li = local.slice(i*16, i*16+16);
    const w = parent[i] < 0 ? li : m4mul(world.slice(parent[i]*16, parent[i]*16+16), li);
    world.push(...w);
  }
  const ibm = [];
  for (let i = 0; i < names.length; i++) {
    const inv = invert4(world.slice(i*16, i*16+16));
    ibm.push(...(inv || [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]));
  }
  return { names, parent, local, world, ibm };
}

// automatic weights: inverse-distance to each bone's segment (bone -> mean of its children)
function autoWeights(mesh, rig) {
  const n = mesh.pos.length / 3, nb = rig.names.length;
  const p = [];
  for (let i = 0; i < nb; i++) p.push([rig.world[i*16+3], rig.world[i*16+7], rig.world[i*16+11]]);
  const kids = Array.from({ length: nb }, () => []);
  for (let i = 0; i < nb; i++) if (rig.parent[i] >= 0) kids[rig.parent[i]].push(i);
  const seg = p.map((a, i) => {
    if (!kids[i].length) return [a[0],a[1],a[2], a[0],a[1],a[2]];
    let x=0,y=0,z=0;
    for (const k of kids[i]) { x += p[k][0]; y += p[k][1]; z += p[k][2]; }
    return [a[0],a[1],a[2], x/kids[i].length, y/kids[i].length, z/kids[i].length];
  });
  const joints = new Uint16Array(n * 4), weights = new Float32Array(n * 4);
  const order = [];
  for (let i = 0; i < nb; i++) order.push(i);
  for (let v = 0; v < n; v++) {
    const px = mesh.pos[v*3], py = mesh.pos[v*3+1], pz = mesh.pos[v*3+2];
    const ds = [];
    for (let i = 0; i < nb; i++) {
      const s = seg[i];
      const abx = s[3]-s[0], aby = s[4]-s[1], abz = s[5]-s[2];
      const l2 = abx*abx + aby*aby + abz*abz;
      let t = l2 > 1e-12 ? ((px-s[0])*abx + (py-s[1])*aby + (pz-s[2])*abz) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const dx = px - (s[0] + abx*t), dy = py - (s[1] + aby*t), dz = pz - (s[2] + abz*t);
      ds.push([Math.sqrt(dx*dx + dy*dy + dz*dz), i]);
    }
    ds.sort((a, b) => a[0] - b[0]);
    const k = Math.min(4, nb);
    let sum = 0; const ww = [];
    for (let j = 0; j < k; j++) { const w = 1 / Math.pow(ds[j][0] + 0.02, 3); ww.push(w); sum += w; }
    for (let j = 0; j < k; j++) { joints[v*4+j] = ds[j][1]; weights[v*4+j] = ww[j] / sum; }
  }
  return { joints, weights };
}

function parseAnims(model, rig) {
  const out = [];
  const animEls = model.querySelectorAll('h-anim');
  if (!animEls.length) return out;
  if (!rig) throw new Error('<h-anim> needs an <h-rig>');
  const byName = new Map(rig.names.map((n, i) => [n, i]));
  for (const a of animEls) {
    const name = a.getAttribute('name') || 'anim';
    const len = num(a.getAttribute('len'), 1);
    const loop = a.hasAttribute('loop') && a.getAttribute('loop') !== '0';
    const tracks = [];
    for (const tr of a.querySelectorAll('h-track')) {
      const bi = byName.get(tr.getAttribute('bone'));
      if (bi === undefined) throw new Error('animation track: unknown bone ' + tr.getAttribute('bone'));
      const axis = (tr.getAttribute('axis') || 'x').toLowerCase();
      if (axis !== 'x' && axis !== 'y' && axis !== 'z') throw new Error('h-track axis must be x/y/z');
      const keys = String(tr.getAttribute('keys') || '').trim().split(/[\s;]+/).filter(Boolean).map(s => {
        const q = s.split(':');
        return [parseFloat(q[0]), parseFloat(q[1])];
      }).filter(k => Number.isFinite(k[0]) && Number.isFinite(k[1])).sort((u, v) => u[0] - v[0]);
      if (keys.length) tracks.push({ bone: bi, axis, keys });
    }
    out.push({ name, len, loop, tracks });
  }
  return out;
}
export function bakeModel(src, opts = {}) {
  const t0 = performance.now();
  const doc = new DOMParser().parseFromString(normalizeSelfClosing(src), 'text/html');
  const model = doc.querySelector('h-model');
  if (!model) throw new Error('model source needs an <h-model> root element');
  const name = model.getAttribute('name') || 'model';
  const stats = { parts: 0 };
  const raw = { pos: [], nrm: [], col: [], uv: [], idx: [] };
  walk(model, m4id(), raw, stats);
  if (!raw.idx.length) throw new Error('model has no geometry (use h-box / h-sphere / h-cylinder / h-cone / h-torus)');

  let welded = weld(raw);
  const smoothDeg = parseFloat(model.getAttribute('smooth') || '');
  if (Number.isFinite(smoothDeg) && smoothDeg > 0) welded = creaseSmooth(welded, smoothDeg);
  const rig = parseRig(model);
  const weights = rig ? autoWeights(welded, rig) : null;
  const anims = parseAnims(model, rig);
  const lods = [welded];
  for (const target of [0.55, 0.22]) {
    const m = simplifyLod(welded, target) || pickLod(welded, target);
    lods.push(m || welded);
  }

  const tris = m => m.idx.length / 3;
  const bytes = m => (m.pos.length / 3) * 44 + m.idx.byteLength;

  // meshopt codecs: interleaved bytes for encodeVertexBuffer, raw u32 for encodeIndexBuffer
  function interleaved(m) {
    const n = m.pos.length / 3, f = new Float32Array(n * 11);
    for (let i = 0; i < n; i++) {
      f.set(m.pos.subarray(i*3, i*3+3), i*11); f.set(m.nrm.subarray(i*3, i*3+3), i*11+3); f.set(m.col.subarray(i*3, i*3+3), i*11+6); f.set(m.uv.subarray(i*2, i*2+2), i*11+9);
    }
    return new Uint8Array(f.buffer);
  }
  const encoded = lods.map(m => {
    const n = m.pos.length / 3;
    const vc = MeshoptEncoder.encodeVertexBuffer(interleaved(m), n, 44);
    const ic = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(m.idx.buffer, m.idx.byteOffset, m.idx.byteLength), m.idx.length, 4);
    return { v: vc, i: ic };
  });
  const compressed = encoded.map(e => e.v.byteLength + e.i.byteLength);
  let meshlets = 0;
  let meshletData = null;
  try {
    const mb = MeshoptClusterizer.buildMeshlets(lods[0].idx, lods[0].pos, 3, 64, 64, 0);
    meshlets = mb.meshletCount;
    const bounds = MeshoptClusterizer.computeMeshletBounds(mb, lods[0].pos, 3);
    const parts = [], midx = [];
    let cur = 0;
    for (let mi = 0; mi < mb.meshletCount; mi++) {
      const mm = MeshoptClusterizer.extractMeshlet(mb, mi);
      for (let k = 0; k < mm.triangles.length; k++) midx.push(mm.vertices[mm.triangles[k]]);
      parts.push([cur, mm.triangles.length]);
      cur += mm.triangles.length;
    }
    meshletData = { count: mb.meshletCount, parts, idx: Uint32Array.from(midx), bounds };
  } catch (e) { /* not fatal */ }
  const report = {
    name,
    parts: stats.parts,
    sourceTris: raw.idx.length / 3,
    weldedTris: tris(welded),
    weldedVerts: welded.pos.length / 3,
    lodTris: lods.map(tris),
    lodVerts: lods.map(m => m.pos.length / 3),
    bytes: lods.map(bytes),
    compressed: compressed,
    meshlets: meshlets,
    bones: rig ? rig.names.length : 0,
    anims: anims.map(a => a.name),
    aabb: aabbOf(welded),
    ms: +(performance.now() - t0).toFixed(2),
  };
  return { name, lods, report, enc: encoded, meshlets: meshletData, rig, weights, anims };
}

export function signedVolume(mesh) {
  let v = 0;
  for (let i = 0; i < mesh.idx.length; i += 3) {
    const a = mesh.idx[i]*3, b = mesh.idx[i+1]*3, c = mesh.idx[i+2]*3;
    const ax=mesh.pos[a], ay=mesh.pos[a+1], az=mesh.pos[a+2];
    const bx=mesh.pos[b], by=mesh.pos[b+1], bz=mesh.pos[b+2];
    const cx=mesh.pos[c], cy=mesh.pos[c+1], cz=mesh.pos[c+2];
    v += (ax*(by*cz-bz*cy) - ay*(bx*cz-bz*cx) + az*(bx*cy-by*cx)) / 6;
  }
  return v;
}
export function decodeEncoded(enc, vertexCount, indexCount) {
  const vb = new Uint8Array(vertexCount * 44);
  MeshoptDecoder.decodeVertexBuffer(vb, vertexCount, 44, enc.v);
  const ib = new Uint8Array(indexCount * 4);
  MeshoptDecoder.decodeIndexBuffer(ib, indexCount, 4, enc.i);
  return { vb, ib: new Uint32Array(ib.buffer) };
}