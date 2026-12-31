import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ConnectionError } from './connections.mjs';
import { apiHttpCode, cliEnvironment, detectCodexCli, readBoundedApiJson, redactSecret, resolveCodexCommand, resolveCodexModel, runOpenAiApiEngine } from './engines.mjs';
import { resolveDshCommand, resolveDshRoute, workBuddyEntry } from './runner.mjs';

const execute = promisify(execFile);
const safeId = /^[\p{L}\p{N}._@:/+-]{1,160}$/u;
import { checkWorkBuddyHome, cliVersionPattern, officialDshModels, probeVersions, PROBE_PROMPT, runCliProbe, runCurrentRoute, supportsProbeHelp } from './cli-probe.mjs';
export { PROBE_PROMPT } from './cli-probe.mjs';

export async function withEmptyDirectory(action, onRemoval) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'bridge connection check '));
  try { return await action(folder); }
  finally {
    try {
      await fs.rm(folder, { recursive: true, force: true, maxRetries: 4 });
      onRemoval?.('confirmed');
    } catch (error) {
      onRemoval?.('unconfirmed');
      throw error;
    }
  }
}

function cliEntry(engine, store, env) {
  if (engine === 'codex') {
    const override = store.codexPath();
    const cli = detectCodexCli({ customPath: override, env, inspectDesktopConfig: false });
    if (override && cli.source !== 'custom') return { source: 'custom-unavailable' };
    if (!cli.installed) return null;
    try { return { ...resolveCodexCommand(cli.binPath), source: cli.source }; }
    catch { return { source: 'wrapper' }; }
  }
  return resolveDshCommand({ env });
}

function compareDispatch(engine, status, env) {
  const { source, version } = status;
  // Windows desktop discovery for dispatch can also consult the user's Codex
  // configuration. Settings deliberately does not open that file.
  const sameLookup = engine === 'dsh' || process.platform !== 'win32' ||
    !['desktop-app', 'none', 'wrapper'].includes(source);
  return {
    dispatch: {
      source: sameLookup ? source : 'unknown', version: sameLookup ? version : '',
      profile: engine === 'dsh' ? 'dispatch-dsh' : 'dispatch-codex',
      loginContext: engine === 'dsh' ? 'dsh-home' : 'codex-home',
    },
    settings: {
      source, version, profile: engine === 'dsh' ? 'isolated-dsh' : 'isolated-codex',
      loginContext: engine === 'dsh' ? 'workbuddy-environment' : 'chatgpt-preflight',
      homeSelection: env[engine === 'dsh' ? 'DSH_HOME' : 'CODEX_HOME'] ? 'explicit-home' : 'default-home',
    },
    supportedVersion: probeVersions[engine],
  };
}

function accountHome(engine, env) {
  const userHome = env.USERPROFILE || env.HOME || os.homedir();
  const home = engine === 'codex' ? env.CODEX_HOME || path.join(userHome, '.codex') :
    env.DSH_HOME || path.join(userHome, '.dsh');
  if (!path.isAbsolute(home) || /^[/\\]{2}/.test(home)) throw new ConnectionError('ISOLATION_UNAVAILABLE');
  return home;
}

async function makeCliSandbox(engine, entry, root, env = process.env) {
  const [cwd, home, temp] = ['work', 'home', 'tmp'].map((name) => path.join(root, name));
  await Promise.all([cwd, home, temp].map((dir) => fs.mkdir(dir, { recursive: true, mode: 0o700 })));
  const replaced = /^(HOME|USERPROFILE|APPDATA|LOCALAPPDATA|XDG_CONFIG_HOME|XDG_DATA_HOME|XDG_CACHE_HOME|CODEX_HOME|DSH_HOME|TEMP|TMP|TMPDIR)$/i;
  const safe = Object.fromEntries(Object.entries(cliEnvironment(engine, env)).filter(([key]) => !replaced.test(key)));
  Object.assign(safe, {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home, XDG_STATE_HOME: home,
    CODEX_HOME: home, DSH_HOME: home, DSH_AGENTS_HOME: home,
    TEMP: temp, TMP: temp, TMPDIR: temp,
    DSH_TELEMETRY_DISABLED: '1', OTEL_SDK_DISABLED: 'true',
  });
  if (entry.electron) safe.ELECTRON_RUN_AS_NODE = '1';
  return { root, cwd, env: safe };
}

