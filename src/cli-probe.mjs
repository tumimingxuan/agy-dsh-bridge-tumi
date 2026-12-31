import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ConnectionError } from './connections.mjs';
import { apiHttpCode, readBoundedApiJson } from './engines.mjs';
import { stopOwnedChild } from './stop-child.mjs';
import { regularFileStamp, snapshotDshInstallation, verifyWorkBuddySource, WorkBuddySourceError } from './workbuddy-source.mjs';
import { workBuddyConfigDifferences } from './workbuddy-config-evidence.mjs';

export const PROBE_PROMPT = 'Reply only with OK.';
export const officialDshModels = ['deepseek-flash', 'deepseek-v4-pro'];
export const probeVersions = { dsh: '0.4.0-rc.2', codex: '0.180.0' };
const dshProfileDigest = '588cc0c4a0f0938305a65c07eed009a436cc65a7e13e9b2dff5e627b9ef7b846';
const bridgeTicket = 'DSH_BRIDGE_PROBE_TICKET';
const outputLimit = 128 * 1024;
const okText = /^ok[.!]?$/i;

export function profileDigest(value) {
  const normalized = value.replace(/\r\n/g, '\n').split('\n').filter((line) => line.trim() && !/^\s*#/.test(line)).join('\n');
  return createHash('sha256').update(normalized).digest('hex');
}

export function buildDshProbeOverlay(defaultProfile, origin, model) {
  const disabled = new Set([
    'authorization', 'credentials', 'deepseek-account', 'llm-deepseek-account', 'llm-pi-ai',
    'deepseek-llm-api-extensions', 'llm-retry', 'remote-access', 'session-title-llm',
    'otel', 'session-telemetry-otel', 'agent-instructions', 'working-directory-context',
    'skill-filesystem', 'upstream-skills', 'mcp-resources', 'subagent-spawn-in-process',
    'subagent-fork-in-process', 'ptc-runtime', 'web-search-deepseek', 'web-deepseek-api', 'web-fetch-http',
  ]);
  const ids = Array.from(defaultProfile.matchAll(/^- id: ([\w-]+)\r?$/gm), ([, id]) => id);
  for (const id of ids) {
    if (id.startsWith('tool-') && !id.startsWith('tool-registry-') && id !== 'tool-result-pruner') disabled.add(id);
  }
  const flags = ids.filter((id) => disabled.has(id)).map((id) => '- id: ' + id + '\n  disabled: true');
  flags.push(
    '- id: agent-default-model\n  config:\n    provider: deepseek-official\n    model: ' + JSON.stringify(model),
    '- id: llm-deepseek\n  config:\n    baseURL: ' + JSON.stringify(origin + '/v1') +
      '\n    apiKeyEnv: ' + bridgeTicket + '\n    maxTokens: 64',
  );
  return flags.join('\n') + '\n';
}

export function cliVersionPattern(engine) {
  // DSH prints a bare version. Codex includes the application name.
  return engine === 'codex' ? /^codex-cli (\d+\.\d+\.\d+(?:-[\w.-]+)?)$/m :
    /^(?:(?:dsh|DeepSeek Harness)\s+)?v?(\d+\.\d+\.\d+(?:-[\w.-]+)?)$/m;
}

export function supportsProbeHelp(engine, version, help) {
  if (probeVersions[engine] !== version) return false;
  const options = engine === 'codex'
    ? ['--ephemeral', '--ignore-user-config', '--ignore-rules', '--no-subagents', '--no-read-memories',
      '--web-search', '--skip-git-repo-check', '--json', '--sandbox', '--strict-config']
    : ['--profile', '--patch', '--dump-default-config', '--permission-mode', '--approval-policy', '--json'];
  return options.every((flag) => new RegExp('(?:^|\\s)' + flag + '(?=[\\s,]|$)', 'm').test(help)) &&
    (engine !== 'codex' || help.includes('read-only'));
}

function codexArgs(connection, origin) {
  const provider = 'model_providers.bridge_probe.';
  const settings = [
    'model_provider="bridge_probe"', provider + 'name="Bridge isolated probe"',
    provider + 'base_url=' + JSON.stringify(origin + '/v1'),
    provider + 'wire_api="responses"', provider + 'env_key=' + JSON.stringify(bridgeTicket),
    provider + 'requires_openai_auth=false', provider + 'supports_websockets=false',
    provider + 'request_max_retries=0', provider + 'stream_max_retries=0',
    'mcp_servers={}', 'analytics.enabled=false', 'feedback.enabled=false', 'history.persistence="none"',
    'project_doc_max_bytes=0', 'check_for_update_on_startup=false', 'cli_auth_credentials_store="ephemeral"',
  ];
  return ['-a', 'never', 'exec', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--strict-config',
    '--skip-git-repo-check', '--web-search', 'disabled', '--no-read-memories', '--no-subagents',
    '--disable', 'apps', '--disable', 'plugins', '--disable', 'hooks',
    '--sandbox', 'read-only', '--json', '-m', connection.model,
    ...settings.flatMap((setting) => ['--config', setting]), '-'];
}

function equalTicket(left, right) {
  const actual = Buffer.from(typeof left === 'string' ? left : '');
  return actual.length === right.length && timingSafeEqual(actual, right);
}

async function requestUpstream(connection, request, signal) {
  const messages = connection.engine === 'dsh';
  const url = connection.probeTarget + (messages ? '/messages' : '/responses');
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  const model = connection.model;
  const body = messages ? {
    model, max_tokens: 64, messages: [{ role: 'user', content: PROBE_PROMPT }],
    thinking: { type: 'disabled' },
  } : { model, input: PROBE_PROMPT, store: false, max_output_tokens: 128, tools: [], tool_choice: 'none' };
  if (messages) {
    headers['x-api-key'] = connection.apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    headers.authorization = 'Bearer ' + connection.apiKey;
  }
  const response = await request(url, { method: 'POST', headers, body: JSON.stringify(body), signal, redirect: 'manual' });
  if (!response.ok) {
    if (response.status === 400 && response.body) {
      try {
        const value = await readBoundedApiJson(response.body, 16 * 1024);
        if (['model_not_found', 'MODEL_NOT_FOUND'].includes(value?.error?.code)) throw new ConnectionError('MODEL_NOT_FOUND');
      } catch (error) {
        if (error.code === 'MODEL_NOT_FOUND') throw error;
      }
    } else { await response.body?.cancel(); }
    throw new ConnectionError(apiHttpCode(response.status));
  }
  const value = await readBoundedApiJson(response.body, outputLimit);
  const output = messages ? value?.content : value?.output;
  if (!Array.isArray(output)) throw new ConnectionError('PROTOCOL_ERROR');
  if (messages && value.stop_reason !== 'end_turn' || !messages && value.status !== 'completed') {
    throw new ConnectionError('PROTOCOL_ERROR');
  }
  const text = [];
  for (const part of output) {
    if (messages && part.type === 'text' && typeof part.text === 'string') text.push(part.text);
    else if (!messages && part.type === 'message' && part.role === 'assistant' && Array.isArray(part.content)) {
      if (part.content.some((item) => item.type !== 'output_text' || typeof item.text !== 'string')) {
        throw new ConnectionError('PROTOCOL_ERROR');
      }
      text.push(...part.content.map((item) => item.text));
    } else if (!messages && part.type === 'reasoning') continue;
    else throw new ConnectionError('PROTOCOL_ERROR');
  }
  const reply = text.join('').trim();
  if (!reply) throw new ConnectionError('EMPTY_REPLY');
  if (!okText.test(reply)) throw new ConnectionError('PROTOCOL_ERROR');
  return reply;
}

function sendProbeStream(res, { engine, model }, reply) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  const send = (type, data) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n');
  if (engine === 'dsh') {
    const message = { id: 'msg_probe', type: 'message', role: 'assistant', model,
      content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } };
    send('message_start', { message });
    send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply } });
    send('content_block_stop', { index: 0 });
    send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 0 } });
    send('message_stop', {});
  } else {
    const response = { id: 'resp_probe', object: 'response', created_at: Math.floor(Date.now() / 1000),
      model, status: 'in_progress', output: [] };
    const item = { id: 'msg_probe', type: 'message', status: 'in_progress', role: 'assistant', content: [] };
    const part = { type: 'output_text', text: '', annotations: [] };
    const common = { item_id: item.id, output_index: 0, content_index: 0 };
    const completed = { ...item, status: 'completed', content: [{ ...part, text: reply }] };
    send('response.created', { response });
    send('response.output_item.added', { output_index: 0, item });
    send('response.content_part.added', { ...common, part });
    send('response.output_text.delta', { ...common, delta: reply });
    send('response.output_text.done', { ...common, text: reply });
    send('response.content_part.done', { ...common, part: completed.content[0] });
    send('response.output_item.done', { output_index: 0, item: completed });
    send('response.completed', { response: { ...response, status: 'completed', output: [completed] } });
  }
  res.end();
}

