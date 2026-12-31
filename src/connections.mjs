import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteJson, withMissionLock } from './store.mjs';

export const SETTINGS_PORT = 47841;
export const SETTINGS_URL = 'http://127.0.0.1:' + SETTINGS_PORT + '/';
const ENGINES = ['dsh', 'codex', 'api'];
const PERMISSION_MODES = ['read-only', 'workspace-write', 'danger-full-access'];
const EFFORT = ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const ID = /^[a-f0-9-]{36}$/;
const IDENTIFIER = /^[\p{L}\p{N}._@:/+-]{1,160}$/u;

export class ConnectionError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const fail = (code) => { throw new ConnectionError(code); };

export function connectionDirectory(env = process.env) {
  return path.resolve(env.DSH_BRIDGE_CONNECTIONS_DIR || path.join(
    process.platform === 'win32' ? env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local') :
      env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'agy-dsh-bridge', 'connections',
  ));
}

function field(value, pattern, code) {
  if (typeof value !== 'string' || !pattern.test(value)) fail(code);
  return value;
}

export function assertFields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))) fail('INVALID_INPUT');
}

export function normalizeConnectionUrl(raw, allowLoopback = false) {
  if (typeof raw !== 'string' || raw.length > 400 || /[\s?#\\]/.test(raw.trim())) fail('INVALID_ADDRESS');
  const value = raw.trim();
  if (!/^https?:\/\/[^/]+/i.test(value) || /%(?![0-9a-f]{2})/i.test(value)) fail('INVALID_ADDRESS');
  let url;
  try { url = new URL(value); } catch { fail('INVALID_ADDRESS'); }
  if (url.username || url.password || value.split('/')[2].includes('@')) fail('INVALID_ADDRESS');
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if ((loopback && !allowLoopback) || (!loopback && url.protocol !== 'https:')) fail('HTTPS_OR_LOOPBACK_REQUIRED');
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  const pathname = url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models|responses)$/, '');
  return { baseUrl: url.origin + (pathname || '/v1'), loopback };
}

// The fixed helper exchanges bytes over anonymous pipes. Windows CurrentUser DPAPI
// protects the blob and authenticates the connection/provider/address as entropy.
const DPAPI_SCRIPT = `
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Security
  $p = [Console]::In.ReadToEnd() | ConvertFrom-Json
  $in = [Convert]::FromBase64String($p.data)
  $entropy = [Convert]::FromBase64String($p.entropy)
  $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
  if ($p.protect) {
    $out = [Security.Cryptography.ProtectedData]::Protect($in, $entropy, $scope)
  } else {
    $out = [Security.Cryptography.ProtectedData]::Unprotect($in, $entropy, $scope)
  }
  [Console]::Out.Write([Convert]::ToBase64String($out))
} catch { exit 1 }
`;

function dpapi(protect, data, binding) {
  if (process.platform !== 'win32') fail('SECURE_STORAGE_UNAVAILABLE');
  const command = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(command, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(DPAPI_SCRIPT, 'utf16le').toString('base64')], {
    input: JSON.stringify({ protect, data, entropy: Buffer.from(binding).toString('base64') }),
    encoding: 'utf8', timeout: 5000, windowsHide: true, maxBuffer: 32 * 1024,
  });
  if (result.status !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(result.stdout || '')) fail('SECURE_STORAGE_UNAVAILABLE');
  return result.stdout;
}

const systemVault = {
  seal: (secret, binding) => dpapi(true, Buffer.from(secret).toString('base64'), binding),
  open: (blob, binding) => Buffer.from(dpapi(false, blob, binding), 'base64').toString('utf8'),
};

function secretField(value) {
  return field(value, /^[!-~]{1,2048}$/, 'INVALID_CREDENTIAL');
}

function bindingOf(connection) {
  if (connection.engine !== 'api') {
    return JSON.stringify([connection.id, connection.engine, connection.provider, cliProbeTarget(connection)]);
  }
  return JSON.stringify([connection.id, connection.provider, connection.baseUrl]);
}

export function cliProbeTarget(connection) {
  if (connection.engine === 'dsh' && connection.provider === 'deepseek-official') return 'https://api.deepseek.com/anthropic/v1';
  if (connection.engine === 'codex' && connection.provider === 'codex-cli') return 'https://api.openai.com/v1';
  return '';
}

const empty = () => ({ schema: 1, connections: [], defaults: {}, cli: {}, credentials: {} });

function readFile(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (value.schema !== 1 || !Array.isArray(value.connections) || !value.credentials ||
        !value.defaults || !value.cli) fail('CONFIG_UNREADABLE');
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return empty();
    fail('CONFIG_UNREADABLE');
  }
}