async function codexPolicyKnown(env) {
  const nativeWindows = process.platform === 'win32';
  if (!nativeWindows && process.platform !== 'linux') return false;
  const policyRoot = nativeWindows ? path.join(env.ProgramData || 'C:\\ProgramData', 'OpenAI', 'Codex') : '/etc/codex';
  const paths = ['config.toml', 'managed_config.toml', 'requirements.toml'].map((file) => path.join(policyRoot, file));
  if (nativeWindows) {
    const realHome = env.CODEX_HOME || path.join(env.USERPROFILE || os.homedir(), '.codex');
    paths.push(path.join(realHome, 'managed_config.toml'));
  }
  for (const file of paths) {
    try { await fs.lstat(file); return false; }
    catch (error) { if (error.code !== 'ENOENT') return false; }
  }
  if (!nativeWindows) return true;
  const powershell = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // Use the registry API's result rather than locale-dependent reg.exe errors.
  const command = "try { $ErrorActionPreference = 'Stop'; " +
    "foreach ($root in @([Microsoft.Win32.Registry]::LocalMachine,[Microsoft.Win32.Registry]::CurrentUser)) { " +
    "$key = $root.OpenSubKey('SOFTWARE\\Policies\\OpenAI\\Codex'); " +
    "if ($null -ne $key) { $key.Dispose(); exit 4 } }; exit 0 } catch { exit 5 }";
  try {
    await execute(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
      timeout: 2500, windowsHide: true, maxBuffer: 8192, env: cliEnvironment('codex', env),
    });
    return true;
  } catch { return false; }
}

async function inspectEntry(engine, entry, sandbox, { catalog = true, signal } = {}) {
  const status = { installed: Boolean(entry), version: '', source: entry?.source || 'none',
    login: 'UNKNOWN', probe: 'ISOLATION_UNAVAILABLE', models: [] };
  if (!entry?.cmd) return status;
  if (entry.entry) {
    try { await fs.access(entry.entry); }
    catch { return status; }
  }
  const read = async (args) => {
    const { stdout } = await execute(entry.cmd, [...entry.args, ...args], {
      cwd: sandbox.cwd, env: sandbox.env, windowsHide: true, timeout: 2500, signal, maxBuffer: 512 * 1024,
    });
    return stdout;
  };
  try {
    status.version = (await read(['--version'])).trim().match(cliVersionPattern(engine))?.[1] || '';
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    return { ...status, installed: error.code !== 'ENOENT', check: error.code === 'ENOENT' ? 'NOT_INSTALLED' : 'VERSION_UNAVAILABLE' };
  }
  if (status.version !== probeVersions[engine]) return { ...status, probe: 'PROBE_VERSION_UNVERIFIED' };
  try {
    const help = engine === 'codex' ? await read(['exec', '--help']) :
      (await read(['--help'])) + '\n' + (await read(['--profile', 'headless', '--help']));
    if (!supportsProbeHelp(engine, status.version, help)) return status;
    status.probe = 'AVAILABLE';
    if (engine === 'dsh') status.models = officialDshModels;
    else if (catalog && (await read(['debug', 'models', '--help'])).includes('--bundled')) {
      const value = JSON.parse(await read(['debug', 'models', '--bundled']));
      const items = Array.isArray(value) ? value : value?.models;
      if (Array.isArray(items)) {
        status.models = [...new Set(items.map((item) => item?.slug).filter((model) =>
          typeof model === 'string' && safeId.test(model)))].slice(0, 100);
      }
    }
    return status;
  } catch {
    if (signal?.aborted) throw signal.reason;
    return status;
  }
}