async function createRelay(connection, signal, request) {
  const ticket = randomBytes(24).toString('hex');
  const expected = Buffer.from(connection.engine === 'codex' ? 'Bearer ' + ticket : ticket);
  const endpoint = connection.engine === 'codex' ? '/v1/responses' : '/v1/messages';
  const auth = connection.engine === 'codex' ? 'authorization' : 'x-api-key';
  let used = false;
  let result;
  let host;
  const server = http.createServer({ requestTimeout: 5000, maxHeaderSize: 8192 }, async (req, res) => {
    const reject = (status) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end('{}'); };
    if (req.headers.host !== host || req.socket.remoteAddress !== '127.0.0.1' ||
      req.method !== 'POST' || req.url !== endpoint || !equalTicket(req.headers[auth], expected)) {
      reject(403);
      return;
    }
    if (used || signal.aborted) { reject(409); return; }
    used = true;
    try {
      // Consume only to validate the selected route. No CLI payload, context,
      // tool spec or credential is forwarded to the external service.
      const payload = await readBoundedApiJson(req, 512 * 1024);
      if (payload?.model !== connection.model || payload.stream !== true) throw new ConnectionError('PROTOCOL_ERROR');
      signal.throwIfAborted();
      const text = await requestUpstream(connection, request, signal);
      result = 'OK';
      sendProbeStream(res, connection, text);
    } catch (error) {
      result = error instanceof ConnectionError ? error.code : 'NETWORK_ERROR';
      reject(400);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  host = '127.0.0.1:' + server.address().port;
  return { server, ticket, origin: 'http://' + host, result: () => result };
}

function terminalReply(engine, stdout) {
  let completed = false;
  let text = '';
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event;
    try { event = JSON.parse(line); } catch { return 'PROTOCOL_ERROR'; }
    if (!event || typeof event.type !== 'string') return 'PROTOCOL_ERROR';
    if (engine === 'codex') {
      if (completed && (event.type.startsWith('turn.') || event.type.startsWith('item.'))) return 'PROTOCOL_ERROR';
      if (event.type === 'item.completed' && event.item?.type === 'agent_message') text = event.item.text;
      if (event.type === 'turn.completed') completed = true;
      if (event.type === 'turn.failed' || event.type === 'error' ||
          (event.item && !['agent_message', 'reasoning'].includes(event.item.type))) return 'PROTOCOL_ERROR';
    } else {
      if (event.type === 'final') {
        if (completed) return 'PROTOCOL_ERROR';
        text = event.text;
        completed = true;
      }
      if (['tool_call', 'tool_result', 'error'].includes(event.type)) return 'PROTOCOL_ERROR';
    }
  }
  return completed && typeof text === 'string' && okText.test(text.trim()) ? 'OK' : 'PROTOCOL_ERROR';
}

async function runOwned(entry, args, config, signal, input) {
  signal.throwIfAborted();
  const child = spawn(entry.cmd, [...entry.args, ...args], {
    ...config, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  let truncated = false;
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    if (stdout.length + chunk.length > outputLimit) truncated = true;
    if (!truncated) stdout += chunk;
  });
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    if (stderr.length + chunk.length > 8192) truncated = true;
    stderr += chunk.slice(0, 8192 - stderr.length);
  });
  child.stdin.on('error', () => {});
  const completion = new Promise((resolve) => {
    child.once('error', () => resolve({ exit: -1 }));
    child.once('close', (exit) => resolve({ exit }));
  });
  let abort;
  const stopped = new Promise((resolve) => {
    abort = async () => {
      const cleanup = await stopOwnedChild(child).catch(() => ({ status: 'unknown', reason: 'tree_stop_unavailable' }));
      resolve({ cleanup });
    };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) void abort();
  });
  child.stdin.end(input);
  try {
    const result = await Promise.race([completion, stopped]);
    // A killed direct child can close its pipes before taskkill's exit is seen.
    const final = signal.aborted ? await stopped : result;
    return { ...final, stdout, stderr, truncated };
  } finally {
    signal.removeEventListener('abort', abort);
    if (signal.aborted) {
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
    }
  }
}

