import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9339, PAGE = 'http://127.0.0.1:8140/index.html';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
try { await fetch(PAGE); } catch { spawn(process.execPath, ['tools/serve.mjs', 'app', '8140'], { stdio: 'ignore' }); await sleep(1500); }
const profile = mkdtempSync(join(tmpdir(), 'hypha-perf-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1500,1100', '--no-first-run', PAGE], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return 'ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0,200); return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable');
for (let i = 0; i < 100; i++) { if (await evaluate('!!window.__modelsReady')) break; await sleep(200); }
const names = ['crate', 'tree', 'sword', 'fence', 'vase', 'star', 'chest'];
for (const n of names) {
  const src = readFileSync('app/models/' + n + '.html', 'utf8');
  await evaluate('document.getElementById("src").value = ' + JSON.stringify(src) + '; document.getElementById("bake").click(); 0');
  await sleep(200);
  const rep = await evaluate('window.__model && window.__model.report ? JSON.stringify({ms: window.__model.report.ms, t: window.__model.report.weldedTris, l: window.__model.report.lodTris, b: window.__model.report.bytes}) : "none"');
  const fps = await evaluate('new Promise(res => { let c=0; const t0=performance.now(); function f(){ c++; if(performance.now()-t0<1000) requestAnimationFrame(f); else res(Math.round(c*1000/(performance.now()-t0))); } requestAnimationFrame(f); })');
  console.log(n.padEnd(6), rep, 'fps', fps);
}
ws.close(); child.kill(); process.exit(0);