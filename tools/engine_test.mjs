// CDP check for the engine layer: init, input->character controller, dynamic bodies, ECS orbs.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9354;
const PAGE = process.argv[2] || 'http://127.0.0.1:8140/engine_demo.html';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-engine-'));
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
for (let i = 0; i < 300; i++) { if (await evaluate('!!window.__engineReady')) { ok = true; break; } await sleep(200); }
console.log('ready:', ok);
if (!ok) { console.log('body:', (await evaluate('document.body.innerText')).slice(0, 300)); ws.close(); child.kill(); process.exit(1); }
await sleep(1200);
console.log('state:', JSON.stringify(await evaluate('window.__engineState()')));
await evaluate('window.__engine.input.keys.KeyW = true'); await sleep(800); await evaluate('window.__engine.input.keys.KeyW = false');
console.log('after W:', JSON.stringify(await evaluate('window.__engineState()')));
await evaluate('window.__engine.input.keys.Space = true'); await sleep(200); console.log('jumping:', JSON.stringify(await evaluate('window.__engineState()')));
await evaluate('window.__engine.input.keys.Space = false'); await sleep(800); console.log('landed:', JSON.stringify(await evaluate('window.__engineState()')));
// new engine features: serialize / prefab / entity scene binding / audio bus / ui / LOD
console.log('serialize:', JSON.stringify(await evaluate('(() => { const s = window.__engine.serialize(); return { v: s.v, entities: s.entities.length }; })()')));
console.log('prefab:', JSON.stringify(await evaluate('(() => { const en = window.__engine; en.prefabs.define("testorb", { components: { Pos: { x: 0, y: 1, z: 0 }, Spin: 0 }, view: (eng, eid) => [...eng.entities.views.values()][0].clone() }); const e = en.prefabs.spawn("testorb", { x: 2, y: 1, z: 2 }); en.entities.sync(en.ecs); const o = en.entities.get(e); return { e, pos: o.position.toArray(), views: en.entities.size }; })()')));
console.log('features:', JSON.stringify(await evaluate('({ ui: !!document.querySelector(".hy-hud"), audio: window.__engine.audio.playCount >= 0, master: window.__engine.audio.setMaster(0.5).master })')));
console.log('lod:', JSON.stringify(await evaluate('(async () => { const l = await window.__engine.assets.lodModel("crate"); return { levels: l.levels.length, type: l.type }; })()')));
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result && shot.result.data) writeFileSync('D:/编程语言/hypha-model/_engine_shot.png', Buffer.from(shot.result.data, 'base64'));
ws.close(); child.kill(); process.exit(0);