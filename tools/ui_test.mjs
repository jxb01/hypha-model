import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9341; const PAGE = 'http://127.0.0.1:8140/index.html?model=chest';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
try { await fetch(PAGE); } catch { spawn(process.execPath, ['tools/serve.mjs','app','8140'], { stdio: 'ignore' }); await sleep(1500); }
const profile = mkdtempSync(join(tmpdir(), 'hypha-ui-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--window-size=1500,1100', '--no-first-run', PAGE], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find(t => t.type === 'page'); } catch {} if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 300)); };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return 'ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300); return r.result && r.result.result ? r.result.result.value : undefined; };
await send('Runtime.enable');
for (let i = 0; i < 100; i++) { if (await evaluate('!!window.__modelsReady')) break; await sleep(200); }
const st = async (label) => console.log(label, JSON.stringify(await evaluate('window.__modelState()')));
await st('default');
console.log('bound0', JSON.stringify(await evaluate('JSON.stringify(window.__model.meshlets.bounds[0])')).slice(0, 400));
console.log('m0', JSON.stringify(await evaluate('JSON.stringify({count: window.__model.meshlets.count, parts0: window.__model.meshlets.parts[0], idxLen: window.__model.meshlets.idx.length})')).slice(0, 200));
await evaluate('(() => { const z=document.getElementById("zoom"); z.value=4; z.dispatchEvent(new Event("input")); })()'); await sleep(300); await st('zoom4');
await evaluate('(() => { const z=document.getElementById("zoom"); z.value=8; z.dispatchEvent(new Event("input")); })()'); await sleep(300); await st('zoom8');
await evaluate('(() => { const z=document.getElementById("zoom"); z.value=1; z.dispatchEvent(new Event("input")); document.getElementById("cull").click(); })()'); await sleep(500); await st('cull@zoom1'); console.log('vis@zoom1', await evaluate('window.__readVis()'));
console.log('indirect@zoom1', JSON.stringify(await evaluate('window.__readIndirect()')));
await evaluate('document.getElementById("cull").click(); 0'); await sleep(200); await st('cull off');
// force LOD0 (manual) + zoomed in with culling on: off-screen meshlets should be culled
await evaluate(`(() => { const a=document.getElementById("autolod"); if (a.checked) a.click(); document.querySelector('button[data-lod="0"]').click(); const z=document.getElementById("zoom"); z.min=0.1; z.value=0.2; z.dispatchEvent(new Event("input")); document.getElementById("cull").click(); })()`);
await sleep(500); await st('cull@lod0 zoom0.2'); console.log('vis@zoom0.2', await evaluate('window.__readVis()'));
console.log('indirect@zoom0.2', JSON.stringify(await evaluate('window.__readIndirect()')));
console.log('expected indexCount', await evaluate('(() => { const a = window.__lastVis; const p = window.__model.meshlets.parts; let s = 0; for (let i = 0; i < a.length; i++) if (a[i]) s += p[i][1]; return s; })()'));
console.log('wgErrors', JSON.stringify(await evaluate('window.__wgErrors || []')));
ws.close(); child.kill(); process.exit(0);