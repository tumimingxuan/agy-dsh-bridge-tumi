import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { assertFields, ConnectionError, createConnectionStore, SETTINGS_PORT } from './connections.mjs';
import { createConnectionChecks } from './connection-checks.mjs';

const assets = new Map([
  ['/', ['settings.html', 'text/html; charset=utf-8']],
  ['/settings.css', ['settings.css', 'text/css; charset=utf-8']],
  ['/settings.js', ['settings.js', 'text/javascript; charset=utf-8']],
]);
const failure = (code) => ({ code });

async function readBody(request) {
  const buffers = [];
  let length = 0;
  for await (const buffer of request) {
    length += buffer.length;
    if (length > 12_288) throw new ConnectionError('INVALID_INPUT');
    buffers.push(buffer);
  }
  try { return JSON.parse(Buffer.concat(buffers).toString('utf8')); }
  catch { throw new ConnectionError('INVALID_INPUT'); }
}

const operations = new Map([
  ['list', []], ['save', ['draft', 'use', 'forgetCredential']],
  ['delete', ['id', 'revision']], ['use', ['id', 'revision']],
  ['inspect', ['engine']], ['validate', ['draft']], ['reset-codex-path', []],
  ['current-route', ['draft', 'id', 'confirmed']], ['probe', ['draft', 'id']], ['models', ['draft', 'id']], ['cancel', ['id']],
]);

async function action(body, store, checks) {
  const fields = operations.get(body?.op);
  if (!fields) throw new ConnectionError('INVALID_OPERATION');
  assertFields(body, ['op', ...fields]);
  switch (body.op) {
    case 'list': return store.list();
    case 'save': return store.save(body.draft, body.use === true, body.forgetCredential === true);
    case 'delete': store.remove(body.id, body.revision); return store.list();
    case 'use': store.use(body.id, body.revision); return store.list();
    case 'inspect': return checks.inspect(body.engine);
    case 'validate': {
      const config = store.resolveDraft(body.draft);
      if (config.engine !== 'api') throw new ConnectionError('INVALID_ENGINE');
      return { ok: true };
    }
    case 'current-route':
      if (body.confirmed !== true) throw new ConnectionError('CONFIRMATION_REQUIRED');
      return checks.run(body.op, body.draft, body.id);
    case 'probe':
    case 'models': return checks.run(body.op, body.draft, body.id);
    case 'cancel': checks.cancel(body.id); return { ok: true };
    case 'reset-codex-path': store.setCodexPath(''); return store.list();
    default: throw new ConnectionError('INVALID_OPERATION');
  }
}

export async function startSettings({ store = createConnectionStore(), checks = createConnectionChecks({ store }), port = SETTINGS_PORT } = {}) {
  const access = randomBytes(24).toString('base64url');
  const expected = Buffer.from(access);
  let host;
  let origin;
  const server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 5000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const json = (status, result) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(result));
    };

    if (req.headers.host !== host || req.socket.remoteAddress !== '127.0.0.1') return json(403, failure('ORIGIN_REJECTED'));
    const asset = req.method === 'GET' ? assets.get(req.url) : null;
    if (asset) {
      try {
        const bytes = fs.readFileSync(new URL('./ui/' + asset[0], import.meta.url));
        res.writeHead(200, { 'Content-Type': asset[1] });
        res.end(bytes);
      } catch { return json(500, failure('SETTINGS_UNAVAILABLE')); }
      return;
    }
    if (req.method !== 'POST' || req.url !== '/settings') return json(404, failure('INVALID_OPERATION'));
    if (req.headers.origin !== origin || req.headers['sec-fetch-site'] !== 'same-origin' ||
        req.headers['content-type'] !== 'application/json') return json(403, failure('ORIGIN_REJECTED'));
    const token = Buffer.from(String(req.headers['x-bridge-access'] || ''));
    if (token.length !== expected.length || !timingSafeEqual(token, expected)) return json(403, failure('ACCESS_REQUIRED'));

    try {
      const data = await action(await readBody(req), store, checks);
      json(200, data);
    } catch (error) {
      json(error instanceof ConnectionError ? 400 : 500,
        failure(error instanceof ConnectionError ? error.code : 'SETTINGS_UNAVAILABLE'));
    }
  });
  server.on('close', () => checks.cancelAll());
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  host = '127.0.0.1:' + server.address().port;
  origin = 'http://' + host;
  return { access, origin, server, cancel: () => checks.cancelAll() };
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new ConnectionError('INTERACTIVE_TERMINAL_REQUIRED');
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--select-codex') {
    const reader = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const value = (await reader.question('Trusted local Codex executable / 可信的本机 Codex 可执行文件路径: ')).trim();
      if (!value) return;
      const answer = await reader.question('Allow this executable for Codex tasks? [y/N] / 允许用于 Codex 任务？ ');
      if (answer.toLowerCase() === 'y') createConnectionStore().setCodexPath(value);
    } finally { reader.close(); }
    return;
  }
  if (args.length) throw new ConnectionError('INVALID_OPERATION');
  const { origin, access, server, cancel } = await startSettings();
  process.stdout.write('Connections / 连接设置  ' + origin + '/\n' +
    'Enter this session code in the local settings window / 只在本机设置窗中输入会话码\n' + access +
    '\nKeep this terminal open while editing. Ctrl+C closes settings. / 设置期间保持终端打开，Ctrl+C 关闭。\n');
  process.once('SIGINT', () => {
    // The listener and in-flight checks belong to this terminal process.
    cancel();
    server.closeAllConnections();
    server.close();
    process.exitCode = 0;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(); }
  catch (error) {
    console.error(error instanceof ConnectionError ? error.code : 'SETTINGS_UNAVAILABLE');
    process.exitCode = 1;
  }
}