function describe(connection, snapshot) {
  const { credentialRef, ...publicFields } = connection;
  const bound = Boolean(credentialRef && snapshot.credentials[credentialRef]?.binding === bindingOf(connection));
  return { ...publicFields, credentialStatus: connection.mode === 'anonymous' ? 'anonymous' : bound ? 'configured' : 'missing',
    ...(connection.engine !== 'api' ? { probeTarget: cliProbeTarget(connection) } : {}) };
}

function select(snapshot, id) {
  const current = snapshot.connections.find((item) => item.id === id);
  if (!current) fail('CONNECTION_NOT_FOUND');
  return current;
}

function parseDraft(snapshot, input, requireModel = true) {
  assertFields(input, ['id', 'revision', 'engine', 'name', 'provider', 'baseUrl', 'loopback', 'mode', 'model', 'effort', 'secret', 'probeMode']);
  if (!ENGINES.includes(input.engine)) fail('INVALID_ENGINE');
  const current = input.id ? select(snapshot, field(input.id, ID, 'INVALID_INPUT')) : null;
  if (current && (current.engine !== input.engine || current.revision !== input.revision)) fail('STALE_CONFIG');
  const name = field(typeof input.name === 'string' ? input.name.trim() : '', /^[^\p{C}<>]{1,80}$/u, 'INVALID_NAME');
  const effort = input.effort || '';
  if (!EFFORT.includes(effort)) fail('INVALID_EFFORT');
  const model = input.model || '';
  if (model || (requireModel && input.engine !== 'codex')) field(model, IDENTIFIER, 'INVALID_MODEL');
  const provider = input.engine === 'codex' ? 'codex-cli' : field(input.provider, IDENTIFIER, 'INVALID_PROVIDER');
  if (input.engine === 'dsh' && model.includes('::')) fail('INVALID_MODEL');
  const connection = {
    id: current?.id || randomUUID(), revision: (current?.revision || 0) + 1,
    engine: input.engine, name, provider, model, effort, updatedAt: new Date().toISOString(),
  };
  if (input.engine !== 'api') {
    if (input.baseUrl || input.mode || input.loopback || (input.probeMode && input.probeMode !== 'provider-api')) fail('INVALID_INPUT');
    if (!input.probeMode) {
      if (input.secret) fail('INVALID_INPUT');
      return { current, connection };
    }
    if (!cliProbeTarget(connection)) fail('PROBE_PROVIDER_UNSUPPORTED');
    connection.probeMode = input.probeMode;
    if (current?.probeMode === input.probeMode && current.credentialRef && bindingOf(current) === bindingOf(connection)) {
      connection.credentialRef = current.credentialRef;
    }
    const secret = input.secret ? secretField(input.secret) : '';
    if (secret && [name, provider, model].some((value) => value.includes(secret))) fail('INVALID_CREDENTIAL');
    return { current, connection, secret };
  }
  if (input.probeMode) fail('INVALID_INPUT');
  const address = normalizeConnectionUrl(input.baseUrl, input.loopback === true);
  if (!['vault', 'anonymous'].includes(input.mode) || (input.mode === 'anonymous' && !address.loopback)) fail('INVALID_CREDENTIAL_MODE');
  Object.assign(connection, address, { protocol: 'chat-completions', mode: input.mode });
  if (current?.credentialRef && input.mode === 'vault' && bindingOf(current) === bindingOf(connection)) {
    connection.credentialRef = current.credentialRef;
  }
  const secret = input.secret ? secretField(input.secret) : '';
  if (secret && input.mode !== 'vault') fail('INVALID_CREDENTIAL_MODE');
  if (secret && [name, provider, model, connection.baseUrl].some((value) => value.includes(secret))) fail('INVALID_CREDENTIAL');
  return { current, connection, secret };
}

function readBoundKey(snapshot, connection, vault, draftKey = '') {
  const binding = bindingOf(connection);
  if (draftKey) return draftKey;
  if (!connection.credentialRef || !Object.hasOwn(snapshot.credentials, connection.credentialRef)) fail('CREDENTIAL_REQUIRED');
  const record = snapshot.credentials[connection.credentialRef];
  if (!record || record.binding !== binding || !record.blob) fail('CREDENTIAL_REQUIRED');
  const apiKey = secretField(vault.open(record.blob, binding));
  if ([connection.name, connection.provider, connection.model, connection.baseUrl || cliProbeTarget(connection)]
    .some((value) => value.includes(apiKey))) fail('INVALID_CREDENTIAL');
  return apiKey;
}

