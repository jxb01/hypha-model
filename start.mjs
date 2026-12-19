#!/usr/bin/env node
// start.mjs — zero-dependency launcher for the Hypha Model workbench.
//   node start.mjs [port] [--no-open]
// Serves ./app (with /exports) and opens the default browser. No npm install needed.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const port = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 8140);
const noOpen = args.includes('--no-open');
const dir = path.join(ROOT, 'app');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm',
  '.png': 'image/png', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml',
};

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    let p = path.join(dir, decodeURIComponent(u.pathname));
    if (u.pathname === '/') p = path.join(dir, 'index.html');
    if (u.pathname.startsWith('/exports/')) p = path.join(ROOT, decodeURIComponent(u.pathname.slice(1)));
    const b = await readFile(p);
    res.writeHead(200, {
      'content-type': types[path.extname(p)] || 'application/octet-stream',
      'content-disposition': 'inline',
      'x-content-type-options': 'nosniff',
    });
    res.end(b);
  } catch { res.writeHead(404); res.end('not found'); }
});

server.listen(port, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + port + '/index.html';
  console.log('Hypha Model  →  ' + url);
  console.log('工作台 / three 演示 / 物理 / ECS / 编辑器 / BatchedMesh 都在顶栏链接。Ctrl+C 退出。');
  if (!noOpen) {
    try {
      if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
      else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore' });
      else spawn('xdg-open', [url], { stdio: 'ignore' });
    } catch {}
  }
});