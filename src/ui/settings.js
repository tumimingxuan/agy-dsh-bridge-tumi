const $ = (id) => document.getElementById(id);
const labels = {
  title: ['连接设置', 'Connections'], access: ['本机设置会话码', 'Local settings session code'],
  accessHint: ['输入运行 npm run connections 的本机终端显示的会话码。', 'Enter the code shown in the local terminal running npm run connections.'],
  unlock: ['解锁', 'Unlock'], check: ['本地检查', 'Local check'], rescan: ['重新检测', 'Rescan'],
  restore: ['恢复自动发现', 'Restore autodetection'], saved: ['已保存连接', 'Saved connections'], new: ['新增连接', 'New connection'],
  name: ['连接名称', 'Connection name'], provider: ['服务商 ID', 'Provider ID'], presets: ['服务商预设', 'Provider preset'],
  protocol: ['协议', 'Protocol'], address: ['服务地址', 'Service address'], loopback: ['明确使用本机回环地址', 'Allow this loopback address'],
  credential: ['凭据方式', 'Credential mode'], vault: ['系统安全存储', 'System secure storage'], anonymous: ['本机无密钥', 'Anonymous loopback'],
  credentialStatus: ['凭据状态', 'Credential status'], editSecret: ['在本机设置或替换密钥', 'Set or replace key locally'],
  forgetSecret: ['移除密钥', 'Remove key'], model: ['模型 ID', 'Model ID'], effort: ['推理强度', 'Reasoning effort'],
  inherit: ['跟随配置', 'Follow engine configuration'], save: ['仅保存', 'Save only'], saveUse: ['保存并选用', 'Save and select'],
  makeDefault: ['设为默认', 'Make default'], discard: ['放弃修改', 'Discard edits'], remove: ['删除', 'Delete'],
  test: ['模型测通', 'Model probe'], models: ['拉取模型列表', 'Fetch models'], probe: ['测试当前配置', 'Test current configuration'],
  cancel: ['取消', 'Cancel'], checking: ['检测中…', 'Checking…'], working: ['请求进行中…', 'Request in progress…'],
  edit: ['编辑连接', 'Edit connection'], noSaved: ['还没有保存的连接', 'No saved connections'], default: ['默认', 'Default'],
  missing: ['未配置', 'Missing'], configured: ['已配置', 'Configured'], noCredential: ['匿名，不发送授权头', 'Anonymous, no authorization header'],
  notTested: ['尚未测试', 'Not tested'], login: ['登录状态', 'Login status'], source: ['发现来源', 'Source'],
  version: ['版本', 'Version'], unknown: ['未知', 'Unknown'], notInstalled: ['未安装', 'Not installed'],
  ready: ['已发现 CLI', 'CLI found'], notConfigured: ['未选择配置', 'No saved selection'],
  cliHint: ['当前连接仅支持本地检查。请查看测通条件。', 'Only local checks are available for this connection. Review the probe requirements.'],
  cliProbeRoute: ['使用单独绑定的官方 API 密钥测通', 'Probe with a dedicated official API key'],
  cliProbeKeyHint: ['只使用本连接的专用 API 密钥。现有 CLI 登录和正式任务配置不变。', 'This probe uses a dedicated key for this connection. It leaves CLI sign-in and task configuration as configured.'],
  cliProbeModelRequired: ['请选择明确的模型 ID 以测通。正式任务仍可跟随 CLI 模型配置。', 'Choose an explicit model ID for a probe. Tasks can still follow the CLI model configuration.'],
  probeCleanupConfirmed: ['已确认所属进程树停止', 'Owned process tree stopped'],
  pathHint: ['终端运行 npm run connections -- --select-codex 选择可信的本机二进制文件。', 'Run npm run connections -- --select-codex in your terminal to choose a trusted local binary.'],
  apiHint: ['测试会向上方目标发送一次固定短提示，可能产生调用费用。拉取列表也会联网。', 'Testing sends one fixed short prompt to the target above and may incur charges. Fetching models also contacts the provider.'],
  savedOk: ['连接已保存', 'Connection saved'], removed: ['连接已删除', 'Connection deleted'], selected: ['默认连接已更新', 'Default connection updated'],
  promptDelete: ['再次点击以确认删除', 'Click again to confirm deletion'], localReady: ['配置完整', 'Configuration complete'],
  localNeedsInput: ['请填写地址和模型，并检查凭据绑定', 'Enter an address and model, and check the credential binding'],
  modelFetched: ['已拉取列表，可选择或手填模型', 'Model list fetched. Select or type a model ID'],
  switchDiscarded: ['已放弃草稿修改', 'Draft edits discarded'], dirty: ['当前改动尚未保存', 'Unsaved edits'],
  resetOk: ['已恢复自动发现', 'Autodetection restored'], cliProbeHint: ['测试发送一次固定短提示，可能产生调用费用。', 'Testing sends one fixed short prompt and may incur charges.'],
  cliRoute: ['路由', 'Route'], plugin: ['插件', 'Plugin'], direct: ['直连', 'Direct'], copyId: ['AGY 派单参数', 'AGY dispatch arguments'],
  keySave: ['新密钥待提交', 'New key pending'], cleanup: ['清理', 'Cleanup'], cleanupWarn: ['清理未确认', 'Cleanup unconfirmed'],
  keyExpired: ['草稿密钥已过期，请重新输入', 'Draft key expired. Enter it again'],
  localAborted: ['本机请求已中止', 'Local request aborted'],
};

