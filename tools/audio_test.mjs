// CDP check for the Howler audio demo (headless Edge, autoplay allowed).
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9347;
const PAGE = process.argv[2] || 'http://127.0.0.1:8140/audio_demo.html';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-audio-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--autoplay-policy=no-user-gesture-required',
  '--window-size=1400,900', '--no-first-run', PAGE], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 400)); else if (m.method === 'Runtime.consoleAPICalled') console.log('CONSOLE', (m.params.args || []).map(a => a.value || a.description).join(' ').slice(0, 200)); };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return 'ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400); return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable'); await send('Page.enable');
let ok = false;
for (let i = 0; i < 150; i++) { if (await evaluate('!!window.__audioReady')) { ok = true; break; } await sleep(200); }
console.log('ready:', ok);
if (ok) {
  console.log('state:', JSON.stringify(await evaluate('window.__audioState()')));
  await sleep(1000);
  console.log('state2:', JSON.stringify(await evaluate('window.__audioState()')));
  const bench = await evaluate('(() => { const t0 = performance.now(); let n = 0; for (let i = 0; i < 200; i++) { window.__audioPlay("blip"); n++; } return (performance.now() - t0) / n; })()');
  console.log('per play() ms:', bench);
  await sleep(2000);
  console.log('state3:', JSON.stringify(await evaluate('window.__audioState()')));
  await evaluate('document.getElementById("loop").click()');
  await sleep(300);
  console.log('loop state:', await evaluate('window.__audioState()'));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result && shot.result.data) writeFileSync('D:/编程语言/hypha-model/_audio_shot.png', Buffer.from(shot.result.data, 'base64'));
} else {
  console.log('title:', await evaluate('document.title'));
  console.log('body:', (await evaluate('document.body.innerText')).slice(0, 300));
}
ws.close(); child.kill(); process.exit(0);