function resolveApi(snapshot, connection, vault, draftKey = '') {
  if (connection.protocol !== 'chat-completions') fail('INVALID_PROTOCOL');
  const { baseUrl, loopback } = normalizeConnectionUrl(connection.baseUrl, connection.loopback === true);
  if (connection.mode === 'anonymous' && loopback) return { ...connection, baseUrl, apiKey: '' };
  if (connection.mode !== 'vault') fail('INVALID_CREDENTIAL_MODE');
  return { ...connection, baseUrl, apiKey: readBoundKey(snapshot, connection, vault, draftKey) };
}

export function createConnectionStore(dir = connectionDirectory(), { vault = systemVault } = {}) {
  const file = path.join(dir, 'settings.json');
  const read = () => readFile(file);
  const mutate = (edit) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return withMissionLock(dir, 'local-connections', () => {
      const data = read();
      const result = edit(data);
      // Garbage collect only application-owned credential records with no remaining link.
      for (const ref of Object.keys(data.credentials)) {
        if (!data.connections.some((item) => item.credentialRef === ref)) delete data.credentials[ref];
      }
      atomicWriteJson(file, data, { allowInPlaceFallback: false, mode: 0o600 });
      return result;
    });
  };
  return {
    list() {
      const data = read();
      return { connections: data.connections.map((item) => describe(item, data)), defaults: data.defaults,
        codexOverride: Boolean(data.cli.codexPath) };
    },
    save(input, use = false, forgetCredential = false) {
      return mutate((data) => {
        const { current, connection, secret } = parseDraft(data, input);
        if (data.connections.some((item) => item.id !== connection.id && item.engine === connection.engine &&
          item.name.toLowerCase() === connection.name.toLowerCase())) fail('DUPLICATE_NAME');
        if (forgetCredential) delete connection.credentialRef;
        if (secret) {
          const ref = randomUUID();
          const binding = bindingOf(connection);
          data.credentials[ref] = { binding, blob: vault.seal(secret, binding) };
          connection.credentialRef = ref;
        } else if (connection.credentialRef) {
          readBoundKey(data, connection, vault);
        }
        if (use && connection.engine === 'api') resolveApi(data, connection, vault);
        data.connections = [...data.connections.filter((item) => item.id !== current?.id), connection];
        if (use) data.defaults[connection.engine] = connection.id;
        return describe(connection, data);
      });
    },
    remove(id, revision) {
      mutate((data) => {
        const current = select(data, id);
        if (revision !== current.revision) fail('STALE_CONFIG');
        data.connections = data.connections.filter((item) => item.id !== id);
        if (data.defaults[current.engine] === id) delete data.defaults[current.engine];
      });
    },
    use(id, revision) {
      mutate((data) => {
        const current = select(data, id);
        if (revision !== current.revision) fail('STALE_CONFIG');
        if (current.engine === 'api') resolveApi(data, current, vault);
        data.defaults[current.engine] = current.id;
      });
    },
    resolve(engine, id, { model = '', effort = '' } = {}) {
      if (!ENGINES.includes(engine)) fail('INVALID_ENGINE');
      const data = read();
      const selected = id === 'default' ? data.defaults[engine] : id;
      const item = select(data, selected);
      if (item.engine !== engine) fail('INVALID_ENGINE');
      if (model) field(model, IDENTIFIER, 'INVALID_MODEL');
      if (effort && !EFFORT.includes(effort)) fail('INVALID_EFFORT');
      const connection = { ...item, model: model || item.model, effort: effort || item.effort };
      if (engine === 'api') return resolveApi(data, connection, vault);
      return connection;
    },
    resolveDraft(input, requireModel = true) {
      const data = read();
      const { connection, secret } = parseDraft(data, input, requireModel);
      return connection.engine === 'api' ? resolveApi(data, connection, vault, secret) : connection;
    },
    resolveCliProbe(input) {
      const data = read();
      const { connection, secret } = parseDraft(data, input);
      if (connection.engine === 'api' || connection.probeMode !== 'provider-api' || !cliProbeTarget(connection)) {
        fail('PROBE_PROVIDER_UNSUPPORTED');
      }
      if (!connection.model) fail('PROBE_MODEL_REQUIRED');
      return { ...connection, probeTarget: cliProbeTarget(connection), apiKey: readBoundKey(data, connection, vault, secret) };
    },
    resolveCurrentRoute(input) {
      assertFields(input, ['id', 'revision', 'engine', 'provider', 'model', 'effort']);
      const { connection } = parseDraft(read(), { ...input, name: 'Current route' });
      if (connection.engine === 'api') fail('INVALID_ENGINE');
      if (connection.engine === 'dsh' && !/^@huai_xin\/dsh-workbuddy\/(?:cn|intl)$/.test(connection.provider)) {
        fail('WORKBUDDY_ROUTE_REQUIRED');
      }
      return connection;
    },
    isCurrent(id, revision) {
      return !id || read().connections.some((item) => item.id === id && item.revision === revision);
    },
    codexPath() { return read().cli.codexPath || ''; },
    preferences() {
      const prefs = read().preferences;
      const activeEngine = ENGINES.includes(prefs?.activeEngine) ? prefs.activeEngine : 'dsh';
      const permissionMode = PERMISSION_MODES.includes(prefs?.permissionMode) ? prefs.permissionMode : 'read-only';
      return { activeEngine, permissionMode };
    },
    setPreferences(input = {}) {
      assertFields(input, ['activeEngine', 'permissionMode']);
      return mutate((data) => {
        const cur = data.preferences && typeof data.preferences === 'object' ? data.preferences : {};
        const nextEngine = input.activeEngine !== undefined ? input.activeEngine : (cur.activeEngine || 'dsh');
        const nextPerm = input.permissionMode !== undefined ? input.permissionMode : (cur.permissionMode || 'read-only');
        if (!ENGINES.includes(nextEngine)) fail('INVALID_ENGINE');
        if (!PERMISSION_MODES.includes(nextPerm)) fail('INVALID_INPUT');
        data.preferences = { activeEngine: nextEngine, permissionMode: nextPerm };
        return { ...data.preferences };
      });
    },
    setCodexPath(value) {
      let resolved = '';
      if (value) {
        if (typeof value !== 'string' || !path.isAbsolute(value) || /^[/\\]{2}/.test(value)) fail('INVALID_CLI_PATH');
        try {
          resolved = fs.realpathSync(value);
          if (/^[/\\]{2}/.test(resolved) || !/^codex(?:\.exe)?$/i.test(path.basename(resolved)) ||
              !fs.statSync(resolved).isFile()) fail('INVALID_CLI_PATH');
          fs.accessSync(resolved, process.platform === 'win32' ? fs.constants.R_OK : fs.constants.X_OK);
        } catch { fail('INVALID_CLI_PATH'); }
      }
      mutate((data) => { data.cli.codexPath = resolved; });
    },
  };
}

