// CDP check for the engine layer: init, input->character controller, dynamic bodies, ECS orbs.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9356;
const PAGE = process.argv[2] || 'http://127.0.0.1:8140/meshlet_demo.html';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-meshlet-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1400,900', '--no-first-run', PAGE], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('EXC', String((m.params.exceptionDetails.exception && (m.params.exceptionDetails.exception.description || m.params.exceptionDetails.exception.value)) || '').slice(0, 400)); else if (m.method === 'Runtime.consoleAPICalled') { const s = (m.params.args || []).map(a => a.value || a.description || '').join(' ').slice(0, 400); if (s.includes('rror') || s.includes('WARN')) console.log('CONSOLE', s); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) { const ex = r.result.exceptionDetails; return 'ERR ' + String(ex.exception && (ex.exception.description || ex.exception.value) || JSON.stringify(ex)).slice(0, 800); } return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable'); await send('Page.enable');
let ok = false;
for (let i = 0; i < 300; i++) { if (await evaluate('!!window.__meshletReady')) { ok = true; break; } await sleep(200); }
console.log('ready:', ok);
if (!ok) { console.log('body:', (await evaluate('document.body.innerText')).slice(0, 300)); ws.close(); child.kill(); process.exit(1); }
await sleep(1000);
console.log('state:', JSON.stringify(await evaluate('window.__meshletState()')));
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result && shot.result.data) writeFileSync('D:/编程语言/hypha-model/_meshlet_shot.png', Buffer.from(shot.result.data, 'base64'));
await evaluate('window.__meshletFar()'); await sleep(500); console.log('far:', JSON.stringify(await evaluate('window.__meshletState()')));
await evaluate('window.__meshletNear()'); await sleep(500); console.log('near:', JSON.stringify(await evaluate('window.__meshletState()')));
{ const s2 = await send('Page.captureScreenshot', { format: 'png' }); if (s2.result && s2.result.data) writeFileSync('D:/编程语言/hypha-model/_meshlet_near.png', Buffer.from(s2.result.data, 'base64')); }
ws.close(); child.kill(); process.exit(0);