const disabledDshRows = /^(?:tool-.*|web(?:-.*)?|subagent(?:-.*)?|llm-(?:retry|deepseek(?:-account)?|pi-ai)|deepseek-.*|agent-instructions|working-directory-context|skill(?:-filesystem)?|upstream-skills|mcp-resources|remote-access|typert-gateway|auxiliary-model.*|session-title-llm|session-log-deepseek|cli-account|ptc-runtime|plugin-manager|hmr|otel|session-telemetry-otel|attachment-local|spill-local|session-projection-cache)$/;

export async function requireAbsent(file, code) {
  try { await fs.lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return; }
  throw new ConnectionError(code);
}

export async function checkWorkBuddyHome(home) {
  await requireAbsent(path.join(home, '.env'), 'WORKBUDDY_ENV_OVERRIDE_PRESENT');
  try { return await regularFileStamp(path.join(home, 'cordis.patch.yml'), outputLimit); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new ConnectionError('WORKBUDDY_HOME_PATCH_PRESENT');
  }
}

function checkedChild(child, code) {
  if (child.cleanup) return false;
  if (child.exit !== 0 || child.truncated) throw new ConnectionError(code);
  return true;
}

function dshRows(config) {
  return new Map(config.split(/(?=^- id: )/m).flatMap((row) => {
    const id = /^- id: ([\w-]+)\r?$/m.exec(row)?.[1];
    return id ? [[id, row]] : [];
  }));
}

