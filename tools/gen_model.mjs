// tools/gen_model.mjs — prompt -> model writes <h-model> HTML -> workbench bakes it
// -> the error report is sent back to the model until the bake succeeds.
//
//   node tools/gen_model.mjs "一个木制的宝箱，带金属包边" --name chest
//   key: DEEPSEEK_API_KEY env var, or --key-file path
//
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PAGE_PORT = 8140;
const PAGE = 'http://127.0.0.1:' + PAGE_PORT + '/index.html';
const CDP_PORT = 9336;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const argv = process.argv.slice(2);
let prompt = '', name = '', iters = 3, keyFile = '';
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--name') name = argv[++i];
  else if (argv[i] === '--iters') iters = +argv[++i];
  else if (argv[i] === '--key-file') keyFile = argv[++i];
  else prompt += (prompt ? ' ' : '') + argv[i];
}
if (!prompt) { console.error('usage: node tools/gen_model.mjs "<description>" [--name x] [--iters 3] [--key-file path]'); process.exit(1); }
const key = process.env.DEEPSEEK_API_KEY || (keyFile ? readFileSync(keyFile, 'utf8').trim() : '');
if (!key) { console.error('no api key: set DEEPSEEK_API_KEY or pass --key-file'); process.exit(1); }

const SYSTEM = [
  '你是一个 3D 模型作者。用 <h-model> HTML 描述模型，输出会被渲染引擎烘焙成三角网格。',
  '',
  '唯一可用的标签（大小写一致）：',
  '- <h-box size="w h d">                     长方体',
  '- <h-sphere radius="r">                    球',
  '- <h-cylinder radius="r" height="h">       圆柱（沿 Y）',
  '- <h-cone radius="r" height="h">           圆锥（沿 Y）',
  '- <h-torus radius="R" tube="r">                   圆环',
  '- <h-extrude points="x z x z ..." depth="d">  多边形（XZ 平面）沿 Y 挤出',
  '- <h-revolve profile="r y r y ..." seg="24">  母线（半径,高）绕 Y 轴旋转',
  '- <h-instances count="nx ny nz" step="x y z">  把子元素重复成网格',
  '',
  '任何元素都可以带：x y z（平移）、rx ry rz（旋转，度）、sx sy sz 或 scale、color="#rrggbb"。',
  '子元素继承父级变换。坐标：Y 向上；单位约 1；模型围绕原点，底部落在 y=0。',
  '不要使用上面没列出的标签，不要用 <script>、style、JavaScript。每个标签要闭合（<h-box ...></h-box> 或 <h-box .../> 都可以）。',
  '',
  '只输出一个 ```html 代码块，里面是 <h-model name="..."> ... </h-model>。不要解释。',
].join('\n');

async function chat(messages) {
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify({ model: 'deepseek-chat', messages, temperature: 0.8 }),
  });
  if (!res.ok) throw new Error('api ' + res.status + ': ' + (await res.text()).slice(0, 300));
  const body = await res.json();
  return { text: body.choices[0].message.content, usage: body.usage };
}

async function ensureServer() {
  try { const r = await fetch(PAGE); if (r.ok) return null; } catch {}
  const p = spawn(process.execPath, [join(HERE, 'tools', 'serve.mjs'), 'app', String(PAGE_PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { const r = await fetch(PAGE); if (r.ok) return p; } catch {} await sleep(250); }
  throw new Error('could not start the static server on ' + PAGE_PORT);
}

const serverChild = await ensureServer();
const profile = mkdtempSync(join(tmpdir(), 'hypha-gen-'));
const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + profile,
  '--disable-gpu-sandbox', '--enable-unsafe-webgpu', '--enable-features=WebGPU',
  '--window-size=1500,1100', '--no-first-run', '--no-default-browser-check', PAGE], { stdio: 'ignore' });

let page = null;
for (let i = 0; i < 80 && !page; i++) {
  try { const list = await (await fetch('http://127.0.0.1:' + CDP_PORT + '/json/list')).json(); page = list.find((t) => t.type === 'page'); } catch {}
  if (!page) await sleep(250);
}
if (!page) throw new Error('no page target');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result && r.result.result ? r.result.result.value : undefined;
};
await send('Runtime.enable'); await send('Page.enable');
for (let i = 0; i < 100; i++) { if (await evaluate('!!window.__modelsReady')) break; await sleep(200); }

const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: '模型：' + prompt }];
let src = null, report = null;
for (let attempt = 0; attempt < iters; attempt++) {
  const r = await chat(messages);
  messages.push({ role: 'assistant', content: r.text });
  const m = r.text.match(/```(?:html)?\s*([\s\S]*?)```/);
  const candidate = (m ? m[1] : r.text).trim();
  console.log('attempt ' + (attempt + 1) + ': ' + candidate.split('\n')[0].slice(0, 90) + '  [' + (r.usage ? r.usage.total_tokens : '?') + ' tok]');
  await evaluate('document.getElementById("src").value = ' + JSON.stringify(candidate) + '; document.getElementById("bake").click(); 0');
  await sleep(400);
  const st = await evaluate('({ title: document.title, report: document.getElementById("report").textContent })');
  if (st.title.startsWith('model:')) { src = candidate; report = await evaluate('window.__model.report'); break; }
  console.log('  bake failed: ' + st.report.slice(0, 300));
  messages.push({ role: 'user', content: '烘焙失败：' + st.report.slice(0, 500) + '\n请修正后只输出一个完整的 <h-model> HTML 代码块。' });
}

if (!src) { console.error('no valid model after ' + iters + ' attempts'); child.kill(); process.exit(1); }
const slug = (name || report.name || 'model').replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
writeFileSync(join(HERE, 'app', 'models', slug + '.html'), src + '\n');
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result && shot.result.data) writeFileSync(join(HERE, 'docs', 'gen-' + slug + '.png'), Buffer.from(shot.result.data, 'base64'));
console.log('saved app/models/' + slug + '.html');
console.log(JSON.stringify(report));
ws.close(); child.kill(); if (serverChild) serverChild.kill(); process.exit(0);