const errors = {
  NOT_INSTALLED: ['没有找到可运行的 CLI', 'CLI was not found'],
  CLI_FAILED: ['CLI 未成功完成测通', 'CLI did not finish the probe'],
  PROBE_PROVIDER_UNSUPPORTED: ['账号登录或插件路由仅支持本地检查。测通需受支持的直连配置和专用密钥。', 'Account sign-in and plugin routes support local checks. Probing needs a supported direct route and dedicated key.'],
  PROBE_VERSION_UNVERIFIED: ['该 CLI 版本的隔离能力未经验证。可用受支持版本后重扫。', 'Probe isolation is unverified for this CLI version. Use a supported version and rescan.'],
  PROBE_POLICY_UNVERIFIED: ['本机有托管策略或无法确认策略状态。此环境仅提供本地检查。', 'Managed policy is present or its status cannot be confirmed. This environment supports local checks only.'],
  PROBE_PROFILE_UNVERIFIED: ['DSH 的默认组合与已复核版本不同，当前仅提供本地检查。', 'The DSH profile differs from the reviewed bundle. Only local checks are available.'],
  PROBE_MODEL_UNVERIFIED: ['DSH 测通仅支持该版本已复核的直连模型，其他模型仍可用于正式任务。', 'The DSH probe supports reviewed direct models. Other model IDs remain usable for tasks.'],
  PROBE_MODEL_REQUIRED: ['请先为测通指定模型 ID。', 'Select an explicit model ID for probing.'],

  OK: ['测通成功', 'Probe succeeded'], CANCELLED: ['已取消', 'Cancelled'], TIMED_OUT: ['等待超时', 'Timed out'],
  NOT_LOGGED_IN: ['CLI 未登录', 'CLI is signed out'], START_FAILED: ['CLI 启动失败', 'CLI failed to start'],
  VERSION_UNAVAILABLE: ['无法读取 CLI 版本', 'CLI version unavailable'],
  ACCESS_REQUIRED: ['会话码无效或设置服务已重启', 'Invalid session code or settings service restarted'],
  CREDENTIAL_REQUIRED: ['请为此服务商及地址重新绑定密钥', 'Bind a key for this provider and address'],
  SECURE_STORAGE_UNAVAILABLE: ['系统安全存储不可用或无法解密', 'System secure storage unavailable or unable to decrypt'],
  HTTPS_OR_LOOPBACK_REQUIRED: ['请使用 HTTPS 或明确选择本机回环地址', 'Use HTTPS or explicitly allow a loopback address'],
  INVALID_ADDRESS: ['服务地址无效', 'Invalid service address'], INVALID_MODEL: ['模型 ID 无效', 'Invalid model ID'],
  INVALID_NAME: ['连接名称无效', 'Invalid connection name'], INVALID_PROVIDER: ['服务商 ID 无效', 'Invalid provider ID'],
  INVALID_CREDENTIAL_MODE: ['匿名模式仅适用于本机回环地址', 'Anonymous mode is only available for loopback addresses'],
  INVALID_CREDENTIAL: ['密钥格式或绑定无效', 'Invalid key or credential binding'],
  DUPLICATE_NAME: ['同一引擎已有重名连接', 'A connection with that name exists for this engine'],
  STALE_CONFIG: ['连接已在另一处更新，请重新加载', 'Connection changed elsewhere. Reload and try again'],
  CONNECTION_NOT_FOUND: ['连接不存在', 'Connection not found'], AUTH_FAILED: ['鉴权失败', 'Authentication failed'],
  MODEL_NOT_FOUND: ['模型或端点不存在', 'Model or endpoint not found'], RATE_LIMITED: ['服务限流', 'Provider rate limited'],
  EMPTY_REPLY: ['空回复', 'Empty response'], PROTOCOL_ERROR: ['协议异常或流式传输中断', 'Protocol error or interrupted stream'],
  RESPONSE_LIMIT: ['响应超过限制', 'Response exceeded the limit'], REDIRECT_REJECTED: ['服务重定向已拒绝', 'Provider redirect rejected'],
  MODELS_UNAVAILABLE: ['模型列表不可用，可手填模型 ID', 'Model list unavailable. Enter a model ID manually'],
  NETWORK_ERROR: ['连接失败，请检查目标服务', 'Connection failed. Check the target service'],
  HTTP_FAILED: ['服务拒绝了请求', 'Provider rejected the request'], CHECK_BUSY: ['已有请求正在运行', 'A request is already running'],
  ISOLATION_UNAVAILABLE: ['无法隔离 CLI 测试', 'CLI probe isolation unavailable'],
  CONFIG_UNREADABLE: ['无法读取配置文件', 'Settings file unreadable'],
  SETTINGS_UNAVAILABLE: ['本机设置服务不可用', 'Local settings service unavailable'],
};

