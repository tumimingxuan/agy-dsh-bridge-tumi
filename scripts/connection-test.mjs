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
import { profileDigest } from '../src/cli-probe.mjs';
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
    redirectTo: (target) => { location = target; }, release: () => held?.(),
    setSecret: (value) => { secret = value; } };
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

const fakeProfile = [
  '- id: tool-bash', "  name: '@deepseek-ai/dsh-tool-bash'",
  '- id: credentials', "  name: '@deepseek-ai/dsh-credentials'",
  '- id: llm-retry', "  name: '@deepseek-ai/dsh-llm-retry'",
  '- id: agent-default-model', "  name: '@deepseek-ai/dsh-agent-default-model'",
  '- id: llm-deepseek', "  name: '@deepseek-ai/dsh-llm-deepseek-api-key'",
].join('\n');

export async function makeCliFixtures(dir) {
  const dshRoot = path.join(dir, 'Mock DSH install');
  const codexRoot = path.join(dir, 'Mock Codex install');
  const dshCmd = path.join(dshRoot, 'dsh.cmd');
  const codexCmd = path.join(codexRoot, 'codex.cmd');
  const target = path.join(dir, 'mock-cli-output');
  const loginFailure = path.join(dir, 'fixture-login-failure');
  const dshMain = path.join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  const codexMain = path.join(codexRoot, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const testHome = path.join(dir, 'synthetic-home');
  fs.mkdirSync(testHome, { recursive: true });
  const priorHistory = path.join(testHome, 'synthetic-history.txt');
  fs.writeFileSync(priorHistory, 'UNSENT_FIXTURE_HISTORY');
  for (const entry of [dshMain, codexMain]) fs.mkdirSync(path.dirname(entry), { recursive: true });
  for (const entry of [dshCmd, codexCmd]) fs.writeFileSync(entry, '@exit /b 99\n');

  const code = (engine) => `
    const fs = require('node:fs');
    const path = require('node:path');
    const args = process.argv.slice(2);
    const engine = ${JSON.stringify(engine)};
    const dsh = engine === 'dsh';
    const fakeProfile = ${JSON.stringify(fakeProfile)};
    if (args.includes('--version')) { console.log(dsh ? '0.4.0-rc.2' : 'codex-cli 0.180.0'); process.exit(0); }
    if (args.includes('--help')) {
      console.log(dsh ? '--profile --patch --dump-default-config --json --permission-mode --approval-policy' :
        '--ephemeral --ignore-user-config --ignore-rules --no-subagents --no-read-memories --web-search --skip-git-repo-check --json --sandbox --strict-config read-only --cd --config --effort --bundled');
      process.exit(0);
    }
    if (args.includes('--bundled')) { console.log(JSON.stringify({models:[{slug:'mock-codex'},{slug:'mock-codex-next'}]})); process.exit(0); }
    if (args.includes('--dump-default-config')) { console.log(fakeProfile); process.exit(0); }
    if (args.includes('--dump-config')) {
      console.log(fs.readFileSync(args[args.indexOf('--patch') + 1], 'utf8'));
      process.exit(0);
    }
    if (process.env.OPENAI_API_KEY || process.env.DSH_API_KEY || process.env.DEEPSEEK_API_KEY ||
        process.env.UNRELATED_SECRET || process.env.CODEX_API_KEY) process.exit(88);
    const send = (event) => console.log(JSON.stringify(event));
    const ticket = process.env.DSH_BRIDGE_PROBE_TICKET;
    const respond = (text) => {
      if (dsh) send({ type: 'final', text });
      else {
        send({ type: 'thread.started', thread_id: 'thread_fixture' });
        send({ type: 'item.completed', item: { type: 'agent_message', text } });
        send({ type: 'turn.completed' });
      }
    };
    const patch = dsh ? fs.readFileSync(args[args.lastIndexOf('--patch') + 1], 'utf8') : '';
    if (!ticket) {
      fs.writeFileSync(${JSON.stringify(target)}, JSON.stringify({ engine, args, patch }));
      respond(dsh ? 'Synthetic DSH task' : 'Synthetic Codex task');
      if (!dsh) process.stdin.resume();
      return;
    }
    if (fs.existsSync(${JSON.stringify(loginFailure)})) {
      console.error('account_sign_in_required SYNTHETIC_UNBOUND_KEY_309');
      process.exit(1);
    }
    const run = async () => {
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      if (Buffer.concat(chunks).toString() !== ${JSON.stringify(PROBE_PROMPT)}) process.exit(89);
      if (fs.readdirSync('.').length || process.env.HOME !== process.env.USERPROFILE ||
          fs.existsSync(path.join(process.env.HOME, 'synthetic-history.txt'))) process.exit(90);
      const URL = (dsh ? patch.match(/baseURL: "(http:\\/\\/127\\.0\\.0\\.1:[0-9]+\\/v1)"/) :
        args.find((arg) => arg.startsWith('model_providers.bridge_probe.base_url='))
          ?.match(/"(http:\\/\\/127\\.0\\.0\\.1:[0-9]+\\/v1)"/))?.[1];
      const model = dsh ? patch.match(/model: "([^"]+)"/)?.[1] : args[args.indexOf('-m') + 1];
      if (!URL || !model || !args.includes('read-only') || !args.includes('never') ||
        (dsh ? !patch.includes('id: tool-bash\\n  disabled: true') :
          !args.includes('--ephemeral') || !args.includes('--ignore-user-config') || !args.includes('mcp_servers={}'))) process.exit(91);
      if (model === 'signed-out') { console.error('not logged in SYNTHETIC_UNBOUND_KEY_309'); process.exit(1); }
      const endpoint = URL + (dsh ? '/messages' : '/responses');
      const headers = dsh ? {'x-api-key':ticket} : {authorization:'Bearer '+ticket};
      const body = JSON.stringify({ model, stream:true, previous_response_id:'UNSENT_FIXTURE_HISTORY',
        tools:[{name:'unavailable'}], input:'UNSENT_FIXTURE_HISTORY' });
      const response = await fetch(endpoint, {method:'POST', headers, body});
      if (!response.ok) { console.error('SYNTHETIC_UNBOUND_KEY_309'); process.exit(1); }
      const stream = await response.text();
      const frames = stream.split('\\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice(6)));
      const token = dsh ? frames.find((item) => item.type === 'content_block_delta')?.delta?.text :
        frames.find((item) => item.type === 'response.output_text.delta')?.delta;
      if (!token) process.exit(92);
      respond(token);
    };
    run().catch(() => process.exit(93));
  `;
  fs.writeFileSync(dshMain, code('dsh'));
  fs.writeFileSync(codexMain, code('codex'));
  const env = routed(dir, { DSH_CMD: dshCmd, CODEX_CMD: codexCmd, CODEX_HOME: testHome, DSH_HOME: testHome,
    USERPROFILE: testHome, APPDATA: testHome, LOCALAPPDATA: testHome, ProgramFiles: dir, ProgramData: dir, PATH: dir,
    UNRELATED_SECRET: unrelated, DEEPSEEK_API_KEY: unrelated, CODEX_API_KEY: unrelated });
  const calls = [];
  let behavior = 'OK';
  let unblock;
  const server = http.createServer(async (req, res) => {
    const payload = JSON.parse(await Array.fromAsync(req).then((chunks) => Buffer.concat(chunks).toString()));
    calls.push({ url: req.url, bearer: req.headers.authorization, key: req.headers['x-api-key'], payload });
    const reply = () => {
      if (behavior === 'slow') return;
      if (behavior === '401' || behavior === '404' || behavior === '429') {
        res.writeHead(Number(behavior)); res.end(secretA + secretB + unrelated); return;
      }
      res.setHeader('Content-Type', 'application/json');
      const value = behavior === 'echo' ? secretA + secretB + unrelated : behavior === 'empty' ? '' : 'OK';
      res.end(JSON.stringify(req.url.endsWith('/messages') ?
        { stop_reason: 'end_turn', content: [{ type: 'text', text: value }] } :
        { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: value }] }] }));
    };
    if (behavior === 'hold') unblock = () => { behavior = 'OK'; reply(); };
    else reply();
  });
  const origin = await listen(server);
  const request = (url, options) => {
    const target = new URL(url);
    assert.ok(['api.deepseek.com', 'api.openai.com'].includes(target.hostname));
    return fetch(origin + target.pathname, options);
  };
  return { dshCmd, codexCmd, dshMain, codexMain, env, target, loginFailure, priorHistory, testHome, server, calls, request,
    release: () => unblock?.(), setBehavior: (value) => { behavior = value; },
    expectedDshProfile: profileDigest(fakeProfile) };
}

