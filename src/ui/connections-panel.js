// In-panel Subagent & Connections workbench (AGY Beautify + AGY-Context inspired)
// Communicates exclusively via app-only MCP tool `bridge_connections_action` (invisible to LLM).

const API_PRESETS = [
  {
    key: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    loopback: false,
    mode: 'vault',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    key: 'openai',
    label: 'OpenAI',
    name: 'OpenAI',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    loopback: false,
    mode: 'vault',
    models: ['gpt-5.4', 'gpt-5.4-mini', 'gpt-4.1', 'o4-mini'],
  },
  {
    key: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    provider: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    loopback: false,
    mode: 'vault',
    models: ['anthropic/claude-sonnet-4.5', 'openai/gpt-5.4', 'deepseek/deepseek-chat', 'google/gemini-2.5-pro'],
  },
  {
    key: 'siliconflow',
    label: '硅基流动',
    enLabel: 'SiliconFlow',
    name: 'SiliconFlow',
    provider: 'siliconflow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    loopback: false,
    mode: 'vault',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-Coder-480B-A35B-Instruct', 'THUDM/GLM-4-9B-0414'],
  },
  {
    key: 'qwen',
    label: '通义千问',
    enLabel: 'DashScope / Qwen',
    name: 'DashScope Qwen',
    provider: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    loopback: false,
    mode: 'vault',
    models: ['qwen3-coder-plus', 'qwen-max', 'qwen-plus'],
  },
  {
    key: 'glm',
    label: '智谱 GLM',
    enLabel: 'Zhipu GLM',
    name: 'Zhipu GLM',
    provider: 'zhipu',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    loopback: false,
    mode: 'vault',
    models: ['glm-4.7', 'glm-4.5-air', 'glm-4-plus'],
  },
  {
    key: 'kimi',
    label: 'Kimi',
    name: 'Moonshot Kimi',
    provider: 'moonshot',
    baseUrl: 'https://api.moonshot.cn/v1',
    loopback: false,
    mode: 'vault',
    models: ['kimi-k2-0905-preview', 'kimi-k2-thinking', 'moonshot-v1-auto'],
  },
  {
    key: 'minimax',
    label: 'MiniMax',
    name: 'MiniMax',
    provider: 'minimax',
    baseUrl: 'https://api.minimaxi.com/v1',
    loopback: false,
    mode: 'vault',
    models: ['MiniMax-M2.5', 'MiniMax-Text-01'],
  },
  {
    key: 'grok',
    label: 'xAI Grok',
    name: 'xAI Grok',
    provider: 'xai',
    baseUrl: 'https://api.x.ai/v1',
    loopback: false,
    mode: 'vault',
    models: ['grok-4', 'grok-3-mini'],
  },
  {
    key: 'gemini',
    label: 'Gemini API',
    name: 'Google Gemini',
    provider: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    loopback: false,
    mode: 'vault',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  },
  {
    key: 'ollama',
    label: '本地 Ollama',
    enLabel: 'Local Ollama',
    name: 'Local Ollama',
    provider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    loopback: true,
    mode: 'anonymous',
    models: ['qwen3-coder:latest', 'deepseek-r1:latest', 'llama3.3:latest'],
  },
  {
    key: 'lmstudio',
    label: 'LM Studio',
    name: 'LM Studio',
    provider: 'lmstudio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    loopback: true,
    mode: 'anonymous',
    models: ['local-model'],
  },
  {
    key: 'custom',
    label: '+ 自定义',
    enLabel: '+ Custom',
    name: '',
    provider: 'openai-api',
    baseUrl: 'https://',
    loopback: false,
    mode: 'vault',
    models: [],
  },
];

const ERROR_TEXT = {
  OK: ['测通成功', 'Probe succeeded'],
  CANCELLED: ['已取消', 'Cancelled'],
  TIMED_OUT: ['等待超时', 'Timed out'],
  NOT_INSTALLED: ['未检测到本机 CLI', 'CLI not found'],
  CLI_FAILED: ['CLI 未能完成测通', 'CLI probe failed'],
  NOT_LOGGED_IN: ['CLI 尚未登录', 'CLI is signed out'],
  START_FAILED: ['CLI 启动失败', 'Failed to start CLI'],
  VERSION_UNAVAILABLE: ['无法读取 CLI 版本', 'CLI version unavailable'],
  CREDENTIAL_REQUIRED: ['请填写 API Key 后再保存或测通', 'Please enter an API Key'],
  SECURE_STORAGE_UNAVAILABLE: ['系统安全加密存储不可用', 'System secure storage unavailable'],
  HTTPS_OR_LOOPBACK_REQUIRED: ['远程地址必须使用 HTTPS，或勾选本机回环地址', 'Use HTTPS or allow loopback address'],
  INVALID_ADDRESS: ['API 基础地址格式无效', 'Invalid Base URL'],
  INVALID_MODEL: ['模型 ID 格式无效或不能为空', 'Invalid or missing Model ID'],
  INVALID_NAME: ['连接名称不能为空或包含非法字符', 'Invalid connection name'],
  INVALID_PROVIDER: ['服务商 ID 格式无效', 'Invalid Provider ID'],
  INVALID_CREDENTIAL_MODE: ['无密钥模式仅支持 127.0.0.1 本机地址', 'Anonymous mode only works on loopback'],
  INVALID_CREDENTIAL: ['API Key 格式无效（不可包含空白或与名称重复）', 'Invalid API Key format'],
  DUPLICATE_NAME: ['该引擎下已存在同名连接，请换一个名称', 'Duplicate connection name for this engine'],
  STALE_CONFIG: ['配置已在别处更新，已重新加载，请重试', 'Config changed elsewhere; reloaded'],
  CONNECTION_NOT_FOUND: ['连接不存在或已被删除', 'Connection not found'],
  AUTH_FAILED: ['鉴权失败，请检查 API Key 或账号登录状态', 'Authentication failed'],
  MODEL_NOT_FOUND: ['模型或接口路径不存在', 'Model or endpoint not found'],
  RATE_LIMITED: ['服务端限流，请稍后再试', 'Rate limited by provider'],
  EMPTY_REPLY: ['模型返回空回复', 'Empty reply from model'],
  UNKNOWN: ['输出截断或未观察到正常终态，无法判定连通', 'Truncated or incomplete terminal state; result unknown'],
  PROTOCOL_ERROR: ['协议解析异常或回复非预期 OK', 'Protocol error or unexpected non-OK reply'],
  MODELS_UNAVAILABLE: ['该端点未提供 /models 列表，请直接手填模型 ID', '/models unavailable; enter Model ID manually'],
  NETWORK_ERROR: ['网络连接失败，请检查服务地址或代理', 'Network error; check URL or proxy'],
  HTTP_FAILED: ['目标服务拒绝了请求', 'Provider rejected request'],
  CHECK_BUSY: ['已有测通或拉取请求进行中，请先等待或取消', 'Another check is already running'],
  WORKBUDDY_ROUTE_REQUIRED: ['当前路由测通需要选择 WorkBuddy CN / Intl 服务商', 'Select WorkBuddy CN/Intl provider for route probe'],
  WORKBUDDY_LOCAL_CHECK_REQUIRED: ['已检测到本地 WorkBuddy 补丁，点确认后校验配置并测通', 'Local WorkBuddy patch detected; confirm to verify & probe'],
  WORKBUDDY_SOURCE_UNVERIFIED: ['WorkBuddy 插件来源校验未通过（正式派单仍可用）', 'WorkBuddy source unverified (normal dispatch still works)'],
  WORKBUDDY_CONFIG_MISMATCH: ['生效配置与基准不一致', 'Effective config differs from baseline'],
  AUTH_MODE_MISMATCH: ['当前 Codex 登录方式不是 ChatGPT 订阅模式', 'Active Codex login is not ChatGPT subscription'],
  PROBE_VERSION_UNVERIFIED: ['该 CLI 版本暂未纳入测通白名单，但可直接用于正式派单', 'CLI version not on probe whitelist; normal dispatch still works'],
  PROBE_POLICY_UNVERIFIED: ['本机存在托管策略或无法核实策略状态，跳过自动测通', 'Managed policy detected; probe skipped'],
  ISOLATION_UNAVAILABLE: ['当前环境无法建立隔离探活环境', 'Isolated probe environment unavailable'],
  SETTINGS_UNAVAILABLE: ['本机连接服务暂不可用', 'Local connection service unavailable'],
  APP_AUTH_REQUIRED: ['面板会话授权失效，请关闭并重开面板', 'Panel session authorization invalid; reopen panel'],
  CONFIRMATION_REQUIRED: ['请先点击「测通」并确认目标后再执行', 'Please click Probe and confirm the target first'],
  CONFIRMATION_EXPIRED: ['确认已过期（超过 60 秒），请重新点击测通', 'Confirmation expired (60s); click Probe again'],
  CONFIRMATION_MISMATCH: ['目标模型或配置已变更，已拒绝沿用旧确认，请重新点击测通', 'Target changed after confirmation; click Probe again'],
};

