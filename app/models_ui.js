// models_ui.js — model workbench: <h-model> HTML -> bake -> optimize -> WebGPU
import { bakeModel, decodeEncoded } from './models_bake.js';
import { openDB } from './vendor/idb.js';
import xxhashInit from './vendor/xxhash-wasm.js';

const xxh = await xxhashInit();
const CACHE_VER = 'bake-v1';
const cacheStats = { hits: 0, misses: 0, lastMs: 0, lastHit: null };
window.__cacheStats = cacheStats;
let bakeDBPromise = null;
function bakeDB() { if (!bakeDBPromise) bakeDBPromise = openDB('hypha-model-cache', 1, { upgrade(db) { db.createObjectStore('bakes'); } }); return bakeDBPromise; }

const canvas = document.getElementById('c');
const srcEl = document.getElementById('src');
const reportEl = document.getElementById('report');
const sampleEl = document.getElementById('sample');
const savedEl = document.getElementById('saved');
const statusEl = document.getElementById('status');

let device, context, format, pipeline, depthView, uniformBuf, bindGroup;
let msaaColorTex = null, msaaColorView = null;
let vb = null, ib = null, idxCount = 0;
let currentBaked = null;
let lodIndex = 0;
let angle = 0.7;
let cam = { cx: 0, cy: 0.55, cz: 0, dist: 2.7 };
let autoLod = true;
let cullOn = false;
let zoom = 1;
let visibleMeshlets = -1;
let lastDecodeMs = 0;
let cullPipeline = null, cullBind = null, cullPlanesBuf = null, cullBoundsBuf = null, visBuf = null, visReadBuf = null;
let meshletCount = 0;
let cullOffsetsPipeline = null, cullScatterPipeline = null, cullOffsetsBind = null, cullScatterBind = null;
let cullStartBuf = null, cullCountBuf = null, cullOffsetBuf = null, cullCompactBuf = null, cullIndirectBuf = null;

const SHADER = `
struct U { viewProj: mat4x4<f32>, light: vec4<f32>, eye: vec4<f32> };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> vis: array<u32>;

struct VOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) wpos: vec3<f32>,
  @location(1) nrm: vec3<f32>,
  @location(2) col: vec3<f32>,
  @location(3) uv: vec2<f32>,
};

@vertex
fn vs(@location(0) p: vec3<f32>, @location(1) n: vec3<f32>, @location(2) c: vec3<f32>, @location(3) uv: vec2<f32>, @builtin(instance_index) inst: u32) -> VOut {
  var o: VOut;
  o.pos = u.viewProj * vec4<f32>(p, 1.0);
  o.wpos = p; o.nrm = n; o.col = c; o.uv = uv;
  // GPU-computed meshlet visibility: collapse culled instances outside the clip volume
  if (u.eye.w > 0.5 && vis[inst] == 0u) { o.pos = vec4<f32>(2.0, 2.0, 2.0, 1.0); }
  return o;
}

@fragment
fn fs(i: VOut) -> @location(0) vec4<f32> {
  let n = normalize(i.nrm);
  let l = normalize(u.light.xyz);
  let v = normalize(u.eye.xyz - i.wpos);
  let ndl = max(dot(n, l), 0.0);
  let h = normalize(l + v);
  let spec = pow(max(dot(n, h), 0.0), 32.0) * 0.30;
  let rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.15;
  let chk = (i32(floor(i.uv.x * 8.0)) + i32(floor(i.uv.y * 8.0))) & 1;
  let pat = select(0.70, 1.0, chk == 0);
  let c = i.col * (0.28 + 0.85 * ndl) * pat + vec3<f32>(spec + rim);
  return vec4<f32>(c, 1.0);
}
`;