export async function testCliConnections(dir) {
  if (process.platform !== 'win32') {
    console.log('[SKIP] Windows mock CLI wrappers are platform-specific');
    return 'skipped';
  }
  const mock = await makeCliFixtures(dir);
  const store = createConnectionStore(dir);
  const { env, request, expectedDshProfile } = mock;
  const checks = createConnectionChecks({ store, env, request, expectedDshProfile, timeout: 1900 });
  const host = await startSettings({ port: 0, store, checks });
  const post = settingsClient(host);
  try {
    for (const engine of ['dsh', 'codex']) {
      const dsh = engine === 'dsh';
      const info = (await post({ op: 'inspect', engine })).body;
      assert.equal(info.installed, true);
      assert.equal(info.version, dsh ? '0.4.0-rc.2' : '0.180.0');
      assert.equal(info.probe, 'AVAILABLE');
      assert.ok(info.models.includes(dsh ? 'deepseek-flash' : 'mock-codex'));
      const missing = await inspectCli(engine, store, { ...env, CODEX_CMD: path.join(dir, 'missing.exe'),
        CODEX_HOME: path.join(dir, 'missing'), DSH_CMD: path.join(dir, 'missing') });
      assert.equal(missing.installed, false);

      const model = dsh ? 'deepseek-flash' : 'mock-codex';
      const draft = { engine, name: 'Synthetic ' + engine, model, effort: 'high', probeMode: 'provider-api',
        ...(dsh ? { provider: 'deepseek-official' } : {}) };
      const secret = dsh ? secretA : secretB;
      const missingKey = await post({ op: 'probe', id: randomUUID(), draft });
      assert.equal(missingKey.body.code, 'CREDENTIAL_REQUIRED');
      const saved = (await post({ op: 'save', draft: { ...draft, secret }, use: true })).body;
      assert.equal(saved.model, model);
      assert.equal(saved.credentialStatus, 'configured');
      const bound = { ...draft, id: saved.id, revision: saved.revision };

      const core = await post({ op: 'probe', id: randomUUID(), draft: bound });
      assert.equal(core.body.code, 'OK');
      const outgoing = mock.calls.at(-1);
      assert.equal(outgoing.url, dsh ? '/anthropic/v1/messages' : '/v1/responses');
      assert.equal(outgoing.key, dsh ? secret : undefined);
      assert.equal(outgoing.bearer, dsh ? undefined : 'Bearer ' + secret);
      assert.deepEqual(outgoing.payload, dsh ? {
        model, max_tokens: 64, messages: [{ role: 'user', content: PROBE_PROMPT }], thinking: { type: 'disabled' },
      } : { model, input: PROBE_PROMPT, store: false, max_output_tokens: 128, tools: [], tool_choice: 'none' });
      assertNoSecrets(core);
      assert.ok(!fs.existsSync(path.join(dir, 'missions-data')) || !dsh);
      fs.writeFileSync(mock.loginFailure, 'synthetic only');
      const beforeLoginError = mock.calls.length;
      try {
        const rejectedLogin = await post({ op: 'probe', id: randomUUID(), draft: bound });
        assert.equal(rejectedLogin.body.code, 'NOT_LOGGED_IN');
        assertNoSecrets(rejectedLogin);
        assert.equal(mock.calls.length, beforeLoginError);
      } finally { fs.unlinkSync(mock.loginFailure); }

      for (const [mode, code] of [['401', 'AUTH_FAILED'], ['404', 'MODEL_NOT_FOUND'], ['429', 'RATE_LIMITED'],
        ['echo', 'PROTOCOL_ERROR'], ['empty', 'EMPTY_REPLY']]) {
        mock.setBehavior(mode);
        const result = await post({ op: 'probe', id: randomUUID(), draft: bound });
        assert.equal(result.body.code, code);
        assertNoSecrets(result);
      }
      mock.setBehavior('slow');
      const timed = await post({ op: 'probe', id: randomUUID(), draft: bound });
      assert.equal(timed.body.code, 'TIMED_OUT');
      assert.ok(timed.body.cleanup);
      const id = randomUUID();
      mock.setBehavior('hold');
      const duringCancel = mock.calls.length;
      const cancelling = post({ op: 'probe', id, draft: bound });
      for (let attempt = 0; mock.calls.length === duringCancel && attempt < 150; attempt++) await delay(10);
      assert.equal(mock.calls.length, duringCancel + 1);
      assert.equal((await post({ op: 'probe', id: randomUUID(), draft: bound })).body.code, 'CHECK_BUSY');
      await post({ op: 'cancel', id });
      mock.release();
      const cancelled = await cancelling;
      assert.equal(cancelled.body.code, 'CANCELLED');
      assert.ok(cancelled.body.cleanup);
      const beforeStale = mock.calls.length;
      mock.setBehavior('hold');
      const stale = post({ op: 'probe', id: randomUUID(), draft: bound });
      for (let attempt = 0; mock.calls.length === beforeStale && attempt < 150; attempt++) await delay(10);
      assert.equal(mock.calls.length, beforeStale + 1);
      const revised = (await post({ op: 'save', draft: { ...bound, model: dsh ? 'deepseek-v4-pro' : 'mock-codex-next' } })).body;
      mock.release();
      assert.equal((await stale).body.code, 'STALE_CONFIG');
      assert.equal(createConnectionStore(dir).resolve(engine, 'default').model, revised.model);

      const task = await formal(dir, engine, 'default', [], env);
      assertNoSecrets(task);
      const { args, patch } = JSON.parse(fs.readFileSync(mock.target, 'utf8'));
      if (dsh) {
        assert.match(patch, /provider: "deepseek-official"/);
        assert.match(patch, /model: "deepseek-v4-pro"/);
        assert.match(patch, /reasoningEffort: "high"/);
      } else {
        assert.ok(args.includes('mock-codex-next'));
        assert.ok(args.includes('high'));
      }
      assert.ok(args.includes('read-only'));
      await assert.rejects(formal(dir, dsh ? 'codex' : 'dsh', saved.id, [], env),
        (error) => error.code === 2 && error.stderr.trim() === 'INVALID_ENGINE');
    }
    const missingBinding = await post({ op: 'probe', id: randomUUID(), draft: {
      engine: 'dsh', provider: 'deepseek-account', model: 'deepseek-flash', name: 'no binding', probeMode: 'provider-api', secret: 'unrelated',
    } });
    assert.equal(missingBinding.body.code, 'PROBE_PROVIDER_UNSUPPORTED');
    const codex = store.list().connections.find(({ engine }) => engine === 'codex');
    const bound = { engine: 'codex', name: codex.name, id: codex.id, revision: codex.revision,
      model: 'signed-out', probeMode: 'provider-api' };
    const signedOut = await post({ op: 'probe', id: randomUUID(), draft: bound });
    assert.equal(signedOut.body.code, 'NOT_LOGGED_IN');
    assertNoSecrets(signedOut);
    const managed = path.join(mock.testHome, 'managed_config.toml');
    fs.writeFileSync(managed, '# synthetic managed-policy fact');
    assert.equal((await post({ op: 'probe', id: randomUUID(), draft: bound })).body.code, 'PROBE_POLICY_UNVERIFIED');
    fs.unlinkSync(managed);
    fs.writeFileSync(mock.codexMain, "console.log('codex-cli 0.999.0');");
    assert.equal((await post({ op: 'probe', id: randomUUID(), draft: bound })).body.code, 'PROBE_VERSION_UNVERIFIED');
    assert.equal(fs.readFileSync(mock.priorHistory, 'utf8'), 'UNSENT_FIXTURE_HISTORY');
    assertNoSecrets(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
    const selectedPath = path.join(dir, 'Mock Codex install', 'codex.exe');
    fs.copyFileSync(process.execPath, selectedPath);
    const physicalPath = fs.realpathSync(selectedPath);
    assert.throws(() => store.setCodexPath('codex.exe'), { code: 'INVALID_CLI_PATH' });
    assert.throws(() => store.setCodexPath('\\\\example.invalid\\share\\codex.exe'), { code: 'INVALID_CLI_PATH' });
    assert.throws(() => store.setCodexPath(path.join(dir, 'missing', 'codex.exe')), { code: 'INVALID_CLI_PATH' });
    store.setCodexPath(selectedPath);
    assert.equal(createConnectionStore(dir).codexPath(), physicalPath);
    const junction = path.join(dir, 'Codex executable fixture junction');
    fs.symlinkSync(path.dirname(physicalPath), junction, 'junction');
    try {
      const linkedPath = path.join(junction, 'codex.exe');
      assert.notEqual(linkedPath, physicalPath);
      assert.equal(fs.realpathSync(linkedPath), physicalPath);
      store.setCodexPath(linkedPath);
      assert.equal(createConnectionStore(dir).codexPath(), physicalPath);
    } finally { fs.unlinkSync(junction); }
    console.log('[PASS] physical and junction paths preserve the same canonical Codex executable');
    assert.equal((await inspectCli('codex', store, env)).source, 'custom');
    await post({ op: 'reset-codex-path' });
    assert.equal(store.codexPath(), '');
    console.log('[PASS] production CLI gate and relay, two independent providers, cancel/timeout/late response, save/restart/formal task');
  } finally { await Promise.all([closeServer(host.server), closeServer(mock.server)]); }
}
