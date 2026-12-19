// CDP check for skeletal animation: load the skinned wave model in three_demo, confirm
// the mixer is advancing and a SkinnedMesh is present.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9344;
const PAGE = process.argv[2] || 'http://127.0.0.1:8140/three_demo.html?model=wave';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-anim-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1400,900', '--no-first-run', PAGE], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 400)); };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return 'ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400); return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable'); await send('Page.enable');
let ok = false;
for (let i = 0; i < 150; i++) { if (await evaluate('!!window.__threeReady')) { ok = true; break; } await sleep(200); }
console.log('ready:', ok);
if (ok) {
  await sleep(800);
  const s1 = await evaluate('window.__threeState()');
  console.log('state1:', JSON.stringify(s1));
  await sleep(700);
  const s2 = await evaluate('window.__threeState()');
  console.log('state2:', JSON.stringify(s2));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result && shot.result.data) writeFileSync('D:/编程语言/hypha-model/_anim_shot.png', Buffer.from(shot.result.data, 'base64'));
} else {
  console.log('title:', await evaluate('document.title'));
  console.log('body:', (await evaluate('document.body.innerText')).slice(0, 300));
}
ws.close(); child.kill(); process.exit(0);