const CULL_SHADER = `
struct Planes { p: array<vec4<f32>, 6> };
@group(0) @binding(0) var<uniform> planes: Planes;
@group(0) @binding(1) var<storage, read> bounds: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> outVis: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= arrayLength(&bounds)) { return; }
  let b = bounds[i];
  var v = 1u;
  for (var k = 0u; k < 6u; k = k + 1u) {
    if (dot(planes.p[k].xyz, b.xyz) + planes.p[k].w < -b.w) { v = 0u; }
  }
  outVis[i] = v;
}
`;
const CULL_OFFSETS_WGSL = `
@group(0) @binding(0) var<storage, read> vis: array<u32>;
@group(0) @binding(1) var<storage, read> counts: array<u32>;
@group(0) @binding(2) var<storage, read_write> offs: array<u32>;
@group(0) @binding(3) var<storage, read_write> indirect: array<u32>;

var<workgroup> vals: array<u32, 256>;

// parallel exclusive prefix sum over vis[i] ? counts[i] : 0 (Hillis-Steele, 256 threads, chunked)
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) li: u32) {
  let m = arrayLength(&counts);
  var base = 0u;
  loop {
    if (base >= m) { break; }
    let i = base + li;
    var v = 0u;
    if (i < m) { if (vis[i] != 0u) { v = counts[i]; } }
    vals[li] = v;
    workgroupBarrier();

    var offset = 1u;
    loop {
      if (offset >= 256u) { break; }
      var x = 0u;
      if (li >= offset) { x = vals[li - offset]; }
      workgroupBarrier();
      if (li >= offset) { vals[li] = vals[li] + x; }
      workgroupBarrier();
      offset = offset * 2u;
    }

    if (i < m) { offs[i] = base + vals[li] - v; }
    base = base + workgroupUniformLoad(&vals[255]);
  }

  if (li == 0u) {
    indirect[0] = base;
    indirect[1] = 1u;
    indirect[2] = 0u;
    indirect[3] = 0u;
    indirect[4] = 0u;
  }
}
`;
const CULL_SCATTER_WGSL = `
@group(0) @binding(0) var<storage, read> vis: array<u32>;
@group(0) @binding(1) var<storage, read> offs: array<u32>;
@group(0) @binding(2) var<storage, read> starts: array<u32>;
@group(0) @binding(3) var<storage, read> counts: array<u32>;
@group(0) @binding(4) var<storage, read> srcIdx: array<u32>;
@group(0) @binding(5) var<storage, read_write> dstIdx: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let i = wg.x;
  if (i >= arrayLength(&counts)) { return; }
  if (vis[i] == 0u) { return; }
  let n = counts[i];
  let dst = offs[i];
  let src = starts[i];
  for (var k = lid.x; k < n; k = k + 64u) {
    dstIdx[dst + k] = srcIdx[src + k];
  }
}
`;

// ---- column-major matrices for the shader --------------------------------
function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, far / (near - far), -1,
    0, 0, near * far / (near - far), 0,
  ]);
}
function lookAt(eye, center, up) {
  const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
  const z = norm(sub(eye, center));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ]);
}
function mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k];
    o[c*4+r] = s;
  }
  return o;
}

async function initGpu() {
  if (!navigator.gpu) throw new Error('navigator.gpu not available (need Chrome/Edge 113+ or Safari 26+)');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('no WebGPU adapter');
  device = await adapter.requestDevice();
  context = canvas.getContext('webgpu');
  format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const module = device.createShaderModule({ code: SHADER });
  pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: {
      module, entryPoint: 'vs',
      buffers: [{
        arrayStride: 44,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x3' },
          { shaderLocation: 3, offset: 36, format: 'float32x2' },
        ],
      }],
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    multisample: { count: 4 },
  });

  uniformBuf = device.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  visBuf = device.createBuffer({ size: 4096 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  cullPlanesBuf = device.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  cullBoundsBuf = device.createBuffer({ size: 4096 * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  visReadBuf = device.createBuffer({ size: 4096 * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniformBuf } }, { binding: 1, resource: { buffer: visBuf } }],
  });
  msaaColorTex = device.createTexture({ size: [canvas.width, canvas.height], format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT });
  msaaColorView = msaaColorTex.createView();
  const depthTex = device.createTexture({ size: [canvas.width, canvas.height], format: 'depth24plus', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT });
  depthView = depthTex.createView();
  window.__device = device;
  window.__wgErrors = [];
  device.addEventListener('uncapturederror', (e) => window.__wgErrors.push(String(e.error && e.error.message || e.error)));
  cullPipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: CULL_SHADER }), entryPoint: 'main' } });
  cullOffsetsPipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: CULL_OFFSETS_WGSL }), entryPoint: 'main' } });
  cullScatterPipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: CULL_SCATTER_WGSL }), entryPoint: 'main' } });
  cullBind = device.createBindGroup({ layout: cullPipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: cullPlanesBuf } },
    { binding: 1, resource: { buffer: cullBoundsBuf } },
    { binding: 2, resource: { buffer: visBuf } },
  ] });
}