const WORK_MODES = [
  {
    id: 'read-only',
    icon: '🔍',
    zh: '只读调研',
    en: 'Read-Only',
    zhDesc: '最安全：仅允许子代理读取代码与调研分析，绝不修改文件（推荐默认）。',
    enDesc: 'Safest: allows reading and analysis only, never modifies files (recommended default).',
  },
  {
    id: 'workspace-write',
    icon: '🛠',
    zh: '编码+单测',
    en: 'Code + Test',
    zhDesc: '允许子代理在当前工作区编辑文件并运行测试，禁止越界写入。',
    enDesc: 'Allows editing files and running tests inside the current workspace.',
  },
  {
    id: 'danger-full-access',
    icon: '⚡',
    zh: '全自动放权',
    en: 'Full Access',
    zhDesc: '高风险：仅作面板记录；默认连接自动继承上限为「编码+单测」，命名连接默认只读，需全放权请在命令显式传 --permission-mode danger-full-access。',
    enDesc: 'High risk: recorded in panel only; default-connection inheritance caps at Code + Test and named connections stay Read-Only unless --permission-mode danger-full-access is passed explicitly.',
  },
];

function makeUuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function previewEndpoint(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (s.endsWith('/chat/completions')) return s;
  if (s.endsWith('/responses')) return s.slice(0, -'/responses'.length) + '/chat/completions';
  return s + '/chat/completions';
}