const providers = [
  ['deepseek', 'DeepSeek', 'https://api.deepseek.com/v1'],
  ['openai', 'OpenAI', 'https://api.openai.com/v1'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1'],
  ['siliconflow', 'SiliconFlow / 硅基流动', 'https://api.siliconflow.cn/v1'],
  ['ollama', 'Ollama', 'http://127.0.0.1:11434/v1', true],
  ['lmstudio', 'LM Studio', 'http://127.0.0.1:1234/v1', true],
];
const [initialEngine, initialLang] = location.hash.slice(1).split('-');
const allowedEngines = ['dsh', 'codex', 'api'];
let engine = allowedEngines.includes(initialEngine) ? initialEngine : 'dsh';
let lang = initialLang === 'en' ? 'en' : 'zh';
let access = '';
let snapshot;
let selected;
let dirty = false;
let deleting = false;
let epoch = 0;
let pending;
let saving = false;
let last;
let apiHealth;
let forgetCredential = false;
let stagedKey;
let keyWasEdited = false;
let keyTimer;
const DRAFT_KEY_LIFETIME = 10 * 60 * 1000;
let feedbackCode = '';
const local = new Map();

function tr(key) { return (labels[key] || errors[key] || errors.SETTINGS_UNAVAILABLE)[lang === 'en' ? 1 : 0]; }

async function rpc(body, token = access) {
  let response;
  try {
    response = await fetch('/settings', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-access': token },
      body: JSON.stringify(body), redirect: 'error', cache: 'no-store',
    });
  } catch { throw new Error('SETTINGS_UNAVAILABLE'); }
  const result = await response.json();
  if (!response.ok) throw new Error(result.code);
  return result;
}

function feedback(code) {
  feedbackCode = code;
  $('feedback').textContent = code ? tr(code) : '';
}

function hideKeyInput() {
  $('secret').value = '';
  $('secretRow').hidden = true;
}

function clearDraftKey() {
  clearTimeout(keyTimer);
  stagedKey = undefined;
  hideKeyInput();
}

function keyBinding() {
  const item = current();
  return JSON.stringify([engine, item?.id, item?.revision, $('provider').value.trim(),
    engine === 'api' ? [$('baseUrl').value.trim(), $('loopback').checked, $('mode').value]
      : [cliProbeAddress(), $('cliProbeRoute').checked]]);
}

function draftKey() {
  if (stagedKey && (stagedKey.expires <= Date.now() || stagedKey.binding !== keyBinding())) {
    clearDraftKey();
    invalidate();
  }
  return stagedKey?.value || '';
}

