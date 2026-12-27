#!/usr/bin/env node
// Small static server for local play. Usage: node tools/serve.mjs [port] [--lan]
// --lan listens on the whole network so a phone on the same Wi-Fi can open the page.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const lan = args.includes('--lan');
const port = Number(args.find(a => /^\d+$/.test(a)) ?? 8080);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

createServer(async (req, res) => {
  const fail = code => { res.writeHead(code, { 'content-type': 'text/plain' }); res.end(String(code)); };
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    // Stay inside the project and keep .git and friends private.
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep) || /(^|[\\/])\./.test(path.slice(1))) return fail(404);
    if (!(await stat(file)).isFile()) return fail(404);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  } catch { fail(404); }
}).listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Robo Arena: http://localhost:${port}/`);
  if (lan) for (const n of Object.values(networkInterfaces()).flat()) if (n.family === 'IPv4' && !n.internal) console.log(`On this network: http://${n.address}:${port}/`);
});