async function planWorkBuddy({ entry, assets, route, home, plugin, signal, expectedDshProfile, expectedWorkBuddy, onProfile }) {
  if (!/^@huai_xin\/dsh-workbuddy\/(?:cn|intl)$/.test(route.provider) || !route.model) {
    throw new ConnectionError('WORKBUDDY_ROUTE_REQUIRED');
  }
  const patchStamp = await checkWorkBuddyHome(home);
  const realHome = await fs.realpath(home);
  const moduleEntry = await verifyWorkBuddySource(plugin, home, expectedWorkBuddy);
  const installation = patchStamp ? JSON.stringify(await snapshotDshInstallation(entry)) : null;
  const bundled = await runOwned(entry, ['--profile', 'headless', '--dump-default-config'], assets, signal);
  if (!checkedChild(bundled, 'PROBE_PROFILE_UNVERIFIED')) return bundled;
  if (profileDigest(bundled.stdout) !== expectedDshProfile) throw new ConnectionError('PROBE_PROFILE_UNVERIFIED');
  const rows = dshRows(bundled.stdout);
  const disabled = [...rows.keys()].filter((id) => disabledDshRows.test(id) && id !== 'tool-registry-native');
  // The agent loop needs a dispatcher, so retain the registry with an empty allowlist.
  const patch = disabled.map((id) => ({ id, disabled: true }));
  patch.push(
    { id: 'credentials', disabled: false, config: { path: path.join(assets.root, 'empty-credentials.yml'), watch: false } },
    { id: 'tool-registry-native', config: { allow: [] } },
    { id: 'session-persistence-jsonl', config: { root: path.join(assets.root, 'sessions') } },
    { id: 'storage-json', config: { root: path.join(assets.root, 'storage') } },
    { id: 'agent-default-model', config: { provider: route.provider, model: route.model, reasoningEffort: route.effort } },
  );
  const mount = { insert: [{ id: 'dsh-workbuddy', name: pathToFileURL(moduleEntry).href }] };
  const overlay = path.join(assets.root, 'account-patch.yml');
  await fs.writeFile(overlay, JSON.stringify([...patch, mount]), { flag: 'wx', mode: 0o600 });
  const dir = await fs.mkdtemp(path.join(await fs.realpath(path.join(home, 'profiles')), 'bridge-headless-'));
  onProfile(dir);
  const manifest = JSON.stringify({
    name: 'dsh-profile-bridge-headless', private: true, dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless'], patchReload: 'startup' } },
  });
  const manifestFile = path.join(dir, 'package.json');
  await fs.writeFile(manifestFile, manifest, { flag: 'wx', mode: 0o600 });
  const profile = path.basename(dir);
  const config = { cwd: assets.cwd, env: { ...assets.env, DSH_HOME: home } };
  const finish = (selected, verify) => ({
    args: ['--profile', profile, '--patch', selected,
      '--permission-mode', 'read-only', '--approval-policy', 'never', '--json', '-'],
    config, verify,
  });
  const checkStableHome = async () => {
    if (await fs.realpath(home) !== realHome || await checkWorkBuddyHome(home) !== patchStamp) {
      throw new ConnectionError('WORKBUDDY_CONFIG_CHANGED');
    }
    await requireAbsent(path.join(dir, 'cordis.patch.yml'), 'WORKBUDDY_CONFIG_CHANGED');
    await requireAbsent(path.join(dir, 'compatibility.json'), 'WORKBUDDY_CONFIG_CHANGED');
  };
  await checkStableHome();
  if (patchStamp) {
    const baselineHome = assets.env.DSH_HOME;
    const baselineProfile = path.join(baselineHome, 'profiles', profile);
    await fs.mkdir(baselineProfile, { recursive: true, mode: 0o700 });
    const baselineManifest = path.join(baselineProfile, 'package.json');
    const existingOverlay = path.join(assets.root, 'existing-account-patch.yml');
    await fs.writeFile(baselineManifest, manifest, { flag: 'wx', mode: 0o600 });
    await fs.writeFile(existingOverlay, JSON.stringify(patch), { flag: 'wx', mode: 0o600 });
    const guarded = [manifestFile, baselineManifest, overlay, existingOverlay];
    const readStamps = () => Promise.all(guarded.map((file) => regularFileStamp(file)));
    const stamps = await readStamps();
    const verify = async () => {
      await checkStableHome();
      await requireAbsent(path.join(baselineProfile, 'cordis.patch.yml'), 'WORKBUDDY_CONFIG_CHANGED');
      await requireAbsent(path.join(baselineProfile, 'compatibility.json'), 'WORKBUDDY_CONFIG_CHANGED');
      await requireAbsent(path.join(baselineHome, 'cordis.patch.yml'), 'WORKBUDDY_CONFIG_CHANGED');
      await requireAbsent(path.join(baselineHome, '.env'), 'WORKBUDDY_CONFIG_CHANGED');
      if (JSON.stringify(await snapshotDshInstallation(entry)) !== installation ||
          (await readStamps()).some((stamp, index) => stamp !== stamps[index]) ||
          await verifyWorkBuddySource(plugin, home, expectedWorkBuddy) !== moduleEntry) {
        throw new ConnectionError('WORKBUDDY_CONFIG_CHANGED');
      }
    };
    await verify();
    const verifier = fileURLToPath(new URL('./workbuddy-verify.mjs', import.meta.url));
    const result = await runOwned({ cmd: process.execPath, args: [verifier] }, [], assets, signal, JSON.stringify({
      entry, profile, cwd: assets.cwd, overlay, existingOverlay, baselineHome, home, realHome, plugin, moduleEntry,
      homePatch: path.join(home, 'cordis.patch.yml'),
    }));
    if (!checkedChild(result, 'WORKBUDDY_CONFIG_UNVERIFIED')) return result;
    await verify();
    if (result.stderr || !['INSERTED', 'EXISTING'].includes(result.stdout)) {
      const prefix = 'MISMATCH ';
      const categories = !result.stderr && result.stdout.startsWith(prefix) ? result.stdout.slice(prefix.length).split(',') : [];
      if (categories.length && categories.every((category) => workBuddyConfigDifferences.includes(category)) &&
          new Set(categories).size === categories.length) {
        const error = new ConnectionError('WORKBUDDY_CONFIG_MISMATCH');
        error.configDifferences = categories;
        throw error;
      }
      throw new ConnectionError('WORKBUDDY_CONFIG_UNVERIFIED');
    }
    return finish(result.stdout === 'EXISTING' ? existingOverlay : overlay, verify);
  }
  const args = ['--profile', profile, '--patch', overlay];
  const composed = await runOwned(entry, [...args, '--dump-config'], config, signal);
  if (!checkedChild(composed, 'PROBE_PROFILE_UNVERIFIED')) return composed;
  const actual = dshRows(composed.stdout);
  if (actual.size !== rows.size + 1 || disabled.some((id) => !/^  disabled: true\s*$/m.test(actual.get(id) || '')) ||
      !actual.get('dsh-workbuddy')?.includes(pathToFileURL(moduleEntry).href) ||
      !actual.get('credentials')?.includes('empty-credentials.yml') ||
      !/\ballow["']?:\s*\[\]/.test(actual.get('tool-registry-native') || '') ||
      ![route.provider, route.model, route.effort].every((value) => actual.get('agent-default-model')?.includes(value))) {
    throw new ConnectionError('PROBE_PROFILE_UNVERIFIED');
  }
  return finish(overlay, async () => {
    await checkStableHome();
    if (await verifyWorkBuddySource(plugin, home, expectedWorkBuddy) !== moduleEntry) {
      throw new ConnectionError('WORKBUDDY_CONFIG_CHANGED');
    }
  });
}

const codexEndpoint = 'https://chatgpt.com/backend-api/codex';
function accountConfigs(assets) {
  return [
    'model_provider="openai"', 'openai_base_url=' + JSON.stringify(codexEndpoint),
    'chatgpt_base_url="https://chatgpt.com/backend-api/"',
    'features.respect_system_proxy=false',
    'mcp_servers={}', 'notify=[]', 'history.persistence="none"', 'project_doc_max_bytes=0',
    'analytics.enabled=false', 'feedback.enabled=false', 'check_for_update_on_startup=false',
    'log_dir=' + JSON.stringify(path.join(assets.root, 'logs')),
    'sqlite_home=' + JSON.stringify(assets.root),
  ].flatMap((value) => ['--config', value]);
}

async function planSubscription({ entry, assets, route, home, signal, policyKnown, onLogin }) {
  const dotenv = path.join(home, '.env');
  // 0.180.0 imports .env even with --ignore-user-config. Do not open it.
  await requireAbsent(dotenv, 'CODEX_ENV_OVERRIDE_PRESENT');
  if (!await policyKnown()) throw new ConnectionError('PROBE_POLICY_UNVERIFIED');
  const config = { cwd: assets.cwd, env: { ...assets.env, CODEX_HOME: home } };
  const options = accountConfigs(assets);
  const storeOption = (store) => ['--config', 'cli_auth_credentials_store=' + JSON.stringify(store)];
  const statusCheck = async (overrides = []) => {
    await requireAbsent(dotenv, 'CODEX_ENV_OVERRIDE_PRESENT');
    const result = await runOwned(entry, [...options, ...overrides, 'login', 'status'], config, signal);
    if (result.cleanup || result.truncated) return result;
    const message = result.stderr.trim();
    if (message === 'Not logged in') return { mode: 'NOT_LOGGED_IN' };
    if (/^(?:API key configured|Logged in using (?:access token|personal access token|Amazon Bedrock|workload identity))/m.test(message)) {
      return { mode: 'AUTH_MODE_MISMATCH' };
    }
    if (result.exit === 0 && message === 'Logged in using ChatGPT') return { mode: 'chatgpt' };
    return { mode: 'SUBSCRIPTION_AUTH_UNVERIFIED' };
  };
  const active = await statusCheck();
  if (active.cleanup) return active;
  if (active.mode === 'NOT_LOGGED_IN') onLogin('cli_reported_signed_out');
  if (active.mode === 'AUTH_MODE_MISMATCH') onLogin('cli_reported_other_mode');
  if (active.mode !== 'chatgpt') throw new ConnectionError(active.mode || 'SUBSCRIPTION_AUTH_UNVERIFIED');
  // --ignore-user-config also ignores the configured auth storage backend. Pin
  // only a unique ChatGPT storage source, so isolation cannot select another login.
  const stores = [];
  for (const candidate of ['file', 'keyring']) {
    const status = await statusCheck(storeOption(candidate));
    if (status.cleanup) return status;
    if (!status.mode || status.mode === 'SUBSCRIPTION_AUTH_UNVERIFIED') {
      throw new ConnectionError('SUBSCRIPTION_AUTH_STORE_UNVERIFIED');
    }
    if (status.mode === 'chatgpt') stores.push(candidate);
  }
  if (stores.length !== 1) throw new ConnectionError('SUBSCRIPTION_AUTH_STORE_UNVERIFIED');
  onLogin('cli_reported_chatgpt');
  await requireAbsent(dotenv, 'CODEX_ENV_OVERRIDE_PRESENT');
  if (!await policyKnown()) throw new ConnectionError('PROBE_POLICY_UNVERIFIED');
  const flags = ['-a', 'never', 'exec', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--strict-config',
    '--skip-git-repo-check', '--sandbox', 'read-only', '--no-read-memories', '--no-subagents',
    '--web-search', 'disabled', '--json', ...options, ...storeOption(stores[0]),
    ...['apps', 'plugins', 'hooks', 'multi_agent', 'multi_agent_v2', 'shell_tool'].flatMap((feature) => ['--disable', feature])];
  if (route.model) flags.push('--model', route.model);
  if (route.effort) flags.push('--config', 'model_reasoning_effort=' + JSON.stringify(route.effort));
  return { args: [...flags, '-'], config };
}

function currentFailure(child) {
  const text = (child.stderr + '\n' + child.stdout.split(/\r?\n/).flatMap((line) => {
    try {
      const event = JSON.parse(line);
      return event.type === 'error' || event.type === 'turn.failed' ? [event.code, event.error?.code, event.message, event.error?.message] : [];
    } catch { return []; }
  }).filter((value) => typeof value === 'string').join('\n')).toLowerCase();
  const reasons = [
    ['NOT_LOGGED_IN', /not logged in|not_logged_in|missing_credential|account_sign_in_required|未登录/],
    ['PLUGIN_DISABLED', /plugin_disabled|plugin unavailable|unknown provider|no adapter/],
    ['AUTH_EXPIRED', /auth_expired|token_expired|refresh_token_(?:expired|invalidated)|凭据.*失效/],
    ['CREDITS_EXHAUSTED', /credits_exhausted|insufficient_quota|usage_limit_reached|credits exhausted|积分.*(不足|用尽)/],
    ['RATE_LIMITED', /rate_limited|rate_limit|rate limit|限流/],
    ['MODEL_FORBIDDEN', /model_forbidden|model_access_denied|access to model|model.*not permitted/],
    ['MODEL_NOT_FOUND', /model_not_found|unknown model|model unavailable|模型.*不可用/],
  ];
  return reasons.find(([, pattern]) => pattern.test(text))?.[0];
}

export async function runCurrentRoute({ entry, assets, route, home, plugin, signal, selectionCurrent,
  policyKnown, simulation, expectedDshProfile = dshProfileDigest, expectedWorkBuddy }) {
  let dir;
  let launched = false;
  let profileCleanup;
  let result;
  const evidence = {};
  try {
    const inputs = { entry, assets, route, home, plugin, signal, policyKnown, expectedDshProfile, expectedWorkBuddy,
      onProfile: (value) => { dir = value; }, onLogin: (value) => { evidence.login = value; } };
    const plan = await (route.engine === 'dsh' ? planWorkBuddy(inputs) : planSubscription(inputs));
    if (plan.cleanup) {
      result = { code: 'CANCELLED', terminal: 'interrupted', cleanup: plan.cleanup, request: 'not_sent' };
    } else {
      await plan.verify?.();
      signal.throwIfAborted();
      if (!selectionCurrent()) throw new ConnectionError('STALE_CONFIG');
      launched = true;
      const child = await runOwned(entry, plan.args, plan.config, signal, PROBE_PROMPT);
      const failure = currentFailure(child);
      const complete = !child.truncated && terminalReply(route.engine, child.stdout) === 'OK';
      if (child.cleanup) result = { code: 'CANCELLED', terminal: 'interrupted', cleanup: child.cleanup };
      else if (child.exit === -1) result = { code: 'START_FAILED', terminal: 'not_observed', request: 'not_sent' };
      else if (failure) result = { code: failure, terminal: 'failed' };
      else if (child.exit !== 0) result = { code: 'CLI_FAILED', terminal: 'failed' };
      else if (!complete) result = { code: 'PROTOCOL_ERROR', terminal: 'invalid' };
      else result = { code: simulation ? 'SIMULATED_OK' : 'ROUTE_UNVERIFIED', terminal: 'completed' };
      result.request ??= child.exit === -1 || child.cleanup?.reason === 'child_not_started' ? 'not_sent' : 'launched';
      if (result.request === 'launched') {
        evidence.command = child.cleanup ? 'interrupted' : child.exit === 0 ? 'exited_zero' : 'failed';
        if (result.terminal === 'completed') evidence.modelResponse = simulation ? 'simulated' : 'cli_reported';
      }
    }
  } catch (error) {
    result = { code: error instanceof ConnectionError ? error.code : 'ISOLATION_UNAVAILABLE',
      ...(error instanceof WorkBuddySourceError ? { sourceReason: error.sourceReason } : {}),
      ...(error.configDifferences ? { configDifferences: error.configDifferences } : {}),
      terminal: 'not_observed', request: launched && !signal.aborted ? 'launched' : 'not_sent' };
  } finally {
    if (dir) {
      try { await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }); profileCleanup = 'confirmed'; }
      catch { profileCleanup = 'unconfirmed'; }
    }
  }
  return { ...result, evidence, ...(profileCleanup ? { profileCleanup } : {}) };
}

