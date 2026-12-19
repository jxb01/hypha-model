// tools/pack.mjs — build a portable, zero-npm-install distribution in dist/hypha-model/
// (browser-side libraries are already vendored in app/vendor; only pure-node tools are copied)
import { cp, mkdir, rm, writeFile, stat, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist', 'hypha-model');

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

await cp(join(ROOT, 'app'), join(OUT, 'app'), { recursive: true });
await cp(join(ROOT, 'exports'), join(OUT, 'exports'), { recursive: true });
await mkdir(join(OUT, 'tools'), { recursive: true });
for (const f of ['serve.mjs', 'bake.mjs', 'bake_lib.mjs']) await cp(join(ROOT, 'tools', f), join(OUT, 'tools', f));
for (const f of ['start.mjs', 'start.cmd', 'README.md']) await cp(join(ROOT, f), join(OUT, f));

await writeFile(join(OUT, 'package.json'), JSON.stringify({
  name: 'hypha-model-portable', version: '0.1.0', private: true, type: 'module',
  scripts: { start: 'node start.mjs', bake: 'node tools/bake.mjs' },
}, null, 2) + '\n');

await writeFile(join(OUT, 'USAGE.md'), [
  '# Hypha Model — 便携版（免 npm install）',
  '',
  '## 启动',
  '',
  '```',
  '  start.cmd           # Windows：双击（或命令行）→ 起本地服务器 + 打开浏览器',
  '  node start.mjs      # 其它系统 / 或手动：默认 8140，可 node start.mjs 9000 --no-open',
  '```',
  '',
  '浏览器打开 http://127.0.0.1:8140/index.html —— 顶栏有 three 演示 / 物理 / ECS / 编辑器 / BatchedMesh。',
  '全部库都在 app/vendor/ 里（three r187 WebGPU、rapier、manifold、bitecs、tweakpane、howler、xxhash、idb…），不需要联网、不需要 npm install。',
  '',
  '## 命令行烘焙（可选）',
  '',
  '```',
  '  node tools/bake.mjs my-model.html     # 需要 Node 22+ 和本机 Edge（headless CDP），输出 JSON 报告 + shots/<name>.png',
  '```',
  '',
  '如果 8140 被占用：`node start.mjs 9000 --no-open`（bake 工具可用 HYPHA_PORT=9000 指过去）。',
  '',
  '## 没有打进便携版的（依赖 npm 的 node 工具）',
  '',
  '  tools/export_gltf.mjs（@gltf-transform/core）、tools/bvh.mjs（three-mesh-bvh）在仓库里，需要 npm install 才能跑。',
  '  浏览器端不受影响：GLB 导出文件已在 exports/ 里。',
  '',
  '## 要求',
  '',
  '  - 现代浏览器（Chrome / Edge，WebGPU 推荐；无 WebGPU 时部分页面回退 WebGL）',
  '  - node 18+（仅用于起服务器；bake 工具需 Node 22+）',
  '',
].join('\n'));

let bytes = 0, files = 0;
async function walk(d) { for (const e of await readdir(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) await walk(p); else { files++; bytes += (await stat(p)).size; } } }
await walk(OUT);
console.log('packed dist/hypha-model:', files, 'files,', (bytes / 1048576).toFixed(1), 'MB');