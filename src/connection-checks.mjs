import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ConnectionError } from './connections.mjs';
import { apiHttpCode, cliEnvironment, detectCodexCli, readBoundedApiJson, redactSecret, runOpenAiApiEngine } from './engines.mjs';
import { findNpmDshBinScript, resolveDshRuntime } from './runner.mjs';

const execute = promisify(execFile);
const safeId = /^[\p{L}\p{N}._@:/+-]{1,160}$/u;
export const PROBE_PROMPT = 'Reply only with OK.';

export async function withEmptyDirectory(action) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'bridge connection check '));
  try { return await action(folder); }
  finally { await fs.rm(folder, { recursive: true, force: true }); }
}

function cliEntry(engine, store, env) {
  if (engine === 'codex') {
    const override = store.codexPath();
    const cli = detectCodexCli({ customPath: override, env, inspectDesktopConfig: false });
    if (!cli.installed || (override && cli.source !== 'custom')) return null;
    if (!/\.(cmd|bat)$/i.test(cli.binPath)) return { cmd: cli.binPath, args: [], source: cli.source };
    const entry = path.join(path.dirname(cli.binPath), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    return { cmd: process.execPath, args: [entry], source: cli.source, entry };
  }

  const dsh = resolveDshRuntime({ env });
  if (dsh.mode === 'node-script') return { cmd: process.execPath, args: [dsh.script], source: 'npm', entry: dsh.script };
  if (dsh.mode === 'electron-node') {
    return { cmd: dsh.exe, args: ['--expose-internals', dsh.cliJs], source: 'desktop-app', electron: true };
  }
  if (/\.(cmd|bat)$/i.test(dsh.cmd)) {
    const entry = findNpmDshBinScript(path.dirname(dsh.cmd), env);
    return entry ? { cmd: process.execPath, args: [entry], source: 'npm', entry } :
      { cmd: '', args: [], source: 'wrapper' };
  }
  return { cmd: dsh.cmd, args: [], source: dsh.cmd === 'dsh' ? 'path' : 'configured' };
}

export async function inspectCli(engine, store, env = process.env) {
  if (!['codex', 'dsh'].includes(engine)) throw new ConnectionError('INVALID_ENGINE');
  const entry = cliEntry(engine, store, env);
  const status = { installed: false, version: '', source: entry?.source || 'none',
    login: 'UNKNOWN', probe: 'ISOLATION_UNAVAILABLE' };
  if (!entry) return status;
  if (!entry.cmd) return { ...status, installed: true };
  if (entry.entry) {
    try { await fs.access(entry.entry); }
    catch { return { ...status, installed: true }; }
  }
  return withEmptyDirectory(async (folder) => {
    const versionEnv = { ...cliEnvironment(engine, env), HOME: folder, USERPROFILE: folder,
      APPDATA: folder, LOCALAPPDATA: folder, XDG_CONFIG_HOME: folder, XDG_DATA_HOME: folder,
      XDG_CACHE_HOME: folder, CODEX_HOME: folder, DSH_HOME: folder };
    if (entry.electron) versionEnv.ELECTRON_RUN_AS_NODE = '1';
    try {
      const { stdout } = await execute(entry.cmd, [...entry.args, '--version'], {
        cwd: folder, env: versionEnv, windowsHide: true, timeout: 3000, maxBuffer: 8192,
      });
      const version = stdout.trim().match(/^(?:(?:codex(?:-cli)?|dsh|DeepSeek Harness)\s+)?v?(\d+\.\d+\.\d+(?:-[\dA-Za-z.-]+)?)$/im)?.[1] || '';
      return { ...status, installed: true, version };
    } catch (error) {
      return { ...status, installed: error.code !== 'ENOENT', check: error.code === 'ENOENT' ? 'NOT_INSTALLED' : 'VERSION_UNAVAILABLE' };
    }
  });
}

async function fetchModels(connection, signal) {
  const headers = { accept: 'application/json' };
  if (connection.apiKey) headers.authorization = 'Bearer ' + connection.apiKey;
  const response = await fetch(connection.baseUrl + '/models', { headers, signal, redirect: 'manual' });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ConnectionError(response.status === 404 ? 'MODELS_UNAVAILABLE' : apiHttpCode(response.status));
  }
  const body = await readBoundedApiJson(response.body, 512 * 1024);
  if (!Array.isArray(body?.data)) throw new ConnectionError('PROTOCOL_ERROR');
  const safe = body.data.map((entry) => entry?.id).filter((id) =>
    typeof id === 'string' && safeId.test(id) &&
    ![connection.apiKey, encodeURIComponent(connection.apiKey)].some((secret) => secret && id.includes(secret)));
  return [...new Set(safe)].slice(0, 300).sort();
}

