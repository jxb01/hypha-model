// CDP playtest for the vertical slice: move, jump, collect a star via sensor event.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9353;
const PAGE = process.argv[2] || 'http://127.0.0.1:8140/game_demo.html';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'hypha-game-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1400,900', '--no-first-run', PAGE], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 500)); };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return 'ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500); return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable'); await send('Page.enable');
let ok = false;
for (let i = 0; i < 250; i++) { if (await evaluate('!!window.__gameReady')) { ok = true; break; } await sleep(200); }
console.log('ready:', ok);
if (!ok) { console.log('body:', (await evaluate('document.body.innerText')).slice(0, 300)); ws.close(); child.kill(); process.exit(1); }
const st = async (label) => console.log(label, JSON.stringify(await evaluate('window.__gameState()')));
await sleep(800); await st('initial');
await evaluate('window.__gameSetKey("KeyW", true)'); await sleep(900); await st('after W 900ms');
await evaluate('window.__gameSetKey("KeyW", false)'); await sleep(300);
await evaluate('window.__gameSetKey("Space", true)'); await sleep(200); await st('jumping');
await evaluate('window.__gameSetKey("Space", false)'); await sleep(900); await st('landed');
console.log('stars:', JSON.stringify(await evaluate('window.__gameStarPositions()')).slice(0, 200));
await evaluate('(() => { const a = window.__gameStarPositions()[0]; window.__gameTeleport(a[0] + 0.1, a[2] + 0.1); })()');
await sleep(600); await st('after teleport to star');
await sleep(300); await st('later');
await evaluate('document.getElementById("overlay").style.display = "none"'); await sleep(200);
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result && shot.result.data) writeFileSync('D:/编程语言/hypha-model/_game_shot.png', Buffer.from(shot.result.data, 'base64'));
ws.close(); child.kill(); process.exit(0);