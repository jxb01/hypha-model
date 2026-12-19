// tools/bake_lib.mjs — bake a <h-model> file in headless Edge, return report + canvas screenshot.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const EDGE = process.env.HYPHA_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SERVE_PORT = Number(process.env.HYPHA_PORT || 8140);
const PAGE = 'http://127.0.0.1:' + SERVE_PORT + '/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let serverProc = null;
async function ensureServer() {
  try { const r = await fetch(PAGE); if (r.ok) return; } catch {}
  serverProc = spawn(process.execPath, [join(ROOT, 'tools', 'serve.mjs'), 'app', String(SERVE_PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { const r = await fetch(PAGE); if (r.ok) return; } catch {} await sleep(250); }
  throw new Error('could not start the static server on ' + SERVE_PORT);
}

export async function bakeFile(path, opts = {}) {
  const abs = resolve(path);
  const src = readFileSync(abs, 'utf8');
  const name = opts.name || basename(abs).replace(/\.html$/, '');
  await ensureServer();

  const cdpPort = 9400 + Math.floor(Math.random() * 300);
  const profile = mkdtempSync(join(tmpdir(), 'hypha-bake-'));
  const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + profile,
    '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU',
    '--window-size=1500,1100', '--no-first-run', '--no-default-browser-check', PAGE], { stdio: 'ignore' });

  try {
    let page = null;
    for (let i = 0; i < 100 && !page; i++) {
      try { const list = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json(); page = list.find((t) => t.type === 'page'); } catch {}
      if (!page) await sleep(200);
    }
    if (!page) throw new Error('no page target');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Runtime.enable'); await send('Page.enable');
    for (let i = 0; i < 150; i++) { if (await evaluate('!!window.__modelsReady')) break; await sleep(200); }

    await evaluate('document.getElementById("src").value = ' + JSON.stringify(src) + '; document.getElementById("bake").click(); 0');
    await sleep(350);
    const st = await evaluate('({ title: document.title, report: document.getElementById("report").textContent })');
    if (!st.title.startsWith('model:')) {
      ws.close();
      return { ok: false, error: st.report, report: null, shot: null };
    }
    const report = await evaluate('window.__model.report');
    let mesh = null;
    if (opts.mesh) {
      const mj = await evaluate('JSON.stringify(window.__model.lods.map(m => ({ pos: Array.from(m.pos), nrm: Array.from(m.nrm), col: Array.from(m.col), uv: Array.from(m.uv), idx: Array.from(m.idx) })))');
      mesh = JSON.parse(mj);
    }
    let skin = null;
    if (opts.skin) {
      const sj = await evaluate('(() => { const m = window.__model; if (!m.rig) return "null"; return JSON.stringify({ rig: m.rig, weights: { joints: Array.from(m.weights.joints), weights: Array.from(m.weights.weights) }, anims: m.anims }); })()');
      skin = JSON.parse(sj);
    }

    // screenshot the canvas only (clean view of the model)
    const rect = await evaluate('(() => { const r = document.querySelector("canvas").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()');
    await sleep(60);
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 } });
    const shotsDir = join(opts.outDir || join(ROOT, 'shots'));
    mkdirSync(shotsDir, { recursive: true });
    const shotPath = join(shotsDir, name + '.png');
    if (shot.result && shot.result.data) writeFileSync(shotPath, Buffer.from(shot.result.data, 'base64'));
    ws.close();
    return { ok: true, error: null, report, shot: shotPath, mesh, skin };
  } finally {
    try { child.kill(); } catch {}
    if (serverProc) { try { serverProc.kill(); } catch {} serverProc = null; }
  }
}