import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { ConnectionError } from './connections.mjs';
import { apiHttpCode, readBoundedApiJson } from './engines.mjs';
import { stopOwnedChild } from './stop-child.mjs';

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
    if (engine === 'codex') {
      if (event.type === 'item.completed' && event.item?.type === 'agent_message') text = event.item.text;
      if (event.type === 'turn.completed') completed = true;
      if (event.type === 'turn.failed' || event.type === 'error' ||
          (event.item && !['agent_message', 'reasoning'].includes(event.item.type))) return 'PROTOCOL_ERROR';
    } else {
      if (event.type === 'final') { text = event.text; completed = true; }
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
  child.stdout.setEncoding('utf8').on('data', (chunk) => { if (stdout.length < outputLimit) stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { if (stderr.length < 8192) stderr += chunk; });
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
    return { ...final, stdout, stderr };
  } finally { signal.removeEventListener('abort', abort); }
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
    return { code: upstream === 'OK' && bareWorkspace ? terminalReply(connection.engine, child.stdout) : 'PROTOCOL_ERROR' };
  } finally {
    relay.server.closeAllConnections();
    await new Promise((resolve) => relay.server.close(resolve));
  }
}