function stageKey(value) {
  keyWasEdited = true;
  clearTimeout(keyTimer);
  stagedKey = value ? { value, binding: keyBinding(), expires: Date.now() + DRAFT_KEY_LIFETIME } : undefined;
  if (!stagedKey) return;
  forgetCredential = false;
  keyTimer = setTimeout(() => {
    clearDraftKey();
    invalidate();
    feedback('keyExpired');
    renderDraft();
  }, DRAFT_KEY_LIFETIME);
}

function requiresKey() {
  return engine === 'api' ? $('mode').value === 'vault' : Boolean(cliProbeAddress() && $('cliProbeRoute').checked);
}

function cancel() {
  if (pending && !pending.cancelled) {
    pending.cancelled = true;
    rpc({ op: 'cancel', id: pending.id }).catch(() => {});
  }
}

function invalidate({ models = true } = {}) {
  epoch++;
  last = undefined;
  apiHealth = undefined;
  if (models && engine === 'api') $('models').replaceChildren();
  cancel();
}

function current() {
  return snapshot?.connections.find((item) => item.id === selected);
}

function startEdit(item) {
  if (saving) return;
  invalidate();
  selected = item?.id;
  dirty = false;
  deleting = false;
  forgetCredential = false;
  keyWasEdited = false;
  clearDraftKey();
  for (const key of ['name', 'provider', 'baseUrl', 'model', 'effort']) $(key).value = item?.[key] || '';
  $('mode').value = item?.mode || 'vault';
  $('cliProbeRoute').checked = item?.probeMode === 'provider-api';
  $('loopback').checked = item?.loopback || false;
  $('preset').value = '';
  feedback('');
  render();
}

function normalizedDraftAddress() {
  try {
    const url = new URL($('baseUrl').value.trim());
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    return url.origin + (url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models|responses)$/, '') || '/v1');
  } catch { return ''; }
}

function cliProbeAddress() {
  if (engine === 'codex') return 'https://api.openai.com/v1/responses';
  if (engine === 'dsh' && $('provider').value.trim() === 'deepseek-official') return 'https://api.deepseek.com/anthropic/v1/messages';
  return '';
}

function credentialStatus() {
  if (engine === 'api' && $('mode').value === 'anonymous') return 'noCredential';
  if (draftKey()) return 'keySave';
  if (keyWasEdited) return 'missing';
  const item = current();
  if (!item || item.credentialStatus !== 'configured' || forgetCredential) return 'missing';
  if (engine !== 'api') {
    return $('cliProbeRoute').checked && item.probeMode === 'provider-api' &&
      (engine === 'codex' || item.provider === $('provider').value.trim()) ? 'configured' : 'missing';
  }
  return item.provider === $('provider').value && item.baseUrl === normalizedDraftAddress() &&
    item.loopback === $('loopback').checked ? 'configured' : 'missing';
}

function renderHealth() {
  const value = local.get(engine);
  if (engine === 'api') {
    $('healthText').textContent = tr(apiHealth ||
      ($('baseUrl').value && $('model').value && credentialStatus() !== 'missing' ? 'localReady' : 'localNeedsInput'));
  } else if (!value) {
    $('healthText').textContent = tr('checking');
  } else if (value.error) {
    $('healthText').textContent = tr(value.error);
  } else if (!value.installed) {
    $('healthText').textContent = tr('notInstalled');
  } else {
    const info = [tr('ready'), value.check ? tr(value.check) : tr('version') + ' ' + (value.version || tr('unknown')),
      tr('source') + ' ' + value.source, current() ? current().name : tr('notConfigured')];
    if (engine === 'codex') info.push(tr('login') + ' ' + (value.login === 'UNKNOWN' ? tr('unknown') : tr(value.login)));
    $('healthText').textContent = info.join(' · ');
  }
}

