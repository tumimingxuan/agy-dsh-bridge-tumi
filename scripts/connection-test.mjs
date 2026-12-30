import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { createConnectionChecks, inspectCli, PROBE_PROMPT } from '../src/connection-checks.mjs';
import { createConnectionStore, normalizeConnectionUrl } from '../src/connections.mjs';
import { startSettings } from '../src/settings-server.mjs';
import { stopOwnedChild } from '../src/stop-child.mjs';
import { ROOT_DIR, readMissionState } from '../src/store.mjs';

const exec = promisify(execFile);
const secretA = 'SYNTHETIC_FIXTURE_A_814';
const secretB = 'SYNTHETIC_FIXTURE_B_265';
const unrelated = 'SYNTHETIC_UNBOUND_KEY_309';
const runner = path.join(ROOT_DIR, 'src', 'runner.mjs');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

export async function closeServer(server) {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

export function apiFixture(name, secret = '') {
  const calls = [];
  let location = '';
  let held;
  const stream = (res, parts, finish = true) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const content of parts) res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n');
    if (finish) res.write('data: [DONE]\n\n');
    res.end();
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    const payload = raw ? JSON.parse(raw) : undefined;
    calls.push({ url: req.url, auth: req.headers.authorization, payload });
    const key = req.headers.authorization?.slice(7);
    const fixture = req.url.split('/')[1];
    if (fixture === 'redirect') { res.writeHead(307, { location }); res.end(); return; }
    if (fixture === 'error') { res.writeHead(401); res.end(secret + unrelated); return; }
    if (fixture === 'rate') { res.writeHead(429); res.end(secret + unrelated); return; }
    if (fixture === 'missing') { res.writeHead(404); res.end(secret + unrelated); return; }
    if (fixture === 'slow') return;
    if (fixture === 'hold') { held = () => stream(res, [name + ' held output']); return; }
    if (fixture === 'empty') { res.end(); return; }
    if (fixture === 'interrupt') { stream(res, ['mock incomplete'], false); return; }
    if (fixture === 'echo') { stream(res, [key.slice(0, 10), key.slice(10)]); return; }
    if (fixture === 'anonymous' ? key : secret && key !== secret) {
      res.writeHead(401);
      res.end('unexpected auth for mock');
      return;
    }
    if (req.url.endsWith('/models')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data: [{ id: name + '-model' }, { id: secret }] }));
      return;
    }
    stream(res, [name + ' synthetic output']);
  });
  return { server, calls, listen: () => listen(server),
    redirectTo: (target) => { location = target; }, release: () => held?.() };
}

function routed(dir, extra = {}) {
  return {
    ...process.env, ...extra, DSH_BRIDGE_CONNECTIONS_DIR: dir, DSH_API_KEY: unrelated, OPENAI_API_KEY: unrelated,
    DSH_API_BASE_URL: 'http://127.0.0.1:9/v1', OPENAI_BASE_URL: 'http://127.0.0.1:9/v1',
  };
}

async function formal(dir, engine, id, extra = [], env = routed(dir)) {
  const mission = 'mock-' + randomUUID();
  const dataDir = path.join(dir, 'missions-data');
  const result = await exec(process.execPath, [runner, '--data-dir', dataDir, '--mission', mission,
    '--engine', engine, '--connection', id, '--prompt', 'Fictional task input', '--json', ...extra],
  { cwd: dir, env, timeout: 10_000, windowsHide: true });
  return { run: JSON.parse(result.stdout), result, state: readMissionState(dataDir, mission) };
}

