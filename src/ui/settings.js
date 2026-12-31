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
  advanced: ['高级：独立官方密钥测试（可选）', 'Advanced: dedicated official key (optional)'],
  officialTest: ['独立官方密钥测试', 'Dedicated official key test'],
  currentRoute: ['当前路由', 'Current route'], currentProbe: ['测试当前路由', 'Test current route'],
  runSimulation: ['运行模拟', 'Run simulation'],
  simulationHint: ['仅使用虚构账号与本机回环服务，不会调用真实路由。', 'Simulation uses fictional accounts and a local loopback service.'],
  currentBlocked: ['受阻 · 未发出请求', 'Blocked · No request sent'],
  confirmCurrentProbe: ['确认测试当前路由', 'Confirm current route test'],
  dismissCurrentProbe: ['返回', 'Go back'],
  profileRemoved: ['临时配置档已清除', 'Temporary profile removed'],
  workbuddyMode: ['使用 DSH 当前配置 · WorkBuddy', 'Use current DSH configuration · WorkBuddy'],
  subscriptionMode: ['使用已登录的 ChatGPT 订阅', 'Use signed-in ChatGPT subscription'],
  chooseWorkBuddy: ['请选择 DSH 中已启用的 WorkBuddy 提供商，并填入该路由的模型 ID。', 'Choose the WorkBuddy provider enabled in DSH and enter its model ID.'],
  workbuddyQuota: ['Bridge 只发起一轮短提示，可能消耗 WorkBuddy 积分。插件可能断流续写、通过同区其他渠道或刷新鉴权后重发、选择同区其他账号，并运行启动定时器。', 'Bridge starts one short turn, which may use WorkBuddy credits. The plugin can continue interrupted streams, resubmit through another gateway in the same region or after refreshing auth, switch accounts in that region, and run startup timers.'],
  codexQuota: ['Bridge 只发起一轮短提示，可能消耗 Codex 订阅额度。CLI 仍可能声明内建工具，读权限不由只读沙箱禁用，CLI 也可能在传输失败后重试。', 'Bridge starts one short turn, which may use Codex subscription allowance. Codex can still declare built-in tools, its read-only sandbox permits reads, and its transport can retry.'],
  directoryRemoved: ['临时目录已清理', 'Temporary directory removed'],
  cancel: ['取消', 'Cancel'], checking: ['检测中…', 'Checking…'], working: ['请求进行中…', 'Request in progress…'],
  edit: ['编辑连接', 'Edit connection'], noSaved: ['还没有保存的连接', 'No saved connections'], default: ['默认', 'Default'],
  missing: ['未配置', 'Missing'], configured: ['已配置', 'Configured'], noCredential: ['匿名，不发送授权头', 'Anonymous, no authorization header'],
  notTested: ['尚未测试', 'Not tested'], login: ['登录状态', 'Login status'], source: ['发现来源', 'Source'],
  version: ['版本', 'Version'], unknown: ['未知', 'Unknown'], notInstalled: ['未安装', 'Not installed'],
  ready: ['已发现 CLI', 'CLI found'], notConfigured: ['未选择配置', 'No saved selection'],
  cliHint: ['当前连接仅支持本地检查。请查看测通条件。', 'Only local checks are available for this connection. Review the probe requirements.'],
  cliProbeRoute: ['使用单独绑定的官方 API 密钥测通', 'Probe with a dedicated official API key'],
  cliProbeKeyHint: ['专用密钥仅用于独立官方 API 测试，无法启用已有账号的测试。', 'The dedicated key tests the official API only. It cannot enable the signed-in account test.'],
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
  normalDispatch: ['正常派单', 'Normal dispatch'],
  settingsRoute: ['设置页测试', 'Settings probe'],
  supportedPath: ['受支持的入口', 'Supported launch path'],
  dshSelection: ['DSH Desktop 或 npm。可在启动 Bridge 的环境中用 DSH_INSTALL_DIR 选择 Desktop，或用 DSH_CMD 选择已审核的入口，然后重新检测。', 'DSH Desktop or npm. Select Desktop with DSH_INSTALL_DIR or a reviewed entry with DSH_CMD in the Bridge launch environment, then rescan.'],
  codexSelection: ['Codex Desktop 内置 CLI 或独立 CLI。可用终端命令 npm run connections -- --select-codex 选择可信路径，然后重新检测。', 'Bundled Codex Desktop CLI or standalone CLI. Run npm run connections -- --select-codex to select a trusted path, then rescan.'],
  'dispatch-dsh': ['WorkBuddy 使用 headless，其他路线由派单参数选择', 'WorkBuddy uses headless. Other routes use the dispatch profile.'],
  'isolated-dsh': ['临时 headless 配置档', 'Temporary headless profile'],
  'dispatch-codex': ['常规 CLI 用户配置', 'Normal CLI user configuration'],
  'isolated-codex': ['临时会话，忽略用户配置', 'Ephemeral session, ignores user configuration'],
  'dsh-home': ['沿用派单的 DSH 环境，登录未知', 'Dispatch DSH environment, sign-in unknown'],
  'codex-home': ['沿用派单的 Codex 环境，登录未知', 'Dispatch Codex environment, sign-in unknown'],
  'workbuddy-environment': ['使用 DSH 主目录内插件，登录未知', 'Uses the plugin in the DSH home, sign-in unknown'],
  'chatgpt-preflight': ['确认后检查 ChatGPT 登录方式', 'Checks for ChatGPT login after confirmation'],
  'explicit-home': ['进程指定主目录', 'Process-selected home'],
  'default-home': ['默认主目录', 'Default home'],
  'explicit-model': ['显式选择时使用该模型 ID', 'Uses the model ID when explicitly selected'],
  'dispatch-default-model': ['由日常配置决定默认模型', 'Normal configuration selects the default model'],
  'isolated-default-model': ['隔离默认模型可能与日常默认不同', 'The isolated default model may differ from the normal default'],
  'custom-unavailable': ['所选路径不可用', 'Selected path unavailable'],
  commandEvidence: ['命令完成', 'Command completion'],
  modelEvidence: ['模型响应', 'Model response'],
  routeEvidence: ['可信路由核实', 'Trusted route verification'],
  billingEvidence: ['计费核实', 'Billing verification'],
  cli_reported_chatgpt: ['CLI 报告 ChatGPT 登录', 'CLI reports ChatGPT sign-in'],
  cli_reported_signed_out: ['CLI 报告未登录', 'CLI reports signed out'],
  cli_reported_other_mode: ['CLI 报告其他认证方式', 'CLI reports a different sign-in mode'],
  not_started: ['未启动模型命令', 'Model command not started'],
  exited_zero: ['正常退出（代码 0）', 'Exited with status 0'],
  failed: ['命令失败', 'Command failed'],
  interrupted: ['命令中断', 'Command interrupted'],
  cli_reported: ['CLI 报告有效终态和短回复，模型身份未知', 'CLI reported a valid terminal event and short reply. Model identity unknown.'],
  simulated: ['仅观察到虚构回复', 'Fictional response observed'],
  fixtureEvidence: ['离线模拟', 'Offline simulation'],
  baseline_entry: ['基准插件入口无法核实', 'Unverified baseline plugin entry'],
  plugin_entry: ['生效插件入口无法核实', 'Unverified effective plugin entry'],
  row_membership: ['生效行增减', 'Effective rows added or removed'],
  row_order: ['生效行顺序', 'Effective row order'],
  plugin_configuration: ['插件设置', 'Plugin settings'],
  route_configuration: ['模型与路由设置', 'Model and routing settings'],
  tool_configuration: ['工具与扩展设置', 'Tool and extension settings'],
  auth_configuration: ['鉴权相关设置', 'Authentication-related settings'],
  runtime_configuration: ['运行与会话设置', 'Runtime and session settings'],
  other_configuration: ['其他生效设置', 'Other effective settings'],
};