export async function inspectCli(engine, store, env = process.env, policyKnown = codexPolicyKnown) {
  if (!['codex', 'dsh'].includes(engine)) throw new ConnectionError('INVALID_ENGINE');
  const entry = cliEntry(engine, store, env);
  return withEmptyDirectory(async (root) => {
    const result = await inspectEntry(engine, entry, entry ? await makeCliSandbox(engine, entry, root, env) : undefined);
    if (engine === 'codex' && result.probe === 'AVAILABLE' && !await policyKnown(env)) {
      result.probe = 'PROBE_POLICY_UNVERIFIED';
    }
    return result;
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
export function createConnectionChecks({ store, timeout = 20_000, env = process.env, request, expectedDshProfile, expectedWorkBuddy,
  simulation = false, policyKnown = codexPolicyKnown } = {}) {
  let active;
  const usedCurrentIds = new Set();
  const currentCapability = (status) => {
    if (!status.installed) return 'NOT_INSTALLED';
    if (status.probe === 'AVAILABLE') return simulation ? 'SIMULATION_AVAILABLE' : 'AVAILABLE';
    return status.probe;
  };
  return {
    async inspect(engine) {
      const status = await inspectCli(engine, store, env, policyKnown);
      let currentRoute = currentCapability(status);
      if (engine === 'dsh' && status.probe === 'AVAILABLE') {
        try {
          if (await checkWorkBuddyHome(accountHome(engine, env))) currentRoute = 'WORKBUDDY_LOCAL_CHECK_REQUIRED';
        }
        catch (error) { currentRoute = error instanceof ConnectionError ? error.code : 'ISOLATION_UNAVAILABLE'; }
      }
      return { ...status, currentRoute, comparison: compareDispatch(engine, status, env) };
    },
    cancel(id) {
      if (active && active.id === id) active.abort.abort(new ConnectionError('CANCELLED'));
    },
    cancelAll() { active?.abort.abort(new ConnectionError('CANCELLED')); },
    async run(kind, input, id) {
      if (active) throw new ConnectionError('CHECK_BUSY');
      if (!['models', 'probe', 'current-route'].includes(kind) || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) {
        throw new ConnectionError('INVALID_INPUT');
      }
      if (kind === 'models' && input?.engine !== 'api') throw new ConnectionError('INVALID_ENGINE');
      const isCurrentRoute = kind === 'current-route';
      if (isCurrentRoute && usedCurrentIds.has(id)) throw new ConnectionError('CHECK_REPLAYED');
      const connection = isCurrentRoute ? store.resolveCurrentRoute(input) : input?.engine === 'api' ?
        store.resolveDraft(input, kind === 'probe') : store.resolveCliProbe(input);
      if (isCurrentRoute) usedCurrentIds.add(id);
      const initialCodexPath = isCurrentRoute && connection.engine === 'codex' ? store.codexPath() : undefined;
      const abort = new AbortController();
      const started = Date.now();
      active = { id, abort };
      const timer = setTimeout(() => abort.abort(new ConnectionError('TIMED_OUT')), timeout);
      let code;
      let sourceReason;
      let configDifferences;
      let models;
      let cleanup;
      let terminal = 'not_observed';
      let comparison;
      let evidence = {
        login: 'unknown', command: 'not_started', modelResponse: 'unknown', route: 'unknown', billing: 'unknown',
      };
      let directoryCleanup;
      let profileCleanup;
      let requestStatus = isCurrentRoute ? 'not_sent' : undefined;
      const selectionCurrent = () => store.isCurrent(input.id, input.revision) &&
        (initialCodexPath === undefined || initialCodexPath === store.codexPath());
      try {
        if (kind === 'models') {
          models = await fetchModels(connection, abort.signal);
          code = models.length ? 'OK' : 'MODELS_UNAVAILABLE';
        } else if (isCurrentRoute) {
          const route = connection.engine === 'dsh' ? resolveDshRoute(connection) :
            { ...resolveCodexModel(connection.model, connection.effort), provider: 'codex-cli', profile: 'codex' };
          route.engine = connection.engine;
          if (route.engine === 'codex' && connection.model && connection.model !== 'default' && !route.model) {
            throw new ConnectionError('INVALID_MODEL');
          }
          const home = accountHome(route.engine, env);
          await withEmptyDirectory(async (root) => {
            const entry = cliEntry(route.engine, store, env);
            const discovery = entry?.cmd ? await makeCliSandbox(route.engine, entry, path.join(root, 'inspect'), env) : undefined;
            const status = await inspectEntry(route.engine, entry, discovery, { catalog: false, signal: abort.signal });
            comparison = compareDispatch(route.engine, status, env);
            comparison.settings.model = route.model ? 'explicit-model' : 'isolated-default-model';
            comparison.dispatch.model = route.model ? 'explicit-model' : 'dispatch-default-model';
            if (!entry?.cmd) throw new ConnectionError(entry ? 'ISOLATION_UNAVAILABLE' : 'NOT_INSTALLED');
            const capability = currentCapability(status);
            if (capability !== 'AVAILABLE' && capability !== 'SIMULATION_AVAILABLE') throw new ConnectionError(capability);
            const assets = await makeCliSandbox(route.engine, entry, path.join(root, 'run'), env);
            const result = await runCurrentRoute({
              entry, assets, route, home, plugin: route.engine === 'dsh' ? workBuddyEntry(home) : '',
              signal: abort.signal, selectionCurrent, expectedDshProfile, expectedWorkBuddy, simulation,
              policyKnown: () => policyKnown(env),
            });
            ({ code, sourceReason, configDifferences, cleanup, terminal, profileCleanup, request: requestStatus } = result);
            evidence = { ...evidence, ...result.evidence };
          }, (status) => { directoryCleanup = status; });
        } else if (connection.engine === 'api') {
          code = await withEmptyDirectory(() => testApi(connection, abort.signal));
        } else {
          ({ code, cleanup } = await withEmptyDirectory(async (root) => {
            const entry = cliEntry(connection.engine, store, env);
            if (!entry?.cmd) throw new ConnectionError(entry ? 'ISOLATION_UNAVAILABLE' : 'NOT_INSTALLED');
            const discovery = await makeCliSandbox(connection.engine, entry, path.join(root, 'inspect'), env);
            const status = await inspectEntry(connection.engine, entry, discovery, { catalog: false, signal: abort.signal });
            if (!status.installed) throw new ConnectionError('NOT_INSTALLED');
            if (status.probe !== 'AVAILABLE') throw new ConnectionError(status.probe);
            if (connection.engine === 'codex' && !await policyKnown(env)) throw new ConnectionError('PROBE_POLICY_UNVERIFIED');
            const assets = await makeCliSandbox(connection.engine, entry, path.join(root, 'run'), env);
            return runCliProbe({ entry, assets, connection, signal: abort.signal, request, expectedDshProfile });
          }));
        }
      } catch (error) {
        code = directoryCleanup === 'unconfirmed' ? 'WORKSPACE_CLEANUP_UNVERIFIED' :
          error instanceof ConnectionError ? error.code : 'NETWORK_ERROR';
      } finally {
        clearTimeout(timer);
        active = undefined;
      }
      if (abort.signal.aborted) {
        code = abort.signal.reason.code;
        if (isCurrentRoute) terminal = 'interrupted';
        if (connection.engine === 'api') cleanup = { status: 'confirmed', reason: 'local_request_aborted' };
        else cleanup ||= { status: 'unknown', reason: 'tree_stop_unavailable' };
      } else if (!selectionCurrent()) {
        code = 'STALE_CONFIG';
        terminal = 'superseded';
        evidence.modelResponse = 'unknown';
      }
      return { id, revision: input.revision ?? 0, engine: connection.engine,
        model: redactSecret(connection.model, connection.apiKey), code,
        at: new Date(started).toISOString(), durationMs: Date.now() - started,
        ...(isCurrentRoute ? { route: connection.provider, terminal, fallback: 'disabled', evidence,
          evidenceContext: simulation ? 'simulation' : 'local-client',
          request: requestStatus, dispatches: requestStatus === 'launched' ? 1 : 0,
          ...(comparison ? { comparison } : {}),
          ...(code === 'WORKBUDDY_SOURCE_UNVERIFIED' && sourceReason ? { sourceReason } : {}),
          ...(code === 'WORKBUDDY_CONFIG_MISMATCH' && configDifferences ? { configDifferences } : {}),
          ...(profileCleanup ? { profileCleanup } : {}),
          ...(directoryCleanup ? { directoryCleanup } : {}) } : {}),
        ...(models && code === 'OK' ? { models } : {}), ...(cleanup ? { cleanup } : {}) };
    },
  };
}