function renderDraft() {
  const api = engine === 'api';
  const item = current();
  const provider = $('provider').value;
  const model = $('model').value;
  const capability = local.get(engine);
  const route = cliProbeAddress();
  const cliProbe = capability?.probe === 'AVAILABLE' && Boolean(route);
  const hasProbeKeyMode = !api && Boolean(route) && $('cliProbeRoute').checked;
  $('editHeading').textContent = tr(item ? 'edit' : 'new');
  $('apiFields').hidden = !api;
  $('providerRow').hidden = engine === 'codex';
  $('cliProbeRouteRow').hidden = api || !route;
  $('cliProbeAddress').hidden = !hasProbeKeyMode;
  $('cliProbeAddress').textContent = tr('cliProbeKeyHint');
  $('credentialState').hidden = !api && !hasProbeKeyMode;
  $('credentialControls').hidden = !hasProbeKeyMode && (!api || $('mode').value === 'anonymous');
  $('credentialStatus').textContent = tr(credentialStatus());
  $('forgetSecret').hidden = !keyWasEdited && item?.credentialStatus !== 'configured';
  $('editSecret').hidden = !$('secretRow').hidden;
  $('edit').inert = saving;
  $('delete').disabled = !item || Boolean(pending) || saving;
  $('use').disabled = !item || dirty || snapshot?.defaults[engine] === item.id || Boolean(pending) || saving;
  $('discard').disabled = !dirty || saving;
  $('save').disabled = Boolean(pending) || saving;
  $('saveUse').disabled = Boolean(pending) || saving;
  $('restore').disabled = Boolean(pending) || saving;
  $('inspect').disabled = saving;
  $('restore').hidden = engine !== 'codex' || !snapshot?.codexOverride;
  $('pathHint').hidden = engine !== 'codex';
  $('pathHint').textContent = tr('pathHint');
  $('command').textContent = item ? tr('copyId') + '  --engine ' + engine + ' --connection ' + item.id : '';
  $('probe').disabled = saving || Boolean(pending) || (!api && (!cliProbe || !hasProbeKeyMode || !model || credentialStatus() === 'missing'));
  $('modelsBtn').hidden = !api;
  $('modelsBtn').disabled = Boolean(pending) || saving;
  $('cancel').disabled = !pending;
  $('target').textContent = [api ? $('baseUrl').value : (hasProbeKeyMode ? route : provider || engine), model || tr('inherit'),
    ...(engine === 'dsh' && provider ? [tr('cliRoute') + ' ' + tr(provider.startsWith('@huai_xin/dsh-workbuddy/') ? 'plugin' : 'direct')] : [])]
    .filter(Boolean).join(' · ');
  const aboutProbe = !route ? 'PROBE_PROVIDER_UNSUPPORTED' : capability?.probe !== 'AVAILABLE'
    ? capability?.probe || 'cliHint' : !hasProbeKeyMode ? 'PROBE_PROVIDER_UNSUPPORTED'
      : !model ? 'cliProbeModelRequired' : credentialStatus() === 'missing' ? 'CREDENTIAL_REQUIRED' : 'cliProbeHint';
  $('probeHint').textContent = tr(api ? 'apiHint' : aboutProbe) +
    (!api && aboutProbe !== 'cliProbeHint' ? ' ' + tr('cliProbeHint') : '');
  $('result').textContent = pending ? tr('working') : last ?
    [tr(last.code), last.at ? new Date(last.at).toLocaleString(lang) : '', Number.isFinite(last.durationMs) ? last.durationMs + ' ms' : '',
      last.cleanup ? tr(last.cleanup.reason === 'local_request_aborted' ? 'localAborted' :
        last.cleanup.status === 'confirmed' ? 'probeCleanupConfirmed' : 'cleanupWarn') : ''].filter(Boolean).join(' · ') : tr('notTested');
  renderHealth();
}

function render() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = tr('title') + ' · DSH Bridge';
  $('language').textContent = lang === 'zh' ? 'EN' : '中文';
  $('tabs').setAttribute('aria-label', tr('title'));
  document.querySelectorAll('[data-text]').forEach((node) => { node.textContent = tr(node.dataset.text); });
  for (const tab of $('tabs').querySelectorAll('[role=tab]')) {
    const active = tab.dataset.tab === engine;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  $('editor').setAttribute('aria-labelledby', engine + 'Tab');
  const items = snapshot?.connections.filter((item) => item.engine === engine) || [];
  const providerIds = engine === 'dsh' ? ['deepseek-official', 'deepseek-account'] : providers.map(([id]) => id);
  $('providers').replaceChildren(...[...new Set([...providerIds, ...items.map((item) => item.provider)])]
    .filter(Boolean).map((id) => new Option(id)));
  if (engine !== 'api') {
    const catalog = engine === 'dsh' && $('provider').value.trim() !== 'deepseek-official' ? [] : local.get(engine)?.models || [];
    $('models').replaceChildren(...[...new Set([...catalog, ...items.map((item) => item.model).filter(Boolean)])].map((model) => new Option(model)));
  }
  $('list').replaceChildren(...items.map((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.name + (snapshot.defaults[engine] === item.id ? ' · ' + tr('default') : '');
    if (item.id === selected) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => startEdit(item));
    return button;
  }));
  if (!items.length) $('list').textContent = tr('noSaved');
  $('preset').options[0].textContent = lang === 'en' ? 'Custom' : '自定义';
  feedback(feedbackCode);
  renderDraft();
}

