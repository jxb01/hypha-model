#!/usr/bin/env node
// Hypha Model MCP server (stdio, newline-delimited JSON-RPC).
// Tools: bake_model -> report text + the rendered image; view_model -> image; list_models.
import { createInterface } from 'node:readline';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bakeFile, ROOT } from './bake_lib.mjs';

const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const json = (id, result) => send({ jsonrpc: '2.0', id, result });
const error = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

const TOOLS = [
  {
    name: 'bake_model',
    description: 'Bake a <h-model> HTML file. Returns the JSON report and the rendered screenshot as an image.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'e.g. models/chest.html' } }, required: ['path'] },
  },
  {
    name: 'view_model',
    description: 'Return the rendered screenshot of a model (bakes it first if needed).',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'list_models',
    description: 'List the model files in this workspace.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function shotOf(path) {
  const n = path.replace(/\\/g, '/').split('/').pop().replace(/\.html$/, '');
  return join(ROOT, 'shots', n + '.png');
}

async function call(name, args) {
  const path = resolve(ROOT, args.path || '');
  if (name === 'list_models') {
    const dir = join(ROOT, 'app', 'models');
    const files = readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => 'app/models/' + f);
    const extra = existsSync(join(ROOT, 'models')) ? readdirSync(join(ROOT, 'models')).filter((f) => f.endsWith('.html')).map((f) => 'models/' + f) : [];
    return { content: [{ type: 'text', text: [...files, ...extra].join('\n') }] };
  }
  if (name === 'bake_model') {
    const r = await bakeFile(path);
    if (!r.ok) return { content: [{ type: 'text', text: 'bake failed:\n' + r.error }], isError: true };
    return { content: [
      { type: 'text', text: JSON.stringify(r.report) },
      { type: 'image', data: readFileSync(r.shot).toString('base64'), mimeType: 'image/png' },
      { type: 'text', text: 'shot: ' + r.shot },
    ] };
  }
  if (name === 'view_model') {
    let shot = shotOf(path);
    if (!existsSync(shot)) { const r = await bakeFile(path); if (!r.ok) return { content: [{ type: 'text', text: r.error }], isError: true }; shot = r.shot; }
    return { content: [{ type: 'image', data: readFileSync(shot).toString('base64'), mimeType: 'image/png' }] };
  }
  return { content: [{ type: 'text', text: 'unknown tool: ' + name }], isError: true };
}

const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg; try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  try {
    if (method === 'initialize') {
      json(id, { protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'hypha-model', version: '0.1.0' } });
    } else if (method === 'notifications/initialized') {
      // no reply
    } else if (method === 'tools/list') {
      json(id, { tools: TOOLS });
    } else if (method === 'tools/call') {
      const result = await call(params.name, params.arguments || {});
      json(id, result);
    } else if (id !== undefined) {
      error(id, -32601, 'method not found: ' + method);
    }
  } catch (e) {
    if (id !== undefined) error(id, -32000, String(e && e.stack || e));
  }
});