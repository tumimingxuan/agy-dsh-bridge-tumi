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
    resolveWithPreferences(engine, id, { model = '', effort = '' } = {}) {
      if (!ENGINES.includes(engine)) fail('INVALID_ENGINE');
      const data = read();
      const selected = id === 'default' ? data.defaults[engine] : id;
      const item = select(data, selected);
      if (item.engine !== engine) fail('INVALID_ENGINE');
      if (model) field(model, IDENTIFIER, 'INVALID_MODEL');
      if (effort && !EFFORT.includes(effort)) fail('INVALID_EFFORT');
      const base = { ...item, model: model || item.model, effort: effort || item.effort };
      const connection = engine === 'api' ? resolveApi(data, base, vault) : base;
      const prefs = data.preferences;
      const activeEngine = ENGINES.includes(prefs?.activeEngine) ? prefs.activeEngine : 'dsh';
      const permissionMode = PERMISSION_MODES.includes(prefs?.permissionMode) ? prefs.permissionMode : 'read-only';
      return { connection, preferences: { activeEngine, permissionMode } };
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

const MAX_CATALOG_BYTES = 4 * 1024 * 1024;

function readBoundedRegularFile(filePath, rootDir, maxBytes = MAX_CATALOG_BYTES) {
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    const realFile = fs.realpathSync(filePath);
    const realRoot = fs.realpathSync(rootDir);
    const rel = path.relative(realRoot, realFile);
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
    return fs.readFileSync(realFile, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Safely read non-sensitive WorkBuddy model catalog & enabled lists from ~/.dsh/dsh-workbuddy.
 * Enforces regular-file, root containment, and 4 MiB size cap.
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
      const rawEnabled = readBoundedRegularFile(enabledFile, dshHome);
      const parsed = rawEnabled ? JSON.parse(rawEnabled) : null;
      if (Array.isArray(parsed?.enabled)) {
        enabledIds = parsed.enabled.filter((id) => typeof id === 'string' && IDENTIFIER.test(id));
      }
    } catch {}
    const catalogMap = new Map();
    try {
      const rawCatalog = readBoundedRegularFile(catalogFile, dshHome);
      const parsed = rawCatalog ? JSON.parse(rawCatalog) : null;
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

function safeDisplayLabel(raw, fallback) {
  const s = String(raw || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!s || /^(?:sk-|ghp_|gho_|xox|AIza|Bearer\s)/i.test(s)) return fallback;
  return s.slice(0, 80);
}

/**
 * Safely read ALL non-secret models configured in local DeepSeek Harness (`~/.dsh`):
 * - Desktop active default (`agent-default-model` in profiles/desktop/cordis.patch.yml)
 * - WorkBuddy CN/Intl enabled + catalog models (`~/.dsh/dsh-workbuddy/enabled-*.json`, `catalog-*.json`)
 * - Legacy `dsh-connect-workbuddy` entries in `cordis.patch.yml`
 * - Custom providers under `llm-pi-ai` (`providers.<id>.displayName` + `models[].id/name`)
 * - Official models under `llm-deepseek` + built-in native DeepSeek official models
 * Strictly ignores apiKey, token, secret, headers, baseURL, credentials.json, .credentials.yaml, and accounts-*.json.
 */
export function discoverDshCatalog(env = process.env) {
  const userHome = env.USERPROFILE || env.HOME || os.homedir();
  const dshHome = env.DSH_HOME || path.join(userHome, '.dsh');
  const workbuddy = discoverWorkBuddyModels(env);
  const desktopDefault = { provider: '', model: '' };
  const customMap = new Map();
  const officialMap = new Map([
    ['deepseek-flash', { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }],
    ['deepseek-v4-pro', { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' }],
  ]);

  const legacyWb = new Map();
  const profiles = ['desktop', 'headless', 'web'];
  for (const prof of profiles) {
    const patchPath = path.join(dshHome, 'profiles', prof, 'cordis.patch.yml');
    const txt = readBoundedRegularFile(patchPath, dshHome);
    if (!txt) continue;

    let topId = '';
    let piProvider = '';
    let piDisplay = '';
    let curPiModel = null;
    let wbRegion = '';
    let curWbModel = null;
    let curOfficialModel = null;

    for (const ln of txt.split(/\r?\n/)) {
      if (ln.length > 512) continue;
      const topM = /^- id:\s*([^\s#]+)/.exec(ln);
      if (topM) {
        topId = topM[1].trim();
        piProvider = '';
        piDisplay = '';
        curPiModel = null;
        wbRegion = '';
        curWbModel = null;
        curOfficialModel = null;
        continue;
      }

      if (topId === 'agent-default-model' && prof === 'desktop') {
        const pm = /^\s+provider:\s*["']?([^"'\s#]+)["']?/.exec(ln);
        if (pm && IDENTIFIER.test(pm[1])) desktopDefault.provider = pm[1];
        const mm = /^\s+model:\s*["']?([^"'\s#]+)["']?/.exec(ln);
        if (mm && IDENTIFIER.test(mm[1])) desktopDefault.model = mm[1];
        continue;
      }

      if (topId === 'llm-pi-ai') {
        const provM = /^      ([A-Za-z0-9_@./-]+):\s*$/.exec(ln);
        if (provM && IDENTIFIER.test(provM[1])) {
          piProvider = provM[1];
          piDisplay = piProvider;
          curPiModel = null;
          if (!customMap.has(piProvider)) {
            customMap.set(piProvider, { provider: piProvider, displayName: piProvider, models: [] });
          }
          continue;
        }
        const dispM = /^        displayName:\s*["']?([^"'\r\n]+?)["']?\s*$/.exec(ln);
        if (dispM && piProvider && customMap.has(piProvider)) {
          piDisplay = safeDisplayLabel(dispM[1], piProvider);
          customMap.get(piProvider).displayName = piDisplay;
          continue;
        }
        const mId = /^          - id:\s*["']?([^"'\s#]+)["']?/.exec(ln);
        if (mId && piProvider && IDENTIFIER.test(mId[1])) {
          const entry = customMap.get(piProvider);
          if (entry && !entry.models.some((x) => x.id === mId[1])) {
            curPiModel = { id: mId[1], name: mId[1] };
            entry.models.push(curPiModel);
          } else {
            curPiModel = null;
          }
          continue;
        }
        if (curPiModel) {
          const mName = /^            name:\s*["']?([^"'\r\n]+?)["']?\s*$/.exec(ln);
          if (mName) curPiModel.name = safeDisplayLabel(mName[1], curPiModel.id);
        }
        continue;
      }

      if (topId === 'dsh-connect-workbuddy') {
        if (/^      global:\s*$/.test(ln)) { wbRegion = 'workbuddy-global'; curWbModel = null; continue; }
        if (/^      cn:\s*$/.test(ln)) { wbRegion = 'workbuddy'; curWbModel = null; continue; }
        const mId = /^          - id:\s*["']?([^"'\s#]+)["']?/.exec(ln);
        if (mId && wbRegion && IDENTIFIER.test(mId[1])) {
          if (!legacyWb.has(wbRegion)) legacyWb.set(wbRegion, []);
          const arr = legacyWb.get(wbRegion);
          if (!arr.some((x) => x.id === mId[1])) {
            curWbModel = { id: mId[1], name: mId[1], credits: '', enabled: true };
            arr.push(curWbModel);
          } else {
            curWbModel = null;
          }
          continue;
        }
        if (curWbModel) {
          const mName = /^            name:\s*["']?([^"'\r\n]+?)["']?\s*$/.exec(ln);
          if (mName) curWbModel.name = safeDisplayLabel(mName[1], curWbModel.id);
          const cm = /^            creditMultiplier:\s*([0-9.]+)/.exec(ln);
          if (cm) curWbModel.credits = `${cm[1]}x`;
        }
        continue;
      }

      if (topId === 'llm-deepseek') {
        const mId = /^      - id:\s*["']?([^"'\s#]+)["']?/.exec(ln);
        if (mId && IDENTIFIER.test(mId[1])) {
          const existing = officialMap.get(mId[1]) || { id: mId[1], name: mId[1] };
          officialMap.set(mId[1], existing);
          curOfficialModel = existing;
          continue;
        }
        if (curOfficialModel) {
          const mName = /^        name:\s*["']?([^"'\r\n]+?)["']?\s*$/.exec(ln);
          if (mName) curOfficialModel.name = safeDisplayLabel(mName[1], curOfficialModel.id);
        }
      }
    }
  }

  for (const [legacyProv, models] of legacyWb.entries()) {
    if (models.length === 0) continue;
    const region = legacyProv === 'workbuddy' ? 'cn' : 'intl';
    if (!workbuddy.some((w) => w.region === region)) {
      workbuddy.push({ region, provider: legacyProv, models: models.slice(0, 60) });
    }
  }

  const customProviders = [...customMap.values()]
    .filter((p) => p.models.length > 0)
    .map((p) => ({ ...p, models: p.models.slice(0, 60) }));
  const officialModels = [...officialMap.values()].slice(0, 20);
  const wbCount = workbuddy.reduce((sum, r) => sum + (r.models?.length || 0), 0);
  const customCount = customProviders.reduce((sum, p) => sum + (p.models?.length || 0), 0);
  return {
    desktopDefault,
    workbuddy,
    customProviders,
    officialModels,
    totalModels: wbCount + customCount + officialModels.length * 2,
  };
}

/**
 * Safely read non-secret Codex CLI model slugs from ~/.codex/models_cache.json
 * and configured default model name from ~/.codex/config.toml.
 * Never reads auth.json, tokens, or API keys.
 */
export function discoverCodexCatalog(env = process.env) {
  const userHome = env.USERPROFILE || env.HOME || os.homedir();
  const codexHome = env.CODEX_HOME || path.join(userHome, '.codex');
  const models = [];
  const seen = new Set();
  let defaultModel = '';

  try {
    const cfgPath = path.join(codexHome, 'config.toml');
    const stat = fs.statSync(cfgPath);
    if (stat.isFile() && stat.size <= 256 * 1024) {
      const txt = fs.readFileSync(cfgPath, 'utf8');
      const m = /^\s*model\s*=\s*["']([^"'\r\n]+)["']/m.exec(txt);
      if (m && IDENTIFIER.test(m[1])) defaultModel = m[1];
    }
  } catch {}

  try {
    const cachePath = path.join(codexHome, 'models_cache.json');
    const stat = fs.statSync(cachePath);
    if (stat.isFile() && stat.size <= 4 * 1024 * 1024) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      const list = Array.isArray(parsed) ? parsed : (parsed?.models || []);
      if (Array.isArray(list)) {
        for (const item of list) {
          const slug = typeof item === 'string' ? item : (item?.slug || item?.id);
          if (typeof slug === 'string' && IDENTIFIER.test(slug) && !seen.has(slug)) {
            seen.add(slug);
            models.push(slug);
          }
        }
      }
    }
  } catch {}

  if (defaultModel && !seen.has(defaultModel)) {
    models.unshift(defaultModel);
  }
  return { defaultModel, models: models.slice(0, 60) };
}

/**
 * Extract ONLY the single requested provider's subsection from desktop `llm-pi-ai` block.
 * Never copies sibling providers or unrelated blocks.
 */
function extractSinglePiAiProviderYaml(patchTxt, provider) {
  const piBlock = patchTxt.split(/(?=^- id: )/m).find((b) => /^- id:\s*llm-pi-ai\b/.test(b));
  if (!piBlock) return '';
  const lines = piBlock.split(/\r?\n/);
  const escaped = provider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRe = new RegExp(`^      ${escaped}:\\s*$`);
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startRe.test(lines[i])) {
      startIdx = i;
      break;
    }
  }
  if (startIdx === -1) return '';
  const section = [lines[startIdx]];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.trim() === '' || /^\s*#/.test(ln)) continue;
    // Stop at next sibling provider (indent <= 6) or next top-level entry
    if (!/^        /.test(ln)) break;
    section.push(ln);
  }
  if (section.length <= 1) return '';
  return [
    '- id: llm-pi-ai',
    '  name: "@deepseek-ai/dsh-llm-pi-ai"',
    '  config:',
    '    providers:',
    ...section,
  ].join('\n');
}

/**
 * Unified minimal DSH overlay builder shared by runner.mjs and live read-only probe.
 * Copies ONLY the single selected custom provider subsection (never sibling providers).
 */
export function buildDshProviderOverlay({ provider, model, effort = 'high', env = process.env, workBuddyUrl = '' }) {
  const effEffort = effort || 'high';
  if (provider.startsWith('@huai_xin/dsh-workbuddy/')) {
    if (!workBuddyUrl) fail('WORKBUDDY_SOURCE_UNVERIFIED');
    return [
      '- id: authorization',
      '  disabled: false',
      '- id: credentials',
      '  disabled: false',
      '- insert:',
      '    - id: dsh-workbuddy',
      `      name: ${JSON.stringify(workBuddyUrl)}`,
      '      disabled: false',
      '- id: agent-default-model',
      '  config:',
      `    provider: ${JSON.stringify(provider)}`,
      `    model: ${JSON.stringify(model)}`,
      `    reasoningEffort: ${JSON.stringify(effEffort)}`,
      '',
    ].join('\n');
  }
  if (provider === 'deepseek-account') {
    const deskPlat = process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'null';
    return [
      '- id: authorization',
      '  disabled: false',
      '- id: credentials',
      '  disabled: false',
      '- id: deepseek-account',
      '  disabled: false',
      '  config:',
      `    desktopPlatform: ${deskPlat}`,
      '- id: agent-default-model',
      '  config:',
      `    provider: ${JSON.stringify(provider)}`,
      `    model: ${JSON.stringify(model)}`,
      `    reasoningEffort: ${JSON.stringify(effEffort)}`,
      '',
    ].join('\n');
  }
  if (provider && !['deepseek-official', 'chatgpt-siwc'].includes(provider)) {
    const userHome = env.USERPROFILE || env.HOME || os.homedir();
    const dshHome = env.DSH_HOME || path.join(userHome, '.dsh');
    const desktopPatch = path.join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml');
    const patchTxt = readBoundedRegularFile(desktopPatch, dshHome);
    if (patchTxt) {
      const singlePi = extractSinglePiAiProviderYaml(patchTxt, provider);
      if (singlePi) {
        return [
          '- id: authorization',
          '  disabled: false',
          '- id: credentials',
          '  disabled: false',
          singlePi,
          '- id: agent-default-model',
          '  config:',
          `    provider: ${JSON.stringify(provider)}`,
          `    model: ${JSON.stringify(model)}`,
          `    reasoningEffort: ${JSON.stringify(effEffort)}`,
          '',
        ].join('\n');
      }
    }
  }
  return [
    '- id: authorization',
    '  disabled: false',
    '- id: credentials',
    '  disabled: false',
    '- id: agent-default-model',
    '  config:',
    `    provider: ${JSON.stringify(provider)}`,
    `    model: ${JSON.stringify(model)}`,
    `    reasoningEffort: ${JSON.stringify(effEffort)}`,
    '',
  ].join('\n');
}