function draft() {
  const item = current();
  const data = {
    ...(item ? { id: item.id, revision: item.revision } : {}),
    engine, name: $('name').value.trim(), model: $('model').value.trim(), effort: $('effort').value,
  };
  if (engine !== 'codex') data.provider = $('provider').value.trim();
  if (engine === 'api') Object.assign(data, {
    baseUrl: $('baseUrl').value.trim(), loopback: $('loopback').checked,
    mode: $('mode').value, secret: requiresKey() ? draftKey() : '',
  });
  else if (cliProbeAddress() && $('cliProbeRoute').checked) Object.assign(data, {
    probeMode: 'provider-api', secret: draftKey(),
  });
  return data;
}

async function inspect() {
  const tab = engine;
  if (tab === 'api') {
    const missingKey = requiresKey() && (forgetCredential || keyWasEdited) && !draftKey();
    const version = epoch;
    let result = 'localReady';
    if (missingKey) result = 'CREDENTIAL_REQUIRED';
    else {
      const data = draft();
      hideKeyInput();
      renderDraft();
      try { await rpc({ op: 'validate', draft: data }); }
      catch (error) { result = error.message; }
    }
    if (version === epoch) { apiHealth = result; renderDraft(); }
    return;
  }
  try { local.set(tab, await rpc({ op: 'inspect', engine: tab })); }
  catch (error) { local.set(tab, { error: error.message }); }
  render();
}

function switchTab(next) {
  if (saving) return;
  engine = next;
  startEdit(snapshot.connections.find((item) => item.id === snapshot.defaults[engine]));
  if (engine !== 'api' && !local.has(engine)) void inspect();
}

function editChanged(event) {
  const field = event?.target?.id;
  invalidate({ models: !['name', 'model', 'effort'].includes(field) });
  dirty = true;
  deleting = false;
  if (field === 'secret') stageKey($('secret').value);
  if (['baseUrl', 'provider', 'loopback', 'mode', 'cliProbeRoute'].includes(field)) clearDraftKey();
  if (engine === 'dsh' && !cliProbeAddress()) $('cliProbeRoute').checked = false;
  feedback('dirty');
  if (field === 'provider' && engine === 'dsh') render();
  else renderDraft();
}

async function request(kind) {
  if (saving || pending || !$('edit').reportValidity()) return;
  if (requiresKey() && (forgetCredential || keyWasEdited) && !draftKey()) {
    setResult({ code: 'CREDENTIAL_REQUIRED' });
    return;
  }
  const data = draft();
  const id = crypto.randomUUID();
  const version = epoch;
  const operation = { id, cancelled: false };
  pending = operation;
  last = undefined;
  hideKeyInput();
  renderDraft();
  try {
    const result = await rpc({ op: kind, draft: data, id });
    if (epoch !== version || result.id !== id || result.revision !== (data.revision || 0)) return;
    if (operation.cancelled && result.code !== 'CANCELLED') {
      last = cancelledWithoutEvidence();
      return;
    }
    if (result.models) {
      $('models').replaceChildren(...result.models.map((model) => {
        const option = document.createElement('option');
        option.value = model;
        return option;
      }));
      result.code = 'modelFetched';
    }
    last = result;
  } catch (error) {
    if (epoch === version) last = operation.cancelled ? cancelledWithoutEvidence() : { code: error.message };
  } finally {
    if (pending === operation) pending = undefined;
    renderDraft();
  }
}

function cancelledWithoutEvidence() {
  return { code: 'CANCELLED', cleanup: { status: 'unknown' } };
}

function setResult(result) { last = result; renderDraft(); }

