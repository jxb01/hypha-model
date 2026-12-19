// CDP playtest for 星尘收集 v2: levels, movement, jump, star, enemy damage, heart heal, clear, unlock, pause.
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
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 400)); };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) { const ex = r.result.exceptionDetails; return 'ERR ' + String(ex.exception && (ex.exception.description || ex.exception.value) || JSON.stringify(ex)).slice(0, 800); } return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable'); await send('Page.enable');
let ok = false;
for (let i = 0; i < 250; i++) { if (await evaluate('!!window.__gameReady')) { ok = true; break; } await sleep(200); }
console.log('ready:', ok);
if (!ok) { console.log('body:', (await evaluate('document.body.innerText')).slice(0, 300)); ws.close(); child.kill(); process.exit(1); }
const brief = async (label) => { const s = await evaluate('window.__gameState()'); console.log(label, JSON.stringify({ phase: s.phase, level: s.level, hp: s.hp, score: s.score, total: s.total, pos: s.pos, grounded: s.grounded, invuln: s.invuln, enemies: s.enemies, hearts: s.hearts, unlocked: s.unlocked, sounds: s.sounds })); };
await evaluate('window.__gameResetSave()'); await evaluate('window.__gameStart(0)'); await sleep(500); await brief('start L0');
await evaluate('window.__gameSetKey("KeyW", true)'); await sleep(800); await evaluate('window.__gameSetKey("KeyW", false)'); await brief('after W 800ms');
await evaluate('window.__gameSetKey("Space", true)'); await sleep(200); await brief('jumping'); await evaluate('window.__gameSetKey("Space", false)'); await sleep(800); await brief('landed');
const sp0 = await evaluate('window.__gameStarPositions()');
await evaluate('window.__gameTeleport(' + sp0[0][0] + ',' + sp0[0][2] + ')'); await sleep(400); await brief('star collected');
await evaluate('window.__gameTeleport(30, 30)'); await sleep(1400); await brief('safe, invuln gone');
const ep = await evaluate('window.__gameEnemyPositions()');
await evaluate('window.__gameTeleport(' + ep[0][0] + ',' + ep[0][1] + ')'); await sleep(250); await brief('enemy hit');
const hpPos = await evaluate('window.__gameHeartPositions()');
if (hpPos.length) { await evaluate('window.__gameTeleport(' + hpPos[0][0] + ',' + hpPos[0][1] + ')'); await sleep(350); await brief('heart heal'); }
await evaluate('window.__gameStart(0)'); await sleep(400); await brief('restarted L0');
for (let guard = 0; guard < 30; guard++) {
  const left = await evaluate('window.__gameStarPositions()');
  if (!left.length) break;
  await evaluate('window.__gameTeleport(' + left[0][0] + ',' + left[0][2] + ')');
  await sleep(250);
}
await brief('after collecting all');
const ret1 = await evaluate('window.__gameStart(1)'); if (ret1 !== undefined) console.log('start1 ret:', String(ret1).slice(0, 300));
await sleep(500); await brief('L1');
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result && shot.result.data) writeFileSync('D:/编程语言/hypha-model/_game_shot.png', Buffer.from(shot.result.data, 'base64'));
await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" }))'); await sleep(200); await brief('after Esc');
console.log('overlay:', (await evaluate("document.querySelector('.hy-overlay').innerText")).slice(0, 120).replace(/\n/g, ' | '));
ws.close(); child.kill(); process.exit(0);