export async function runCliProbe({ entry, assets, connection, signal, request = fetch, expectedDshProfile = dshProfileDigest }) {
  if (!/^[A-Za-z0-9._:/-]{1,96}$/.test(connection.model)) throw new ConnectionError('INVALID_MODEL');
  if (connection.engine === 'dsh' && !officialDshModels.includes(connection.model)) {
    throw new ConnectionError('PROBE_MODEL_UNVERIFIED');
  }
  const { env, cwd, root } = assets;
  let profile;
  if (connection.engine === 'dsh') {
    const check = await runOwned(entry, ['--profile', 'headless', '--dump-default-config'], { env, cwd }, signal);
    if (check.cleanup) return { code: 'CANCELLED', cleanup: check.cleanup };
    if (check.exit !== 0 || profileDigest(check.stdout) !== expectedDshProfile) throw new ConnectionError('PROBE_PROFILE_UNVERIFIED');
    profile = check.stdout;
  }
  const relay = await createRelay(connection, signal, request);
  try {
    const probeEnv = { ...env, [bridgeTicket]: relay.ticket };
    let args;
    if (connection.engine === 'codex') {
      args = codexArgs(connection, relay.origin);
    } else {
      const overlay = path.join(root, 'probe-patch.yml');
      await fs.writeFile(overlay, buildDshProbeOverlay(profile, relay.origin, connection.model), { flag: 'wx', mode: 0o600 });
      const mapped = await runOwned(entry, ['--profile', 'headless', '--patch', overlay, '--dump-config'], { env, cwd }, signal);
      if (mapped.cleanup) return { code: 'CANCELLED', cleanup: mapped.cleanup };
      const rows = mapped.stdout.split(/(?=^- id: )/m);
      const isDisabled = (id) => rows.some((row) =>
        row.split(/\r?\n/, 1)[0] === '- id: ' + id && /(?:^|\r?\n)  disabled: true\b/.test(row));
      const direct = rows.find((row) => /^- id: llm-deepseek\r?$/m.test(row));
      if (mapped.exit !== 0 || !direct?.includes(relay.origin + '/v1') || !direct.includes(bridgeTicket) ||
          !isDisabled('tool-bash') || !isDisabled('credentials') || !isDisabled('llm-retry')) {
        throw new ConnectionError('PROBE_PROFILE_UNVERIFIED');
      }
      args = ['--profile', 'headless', '--patch', overlay,
        '--permission-mode', 'read-only', '--approval-policy', 'never', '--json', '-'];
    }
    const child = await runOwned(entry, args, { env: probeEnv, cwd }, signal, PROBE_PROMPT);
    if (child.cleanup) return { code: 'CANCELLED', cleanup: child.cleanup };
    const upstream = relay.result();
    if (upstream && upstream !== 'OK') return { code: upstream };
    if (child.exit === -1) return { code: 'START_FAILED' };
    if (child.exit !== 0) {
      const signedOut = /\b(?:not logged in|account_sign_in_required|missing_credential)\b/i.test(child.stderr);
      return { code: signedOut ? 'NOT_LOGGED_IN' : 'CLI_FAILED' };
    }
    const bareWorkspace = (await fs.readdir(cwd)).length === 0;
    return { code: upstream === 'OK' && bareWorkspace && !child.truncated ?
      terminalReply(connection.engine, child.stdout) : 'PROTOCOL_ERROR' };
  } finally {
    relay.server.closeAllConnections();
    await new Promise((resolve) => relay.server.close(resolve));
  }
}