export function settingsClient(service) {
  return async (body, headers = {}) => {
    const response = await fetch(service.origin + '/settings', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: service.origin,
        'sec-fetch-site': 'same-origin', 'x-bridge-access': service.access, ...headers },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
}

const draftFor = (name, origin, extra = {}) => ({
  engine: 'api', name, provider: name, model: name + '-model', effort: '',
  baseUrl: origin + '/v1/', loopback: true, mode: 'vault', ...extra,
});
function asDraft(item, extra = {}) {
  const { id, revision, engine, name, provider, model, effort, baseUrl, loopback, mode } = item;
  return { id, revision, engine, name, provider, model, effort, baseUrl, loopback, mode, ...extra };
}

function assertNoSecrets(value) {
  const serial = typeof value === 'string' ? value : JSON.stringify(value);
  for (const secret of [secretA, secretB, unrelated]) assert.ok(!serial.includes(secret), 'fixture secret escaped its boundary');
}

export async function testApiConnections(dir) {
  if (process.platform !== 'win32') {
    assert.throws(() => createConnectionStore(dir).save(draftFor('fixture', 'http://127.0.0.1:9', { secret: secretA })),
      { code: 'SECURE_STORAGE_UNAVAILABLE' });
    console.log('[PASS] Secure storage refuses writes on unsupported platforms');
    return;
  }
  const a = apiFixture('fixture-a', secretA);
  const b = apiFixture('fixture-b', secretB);
  const [first, second] = await Promise.all([a.listen(), b.listen()]);
  const store = createConnectionStore(dir);
  const services = [];
  const launch = async (options) => {
    const value = await startSettings({ port: 0, store: createConnectionStore(dir), ...options });
    services.push(value);
    return settingsClient(value);
  };
  try {
    assert.deepEqual(normalizeConnectionUrl('https://example.invalid/v1/chat/completions//'), {
      baseUrl: 'https://example.invalid/v1', loopback: false,
    });
    for (const url of ['http://example.invalid/v1', 'https://user:password@example.invalid/v1', 'https://example.invalid/x?a=1',
      'https://example.invalid/#key', 'file:///etc/passwd']) assert.throws(() => normalizeConnectionUrl(url));
    assert.throws(() => normalizeConnectionUrl(first));

    let post = await launch();
    const denied = await Promise.all([
      post({ op: 'list' }, { origin: 'https://untrusted.invalid' }),
      post({ op: 'list' }, { 'sec-fetch-site': 'cross-site' }),
      post({ op: 'save', draft: draftFor('fixture-a', first) }, { 'x-bridge-access': 'wrong' }),
      post({ op: 'probe', draft: draftFor('fixture-a', first) }, { 'x-bridge-access': '' }),
      post({ op: 'inspect', engine: 'codex', command: 'relative' }),
      post({ op: 'set-codex-path', draft: { path: 'arbitrary.exe' } }),
      post({ op: 'save', draft: { ...draftFor('fixture-a', first), credentialRef: 'someone-else' } }),
    ]);
    assert.deepEqual(denied.map(({ status }) => status), [403, 403, 403, 403, 400, 400, 400]);
    assert.deepEqual((await post({ op: 'list' })).body.connections, []);
    assert.equal(a.calls.length + b.calls.length, 0);

    const A = (await post({ op: 'save', draft: draftFor('fixture-a', first, { secret: secretA }), use: true })).body;
    const B = (await post({ op: 'save', draft: draftFor('fixture-b', second, { secret: secretB }) })).body;
    assert.equal(A.credentialStatus, 'configured');
    assert.equal(B.credentialStatus, 'configured');
    assert.equal((await post({ op: 'list' })).body.defaults.api, A.id);
    assert.equal((await post({ op: 'save', draft: draftFor('FIXTURE-A', first) })).body.code, 'DUPLICATE_NAME');
    assertNoSecrets(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
    assertNoSecrets([A, B, await post({ op: 'list' })]);
    assert.equal(a.calls.length + b.calls.length, 0);
    await closeServer(services.pop().server);
    post = await launch();
    assert.equal((await post({ op: 'list' })).body.defaults.api, A.id);
    const listed = await post({ op: 'models', id: randomUUID(), draft: asDraft(A) });
    assert.deepEqual(listed.body.models, ['fixture-a-model']);
    assert.equal(a.calls.at(-1).auth, 'Bearer ' + secretA);
    const probed = await post({ op: 'probe', id: randomUUID(), draft: asDraft(A) });
    assert.equal(probed.body.code, 'OK');
    assert.deepEqual(a.calls.at(-1).payload.messages, [{ role: 'user', content: PROBE_PROMPT }]);
    assert.equal(a.calls.at(-1).payload.max_tokens, 16);
    assert.equal(a.calls.at(-1).payload.tools, undefined);
    assert.ok(!fs.existsSync(path.join(dir, 'missions-data')));
    assertNoSecrets([listed, probed]);

    assert.equal((await post({ op: 'use', id: B.id, revision: B.revision })).body.defaults.api, B.id);
    const bRun = await formal(dir, 'api', 'default');
    assert.equal(bRun.run.text, 'fixture-b synthetic output');
    assert.equal(b.calls.at(-1).auth, 'Bearer ' + secretB);
    assert.equal(b.calls.at(-1).payload.model, 'fixture-b-model');
    await formal(dir, 'api', A.id, ['--model', 'manual-model']);
    assert.equal(a.calls.at(-1).auth, 'Bearer ' + secretA);
    assert.equal(a.calls.at(-1).payload.model, 'manual-model');

    const previous = b.calls.length;
    const changedProvider = asDraft(A, { provider: 'new-provider', baseUrl: second + '/v1' });
    for (const changedDraft of [changedProvider, asDraft(A, { baseUrl: second + '/v1' }), asDraft(A, { provider: 'new-provider' })]) {
      assert.equal((await post({ op: 'probe', id: randomUUID(), draft: changedDraft })).body.code, 'CREDENTIAL_REQUIRED');
      assert.equal((await post({ op: 'validate', draft: changedDraft })).body.code, 'CREDENTIAL_REQUIRED');
    }
    assert.equal((await post({ op: 'models', id: randomUUID(), draft: changedProvider })).body.code, 'CREDENTIAL_REQUIRED');
    const changed = (await post({ op: 'save', draft: changedProvider })).body;
    assert.equal(changed.credentialStatus, 'missing');
    await assert.rejects(formal(dir, 'api', changed.id), (error) => error.code === 2 && error.stderr.trim() === 'CREDENTIAL_REQUIRED');
    assert.equal(b.calls.length, previous);
    assert.equal((await post({ op: 'save', draft: asDraft(A), use: true })).body.code, 'STALE_CONFIG');

    const held = store.save(draftFor('held', first + '/hold', { secret: secretA }), true);
    const alreadyStarted = formal(dir, 'api', 'default');
    try {
      for (let attempt = 0; !a.calls.some((call) => call.url.startsWith('/hold/')) && attempt < 200; attempt++) await delay(10);
      assert.equal(a.calls.at(-1).auth, 'Bearer ' + secretA);
      store.remove(held.id, held.revision);
      store.use(B.id, B.revision);
      assert.equal((await formal(dir, 'api', 'default')).run.text, 'fixture-b synthetic output');
    } finally { a.release(); }
    assert.equal((await alreadyStarted).run.text, 'fixture-a held output');

    const stale = store.save(draftFor('stale-probe', first + '/hold', { provider: 'fixture-a', secret: secretA }));
    const beforeStale = a.calls.length;
    const staleRequest = post({ op: 'probe', id: randomUUID(), draft: asDraft(stale) });
    try {
      for (let attempt = 0; a.calls.length === beforeStale && attempt < 200; attempt++) await delay(10);
      assert.equal(a.calls.length, beforeStale + 1);
      store.remove(stale.id, stale.revision);
    } finally { a.release(); }
    assert.equal((await staleRequest).body.code, 'STALE_CONFIG');

    const anon = (await post({ op: 'save', draft: draftFor('anon', second + '/anonymous', { mode: 'anonymous' }) })).body;
    assert.equal(anon.credentialStatus, 'anonymous');
    assert.equal((await post({ op: 'probe', id: randomUUID(), draft: asDraft(anon) })).body.code, 'OK');
    await formal(dir, 'api', anon.id);
    assert.equal(b.calls.at(-1).auth, undefined);
    const legacy = [runner, '--data-dir', dir, '--engine', 'api', '--base-url', second + '/anonymous/v1',
      '--model', 'anonymous-model', '--prompt', 'Synthetic old task', '--json'];
    await exec(process.execPath, legacy, { env: routed(dir), windowsHide: true });
    assert.equal(b.calls.at(-1).auth, undefined);
    await assert.rejects(exec(process.execPath, [...legacy, '--api-key-env', 'UNRELATED_SECRET'], { env: routed(dir) }),
      (error) => error.code === 2 && error.stderr.trim() === 'MIGRATE_CREDENTIAL');

    a.redirectTo(second + '/v1/chat/completions');
    const beforeRedirect = b.calls.length;
    for (const [prefix, code] of [
      ['redirect', 'REDIRECT_REJECTED'], ['error', 'AUTH_FAILED'], ['rate', 'RATE_LIMITED'],
      ['missing', 'MODEL_NOT_FOUND'], ['empty', 'EMPTY_REPLY'], ['interrupt', 'PROTOCOL_ERROR'],
    ]) {
      const prev = a.calls.length;
      const body = draftFor('a-probe', first + '/' + prefix, { secret: secretA });
      const response = await post({ op: 'probe', id: randomUUID(), draft: body });
      assert.equal(response.body.code, code);
      assert.equal(a.calls.length, prev + 1);
      assertNoSecrets(response);
    }
    assert.equal(b.calls.length, beforeRedirect);
    const missingModels = await post({ op: 'models', id: randomUUID(), draft: draftFor('a-probe', first + '/missing', { secret: secretA }) });
    assert.equal(missingModels.body.code, 'MODELS_UNAVAILABLE');

    const echo = store.save(draftFor('echo', first + '/echo', { secret: secretA }));
    const echoRun = await formal(dir, 'api', echo.id);
    assertNoSecrets(echoRun);
    assert.equal(echoRun.run.text, '***');

    const slowDraft = draftFor('slow', first + '/slow', { secret: secretA });
    const id = randomUUID();
    const beforeSlow = a.calls.length;
    const pending = post({ op: 'probe', id, draft: slowDraft });
    for (let attempt = 0; a.calls.length === beforeSlow && attempt < 200; attempt++) await delay(10);
    assert.equal(a.calls.length, beforeSlow + 1);
    assert.equal((await post({ op: 'probe', id: randomUUID(), draft: slowDraft })).body.code, 'CHECK_BUSY');
    await post({ op: 'cancel', id });
    const cancelled = (await pending).body;
    assert.equal(cancelled.code, 'CANCELLED');
    assert.equal(cancelled.cleanup.reason, 'local_request_aborted');
    assert.equal(a.calls.length, beforeSlow + 1);

    const timed = (await post({ op: 'probe', id: randomUUID(), draft: slowDraft })).body;
    assert.equal(timed.code, 'TIMED_OUT');
    assert.ok(timed.durationMs >= 19_000 && timed.durationMs <= 25_000);
    assert.equal(a.calls.length, beforeSlow + 2);
    const replaced = (await post({ op: 'save', draft: asDraft(B, { secret: secretA }) })).body;
    assert.equal(replaced.credentialStatus, 'configured');
    assert.equal(store.resolve('api', B.id).apiKey, secretA);
    assert.equal((await post({ op: 'probe', id: randomUUID(), draft: asDraft(replaced) })).body.code, 'AUTH_FAILED');
    assert.equal(b.calls.at(-1).auth, 'Bearer ' + secretA);
    const forgotten = (await post({ op: 'save', draft: asDraft(replaced), forgetCredential: true })).body;
    assert.equal(forgotten.credentialStatus, 'missing');
    assert.throws(() => store.resolve('api', B.id), { code: 'CREDENTIAL_REQUIRED' });
    assert.equal((await post({ op: 'delete', id: B.id, revision: forgotten.revision })).body.defaults.api, undefined);
    assert.throws(() => store.resolve('api', 'default'), { code: 'CONNECTION_NOT_FOUND' });
    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
    assert.equal(Object.keys(persisted.credentials).length, 1);
    assertNoSecrets(persisted);
    console.log('[PASS] Windows secure storage, protected channel, two providers, draft/model/probe/task routes, cancel and restart');
  } finally {
    await Promise.all([...services.map(({ server }) => closeServer(server)), closeServer(a.server), closeServer(b.server)]);
  }
}

function writeMockCli(dir) {
  const dshRoot = path.join(dir, 'Mock DSH install');
  const codexRoot = path.join(dir, 'Mock Codex install');
  const dshCmd = path.join(dshRoot, 'dsh.cmd');
  const codexCmd = path.join(codexRoot, 'codex.cmd');
  const target = path.join(dir, 'mock cli output');
  const dshMain = path.join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  const codexMain = path.join(codexRoot, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  for (const entry of [dshMain, codexMain]) fs.mkdirSync(path.dirname(entry), { recursive: true });
  for (const entry of [dshCmd, codexCmd]) fs.writeFileSync(entry, '@exit /b 99\n');
  const common = `
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    if (args.includes('--version')) { console.log('1.2.3'); process.exit(0); }
    if (args.includes('--help')) { console.log(' --cd --config --effort'); process.exit(0); }
    if (process.env.OPENAI_API_KEY || process.env.DSH_API_KEY || process.env.UNRELATED_SECRET) process.exit(88);
    const send = (event) => console.log(JSON.stringify(event));
    const probe = args[0] === '--synthetic-probe';
    if (probe) {
      if (fs.readdirSync('.').length || args[3] !== ${JSON.stringify(PROBE_PROMPT)}) process.exit(89);
      if (args[1] === 'timeout' || args[1] === 'cancel') { setInterval(() => {}, 1000); return; }
      console.log(args[1] === 'invalid' ? 'MODEL_NOT_FOUND' : args[1] === 'signed-out' ? 'NOT_LOGGED_IN' : 'OK');
      return;
    }
  `;
  fs.writeFileSync(dshMain, common + `
    const patch = fs.readFileSync(args[args.lastIndexOf('--patch') + 1], 'utf8');
    fs.writeFileSync(${JSON.stringify(target)}, JSON.stringify({ engine: 'dsh', args, patch }));
    send({ type: 'final', text: 'Synthetic DSH task' });
  `);
  fs.writeFileSync(codexMain, common + `
    fs.writeFileSync(${JSON.stringify(target)}, JSON.stringify({ engine: 'codex', args }));
    send({ type: 'thread.started', thread_id: 'thread_fixture' });
    send({ type: 'item.completed', item: { type: 'agent_message', text: 'Synthetic Codex task' } });
    send({ type: 'turn.completed' });
    process.stdin.resume();
  `);
  return { dshCmd, codexCmd, dshMain, codexMain, target };
}

export async function testCliConnections(dir) {
  if (process.platform !== 'win32') {
    console.log('[SKIP] Windows mock CLI wrappers are platform-specific');
    return 'skipped';
  }
  const mock = writeMockCli(dir);
  const store = createConnectionStore(dir);
  const env = routed(dir, { DSH_CMD: mock.dshCmd, CODEX_CMD: mock.codexCmd, CODEX_HOME: dir, DSH_HOME: dir,
    USERPROFILE: dir, APPDATA: dir, LOCALAPPDATA: dir, ProgramFiles: dir, PATH: dir, UNRELATED_SECRET: unrelated });
  const cliProbe = async ({ engine, model, provider, cwd, signal, prompt }) => {
    const entry = engine === 'codex' ? mock.codexMain : mock.dshMain;
    const child = spawn(process.execPath, [entry, '--synthetic-probe', model, provider, prompt],
      { cwd, env: { SystemRoot: process.env.SystemRoot }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';
    let cleanup;
    const onAbort = () => { cleanup = stopOwnedChild(child); };
    signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    try {
      const [code] = await once(child, 'close');
      return { code: code === 0 ? stdout.trim() : 'START_FAILED', cleanup: await cleanup };
    } finally { signal.removeEventListener('abort', onAbort); }
  };
  const checks = createConnectionChecks({ store, cliProbe, timeout: 500, inspect: (engine, selected) => inspectCli(engine, selected, env) });
  const host = await startSettings({ port: 0, store, checks });
  const post = settingsClient(host);
  try {
    for (const engine of ['dsh', 'codex']) {
      const info = (await post({ op: 'inspect', engine })).body;
      assert.equal(info.installed, true);
      assert.equal(info.version, '1.2.3');
      const missing = await inspectCli(engine, store, { ...env, CODEX_CMD: path.join(dir, 'missing.exe'),
        CODEX_HOME: path.join(dir, 'missing'), DSH_CMD: path.join(dir, 'missing') });
      assert.equal(missing.installed, false);

      const draft = { engine, name: 'Synthetic ' + engine, model: engine + '-model', effort: 'high',
        ...(engine === 'dsh' ? { provider: 'fixture-dsh' } : {}) };
      const saved = (await post({ op: 'save', draft, use: true })).body;
      assert.equal(saved.model, draft.model);
      assert.equal(saved.engine, engine);
      const task = await formal(dir, engine, 'default', [], env);
      assertNoSecrets(task);
      const { args, patch } = JSON.parse(fs.readFileSync(mock.target, 'utf8'));
      if (engine === 'dsh') {
        assert.match(patch, /provider: "fixture-dsh"/);
        assert.match(patch, /model: "dsh-model"/);
        assert.ok(args.includes('read-only'));
      } else {
        assert.ok(args.includes('codex-model'));
        assert.ok(args.includes('read-only'));
      }
      for (const [model, code] of [[draft.model, 'OK'], ['invalid', 'MODEL_NOT_FOUND'],
        ['signed-out', 'NOT_LOGGED_IN'], ['timeout', 'TIMED_OUT'], ['cancel', 'CANCELLED']]) {
        const id = randomUUID();
        const pending = post({ op: 'probe', id, draft: { ...draft, model } });
        if (code === 'CANCELLED') {
          await delay(110);
          await post({ op: 'cancel', id });
        }
        const result = await pending;
        assert.equal(result.body.code, code);
        assert.equal(result.body.model, model);
      }
      await assert.rejects(formal(dir, engine === 'codex' ? 'dsh' : 'codex', saved.id, [], env),
        (error) => error.code === 2 && error.stderr.trim() === 'INVALID_ENGINE');
    }
    const realChecks = createConnectionChecks({ store });
    await assert.rejects(realChecks.run('probe', { engine: 'codex', name: 'fictitious', model: 'mock' }, randomUUID()),
      { code: 'ISOLATION_UNAVAILABLE' });
    assert.throws(() => store.setCodexPath('../untrusted.exe'), { code: 'INVALID_CLI_PATH' });
    const selectedPath = path.join(dir, 'Mock Codex install', 'codex.exe');
    fs.copyFileSync(process.execPath, selectedPath);
    store.setCodexPath(selectedPath);
    assert.equal(createConnectionStore(dir).codexPath(), selectedPath);
    assert.equal((await inspectCli('codex', store, env)).source, 'custom');
    await post({ op: 'reset-codex-path' });
    assert.equal(store.codexPath(), '');
    console.log('[PASS] isolated DSH and Codex CLI checks and formal task resolution, two independent model selections');
  } finally { await closeServer(host.server); }
}
