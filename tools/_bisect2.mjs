import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9338;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-bisect2-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1280,900', '--no-first-run', 'http://127.0.0.1:8140/index.html'], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : r; };
await send('Runtime.enable');
for (let i = 0; i < 80; i++) { if (await evaluate('!!window.__modelsReady')) break; await sleep(200); }
const src = readFileSync('app/models/chest.html', 'utf8');
const lines = src.split('\n').filter(l => l.includes('<h-') && !l.includes('h-model'));
for (let k = 1; k <= lines.length; k++) {
  const t = '<h-model name="t">' + lines.slice(0, k).join('\n') + '</h-model>';
  const r = await evaluate('import("./models_bake.js").then(m => { try { const b = m.bakeModel(' + JSON.stringify(t) + '); return JSON.stringify(b.report.aabb); } catch (e) { return "ERR " + e.message; } })');
  const bad = r.includes('-12.') || r.includes('-12.5') || parseFloat(r.slice(r.indexOf('[')+1)) < -3;
  if (bad || k >= lines.length - 2) console.log('k=' + k, JSON.stringify(lines[k-1].trim().slice(0, 60)), '->', r.slice(0, 140));
}
ws.close(); child.kill(); process.exit(0);