$('language').addEventListener('click', () => { lang = lang === 'en' ? 'zh' : 'en'; render(); });
$('unlockForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = $('access').value.trim();
  $('access').value = '';
  try {
    snapshot = await rpc({ op: 'list' }, token);
    access = token;
    $('unlock').hidden = true;
    $('settings').hidden = false;
    switchTab(engine);
    $(engine + 'Tab').focus();
  } catch (error) { $('unlockStatus').textContent = tr(error.message); }
});
$('tabs').addEventListener('click', (event) => {
  if (event.target.dataset.tab && event.target.dataset.tab !== engine) switchTab(event.target.dataset.tab);
});
$('tabs').addEventListener('keydown', (event) => {
  const index = allowedEngines.indexOf(engine);
  const next = { Home: 0, End: 2, ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3 }[event.key];
  if (Number.isInteger(next)) {
    event.preventDefault();
    switchTab(allowedEngines[next]);
    $(engine + 'Tab').focus();
  }
});
$('new').addEventListener('click', () => { startEdit(); $('name').focus(); });
$('discard').addEventListener('click', () => { startEdit(current()); feedback('switchDiscarded'); });
$('inspect').addEventListener('click', () => { local.delete(engine); renderHealth(); void inspect(); });
$('restore').addEventListener('click', async () => {
  if (pending || saving) return;
  clearDraftKey();
  invalidate();
  await changeSaved('reset-codex-path', 'resetOk');
  await inspect();
});
$('editSecret').addEventListener('click', () => { $('secretRow').hidden = false; renderDraft(); $('secret').focus(); });
$('forgetSecret').addEventListener('click', () => {
  clearDraftKey();
  keyWasEdited = false;
  forgetCredential = true;
  editChanged();
});
$('modelsBtn').addEventListener('click', () => { void request('models'); });
$('probe').addEventListener('click', () => { void request('probe'); });
$('cancel').addEventListener('click', cancel);
$('edit').addEventListener('input', (event) => { if (event.target.id !== 'preset') editChanged(event); });
$('preset').addEventListener('change', () => {
  const preset = providers.find(([value]) => value === $('preset').value);
  if (!preset) return;
  $('provider').value = preset[0];
  $('baseUrl').value = preset[2];
  $('loopback').checked = Boolean(preset[3]);
  $('mode').value = preset[3] ? 'anonymous' : 'vault';
  clearDraftKey();
  editChanged();
});
$('edit').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving || pending) return;
  if (requiresKey() && keyWasEdited && !draftKey() && !forgetCredential) {
    feedback('CREDENTIAL_REQUIRED');
    renderDraft();
    return;
  }
  const data = draft();
  const use = event.submitter?.id === 'saveUse';
  const forgotten = forgetCredential;
  const token = access;
  saving = true;
  invalidate();
  hideKeyInput();
  renderDraft();
  try {
    const saved = await rpc({ op: 'save', draft: data, use, forgetCredential: forgotten }, token);
    if (access !== token) return;
    snapshot.connections = [...snapshot.connections.filter((item) => item.id !== saved.id), saved];
    if (use) snapshot.defaults[saved.engine] = saved.id;
    saving = false;
    startEdit(saved);
    feedback(use ? 'selected' : 'savedOk');
  } catch (error) {
    if (access === token) feedback(error.message);
  } finally {
    if (access === token) {
      saving = false;
      renderDraft();
    }
  }
});
async function changeSaved(op, message) {
  if (saving || pending) return;
  const item = current();
  const token = access;
  saving = true;
  renderDraft();
  try {
    const updated = await rpc(op === 'reset-codex-path' ? { op } : { op, id: item.id, revision: item.revision }, token);
    if (access !== token) return;
    snapshot = updated;
    saving = false;
    if (op === 'delete') startEdit();
    feedback(message);
    render();
  } catch (error) {
    if (access === token) feedback(error.message);
  } finally {
    if (access === token) { saving = false; renderDraft(); }
  }
}

$('use').addEventListener('click', () => changeSaved('use', 'selected'));
$('delete').addEventListener('click', async () => {
  if (!deleting) { deleting = true; feedback('promptDelete'); return; }
  await changeSaved('delete', 'removed');
});
window.addEventListener('pagehide', () => {
  if (pending) fetch('/settings', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-access': access },
    body: JSON.stringify({ op: 'cancel', id: pending.id }), keepalive: true,
  }).catch(() => {});
  access = '';
  epoch++;
  pending = undefined;
  saving = false;
  clearDraftKey();
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  snapshot = undefined;
  local.clear();
  startEdit();
  $('settings').hidden = true;
  $('unlock').hidden = false;
});

$('preset').add(new Option('', ''));
for (const [id, label] of providers) {
  $('preset').add(new Option(label, id));
}
render();
