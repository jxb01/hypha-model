import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-bisect-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1280,900', '--no-first-run', 'http://127.0.0.1:8140/index.html'], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return 'ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0,200); return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable');
for (let i = 0; i < 80; i++) { if (await evaluate('!!window.__modelsReady')) break; await sleep(200); }
const src = readFileSync('app/models/chest.html', 'utf8');
const lines = src.split('\n').filter(l => l.includes('<h-') && !l.includes('h-model'));
for (const line of lines) {
  const t = '<h-model name="t">' + line + '</h-model>';
  const r = await evaluate('import("./models_bake.js").then(m => { try { const b = m.bakeModel(' + JSON.stringify(t) + '); return JSON.stringify(b.report.aabb); } catch (e) { return "ERR " + e.message; } })');
  console.log((r.includes('-5.') || r.includes('5.1') ? 'BIG ' : '    '), line.trim().slice(0, 80), '->', r.slice(0, 140));
}
ws.close(); child.kill(); process.exit(0);