function upload(mesh, enc, lod) {
  if (vb) vb.destroy();
  if (ib) ib.destroy();
  const n = mesh.pos.length / 3;
  let inter, idxData, decodeMs = 0;
  if (lod === 0 && currentBaked.meshlets) idxData = currentBaked.meshlets.idx; else idxData = mesh.idx;
  if (enc) {
    const t0 = performance.now();
    const d = decodeEncoded(enc, n, mesh.idx.length);
    decodeMs = performance.now() - t0;
    inter = d.vb;
    if (!(lod === 0 && currentBaked.meshlets)) idxData = d.ib;
  } else {
    const f = new Float32Array(n * 11);
    for (let i = 0; i < n; i++) { f.set(mesh.pos.subarray(i*3,i*3+3), i*11); f.set(mesh.nrm.subarray(i*3,i*3+3), i*11+3); f.set(mesh.col.subarray(i*3,i*3+3), i*11+6); f.set(mesh.uv.subarray(i*2,i*2+2), i*11+9); }
    inter = f;
  }
  lastDecodeMs = decodeMs;
  vb = device.createBuffer({ size: inter.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(vb, 0, inter);
  ib = device.createBuffer({ size: idxData.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(ib, 0, idxData);
  idxCount = idxData.length;
}
function fmtInt(n) { return n.toLocaleString('en-US'); }

function showReport(b) {
  const r = b.report;
  reportEl.textContent = [
    r.name + '  ·  ' + fmtInt(r.parts) + ' parts',
    'source  ' + fmtInt(r.sourceTris) + ' triangles (unindexed)',
    'welded  ' + fmtInt(r.weldedTris) + ' triangles, ' + fmtInt(r.weldedVerts) + ' vertices, ' + (r.bytes[0] / 1024).toFixed(1) + ' KB',
    'LOD     ' + r.lodTris.map(fmtInt).join('  →  '),
    'bytes   ' + r.bytes.map(x => (x / 1024).toFixed(1) + ' KB').join('  /  '),
    'AABB    [' + r.aabb.min.map(x => x.toFixed(2)).join(', ') + '] .. [' + r.aabb.max.map(x => x.toFixed(2)).join(', ') + ']',
    'bake    ' + r.ms + ' ms',
  ].join('\n');
}

function setLod(i) {
  if (!currentBaked) return;
  lodIndex = i;
  upload(currentBaked.lods[i], currentBaked.enc && currentBaked.enc[i], i);
  if (i === 0) setupCullBuffers(currentBaked);
  for (const b of document.querySelectorAll('button[data-lod]')) b.classList.toggle('on', +b.dataset.lod === i);
  statusEl.textContent = currentBaked.report.name + ' · LOD' + i + ' · ' + fmtInt(currentBaked.report.lodTris[i]) + ' △ · 解码 ' + lastDecodeMs.toFixed(1) + ' ms';
}

async function doBake(src) {
  try {
    const t0 = performance.now();
    const key = CACHE_VER + ':' + xxh.h64ToString(src);
    let b = null, hit = false;
    try { b = await (await bakeDB()).get('bakes', key); } catch (e) {}
    if (b) { hit = true; cacheStats.hits++; }
    else { b = bakeModel(src); cacheStats.misses++; try { await (await bakeDB()).put('bakes', b, key); } catch (e) {} }
    cacheStats.lastMs = +(performance.now() - t0).toFixed(2);
    cacheStats.lastHit = hit;
    currentBaked = b;
    meshletCount = b.meshlets ? b.meshlets.count : 0;
    if (b.meshlets && meshletCount) {
      const bd = new Float32Array(meshletCount * 4);
      for (let i = 0; i < meshletCount; i++) { const q = b.meshlets.bounds[i]; bd[i*4] = q.centerX; bd[i*4+1] = q.centerY; bd[i*4+2] = q.centerZ; bd[i*4+3] = q.radius; }
      device.queue.writeBuffer(cullBoundsBuf, 0, bd);
    }
    setLod(0);
    showReport(b);
    reportEl.textContent += '\ncache   ' + (hit ? 'hit' : 'miss') + ' · ' + cacheStats.lastMs + ' ms · ' + key.slice(-12);
    window.__model = b;
    document.title = 'model:' + b.name;
    const mn = b.report.aabb.min, mx = b.report.aabb.max;
    cam.cx = (mn[0] + mx[0]) / 2; cam.cy = (mn[1] + mx[1]) / 2; cam.cz = (mn[2] + mx[2]) / 2;
    cam.dist = Math.max(1.2, Math.max(mx[0]-mn[0], mx[1]-mn[1], mx[2]-mn[2]) * 1.7);
  } catch (e) {
    reportEl.textContent = '烘焙失败: ' + (e && e.message ? e.message : e);
    statusEl.textContent = 'error';
    document.title = 'error';
  }
}
// ---- saved models (localStorage) -----------------------------------------
const KEY = 'hypha.models.v1';
function loadDb() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }
function saveDb(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
function refreshSaved(select) {
  const db = loadDb();
  savedEl.innerHTML = '<option value="">已保存的模型…</option>';
  for (const k of Object.keys(db)) {
    const o = document.createElement('option');
    o.value = k; o.textContent = k;
    savedEl.appendChild(o);
  }
  if (select) savedEl.value = select;
}

function frustumPlanes(vp) {
  const r0 = [vp[0], vp[4], vp[8], vp[12]];
  const r1 = [vp[1], vp[5], vp[9], vp[13]];
  const r2 = [vp[2], vp[6], vp[10], vp[14]];
  const r3 = [vp[3], vp[7], vp[11], vp[15]];
  const c = (a, b, s) => [a[0]+s*b[0], a[1]+s*b[1], a[2]+s*b[2], a[3]+s*b[3]];
  return [c(r3, r0, 1), c(r3, r0, -1), c(r3, r1, 1), c(r3, r1, -1), r2, c(r3, r2, -1)];
}
function sphereInFrustum(planes, x, y, z, r) {
  for (const p of planes) if (p[0]*x + p[1]*y + p[2]*z + p[3] < -r) return false;
  return true;
}

// Build the compacted-draw buffers for the current baked meshlet data.
function setupCullBuffers(b) {
  if (!b.meshlets || !meshletCount) return;
  for (const buf of [cullStartBuf, cullCountBuf, cullOffsetBuf, cullCompactBuf, cullIndirectBuf]) if (buf) buf.destroy();
  const starts = new Uint32Array(meshletCount), counts = new Uint32Array(meshletCount);
  for (let i = 0; i < meshletCount; i++) { starts[i] = b.meshlets.parts[i][0]; counts[i] = b.meshlets.parts[i][1]; }
  cullStartBuf = device.createBuffer({ size: meshletCount * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  cullCountBuf = device.createBuffer({ size: meshletCount * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  cullOffsetBuf = device.createBuffer({ size: meshletCount * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  cullCompactBuf = device.createBuffer({ size: b.meshlets.idx.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  cullIndirectBuf = device.createBuffer({ size: 20, usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  device.queue.writeBuffer(cullStartBuf, 0, starts);
  device.queue.writeBuffer(cullCountBuf, 0, counts);
  cullOffsetsBind = device.createBindGroup({ layout: cullOffsetsPipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: visBuf } },
    { binding: 1, resource: { buffer: cullCountBuf } },
    { binding: 2, resource: { buffer: cullOffsetBuf } },
    { binding: 3, resource: { buffer: cullIndirectBuf } },
  ] });
  cullScatterBind = device.createBindGroup({ layout: cullScatterPipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: visBuf } },
    { binding: 1, resource: { buffer: cullOffsetBuf } },
    { binding: 2, resource: { buffer: cullStartBuf } },
    { binding: 3, resource: { buffer: cullCountBuf } },
    { binding: 4, resource: { buffer: ib } },
    { binding: 5, resource: { buffer: cullCompactBuf } },
  ] });
}

function frame(t) {
  angle += 0.005;
  const dd = cam.dist * zoom;
  const eye = [cam.cx + Math.sin(angle) * dd, cam.cy + dd * 0.35, cam.cz + Math.cos(angle) * dd];
  const view = lookAt(eye, [cam.cx, cam.cy, cam.cz], [0, 1, 0]);
  const proj = perspective(50 * Math.PI / 180, canvas.width / canvas.height, 0.05, 50);
  const vp = mul4(proj, view);

  // auto LOD: screen coverage of the bounding sphere
  if (autoLod && currentBaked) {
    const a = currentBaked.report.aabb;
    const cx0 = (a.min[0] + a.max[0]) / 2, cy0 = (a.min[1] + a.max[1]) / 2, cz0 = (a.min[2] + a.max[2]) / 2;
    const rad = 0.5 * Math.hypot(a.max[0]-a.min[0], a.max[1]-a.min[1], a.max[2]-a.min[2]);
    const d0 = Math.hypot(eye[0]-cx0, eye[1]-cy0, eye[2]-cz0);
    const cov = rad / (d0 * Math.tan(25 * Math.PI / 180));
    const want = cov > 0.5 ? 0 : cov > 0.18 ? 1 : 2;
    if (want !== lodIndex) setLod(want);
  }

  const gpuCull = cullOn && lodIndex === 0 && currentBaked && currentBaked.meshlets && meshletCount > 0;
  const u = new Float32Array(24);
  u.set(vp, 0);
  u.set([0.55, 0.8, 0.35, 0], 16);
  u.set([eye[0], eye[1], eye[2], 0], 20);
  device.queue.writeBuffer(uniformBuf, 0, u);

  // GPU-driven culling: a compute pass tests every meshlet sphere against the 6 frustum planes
  // and writes visibility; the vertex shader collapses invisible instances (no CPU readback).
  if (gpuCull) {
    const pl = frustumPlanes(vp);
    const pf = new Float32Array(24);
    for (let k = 0; k < 6; k++) pf.set(pl[k], k * 4);
    device.queue.writeBuffer(cullPlanesBuf, 0, pf);
    const cenc = device.createCommandEncoder();
    const cp = cenc.beginComputePass();
    cp.setPipeline(cullPipeline);
    cp.setBindGroup(0, cullBind);
    cp.dispatchWorkgroups(Math.ceil(meshletCount / 64));
    cp.end();
    device.queue.submit([cenc.finish()]);

    // prefix-sum the visible index counts, then scatter the visible meshlet indices into a
    // compacted index buffer; indirect[0] = total index count for the single draw call
    const cenc2 = device.createCommandEncoder();
    const p1 = cenc2.beginComputePass();
    p1.setPipeline(cullOffsetsPipeline); p1.setBindGroup(0, cullOffsetsBind); p1.dispatchWorkgroups(1); p1.end();
    const p2 = cenc2.beginComputePass();
    p2.setPipeline(cullScatterPipeline); p2.setBindGroup(0, cullScatterBind); p2.dispatchWorkgroups(meshletCount); p2.end();
    device.queue.submit([cenc2.finish()]);
  }

  const enc = device.createCommandEncoder();
  const pass = enc.beginRenderPass({
    colorAttachments: [{
      view: msaaColorView,
      resolveTarget: context.getCurrentTexture().createView(),
      clearValue: { r: 0.025, g: 0.03, b: 0.05, a: 1 },
      loadOp: 'clear', storeOp: 'discard',
    }],
    depthStencilAttachment: { view: depthView, depthClearValue: 1.0, depthLoadOp: 'clear', depthStoreOp: 'store' },
  });
  if (idxCount > 0) {
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.setVertexBuffer(0, vb);
    pass.setIndexBuffer(ib, 'uint32');
    if (gpuCull) {
      pass.setIndexBuffer(cullCompactBuf, 'uint32');
      pass.drawIndexedIndirect(cullIndirectBuf, 0);
      visibleMeshlets = -2; // decided on GPU; call __readVis() to count
    } else {
      pass.drawIndexed(idxCount);
      visibleMeshlets = -1;
    }
  }
  pass.end();
  device.queue.submit([enc.finish()]);
  requestAnimationFrame(frame);
}

async function main() {
  await initGpu();
  for (const b of document.querySelectorAll('button[data-lod]')) {
    b.addEventListener('click', () => {
      autoLod = false; const cb = document.getElementById('autolod'); if (cb) cb.checked = false;
      setLod(+b.dataset.lod);
    });
  }
  document.getElementById('autolod').addEventListener('change', (e) => { autoLod = e.target.checked; });
  document.getElementById('cull').addEventListener('change', (e) => { cullOn = e.target.checked; });
  document.getElementById('zoom').addEventListener('input', (e) => { zoom = +e.target.value; });
  window.__modelState = () => ({ lodIndex, autoLod, cullOn, zoom, visibleMeshlets, idxCount, decodeMs: lastDecodeMs });
  window.__readIndirect = async () => {
    const st = device.createBuffer({ size: 20, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const e = device.createCommandEncoder(); e.copyBufferToBuffer(cullIndirectBuf, 0, st, 0, 20); device.queue.submit([e.finish()]);
    await st.mapAsync(GPUMapMode.READ);
    const a = new Uint32Array(st.getMappedRange().slice(0)); st.unmap(); st.destroy();
    return { indexCount: a[0], instanceCount: a[1] };
  };
  window.__readVis = async () => {
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(visBuf, 0, visReadBuf, 0, meshletCount * 4);
    device.queue.submit([enc.finish()]);
    await visReadBuf.mapAsync(GPUMapMode.READ, 0, meshletCount * 4);
    const arr = new Uint32Array(visReadBuf.getMappedRange(0, meshletCount * 4).slice(0));
    visReadBuf.unmap();
    window.__lastVis = arr;
    let c = 0; for (let i = 0; i < meshletCount; i++) if (arr[i]) c++;
    visibleMeshlets = c;
    return c;
  };
  document.getElementById('bake').addEventListener('click', () => doBake(srcEl.value));
  document.getElementById('save').addEventListener('click', async () => {
    if (!currentBaked) return;
    const name = prompt('模型名', currentBaked.name);
    if (!name) return;
    const db = loadDb(); db[name] = srcEl.value; saveDb(db); refreshSaved(name);
    statusEl.textContent = '已保存 ' + name;
    const tai = window.__TAURI__;
    if (tai && tai.core) {
      try { const p = await tai.core.invoke('save_model_file', { name, contents: srcEl.value }); statusEl.textContent = '已保存到磁盘 ' + p; }
      catch (e) { statusEl.textContent = '磁盘保存失败: ' + e; }
    }
  });
  sampleEl.addEventListener('change', async () => {
    if (!sampleEl.value) return;
    const r = await fetch('./models/' + sampleEl.value + '.html');
    srcEl.value = await r.text();
    doBake(srcEl.value);
  });
  savedEl.addEventListener('change', async () => {
    const v = savedEl.value;
    if (v.startsWith('file:')) {
      const tai = window.__TAURI__;
      if (tai && tai.core) {
        try { srcEl.value = await tai.core.invoke('read_model_file', { name: v.slice(5) }); doBake(srcEl.value); }
        catch (e) { statusEl.textContent = '读取失败: ' + e; }
      }
      return;
    }
    const db = loadDb();
    if (!db[v]) return;
    srcEl.value = db[v];
    doBake(srcEl.value);
  });
  refreshSaved();
  {
    const tai = window.__TAURI__;
    if (tai && tai.core) {
      try {
        const files = await tai.core.invoke('list_model_files');
        for (const f of files) { const o = document.createElement('option'); o.value = 'file:' + f; o.textContent = '💾 ' + f; savedEl.appendChild(o); }
      } catch (e) { statusEl.textContent = '磁盘列表失败: ' + e; }
    }
  }
  const q = new URLSearchParams(location.search).get('model');
  const first = q ? './models/' + q + '.html' : './models/crate.html';
  const r = await fetch(first);
  srcEl.value = await r.text();
  if (q) sampleEl.value = q;
  await doBake(srcEl.value);
  requestAnimationFrame(frame);
  window.__modelsReady = true;
}

main().catch((e) => { reportEl.textContent = 'ERROR: ' + (e && e.stack ? e.stack : e); document.title = 'error'; });