export function createConnectionsController({ app, getLang, onConfigUpdated }) {
  const dialog = document.getElementById('connectionsDialog');
  const openBtn = document.getElementById('connectionsBtn');
  const closeBtn = document.getElementById('connectionsClose');
  const tabsWrap = document.getElementById('connectionsTabs');
  const tabIds = ['connectDsh', 'connectCodex', 'connectApi'];
  const engines = ['dsh', 'codex', 'api'];

  if (!dialog || !openBtn) {
    return {
      renderI18n() {},
      bind() {},
      isOpen: () => false,
    };
  }

  const pState = {
    engine: 'dsh',
    loading: false,
    busy: false,
    activeCheckId: '',
    snapshot: {
      connections: [],
      defaults: {},
      codexOverride: false,
      preferences: { activeEngine: 'dsh', permissionMode: 'read-only' },
      workbuddyCatalog: [],
      dshCatalog: null,
      codexCatalog: { defaultModel: '', models: [] },
    },
    inspectCache: { dsh: null, codex: null },
    selectedId: { dsh: '', codex: '', api: '' },
    fetchedApiModels: [],
    activePresetKey: 'deepseek',
    forgetCredential: false,
    confirmRoutePending: false,
    pendingProbe: null,
    statusMsg: '',
    statusLevel: 'info', // 'info' | 'ok' | 'warn' | 'error'
    probeMsg: '',
    probeLevel: 'info',
  };

  const $ = (id) => document.getElementById(id);
  const en = () => getLang() === 'en';
  const errMsg = (code) => {
    const pair = ERROR_TEXT[code];
    return pair ? pair[en() ? 1 : 0] : String(code || (en() ? 'Operation failed' : '操作失败'));
  };

  async function callConn(args) {
    const appToken = typeof window !== 'undefined' && typeof window.__DSH_APP_TOKEN__ === 'string'
      ? window.__DSH_APP_TOKEN__
      : '';
    const res = await app.callServerTool({
      name: 'bridge_connections_action',
      arguments: { ...args, appToken },
    });
    if (res?.isError) {
      const code = res?.structuredContent?.code || res?.content?.[0]?.text || 'SETTINGS_UNAVAILABLE';
      const err = new Error(code);
      err.code = code;
      throw err;
    }
    return res?.structuredContent || {};
  }

  function clearPendingProbe() {
    pState.confirmRoutePending = false;
    pState.pendingProbe = null;
    $('connConfirmRouteBox')?.classList.add('hidden');
  }

  function setStatus(msg, level = 'info') {
    pState.statusMsg = msg;
    pState.statusLevel = level;
    const node = $('connStatusBar');
    if (!node) return;
    node.textContent = msg;
    node.dataset.level = level;
    node.classList.toggle('hidden', !msg);
  }

  function setProbeStatus(msg, level = 'info') {
    pState.probeMsg = msg;
    pState.probeLevel = level;
    const node = $('connProbeResult');
    if (!node) return;
    node.textContent = msg;
    node.dataset.level = level;
    node.classList.toggle('hidden', !msg);
  }

  function connectionsFor(eng) {
    return (pState.snapshot.connections || []).filter((c) => c.engine === eng);
  }

  function currentConnection(eng = pState.engine) {
    const list = connectionsFor(eng);
    const wanted = pState.selectedId[eng];
    if (wanted === '__new__') return null;
    if (wanted) {
      const hit = list.find((c) => c.id === wanted);
      if (hit) return hit;
    }
    const defId = pState.snapshot.defaults?.[eng];
    if (defId) {
      const def = list.find((c) => c.id === defId);
      if (def) {
        pState.selectedId[eng] = def.id;
        return def;
      }
    }
    if (list.length > 0) {
      pState.selectedId[eng] = list[0].id;
      return list[0];
    }
    return null;
  }

  function isWorkBuddyRoute(provider) {
    return /^@huai_xin\/dsh-workbuddy\/(?:cn|intl)$/.test(String(provider || '').trim());
  }

  function suggestDshConnName(provider, displayName = '') {
    const p = String(provider || '').trim();
    if (p.includes('workbuddy/cn') || p === 'workbuddy') return 'WorkBuddy CN';
    if (p.includes('workbuddy/intl') || p === 'workbuddy-global') return 'WorkBuddy Intl';
    if (p.includes('workbuddy')) return 'WorkBuddy';
    if (p === 'deepseek-account') return en() ? 'DeepSeek Account' : 'DeepSeek 官方账号';
    if (p === 'deepseek-official') return en() ? 'DeepSeek Official' : 'DeepSeek 官方 API';
    return displayName || p || 'DSH';
  }

  function isAutoConnName(name) {
    const s = String(name || '').trim();
    if (!s) return true;
    return /^(?:WorkBuddy(?: CN| Intl)?|DSH|DeepSeek(?: Account| Official| 官方账号| 官方 API)?|Codex CLI)$/i.test(s);
  }

  function getNormalizedDshCatalog() {
    const cat = pState.snapshot.dshCatalog;
    if (cat && typeof cat === 'object') return cat;
    const wb = pState.snapshot.workbuddyCatalog || [];
    return {
      desktopDefault: { provider: '', model: '' },
      workbuddy: wb,
      customProviders: [],
      officialModels: [
        { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
      totalModels: wb.reduce((sum, r) => sum + (r.models?.length || 0), 0) + 4,
    };
  }

  function getDshCatalogOptions() {
    const out = [];
    const seen = new Set();
    const cat = getNormalizedDshCatalog();
    const defProv = cat.desktopDefault?.provider || '';
    const defMod = cat.desktopDefault?.model || '';

    const pushOpt = (opt) => {
      const k = `${opt.provider}:::${opt.model}`;
      if (seen.has(k)) return;
      seen.add(k);
      out.push(opt);
    };

    const isDefault = (prov, mod) => Boolean(defProv && defMod && prov === defProv && mod === defMod);
    const defBadge = () => (en() ? ' [Desktop Default]' : ' [桌面默认]');

    // 1. Desktop active default first if it's a custom/unlisted provider or highlight inside WorkBuddy
    const wb = cat.workbuddy || [];
    for (const reg of wb) {
      const enabledGroup = reg.region === 'cn'
        ? (en() ? 'WorkBuddy CN · Enabled (Free / Credits)' : 'WorkBuddy 中国区 · 已启用（免费 / 积分）')
        : (en() ? 'WorkBuddy Intl · Enabled (Free / Credits)' : 'WorkBuddy 国际区 · 已启用（免费 / 积分）');
      const catalogGroup = reg.region === 'cn'
        ? (en() ? 'WorkBuddy CN · Full Catalog' : 'WorkBuddy 中国区 · 全部目录')
        : (en() ? 'WorkBuddy Intl · Full Catalog' : 'WorkBuddy 国际区 · 全部目录');
      const enabled = (reg.models || []).filter((m) => m.enabled);
      const others = (reg.models || []).filter((m) => !m.enabled);
      for (const m of enabled) {
        const isDef = isDefault(reg.provider, m.id);
        pushOpt({
          group: enabledGroup,
          provider: reg.provider,
          providerDisplay: reg.region === 'cn' ? 'WorkBuddy CN' : 'WorkBuddy Intl',
          model: m.id,
          name: m.name || m.id,
          quick: true,
          isDefault: isDef,
          label: `★ ${m.name || m.id} (${m.id})${isDef ? defBadge() : ''}`,
        });
      }
      for (const m of others) {
        const isDef = isDefault(reg.provider, m.id);
        pushOpt({
          group: catalogGroup,
          provider: reg.provider,
          providerDisplay: reg.region === 'cn' ? 'WorkBuddy CN' : 'WorkBuddy Intl',
          model: m.id,
          name: m.name || m.id,
          quick: isDef,
          isDefault: isDef,
          label: `${m.name || m.id} (${m.id})${isDef ? defBadge() : ''}`,
        });
      }
    }

    // 2. Custom providers configured in DSH Desktop (`llm-pi-ai`)
    for (const cp of (cat.customProviders || [])) {
      const grp = en()
        ? `DSH Desktop Custom · ${cp.displayName || cp.provider}`
        : `DSH 桌面自定义服务商 · ${cp.displayName || cp.provider}`;
      for (const m of (cp.models || [])) {
        const isDef = isDefault(cp.provider, m.id);
        pushOpt({
          group: grp,
          provider: cp.provider,
          providerDisplay: cp.displayName || cp.provider,
          model: m.id,
          name: m.name || m.id,
          quick: true,
          isDefault: isDef,
          label: `${m.name || m.id} (${cp.provider})${isDef ? defBadge() : ''}`,
        });
      }
    }

    // 3. If desktopDefault wasn't already covered above, expose it directly
    if (defProv && defMod && !seen.has(`${defProv}:::${defMod}`)) {
      pushOpt({
        group: en() ? 'DSH Desktop Active Default' : 'DSH 桌面当前默认',
        provider: defProv,
        providerDisplay: defProv,
        model: defMod,
        name: defMod,
        quick: true,
        isDefault: true,
        label: `★ ${defMod} (${defProv})${defBadge()}`,
      });
    }

    // 4. DeepSeek Official Account & API Key channels
    const inspected = pState.inspectCache.dsh;
    const officialMap = new Map();
    for (const m of (cat.officialModels || [])) {
      if (m?.id) officialMap.set(m.id, m.name || m.id);
    }
    for (const id of (inspected?.models || [])) {
      if (id && !officialMap.has(id)) officialMap.set(id, id);
    }
    if (officialMap.size === 0) {
      officialMap.set('deepseek-flash', 'DeepSeek-V4.1-Flash');
      officialMap.set('deepseek-v4-pro', 'DeepSeek-V4-Pro');
    }

    const acctGroup = en() ? 'DSH Official Account (deepseek-account)' : 'DeepSeek 官方账号 (deepseek-account)';
    const apiGroup = en() ? 'DSH Official API Key (deepseek-official)' : 'DeepSeek 官方 API Key (deepseek-official)';
    for (const [id, name] of officialMap.entries()) {
      const isDefA = isDefault('deepseek-account', id);
      pushOpt({
        group: acctGroup,
        provider: 'deepseek-account',
        providerDisplay: en() ? 'DeepSeek Account' : 'DeepSeek 官方账号',
        model: id,
        name,
        quick: isDefA,
        isDefault: isDefA,
        label: `${name} (${id} · deepseek-account)${isDefA ? defBadge() : ''}`,
      });
    }
    for (const [id, name] of officialMap.entries()) {
      const isDefO = isDefault('deepseek-official', id);
      pushOpt({
        group: apiGroup,
        provider: 'deepseek-official',
        providerDisplay: en() ? 'DeepSeek Official' : 'DeepSeek 官方 API',
        model: id,
        name,
        quick: isDefO,
        isDefault: isDefO,
        label: `${name} (${id} · deepseek-official)${isDefO ? defBadge() : ''}`,
      });
    }

    // Ensure desktop default sits at index 0 when picking initial default
    out.sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
    return out;
  }

  function renderCliBadge() {
    const badge = $('connEngineStatusBadge');
    const rescanBtn = $('connRescanBtn');
    if (!badge) return;
    if (pState.engine === 'api') {
      const count = connectionsFor('api').length;
      badge.textContent = en() ? `${count} saved` : `${count} 个连接`;
      badge.dataset.state = count > 0 ? 'ready' : 'idle';
      if (rescanBtn) rescanBtn.classList.add('hidden');
      return;
    }
    if (rescanBtn) rescanBtn.classList.remove('hidden');
    const info = pState.inspectCache[pState.engine];
    if (!info) {
      badge.textContent = en() ? 'Checking CLI…' : '检测 CLI 中…';
      badge.dataset.state = 'idle';
      return;
    }
    if (info.installed) {
      const ver = info.version ? ` v${info.version}` : '';
      const src = info.source && info.source !== 'none' ? ` · ${info.source}` : '';
      badge.textContent = en() ? `✓ CLI Ready${ver}${src}` : `✓ CLI 已就绪${ver}${src}`;
      badge.dataset.state = 'ready';
    } else {
      badge.textContent = en() ? 'CLI Not Found' : '未检测到 CLI';
      badge.dataset.state = 'warn';
    }
  }

  function renderSavedPills() {
    const wrap = $('connSavedList');
    if (!wrap) return;
    const list = connectionsFor(pState.engine);
    const defId = pState.snapshot.defaults?.[pState.engine];
    const cur = currentConnection();
    wrap.textContent = '';

    for (const item of list) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'conn-saved-pill' + (cur && cur.id === item.id ? ' active' : '');
      const isDef = defId === item.id;
      const modelTag = item.model || (item.engine === 'codex' ? 'default' : '');
      const titleSpan = document.createElement('span');
      titleSpan.className = 'conn-saved-name';
      titleSpan.textContent = item.name;
      chip.appendChild(titleSpan);
      if (modelTag) {
        const sub = document.createElement('span');
        sub.className = 'conn-saved-sub';
        sub.textContent = modelTag;
        chip.appendChild(sub);
      }
      if (isDef) {
        const badge = document.createElement('span');
        badge.className = 'conn-default-tag';
        badge.textContent = en() ? 'Default' : '当前选用';
        chip.appendChild(badge);
      }
      chip.addEventListener('click', () => {
        pState.selectedId[pState.engine] = item.id;
        pState.forgetCredential = false;
        pState.confirmRoutePending = false;
        setStatus('');
        setProbeStatus('');
        populateFormFromSelection();
        renderSavedPills();
      });
      wrap.appendChild(chip);
    }

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'conn-saved-pill add-pill' + (pState.selectedId[pState.engine] === '__new__' ? ' active' : '');
    addBtn.textContent = en() ? '+ New' : '+ 新增';
    addBtn.addEventListener('click', () => {
      pState.selectedId[pState.engine] = '__new__';
      pState.forgetCredential = false;
      pState.confirmRoutePending = false;
      setStatus('');
      setProbeStatus('');
      populateFormFromSelection();
      renderSavedPills();
    });
    wrap.appendChild(addBtn);
  }

  function renderWorkModes() {
    const section = $('connWorkModeSection');
    const group = $('connWorkModeGroup');
    const descEl = $('connWorkModeDesc');
    const badge = $('connWorkModeBadge');
    if (!section || !group) return;
    const show = pState.engine !== 'api';
    section.classList.toggle('hidden', !show);
    if (!show) return;

    const currentMode = pState.snapshot.preferences?.permissionMode || 'read-only';
    const activeMeta = WORK_MODES.find((m) => m.id === currentMode) || WORK_MODES[0];
    if (badge) {
      badge.textContent = en() ? activeMeta.en : activeMeta.zh;
      badge.dataset.mode = currentMode;
    }
    if (descEl) {
      descEl.textContent = en() ? activeMeta.enDesc : activeMeta.zhDesc;
    }

    group.textContent = '';
    for (const m of WORK_MODES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'conn-mode-btn' + (m.id === currentMode ? ' active' : '');
      btn.dataset.mode = m.id;
      btn.textContent = `${m.icon} ${en() ? m.en : m.zh}`;
      btn.addEventListener('click', async () => {
        try {
          const res = await callConn({ op: 'set-preferences', permissionMode: m.id, activeEngine: pState.engine });
          pState.snapshot.preferences = res.preferences || { activeEngine: pState.engine, permissionMode: m.id };
          renderWorkModes();
          updateCommandPreview();
          setStatus(en() ? `Work mode set to ${m.en}` : `工作模式已切换为「${m.zh}」`, 'ok');
        } catch (err) {
          setStatus(errMsg(err.code), 'error');
        }
      });
      group.appendChild(btn);
    }
  }

  function renderApiPresets() {
    const wrap = $('connApiPresets');
    if (!wrap) return;
    wrap.textContent = '';
    for (const preset of API_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'conn-preset-pill' + (pState.activePresetKey === preset.key ? ' active' : '');
      btn.textContent = en() ? (preset.enLabel || preset.label) : preset.label;
      btn.addEventListener('click', () => {
        pState.activePresetKey = preset.key;
        pState.selectedId.api = '__new__';
        pState.forgetCredential = false;
        pState.fetchedApiModels = preset.models.slice();
        $('connNameInput').value = preset.name;
        $('connProviderInput').value = preset.provider;
        $('connBaseUrlInput').value = preset.baseUrl;
        $('connLoopbackCheck').checked = Boolean(preset.loopback);
        $('connCredModeSelect').value = preset.mode;
        $('connApiKeyInput').value = '';
        $('connModelInput').value = preset.models[0] || '';
        updateApiEndpointHint();
        renderApiModelChips();
        renderApiPresets();
        renderSavedPills();
        renderCredentialBadge(null);
        updateCommandPreview();
        setStatus(
          en()
            ? `Preset "${preset.enLabel || preset.label}" applied. Enter API key (if required) and click Save & Use.`
            : `已套用「${preset.label}」预设，填入密钥（本地 Ollama/LM Studio 可留空）后点击「保存并选用」即可。`,
          'info'
        );
      });
      wrap.appendChild(btn);
    }
  }

  function renderApiModelChips() {
    const wrap = $('connModelChips');
    if (!wrap) return;
    wrap.textContent = '';
    const models = pState.fetchedApiModels || [];
    if (models.length === 0) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    const currentVal = ($('connModelInput')?.value || '').trim();
    for (const m of models.slice(0, 24)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'conn-model-chip' + (m === currentVal ? ' active' : '');
      chip.textContent = m;
      chip.addEventListener('click', () => {
        $('connModelInput').value = m;
        renderApiModelChips();
        updateCommandPreview();
      });
      wrap.appendChild(chip);
    }
  }

  function getCodexModelList() {
    const inspected = pState.inspectCache.codex?.models || [];
    const discovered = pState.snapshot.codexCatalog?.models || [];
    return [...new Set([...discovered, ...inspected])];
  }

  function updateCliProbeAvailability() {
    const probeBtn = $('connProbeBtn');
    const hint = $('connCliProbeHint');
    if (!probeBtn || pState.engine === 'api') {
      if (hint) hint.classList.add('hidden');
      return;
    }
    if (pState.engine === 'dsh') {
      const provider = ($('connProviderInput')?.value || '').trim();
      const model = ($('connModelInput')?.value || '').trim();
      probeBtn.disabled = pState.busy || !provider || !model;
    } else {
      probeBtn.disabled = pState.busy;
    }
    if (hint) hint.classList.add('hidden');
  }

  function renderCliQuickChips(dshOpts = []) {
    const wrap = $('connCliQuickChipsWrap');
    const listEl = $('connCliQuickChips');
    const countEl = $('connCliCatalogCount');
    if (!wrap || !listEl) return;
    listEl.textContent = '';

    const curProv = ($('connProviderInput')?.value || '').trim();
    const curMod = ($('connModelInput')?.value || '').trim();

    if (pState.engine === 'dsh') {
      if (countEl) {
        const total = dshOpts.length;
        countEl.textContent = en() ? `${total} local DSH models` : `已读取 ${total} 个本机模型`;
        countEl.classList.toggle('hidden', total === 0);
      }
      const quickItems = dshOpts.filter((o) => o.quick).slice(0, 14);
      if (quickItems.length === 0) {
        wrap.classList.add('hidden');
        return;
      }
      wrap.classList.remove('hidden');
      // Disambiguate duplicate display names (e.g. hy4.1-flash vs hy4.1-flash-paid)
      const nameCounts = new Map();
      for (const it of quickItems) {
        const nm = it.name || it.model;
        nameCounts.set(nm, (nameCounts.get(nm) || 0) + 1);
      }
      for (const item of quickItems) {
        const chip = document.createElement('button');
        chip.type = 'button';
        const isActive = curProv === item.provider && curMod === item.model;
        chip.className = 'conn-model-chip' + (isActive ? ' active' : '');
        const baseName = item.name || item.model;
        chip.textContent = (nameCounts.get(baseName) || 0) > 1 ? `${baseName} (${item.model})` : baseName;
        if (item.isDefault) {
          const tag = document.createElement('span');
          tag.className = 'conn-dsh-chip-tag';
          tag.textContent = en() ? 'Default' : '默认';
          chip.appendChild(tag);
        }
        chip.title = `${item.provider} · ${item.model}`;
        chip.addEventListener('click', () => {
          $('connProviderInput').value = item.provider;
          $('connModelInput').value = item.model;
          if (isAutoConnName($('connNameInput').value)) {
            $('connNameInput').value = suggestDshConnName(item.provider, item.providerDisplay);
          }
          $('connConfirmRouteBox').classList.add('hidden');
          setProbeStatus('');
          syncCliSelectFromInputs();
          renderCliQuickChips(dshOpts);
          updateCliProbeAvailability();
          updateCommandPreview();
        });
        listEl.appendChild(chip);
      }
    } else if (pState.engine === 'codex') {
      const bundled = getCodexModelList();
      const defCodex = pState.snapshot.codexCatalog?.defaultModel || '';
      if (countEl) {
        countEl.textContent = bundled.length > 0
          ? (en() ? `${bundled.length} Codex models` : `已读取 ${bundled.length} 个 Codex 模型`)
          : '';
        countEl.classList.toggle('hidden', bundled.length === 0);
      }
      if (bundled.length === 0) {
        wrap.classList.add('hidden');
        return;
      }
      wrap.classList.remove('hidden');
      for (const m of bundled.slice(0, 12)) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'conn-model-chip' + (curMod === m ? ' active' : '');
        chip.textContent = m;
        if (defCodex && m === defCodex) {
          const tag = document.createElement('span');
          tag.className = 'conn-dsh-chip-tag';
          tag.textContent = en() ? 'Default' : '默认';
          chip.appendChild(tag);
        }
        chip.addEventListener('click', () => {
          $('connModelInput').value = m;
          $('connConfirmRouteBox').classList.add('hidden');
          setProbeStatus('');
          syncCliSelectFromInputs();
          renderCliQuickChips();
          updateCommandPreview();
        });
        listEl.appendChild(chip);
      }
    } else {
      if (countEl) countEl.classList.add('hidden');
      wrap.classList.add('hidden');
    }
  }

  function renderCliModelPicker() {
    const sel = $('connCliModelSelect');
    if (!sel) return;
    sel.textContent = '';

    if (pState.engine === 'dsh') {
      const opts = getDshCatalogOptions();
      const groups = new Map();
      for (const o of opts) {
        if (!groups.has(o.group)) groups.set(o.group, []);
        groups.get(o.group).push(o);
      }
      for (const [grpName, items] of groups.entries()) {
        const og = document.createElement('optgroup');
        og.label = grpName;
        for (const it of items) {
          const opt = document.createElement('option');
          opt.value = `${it.provider}:::${it.model}`;
          opt.textContent = it.label;
          og.appendChild(opt);
        }
        sel.appendChild(og);
      }
      const customOpt = document.createElement('option');
      customOpt.value = '__custom__';
      customOpt.textContent = en() ? '✎ Custom provider & model…' : '✎ 自定义服务商与模型…';
      sel.appendChild(customOpt);
      renderCliQuickChips(opts);
    } else if (pState.engine === 'codex') {
      const defOpt = document.createElement('option');
      defOpt.value = 'codex-cli:::';
      defOpt.textContent = en() ? 'default (Follow local Codex CLI config)' : '默认（跟随本机 Codex CLI 配置）';
      sel.appendChild(defOpt);
      const bundled = getCodexModelList();
      for (const m of bundled) {
        const opt = document.createElement('option');
        opt.value = `codex-cli:::${m}`;
        opt.textContent = m;
        sel.appendChild(opt);
      }
      const customOpt = document.createElement('option');
      customOpt.value = '__custom__';
      customOpt.textContent = en() ? '✎ Enter model ID manually…' : '✎ 手动输入模型 ID…';
      sel.appendChild(customOpt);
      renderCliQuickChips();
    }
  }

  function syncCliSelectFromInputs() {
    const sel = $('connCliModelSelect');
    if (!sel || pState.engine === 'api') return;
    const provider = ($('connProviderInput')?.value || '').trim();
    const model = ($('connModelInput')?.value || '').trim();
    const key = pState.engine === 'codex' ? `codex-cli:::${model}` : `${provider}:::${model}`;
    const has = [...sel.options].some((o) => o.value === key);
    sel.value = has ? key : '__custom__';
  }

  function renderCredentialBadge(cur) {
    const badge = $('connCredBadge');
    const forgetBtn = $('connForgetKeyBtn');
    const keyInput = $('connApiKeyInput');
    const mode = $('connCredModeSelect')?.value || 'vault';
    const isAnon = mode === 'anonymous';

    if (keyInput) {
      keyInput.disabled = isAnon;
      keyInput.placeholder = isAnon
        ? (en() ? 'Not needed for local loopback' : '本机无密钥模式无需填写')
        : cur?.credentialStatus === 'configured' && !pState.forgetCredential
          ? (en() ? 'Encrypted key saved — leave blank to keep' : '已通过系统 DPAPI 加密保存，留空保持不变')
          : (en() ? 'Paste API Key (saved encrypted via DPAPI)' : '输入 API Key（经系统 DPAPI 加密保存，不进模型上下文）');
    }
    if (badge) {
      if (isAnon) {
        badge.textContent = en() ? 'No key (Loopback)' : '本机无密钥';
        badge.dataset.state = 'idle';
      } else if (cur?.credentialStatus === 'configured' && !pState.forgetCredential) {
        badge.textContent = en() ? '🔒 Encrypted' : '🔒 已加密保存';
        badge.dataset.state = 'ready';
      } else {
        badge.textContent = en() ? 'Key required' : '待填写密钥';
        badge.dataset.state = 'warn';
      }
    }
    if (forgetBtn) {
      forgetBtn.classList.toggle('hidden', !(cur?.credentialStatus === 'configured' && !pState.forgetCredential && !isAnon));
    }
  }

  function updateApiEndpointHint() {
    const hint = $('connEndpointPreview');
    if (!hint) return;
    if (pState.engine !== 'api') {
      hint.classList.add('hidden');
      return;
    }
    const ep = previewEndpoint($('connBaseUrlInput')?.value || '');
    hint.textContent = ep ? `${en() ? 'Endpoint' : '请求端点'}: ${ep}` : '';
    hint.classList.toggle('hidden', !ep);
  }

  function updateCommandPreview() {
    const codeEl = $('connDispatchPreview');
    if (!codeEl) return;
    const perm = pState.snapshot.preferences?.permissionMode || 'read-only';
    const cur = currentConnection();
    const connArg = cur ? '--connection default' : '';
    if (pState.engine === 'api') {
      codeEl.textContent = `node src/runner.mjs --engine api ${connArg || '--connection <name>'} --prompt-file prompt.txt --json`.replace(/\s+/g, ' ');
    } else if (pState.engine === 'codex') {
      codeEl.textContent = `node src/runner.mjs --engine codex ${connArg} --permission-mode ${perm} --prompt-file prompt.txt --json`.replace(/\s+/g, ' ');
    } else {
      const prov = ($('connProviderInput')?.value || '@huai_xin/dsh-workbuddy/cn').trim();
      const mod = ($('connModelInput')?.value || 'deepseek-v4.1-flash').trim();
      codeEl.textContent = connArg
        ? `node src/runner.mjs --engine dsh --connection default --permission-mode ${perm} --prompt-file prompt.txt --json`
        : `node src/runner.mjs --engine dsh --provider "${prov}" --model "${mod}" --permission-mode ${perm} --prompt-file prompt.txt --json`;
    }
  }

  function populateFormFromSelection() {
    const cur = currentConnection();
    const isApi = pState.engine === 'api';
    const isCodex = pState.engine === 'codex';

    $('connCliRow').classList.toggle('hidden', isApi);
    $('connApiPresetSection').classList.toggle('hidden', !isApi);
    $('connApiFields').classList.toggle('hidden', !isApi);
    $('connProviderField').classList.toggle('hidden', isCodex);
    $('connFetchModelsBtn').classList.toggle('hidden', !isApi);
    $('connApiProbeBtn').classList.toggle('hidden', !isApi);
    $('connDeleteBtn').classList.toggle('hidden', !cur);
    $('connConfirmRouteBox').classList.add('hidden');
    if (!isApi) $('connModelChips')?.classList.add('hidden');
    pState.confirmRoutePending = false;

    if (cur) {
      $('connNameInput').value = cur.name || '';
      $('connProviderInput').value = cur.provider || (isCodex ? 'codex-cli' : '');
      $('connModelInput').value = cur.model || '';
      $('connEffortSelect').value = cur.effort || '';
      if (isApi) {
        $('connBaseUrlInput').value = cur.baseUrl || '';
        $('connLoopbackCheck').checked = Boolean(cur.loopback);
        $('connCredModeSelect').value = cur.mode || 'vault';
        $('connApiKeyInput').value = '';
        const matchedPreset = API_PRESETS.find((p) => p.provider === cur.provider || p.baseUrl === cur.baseUrl);
        pState.activePresetKey = matchedPreset?.key || 'custom';
        if (pState.fetchedApiModels.length === 0 && matchedPreset) {
          pState.fetchedApiModels = matchedPreset.models.slice();
        }
      }
    } else if (isApi) {
      const preset = API_PRESETS.find((p) => p.key === pState.activePresetKey) || API_PRESETS[0];
      $('connNameInput').value = preset.name;
      $('connProviderInput').value = preset.provider;
      $('connBaseUrlInput').value = preset.baseUrl;
      $('connLoopbackCheck').checked = Boolean(preset.loopback);
      $('connCredModeSelect').value = preset.mode;
      $('connApiKeyInput').value = '';
      $('connModelInput').value = preset.models[0] || '';
      $('connEffortSelect').value = '';
      pState.fetchedApiModels = preset.models.slice();
    } else if (isCodex) {
      $('connNameInput').value = 'Codex CLI';
      $('connProviderInput').value = 'codex-cli';
      $('connModelInput').value = '';
      $('connEffortSelect').value = 'medium';
    } else {
      const opts = getDshCatalogOptions();
      const first = opts[0] || { provider: 'deepseek-account', model: 'deepseek-flash', providerDisplay: 'DeepSeek' };
      $('connNameInput').value = suggestDshConnName(first.provider, first.providerDisplay);
      $('connProviderInput').value = first.provider;
      $('connModelInput').value = first.model;
      $('connEffortSelect').value = '';
    }

    if (!isApi) {
      renderCliModelPicker();
      syncCliSelectFromInputs();
      updateCliProbeAvailability();
    } else {
      renderApiPresets();
      renderApiModelChips();
      renderCredentialBadge(cur);
    }
    updateApiEndpointHint();
    renderWorkModes();
    renderCliBadge();
    updateCommandPreview();
    renderRestoreCodexButton();
  }

  function renderRestoreCodexButton() {
    const btn = $('connResetCodexBtn');
    if (!btn) return;
    btn.classList.toggle('hidden', !(pState.engine === 'codex' && pState.snapshot.codexOverride));
  }

  function buildDraftFromForm() {
    const cur = currentConnection();
    const isApi = pState.engine === 'api';
    const name = ($('connNameInput').value || '').trim() ||
      (isApi ? ($('connProviderInput').value || 'API').trim() : pState.engine === 'codex' ? 'Codex CLI' : 'DSH');
    const provider = pState.engine === 'codex' ? 'codex-cli' : ($('connProviderInput').value || '').trim();
    const model = ($('connModelInput').value || '').trim();
    const effort = $('connEffortSelect').value || '';

    const draft = {
      engine: pState.engine,
      name,
      provider,
      model,
      effort,
    };
    if (cur) {
      draft.id = cur.id;
      draft.revision = cur.revision;
    }
    if (isApi) {
      draft.baseUrl = ($('connBaseUrlInput').value || '').trim();
      draft.loopback = Boolean($('connLoopbackCheck').checked);
      draft.mode = $('connCredModeSelect').value || 'vault';
      const secret = ($('connApiKeyInput').value || '').trim();
      if (secret) draft.secret = secret;
    }
    return draft;
  }

  function setBusy(busy, checkId = '') {
    pState.busy = busy;
    pState.activeCheckId = busy ? checkId : '';
    for (const id of ['connSaveUseBtn', 'connSaveOnlyBtn', 'connProbeBtn', 'connApiProbeBtn', 'connFetchModelsBtn', 'connDeleteBtn', 'connRescanBtn']) {
      const node = $(id);
      if (node) node.disabled = busy;
    }
    const cancelBtn = $('connCancelProbeBtn');
    if (cancelBtn) cancelBtn.classList.toggle('hidden', !busy || !checkId);
    if (!busy) updateCliProbeAvailability();
  }

  async function refreshSnapshotAndInspect(forceInspect = false) {
    pState.loading = true;
    try {
      const data = await callConn({ op: 'list' });
      pState.snapshot = {
        connections: data.connections || [],
        defaults: data.defaults || {},
        codexOverride: Boolean(data.codexOverride),
        preferences: data.preferences || { activeEngine: 'dsh', permissionMode: 'read-only' },
        workbuddyCatalog: data.workbuddyCatalog || [],
        dshCatalog: data.dshCatalog || null,
        codexCatalog: data.codexCatalog || pState.snapshot.codexCatalog,
      };
      renderSavedPills();
      populateFormFromSelection();
    } catch (err) {
      // Fallback gracefully when running in mock test host without bridge_connections_action
      setStatus(err.code ? errMsg(err.code) : '', 'warn');
    } finally {
      pState.loading = false;
    }

    if (pState.engine !== 'api' && (forceInspect || !pState.inspectCache[pState.engine])) {
      await runInspect(pState.engine);
    }
  }

  async function runInspect(eng) {
    if (eng === 'api') return;
    try {
      const res = await callConn({ op: 'inspect', engine: eng });
      pState.inspectCache[eng] = res;
      if (eng === 'dsh') {
        if (Array.isArray(res.workbuddyCatalog)) pState.snapshot.workbuddyCatalog = res.workbuddyCatalog;
        if (res.dshCatalog) pState.snapshot.dshCatalog = res.dshCatalog;
      } else if (eng === 'codex' && res.codexCatalog) {
        pState.snapshot.codexCatalog = res.codexCatalog;
      }
      if (pState.engine === eng) {
        renderCliModelPicker();
        syncCliSelectFromInputs();
        updateCliProbeAvailability();
        renderCliBadge();
      }
    } catch {
      // Ignore in mock environments
    }
  }

  async function handleSave(useAsDefault) {
    setStatus('');
    setProbeStatus('');
    const draft = buildDraftFromForm();
    setBusy(true);
    try {
      const res = await callConn({
        op: 'save',
        draft,
        use: Boolean(useAsDefault),
        forgetCredential: Boolean(pState.forgetCredential),
      });
      pState.snapshot = {
        connections: res.connections || [],
        defaults: res.defaults || {},
        codexOverride: Boolean(res.codexOverride),
        preferences: res.preferences || pState.snapshot.preferences,
        workbuddyCatalog: res.workbuddyCatalog || pState.snapshot.workbuddyCatalog,
        dshCatalog: res.dshCatalog || pState.snapshot.dshCatalog,
      };
      if (res.saved?.id) {
        pState.selectedId[pState.engine] = res.saved.id;
      }
      if (useAsDefault) {
        try {
          const prefRes = await callConn({
            op: 'set-preferences',
            activeEngine: pState.engine,
            permissionMode: pState.snapshot.preferences?.permissionMode || 'read-only',
          });
          if (prefRes?.preferences) pState.snapshot.preferences = prefRes.preferences;
        } catch {}
      }
      pState.forgetCredential = false;
      if ($('connApiKeyInput')) $('connApiKeyInput').value = '';
      renderSavedPills();
      populateFormFromSelection();
      setStatus(
        useAsDefault
          ? (en() ? `Saved & selected "${res.saved?.name || draft.name}" as default.` : `已保存并选用「${res.saved?.name || draft.name}」为当前默认连接。`)
          : (en() ? `Saved "${res.saved?.name || draft.name}".` : `已保存连接「${res.saved?.name || draft.name}」。`),
        'ok'
      );
      if (typeof onConfigUpdated === 'function') onConfigUpdated();
    } catch (err) {
      setStatus(errMsg(err.code), 'error');
      if (err.code === 'STALE_CONFIG') {
        await refreshSnapshotAndInspect(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    const cur = currentConnection();
    if (!cur) return;
    setBusy(true);
    try {
      const res = await callConn({ op: 'delete', id: cur.id, revision: cur.revision });
      pState.snapshot = {
        connections: res.connections || [],
        defaults: res.defaults || {},
        codexOverride: Boolean(res.codexOverride),
        preferences: res.preferences || pState.snapshot.preferences,
        workbuddyCatalog: res.workbuddyCatalog || pState.snapshot.workbuddyCatalog,
        dshCatalog: res.dshCatalog || pState.snapshot.dshCatalog,
      };
      pState.selectedId[pState.engine] = '';
      renderSavedPills();
      populateFormFromSelection();
      setStatus(en() ? 'Connection removed.' : '已删除该连接。', 'info');
    } catch (err) {
      setStatus(errMsg(err.code), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleFetchModels() {
    if (pState.engine !== 'api') return;
    const draft = buildDraftFromForm();
    const checkId = makeUuid();
    setProbeStatus(en() ? 'Fetching /models…' : '正在拉取 /models 列表…', 'info');
    setBusy(true, checkId);
    try {
      const res = await callConn({ op: 'models', draft, id: checkId });
      if (res.code === 'OK' && Array.isArray(res.models) && res.models.length > 0) {
        pState.fetchedApiModels = res.models;
        if (!$('connModelInput').value.trim()) {
          $('connModelInput').value = res.models[0];
        }
        renderApiModelChips();
        updateCommandPreview();
        setProbeStatus(
          en()
            ? `Fetched ${res.models.length} models (${res.durationMs || 0}ms). Click a pill below to select.`
            : `已拉取 ${res.models.length} 个模型（${res.durationMs || 0}ms），点击下方标签即可填入。`,
          'ok'
        );
      } else {
        setProbeStatus(errMsg(res.code), 'warn');
      }
    } catch (err) {
      setProbeStatus(errMsg(err.code), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function executeProbe(confirmed = false) {
    const checkId = makeUuid();
    if (pState.engine === 'api') {
      const draft = buildDraftFromForm();
      setProbeStatus(en() ? 'Testing API connection…' : '正在发送短提示测通 API…', 'info');
      setBusy(true, checkId);
      try {
        const res = await callConn({ op: 'probe', draft, id: checkId });
        const sec = ((res.durationMs || 0) / 1000).toFixed(1);
        setProbeStatus(
          res.code === 'OK'
            ? (en() ? `✓ API probe succeeded (${sec}s)` : `✓ API 测通成功（耗时 ${sec}s）`)
            : `✕ ${errMsg(res.code)}`,
          res.code === 'OK' ? 'ok' : 'error'
        );
      } catch (err) {
        setProbeStatus(`✕ ${errMsg(err.code)}`, 'error');
      } finally {
        setBusy(false);
      }
      return;
    }

    // DSH / Codex live read-only probe requires server-issued target-bound confirmation nonce
    if (!confirmed) {
      const draft = {
        engine: pState.engine,
        provider: pState.engine === 'codex' ? 'codex-cli' : ($('connProviderInput').value || '').trim(),
        model: ($('connModelInput').value || '').trim(),
        effort: $('connEffortSelect').value || '',
      };
      setProbeStatus('');
      try {
        const prep = await callConn({ op: 'prepare-probe', draft });
        pState.confirmRoutePending = true;
        pState.pendingProbe = { draft, confirmNonce: prep.confirmNonce };
        const modLabel = draft.model || 'default';
        const effLabel = draft.effort ? ` · ${draft.effort}` : '';
        $('connConfirmRouteText').textContent = pState.engine === 'codex'
          ? (en()
              ? `Sends one minimal read-only prompt ("Reply only with OK.") via local Codex CLI (${modLabel}${effLabel}) in an empty temp directory. Confirm?`
              : `将在空临时目录以严格只读模式通过本机 Codex CLI（${modLabel}${effLabel}）发送极短探活提示（Reply only with OK.），可能消耗极少量额度，确认继续？`)
          : (en()
              ? `Sends one minimal read-only prompt ("Reply only with OK.") via local DSH (${draft.provider} · ${modLabel}${effLabel}) in an empty temp directory. Confirm?`
              : `将在空临时目录以严格只读模式通过本机 DSH（${draft.provider} · ${modLabel}${effLabel}）发送极短探活提示（Reply only with OK.），可能消耗极少量积分/额度，确认继续？`);
        $('connConfirmRouteBox').classList.remove('hidden');
      } catch (err) {
        clearPendingProbe();
        setProbeStatus(`✕ ${errMsg(err.code)}`, 'error');
      }
      return;
    }

    const locked = pState.pendingProbe;
    const currentDraft = {
      engine: pState.engine,
      provider: pState.engine === 'codex' ? 'codex-cli' : ($('connProviderInput').value || '').trim(),
      model: ($('connModelInput').value || '').trim(),
      effort: $('connEffortSelect').value || '',
    };
    clearPendingProbe();
    if (
      !locked?.confirmNonce ||
      locked.draft.engine !== currentDraft.engine ||
      locked.draft.provider !== currentDraft.provider ||
      locked.draft.model !== currentDraft.model ||
      locked.draft.effort !== currentDraft.effort
    ) {
      setProbeStatus(`✕ ${errMsg('CONFIRMATION_MISMATCH')}`, 'warn');
      return;
    }

    setProbeStatus(en() ? 'Running live read-only CLI probe…' : '正在空目录只读实测当前模型连通性…', 'info');
    setBusy(true, checkId);
    try {
      const res = await callConn({
        op: 'live-probe',
        draft: locked.draft,
        id: checkId,
        confirmed: true,
        confirmNonce: locked.confirmNonce,
      });
      const sec = ((res.durationMs || 0) / 1000).toFixed(1);
      if (res.code === 'OK') {
        const preview = res.replyPreview ? (en() ? ` · Reply: ${res.replyPreview}` : ` · 回复: ${res.replyPreview}`) : '';
        setProbeStatus(
          en()
            ? `✓ Probe OK (${sec}s${preview}; billing/route unverified)`
            : `✓ 实测连通成功（耗时 ${sec}s${preview}；仅验证响应，不代表账单归属）`,
          'ok'
        );
      } else {
        const cleanupNote = res.cleanup
          ? (res.cleanup.status === 'confirmed'
              ? (en() ? ' · subprocess stopped' : ' · 已确认停止子进程')
              : (en() ? ' · subprocess stop unconfirmed' : ' · 子进程停止未确认'))
          : '';
        setProbeStatus(`✕ ${errMsg(res.code)}${cleanupNote}`, 'warn');
      }
    } catch (err) {
      setProbeStatus(`✕ ${errMsg(err.code)}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  function renderI18n() {
    const isEn = en();
    const title = isEn ? 'Connections' : '连接设置';
    openBtn.textContent = title;
    const titleEl = $('connectionsTitle');
    if (titleEl) titleEl.textContent = isEn ? 'Subagent & Connections' : '外部子代理与连接设置';
    const subEl = $('connDrawerSubtitle');
    if (subEl) {
      subEl.textContent = isEn
        ? 'Zero terminal needed · Encrypted locally (DPAPI, never visible to models) · Supports DSH, Codex CLI & OpenAI-compatible APIs'
        : '面板内直配免开终端 · 密钥经系统 DPAPI 加密独立保存（绝不进模型上下文）· 支持 DSH、Codex 与 OpenAI 兼容 API';
    }
    if (closeBtn) closeBtn.textContent = isEn ? 'Close' : '关闭';

    const setTxt = (id, zh, eng) => {
      const n = $(id);
      if (n) n.textContent = isEn ? eng : zh;
    };
    setTxt('connStep1Title', '1. 选择子代理引擎', '1. Select Subagent Engine');
    setTxt('connRescanBtn', '↻ 检测', '↻ Rescan');
    setTxt('connSavedLabel', '已保存方案', 'Saved profiles');
    setTxt('connCliModelLabel', '2. 选择本机已配置模型并一键测通', '2. Local Configured Models & Quick Probe');
    setTxt('connCliQuickChipsLabel', '本机已启用 / 桌面默认模型（一键切换）', 'Enabled / Desktop default models (quick switch)');
    setTxt('connApiPresetTitle', '2. 快捷服务商预设（点击自动填入地址）', '2. Provider Presets (Auto-fill Base URL)');
    setTxt('connNameLabel', '连接名称', 'Connection Name');
    setTxt('connProviderLabel', '服务商 ID', 'Provider ID');
    setTxt('connBaseUrlLabel', 'API 基础地址 (Base URL)', 'API Base URL');
    setTxt('connLoopbackLabel', '允许本机回环地址 (127.0.0.1)', 'Allow loopback address (127.0.0.1)');
    setTxt('connCredModeLabel', '凭据模式', 'Credential Mode');
    setTxt('connApiKeyLabel', 'API Key（加密保存）', 'API Key (Encrypted)');
    setTxt('connForgetKeyBtn', '清除密钥', 'Remove key');
    setTxt('connModelLabel', '模型 ID', 'Model ID');
    setTxt('connEffortLabel', '思考强度', 'Reasoning Effort');
    setTxt('connEffortInherit', '默认（跟随配置）', 'Default (Follow config)');
    setTxt('connWorkModeTitle', '3. 选择工作模式（自动配好权限与策略）', '3. Work Mode (Permission & Sandbox)');
    setTxt('connFetchModelsBtn', '🔍 拉取 /models', '🔍 Fetch /models');
    setTxt('connApiProbeBtn', '⚡ 测通 API', '⚡ Probe API');
    setTxt('connProbeBtn', '⚡ 测通', '⚡ Probe');
    setTxt('connCancelProbeBtn', '取消', 'Cancel');
    setTxt('connConfirmRouteYes', '确认测通', 'Confirm probe');
    setTxt('connConfirmRouteNo', '取消', 'Cancel');
    setTxt('connSaveUseBtn', '💾 保存连接并选用', '💾 Save & Use');
    setTxt('connSaveOnlyBtn', '仅保存', 'Save Only');
    setTxt('connDeleteBtn', '删除', 'Delete');
    setTxt('connResetCodexBtn', '恢复 Codex 自动发现', 'Restore Codex Autodetect');
    setTxt('connAdvSummary', '进阶：派单参考命令 & 独立浏览器设置窗（备用）', 'Advanced: Dispatch Command & Standalone Browser Settings');

    // Keep legacy fallback labels synced for headless-panel-test.mjs compatibility
    const summaries = isEn
      ? [
          'Check DSH installation and set an explicit provider and model.',
          'Check Codex CLI installation and choose a model or follow the CLI configuration.',
          'Manage API connections, model lists and one-time probes.',
        ]
      : [
          '检查 DSH 安装，设置明确的服务商与模型。',
          '检查 Codex CLI 安装，指定模型或跟随 CLI 配置。',
          '管理 API 连接、模型列表和一次性测通。',
        ];
    const idx = engines.indexOf(pState.engine);
    const panel = $('connectionsIntro');
    if (panel) panel.setAttribute('aria-labelledby', tabIds[idx >= 0 ? idx : 0]);
    const sumNode = $('connectionsSummary');
    if (sumNode) sumNode.textContent = summaries[idx >= 0 ? idx : 0];
    const instNode = $('connectionsInstructions');
    if (instNode) {
      instNode.textContent = isEn
        ? 'Optional standalone fallback: run `npm run connections` in a local terminal.'
        : '可选备用方式：在终端运行 npm run connections 打开独立浏览器设置页。';
    }
    const openLinkBtn = $('connectionsOpen');
    if (openLinkBtn) openLinkBtn.textContent = isEn ? 'Open standalone settings' : '打开独立设置页';
    const addrNode = $('connectionsAddress');
    if (addrNode) addrNode.textContent = 'http://127.0.0.1:47841/';

    tabIds.forEach((id, i) => {
      const tab = $(id);
      if (!tab) return;
      const active = engines[i] === pState.engine;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });

    renderSavedPills();
    renderCliBadge();
    renderWorkModes();
    if (pState.engine === 'api') {
      renderApiPresets();
      renderCredentialBadge(currentConnection('api'));
    } else {
      renderCliModelPicker();
      syncCliSelectFromInputs();
    }
    updateApiEndpointHint();
    updateCommandPreview();
  }

  function switchEngine(nextEngine) {
    if (!engines.includes(nextEngine)) return;
    pState.engine = nextEngine;
    pState.forgetCredential = false;
    pState.confirmRoutePending = false;
    setStatus('');
    setProbeStatus('');
    renderI18n();
    populateFormFromSelection();
    if (nextEngine !== 'api' && !pState.inspectCache[nextEngine]) {
      runInspect(nextEngine);
    }
  }

  function bind() {
    openBtn.addEventListener('click', () => {
      const fb = $('connectionsFeedback');
      if (fb) fb.textContent = '';
      setStatus('');
      setProbeStatus('');
      openBtn.focus({ preventScroll: true });
      dialog.showModal();
      renderI18n();
      refreshSnapshotAndInspect(false);
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', () => dialog.close());
    }
    dialog.addEventListener('close', () => {
      if (pState.activeCheckId) {
        callConn({ op: 'cancel', id: pState.activeCheckId }).catch(() => {});
      }
      openBtn.focus({ preventScroll: true });
    });

    if (tabsWrap) {
      tabsWrap.addEventListener('click', (event) => {
        const btn = event.target.closest('button[data-engine]');
        if (!btn) return;
        switchEngine(btn.dataset.engine);
      });
      tabsWrap.addEventListener('keydown', (event) => {
        const curIdx = engines.indexOf(pState.engine);
        const next = { Home: 0, End: 2, ArrowLeft: (curIdx + 2) % 3, ArrowRight: (curIdx + 1) % 3 }[event.key];
        if (!Number.isInteger(next)) return;
        event.preventDefault();
        switchEngine(engines[next]);
        $(tabIds[next])?.focus();
      });
    }

    $('connRescanBtn')?.addEventListener('click', () => runInspect(pState.engine));

    $('connCliModelSelect')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === '__custom__') {
        $('connModelInput')?.focus();
        return;
      }
      const sep = val.indexOf(':::');
      if (sep >= 0) {
        const prov = val.slice(0, sep);
        const mod = val.slice(sep + 3);
        $('connProviderInput').value = prov;
        $('connModelInput').value = mod;
        if (pState.engine === 'dsh' && isAutoConnName($('connNameInput').value)) {
          const hit = getDshCatalogOptions().find((o) => o.provider === prov && o.model === mod);
          $('connNameInput').value = suggestDshConnName(prov, hit?.providerDisplay || '');
        }
        $('connConfirmRouteBox').classList.add('hidden');
        setProbeStatus('');
        if (pState.engine === 'dsh') renderCliQuickChips(getDshCatalogOptions());
        else if (pState.engine === 'codex') renderCliQuickChips();
        updateCliProbeAvailability();
        updateCommandPreview();
      }
    });

    $('connBaseUrlInput')?.addEventListener('input', () => {
      const v = $('connBaseUrlInput').value.trim();
      if (/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(v)) {
        $('connLoopbackCheck').checked = true;
      }
      updateApiEndpointHint();
    });

    $('connCredModeSelect')?.addEventListener('change', () => {
      renderCredentialBadge(currentConnection('api'));
    });

    $('connForgetKeyBtn')?.addEventListener('click', () => {
      pState.forgetCredential = true;
      $('connApiKeyInput').value = '';
      renderCredentialBadge(currentConnection('api'));
      setStatus(en() ? 'Key marked for removal; click Save to apply.' : '已标记清除密钥，点击保存后生效。', 'warn');
    });

    $('connModelInput')?.addEventListener('input', () => {
      clearPendingProbe();
      if (pState.engine !== 'api') {
        syncCliSelectFromInputs();
        renderCliQuickChips(pState.engine === 'dsh' ? getDshCatalogOptions() : []);
        updateCliProbeAvailability();
      } else {
        renderApiModelChips();
      }
      updateCommandPreview();
    });

    $('connProviderInput')?.addEventListener('input', () => {
      clearPendingProbe();
      if (pState.engine !== 'api') {
        syncCliSelectFromInputs();
        renderCliQuickChips(pState.engine === 'dsh' ? getDshCatalogOptions() : []);
        updateCliProbeAvailability();
      }
      updateCommandPreview();
    });

    $('connEffortSelect')?.addEventListener('change', () => {
      clearPendingProbe();
      updateCommandPreview();
    });

    $('connSaveUseBtn')?.addEventListener('click', () => handleSave(true));
    $('connSaveOnlyBtn')?.addEventListener('click', () => handleSave(false));
    $('connDeleteBtn')?.addEventListener('click', () => handleDelete());
    $('connFetchModelsBtn')?.addEventListener('click', () => handleFetchModels());
    $('connApiProbeBtn')?.addEventListener('click', () => executeProbe(false));
    $('connProbeBtn')?.addEventListener('click', () => executeProbe(false));
    $('connConfirmRouteYes')?.addEventListener('click', () => executeProbe(true));
    $('connConfirmRouteNo')?.addEventListener('click', () => {
      clearPendingProbe();
    });
    $('connCancelProbeBtn')?.addEventListener('click', () => {
      if (pState.activeCheckId) {
        callConn({ op: 'cancel', id: pState.activeCheckId }).catch(() => {});
      }
    });

    $('connResetCodexBtn')?.addEventListener('click', async () => {
      try {
        const res = await callConn({ op: 'reset-codex-path' });
        pState.snapshot.codexOverride = Boolean(res.codexOverride);
        renderRestoreCodexButton();
        await runInspect('codex');
        setStatus(en() ? 'Restored Codex autodetection.' : '已恢复 Codex CLI 自动发现。', 'ok');
      } catch (err) {
        setStatus(errMsg(err.code), 'error');
      }
    });

    $('connectionsOpen')?.addEventListener('click', async () => {
      try {
        const reply = await app.openLink({ url: `http://127.0.0.1:47841/#${pState.engine}-${getLang()}` });
        if (reply?.isError) throw new Error();
      } catch {
        const fb = $('connectionsFeedback');
        if (fb) {
          fb.textContent = en()
            ? 'Open the address above in your local browser.'
            : '请在本机浏览器打开上面的地址。';
        }
      }
    });
  }

  return {
    renderI18n,
    bind,
    isOpen: () => Boolean(dialog.open),
  };
}