const errors = {
  NOT_INSTALLED: ['没有找到可运行的 CLI', 'CLI was not found'],
  CLI_FAILED: ['CLI 未成功完成测通', 'CLI did not finish the probe'],
  PROBE_PROVIDER_UNSUPPORTED: ['当前配置不支持独立官方密钥测试。', 'The dedicated official key test is unavailable for this configuration.'],
  WORKBUDDY_ROUTE_REQUIRED: ['请选择已启用的 WorkBuddy 中国或国际路由。', 'Select the enabled WorkBuddy China or international route.'],
  WORKBUDDY_HOME_PATCH_PRESENT: ['无法验证 DSH 主目录补丁的文件类型或状态。', 'The DSH home patch type or state could not be verified.'],
  WORKBUDDY_LOCAL_CHECK_REQUIRED: ['确认后 DSH 会在本机检查补丁。仅在生效配置与隔离基准完全一致时派发。', 'After confirmation, DSH checks the patch locally. Bridge dispatches only if the effective configuration matches the isolated baseline.'],
  WORKBUDDY_CONFIG_MISMATCH: ['生效配置与隔离基准不同。', 'The effective configuration differs from the isolated baseline.'],
  WORKBUDDY_CONFIG_UNVERIFIED: ['无法安全验证 DSH 生效配置。', 'The effective DSH configuration could not be verified safely.'],
  WORKBUDDY_CONFIG_CHANGED: ['检查期间 DSH 配置发生变化。', 'DSH configuration changed during the check.'],
  WORKBUDDY_SOURCE_UNVERIFIED: ['WorkBuddy 发布包或 DSH 启动入口未通过来源检查。', 'The WorkBuddy package or DSH launcher did not pass source verification.'],
  WORKBUDDY_PLUGIN_OUTSIDE_HOME: ['WorkBuddy 安装联接指向 DSH 主目录之外。', 'The installed WorkBuddy path resolves outside the DSH home.'],
  WORKBUDDY_PLUGIN_MISSING: ['未找到 WorkBuddy 插件或必要入口。', 'The WorkBuddy plugin or its required entry is missing.'],
  WORKBUDDY_PLUGIN_VERSION_UNSUPPORTED: ['WorkBuddy 版本未经本功能审核。', 'The installed WorkBuddy version has not been reviewed for this probe.'],
  WORKBUDDY_PLUGIN_ENTRY_UNVERIFIED: ['无法核实 WorkBuddy 的入口或包声明。', 'The WorkBuddy entry or package declaration could not be verified.'],
  WORKBUDDY_RELEASE_UNVERIFIED: ['无法核实 WorkBuddy 发行文件的完整性。', 'The WorkBuddy release files could not be verified.'],
  WORKBUDDY_CLI_ENTRY_UNSUPPORTED: ['当前 DSH CLI 启动方式不在支持范围内。', 'This DSH CLI launch method is unsupported.'],
  WORKBUDDY_CLI_FILES_UNVERIFIED: ['无法核实 DSH CLI 的安装文件。', 'The DSH CLI installation files could not be verified.'],
  WORKBUDDY_MODEL_ID_REQUIRED: ['只填写所选地区的模型 ID。', 'Enter only the model ID for the selected region.'],
  WORKBUDDY_ENV_OVERRIDE_PRESENT: ['发现 DSH 环境覆盖文件，无法验证 WorkBuddy 路由隔离。', 'A DSH environment file prevents verifying WorkBuddy route isolation.'],
  CODEX_ENV_OVERRIDE_PRESENT: ['发现 Codex 环境覆盖文件，无法验证仅使用订阅端点。', 'A Codex environment file prevents verifying subscription-only routing.'],
  AUTH_MODE_MISMATCH: ['现有鉴权不是 ChatGPT 订阅模式。', 'The active login mode is not ChatGPT subscription auth.'],
  SUBSCRIPTION_AUTH_UNVERIFIED: ['无法安全确认当前 ChatGPT 登录方式。', 'The ChatGPT login mode could not be safely determined.'],
  SUBSCRIPTION_AUTH_STORE_UNVERIFIED: ['无法唯一确认 Codex 当前使用的订阅认证来源。', 'The current Codex subscription credential source could not be uniquely identified.'],
  CONFIRMATION_REQUIRED: ['请先确认本次测试。', 'Confirm this test first.'],
  SIMULATED_OK: ['模拟通过', 'Simulation passed'],
  ROUTE_UNVERIFIED: ['调用成功，路由未核实', 'Call succeeded, route unverified'],
  PLUGIN_DISABLED: ['WorkBuddy 插件不可用或未启用', 'WorkBuddy plugin is unavailable or disabled'],
  CREDITS_EXHAUSTED: ['积分或额度不足', 'Credits or allowance exhausted'],
  MODEL_FORBIDDEN: ['当前账号无权使用该模型', 'The current account cannot use this model'],
  AUTH_EXPIRED: ['账号登录已过期', 'Account sign-in expired'],
  WORKSPACE_CLEANUP_UNVERIFIED: ['临时目录清理未确认', 'Temporary directory cleanup unconfirmed'],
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
  CHECK_REPLAYED: ['此测试请求已使用，请重新点击发起。', 'This test request has already been used. Click to start a new one.'],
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
let lastCurrent;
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

let confirmation;
function invalidate({ models = true } = {}) {
  confirmation = undefined;
  epoch++;
  last = undefined;
  lastCurrent = undefined;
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
  $('cliProbeRouteRow').open = $('cliProbeRoute').checked;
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

function resultText(value) {
  return value ? [tr(value.code === 'WORKBUDDY_SOURCE_UNVERIFIED' && Object.hasOwn(errors, value.sourceReason) ?
    value.sourceReason : value.code), ...(value.configDifferences || []).map(tr),
    value.at ? new Date(value.at).toLocaleString(lang) : '',
    Number.isFinite(value.durationMs) ? value.durationMs + ' ms' : '',
    value.cleanup ? tr(value.cleanup.reason === 'local_request_aborted' ? 'localAborted' :
      value.cleanup.status === 'confirmed' ? 'probeCleanupConfirmed' : 'cleanupWarn') : '',
    value.directoryCleanup ? tr(value.directoryCleanup === 'confirmed' ? 'directoryRemoved' : 'cleanupWarn') : '',
    value.profileCleanup ? tr(value.profileCleanup === 'confirmed' ? 'profileRemoved' : 'cleanupWarn') : '',
  ].filter(Boolean).join(' · ') : tr('notTested');
}

function renderRoute(comparison, hasModel) {
  const sources = {
    'desktop-app': engine === 'dsh' ? 'DSH Desktop' : 'Codex Desktop CLI',
    npm: 'npm', path: 'PATH', 'npm-global': 'npm', 'pnpm-global': 'pnpm', 'bun-global': 'Bun',
    homebrew: 'Homebrew', 'usr-local': 'usr-local', 'local-bin': 'local-bin',
    env: 'CODEX_CMD', configured: 'DSH_CMD', custom: 'Codex CLI', wrapper: tr('ISOLATION_UNAVAILABLE'),
    none: tr('notInstalled'), unknown: tr('unknown'), 'custom-unavailable': tr('custom-unavailable'),
  };
  for (const [key, id] of [['dispatch', 'normalDispatch'], ['settings', 'settingsRoute']]) {
    const side = comparison?.[key];
    const model = side?.model || (hasModel ? 'explicit-model' : engine === 'codex' ?
      (key === 'dispatch' ? 'dispatch-default-model' : 'isolated-default-model') : '');
    $(id).textContent = side ? [sources[side.source] || tr('unknown'), tr('version') + ' ' + (side.version || tr('unknown')),
      tr(side.profile), tr(side.loginContext), side.homeSelection && tr(side.homeSelection), model && tr(model)]
      .filter(Boolean).join(' · ') : tr('unknown');
  }
  $('supportedPath').textContent = comparison ?
    [comparison.supportedVersion, tr(engine === 'dsh' ? 'dshSelection' : 'codexSelection')].join(' · ') : tr('unknown');
}

function renderEvidence(receipt) {
  for (const [key, id] of [['login', 'Login'], ['command', 'Command'], ['modelResponse', 'ModelResponse'],
    ['route', 'Route'], ['billing', 'Billing']]) {
    const value = receipt?.evidence?.[key] || 'unknown';
    $('evidence' + id).textContent = receipt?.evidenceContext === 'simulation' && value !== 'unknown' && value !== 'simulated' ?
      tr('fixtureEvidence') + ' · ' + tr(value) : tr(value);
  }
}

function renderDraft() {
  const api = engine === 'api';
  const item = current();
  const provider = $('provider').value;
  const model = $('model').value;
  const capability = local.get(engine);
  const currentAvailability = capability?.currentRoute;
  const simulation = currentAvailability === 'SIMULATION_AVAILABLE';
  const workBuddyCheck = currentAvailability === 'WORKBUDDY_LOCAL_CHECK_REQUIRED';
  const currentReady = simulation || workBuddyCheck || currentAvailability === 'AVAILABLE';
  const route = cliProbeAddress();
  const cliProbe = capability?.probe === 'AVAILABLE' && Boolean(route);
  const hasProbeKeyMode = !api && Boolean(route) && $('cliProbeRoute').checked;
  const workbuddy = /^@huai_xin\/dsh-workbuddy\/(?:cn|intl)$/.test(provider.trim());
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
  $('cancel').hidden = !pending;
  $('apiProbePanel').hidden = !api && !hasProbeKeyMode;
  $('testHeading').textContent = tr(api ? 'test' : 'officialTest');
  $('currentRoutePanel').hidden = api;
  const compositeWorkBuddyModel = engine === 'dsh' && workbuddy && model.includes('::');
  $('currentProbe').disabled = saving || Boolean(pending) || !currentReady ||
    (engine === 'dsh' && (!workbuddy || !model.trim() || compositeWorkBuddyModel));
  $('currentProbe').textContent = tr(simulation ? 'runSimulation' : 'currentProbe');
  $('currentConfirm').hidden = !currentReady || confirmation !== epoch;
  $('currentTarget').textContent = [tr(engine === 'dsh' ? 'workbuddyMode' : 'subscriptionMode'),
    engine === 'dsh' && workbuddy ? provider : '', model || tr('inherit')].filter(Boolean).join(' · ');
  const currentHint = !currentReady ? (currentAvailability || capability?.error || 'checking') :
    simulation ? 'simulationHint' : engine === 'dsh' ? 'workbuddyQuota' : 'codexQuota';
  $('currentHint').textContent = [tr(currentHint),
    workBuddyCheck ? tr('WORKBUDDY_LOCAL_CHECK_REQUIRED') : '',
    currentReady && engine === 'dsh' && !workbuddy ? tr('chooseWorkBuddy') : '',
    currentReady && compositeWorkBuddyModel ? tr('WORKBUDDY_MODEL_ID_REQUIRED') : ''].filter(Boolean).join(' ');
  $('currentResult').textContent = pending?.kind === 'current-route' ? tr('working') :
    lastCurrent?.request === 'not_sent' ? [resultText(lastCurrent), tr('currentBlocked')].join(' · ') :
      !currentReady && (currentAvailability || capability?.error) ? tr('currentBlocked') : resultText(lastCurrent);
  if (!api) {
    renderRoute(lastCurrent?.comparison || capability?.comparison, model.trim() && model.trim() !== 'default');
    renderEvidence(lastCurrent);
  }
  $('target').textContent = [api ? $('baseUrl').value : (hasProbeKeyMode ? route : provider || engine), model || tr('inherit'),
    ...(engine === 'dsh' && provider ? [tr('cliRoute') + ' ' + tr(provider.startsWith('@huai_xin/dsh-workbuddy/') ? 'plugin' : 'direct')] : [])]
    .filter(Boolean).join(' · ');
  const aboutProbe = !route ? 'PROBE_PROVIDER_UNSUPPORTED' : capability?.probe !== 'AVAILABLE'
    ? capability?.probe || 'cliHint' : !hasProbeKeyMode ? 'PROBE_PROVIDER_UNSUPPORTED'
      : !model ? 'cliProbeModelRequired' : credentialStatus() === 'missing' ? 'CREDENTIAL_REQUIRED' : 'cliProbeHint';
  $('probeHint').textContent = tr(api ? 'apiHint' : aboutProbe) +
    (!api && aboutProbe !== 'cliProbeHint' ? ' ' + tr('cliProbeHint') : '');
  $('result').textContent = pending && pending.kind !== 'current-route' ? tr('working') : resultText(last);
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
  const providerIds = engine === 'dsh' ? ['@huai_xin/dsh-workbuddy/cn', '@huai_xin/dsh-workbuddy/intl',
    'deepseek-official', 'deepseek-account'] : providers.map(([id]) => id);
  $('providers').replaceChildren(...[...new Set([...providerIds, ...items.map((item) => item.provider)])]
    .filter(Boolean).map((id) => new Option(id)));
  if (engine !== 'api') {
    const catalog = engine === 'dsh' && $('provider').value.trim() !== 'deepseek-official' ? [] : local.get(engine)?.models || [];
    const savedModels = items.filter((item) => engine !== 'dsh' || item.provider === $('provider').value.trim())
      .map((item) => item.model).filter(Boolean);
    $('models').replaceChildren(...[...new Set([...catalog, ...savedModels])].map((model) => new Option(model)));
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
  const currentRoute = kind === 'current-route';
  if (saving || pending || (!currentRoute && !$('edit').reportValidity())) return;
  if (!currentRoute && requiresKey() && (forgetCredential || keyWasEdited) && !draftKey()) {
    setResult({ code: 'CREDENTIAL_REQUIRED' });
    return;
  }
  const item = current();
  const data = currentRoute ? {
    ...(item ? { id: item.id, revision: item.revision } : {}),
    engine, model: $('model').value.trim(), effort: $('effort').value,
    ...(engine === 'dsh' ? { provider: $('provider').value.trim() } : {}),
  } : draft();
  const record = (value) => { if (currentRoute) lastCurrent = value; else last = value; };
  const id = crypto.randomUUID();
  const version = epoch;
  const operation = { id, kind, cancelled: false };
  pending = operation;
  record(undefined);
  if (!currentRoute) hideKeyInput();
  renderDraft();
  try {
    const result = await rpc({ op: kind, draft: data, id, ...(currentRoute ? { confirmed: true } : {}) });
    if (epoch !== version || result.id !== id || result.engine !== data.engine ||
        result.revision !== (data.revision || 0)) return;
    if (operation.cancelled && result.code !== 'CANCELLED') {
      record(cancelledWithoutEvidence());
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
    record(result);
  } catch (error) {
    if (epoch === version) record(operation.cancelled ? cancelledWithoutEvidence() : { code: error.message });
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
$('currentProbe').addEventListener('click', () => {
  confirmation = epoch;
  renderDraft();
  $('confirmCurrentProbe').focus();
});
$('confirmCurrentProbe').addEventListener('click', () => {
  if (confirmation !== epoch || $('currentProbe').disabled) return;
  confirmation = undefined;
  void request('current-route');
});
$('dismissCurrentProbe').addEventListener('click', () => {
  confirmation = undefined;
  renderDraft();
  $('currentProbe').focus();
});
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