export function resolveLegacyApi({ baseUrl, apiKey, apiKeyEnv, model }) {
  if (apiKey !== undefined || apiKeyEnv !== undefined) fail('MIGRATE_CREDENTIAL');
  if (!baseUrl || !model) fail('CONNECTION_REQUIRED');
  const endpoint = normalizeConnectionUrl(baseUrl, true);
  if (!endpoint.loopback) fail('CONNECTION_REQUIRED');
  return { ...endpoint, apiKey: '', mode: 'anonymous', model, provider: 'openai-api' };
}

/**
 * Safely read non-sensitive WorkBuddy model catalog & enabled lists from ~/.dsh/dsh-workbuddy.
 * Never reads credentials.json or accounts-*.json.
 */
export function discoverWorkBuddyModels(env = process.env) {
  const userHome = env.USERPROFILE || env.HOME || os.homedir();
  const dshHome = env.DSH_HOME || path.join(userHome, '.dsh');
  const wbDir = path.join(dshHome, 'dsh-workbuddy');
  const regions = [];
  for (const regionId of ['cn', 'intl']) {
    const provider = `@huai_xin/dsh-workbuddy/${regionId}`;
    const enabledFile = path.join(wbDir, `enabled-${regionId}.json`);
    const catalogFile = path.join(wbDir, `catalog-${regionId}.json`);
    let enabledIds = [];
    try {
      const parsed = JSON.parse(fs.readFileSync(enabledFile, 'utf8'));
      if (Array.isArray(parsed?.enabled)) {
        enabledIds = parsed.enabled.filter((id) => typeof id === 'string' && IDENTIFIER.test(id));
      }
    } catch {}
    const catalogMap = new Map();
    try {
      const parsed = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
      const list = Array.isArray(parsed) ? parsed : (parsed?.models || parsed?.entries || []);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && typeof item.id === 'string' && IDENTIFIER.test(item.id)) {
            catalogMap.set(item.id, {
              id: item.id,
              name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 80) : item.id,
              credits: typeof item.credits === 'string' ? item.credits.slice(0, 32) : '',
            });
          }
        }
      }
    } catch {}
    const enabledSet = new Set(enabledIds);
    const items = [];
    for (const id of enabledIds) {
      const meta = catalogMap.get(id);
      items.push({ id, name: meta?.name || id, credits: meta?.credits || '', enabled: true });
    }
    for (const [id, meta] of catalogMap.entries()) {
      if (!enabledSet.has(id)) {
        items.push({ id, name: meta.name, credits: meta.credits, enabled: false });
      }
    }
    if (items.length > 0) {
      regions.push({ region: regionId, provider, models: items.slice(0, 60) });
    }
  }
  return regions;
}