async function testApi(connection, signal) {
  let failure = 'PROTOCOL_ERROR';
  const result = await runOpenAiApiEngine({
    baseUrl: connection.baseUrl, apiKey: connection.apiKey, model: connection.model, reasoningEffort: connection.effort,
    prompt: PROBE_PROMPT, signal, probe: true, secure: true,
    onEvent: (event) => { if (event.type === 'error') failure = event.code || failure; },
  });
  return result.exitCode === 0 ? 'OK' : failure;
}

// This gate is per local settings process. A superseded draft cannot claim
// another request's result or send a second request while the first is stopping.
export function createConnectionChecks({ store, timeout = 20_000, cliProbe, inspect = inspectCli } = {}) {
  let active;
  return {
    inspect: (engine) => inspect(engine, store),
    cancel(id) {
      if (active && active.id === id) active.abort.abort(new ConnectionError('CANCELLED'));
    },
    cancelAll() { active?.abort.abort(new ConnectionError('CANCELLED')); },
    async run(kind, input, id) {
      if (active) throw new ConnectionError('CHECK_BUSY');
      if (!['models', 'probe'].includes(kind) || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) {
        throw new ConnectionError('INVALID_INPUT');
      }
      const connection = store.resolveDraft(input, kind === 'probe');
      if (kind === 'models' && connection.engine !== 'api') throw new ConnectionError('INVALID_ENGINE');
      if (connection.engine !== 'api' && !cliProbe) throw new ConnectionError('ISOLATION_UNAVAILABLE');
      const abort = new AbortController();
      const started = Date.now();
      active = { id, abort };
      const timer = setTimeout(() => abort.abort(new ConnectionError('TIMED_OUT')), timeout);
      let code;
      let models;
      let cleanup;
      try {
        if (kind === 'models') {
          models = await fetchModels(connection, abort.signal);
          code = models.length ? 'OK' : 'MODELS_UNAVAILABLE';
        } else if (connection.engine === 'api') {
          code = await withEmptyDirectory(() => testApi(connection, abort.signal));
        } else {
          ({ code, cleanup } = await withEmptyDirectory((cwd) => cliProbe({
            engine: connection.engine, model: connection.model, provider: connection.provider,
            cwd, signal: abort.signal, prompt: PROBE_PROMPT,
          })));
        }
      } catch (error) {
        code = error instanceof ConnectionError ? error.code : 'NETWORK_ERROR';
      } finally {
        clearTimeout(timer);
        active = undefined;
      }
      if (abort.signal.aborted) {
        code = abort.signal.reason.code;
        if (connection.engine === 'api') cleanup = { status: 'confirmed', reason: 'local_request_aborted' };
      } else if (!store.isCurrent(input.id, input.revision)) {
        code = 'STALE_CONFIG';
      }
      return { id, revision: input.revision ?? 0, engine: connection.engine,
        model: redactSecret(connection.model, connection.apiKey), code,
        at: new Date(started).toISOString(), durationMs: Date.now() - started,
        ...(models && code === 'OK' ? { models } : {}), ...(cleanup ? { cleanup } : {}) };
    },
  };
}
