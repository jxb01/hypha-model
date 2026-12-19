// CDP check for the engine layer: init, input->character controller, dynamic bodies, ECS orbs.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9357;
const PAGE = process.argv[2] || 'http://127.0.0.1:8160/starter.html';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-starter-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1400,900', '--no-first-run', PAGE], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('EXC', String((m.params.exceptionDetails.exception && (m.params.exceptionDetails.exception.description || m.params.exceptionDetails.exception.value)) || '').slice(0, 400)); };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) { const ex = r.result.exceptionDetails; return 'ERR ' + String(ex.exception && (ex.exception.description || ex.exception.value) || JSON.stringify(ex)).slice(0, 800); } return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable'); await send('Page.enable');
let ok = false;
for (let i = 0; i < 300; i++) { if (await evaluate('!!window.__starterReady')) { ok = true; break; } await sleep(200); }
console.log('starter ready:', ok);
await sleep(800);
console.log('state:', JSON.stringify(await evaluate('({ fps: window.__engine.fps, frame: window.__engine.frame, entities: window.__engine.entities.size, coins: window.__engine.ecs.query("Coin").length })')));
ws.close(); child.kill(); process.exit(0);