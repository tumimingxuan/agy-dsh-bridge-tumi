import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'DSH Bridge Monitor', version: '1.0.0' }, {});

const AGY_STATUS_LABELS = {
  idle: '待命',
  planning: '规划中',
  delegating: '派活中',
  waiting: '等待 DSH',
  reviewing: '审查验收',
  working: '执行中',
  done: '已完成',
  error: '异常',
};

const DSH_STATUS_LABELS = {
  idle: '休眠',
  booting: '启动中',
  thinking: '思考中',
  tool: '调用工具',
  responding: '生成回复',
  done: '已交付',
  error: '执行失败',
};

const PHASE_STATUS_LABELS = {
  pending: '待开始',
  in_progress: '进行中',
  done: '已完成',
  blocked: '受阻',
};

const OWNER_LABELS = {
  antigravity: 'Antigravity',
  dsh: 'DSH',
  both: '协同',
};

const state = {
  missionId: null,
  missions: [],
  missionState: null,
  planStats: { totalTasks: 0, doneTasks: 0, inProgressTasks: 0, blockedTasks: 0, percent: 0 },
  transcript: [],
  transcriptTotal: 0,
  quota: null,
  splitOpen: false,
  selectedWorkerId: null, // null => All workers
  selectedRunId: null, // null => all runs (within selectedWorkerId)
  filter: 'all', // 'all' | 'chat' | 'tools'
  search: '',
  autoScroll: true,
  expandedPhases: new Map(), // phaseId -> boolean
  canMessage: false,
  pollTimer: null,
  tickTimer: null,
  inFlight: false,
};

const el = {
  brandDot: document.getElementById('brandDot'),
  missionTitle: document.getElementById('missionTitle'),
  missionGoal: document.getElementById('missionGoal'),
  liveBadge: document.getElementById('liveBadge'),
  missionSelect: document.getElementById('missionSelect'),
  avatarSkinSelect: document.getElementById('avatarSkinSelect'),
  quotaBtn: document.getElementById('quotaBtn'),
  quotaText: document.getElementById('quotaText'),
  toggleSplitBtn: document.getElementById('toggleSplitBtn'),
  msgCountBadge: document.getElementById('msgCountBadge'),
  refreshBtn: document.getElementById('refreshBtn'),

  workspaceSplit: document.getElementById('workspaceSplit'),
  avatarGrid: document.getElementById('avatarGrid'),
  dshSwarmGrid: document.getElementById('dshSwarmGrid'),
  cardAgy: document.getElementById('cardAgy'),
  agyAvatarWrap: document.getElementById('agyAvatarWrap'),
  agyStatusDot: document.getElementById('agyStatusDot'),
  agyName: document.getElementById('agyName'),
  agyStatusChip: document.getElementById('agyStatusChip'),
  agyActivity: document.getElementById('agyActivity'),
  agyMeta: document.getElementById('agyMeta'),

  bridgeConnector: document.getElementById('bridgeConnector'),
  connectorArrow: document.getElementById('connectorArrow'),
  connectorLabel: document.getElementById('connectorLabel'),

  cardDsh: document.getElementById('cardDsh'),
  dshAvatarWrap: document.getElementById('dshAvatarWrap'),
  dshStatusDot: document.getElementById('dshStatusDot'),
  dshName: document.getElementById('dshName'),
  dshStatusChip: document.getElementById('dshStatusChip'),
  dshActivity: document.getElementById('dshActivity'),
  dshMeta: document.getElementById('dshMeta'),

  planProgressSummary: document.getElementById('planProgressSummary'),
  planPercentPill: document.getElementById('planPercentPill'),
  segmentedBar: document.getElementById('segmentedBar'),
  phaseList: document.getElementById('phaseList'),

  runsCountPill: document.getElementById('runsCountPill'),
  runsWorkerFilter: document.getElementById('runsWorkerFilter'),
  runsList: document.getElementById('runsList'),

  splitPane: document.getElementById('splitPane'),
  closeSplitBtn: document.getElementById('closeSplitBtn'),
  closeSplitIconBtn: document.getElementById('closeSplitIconBtn'),
  splitTitle: document.getElementById('splitTitle'),
  splitSub: document.getElementById('splitSub'),
  splitScopeBtn: document.getElementById('splitScopeBtn'),
  splitWorkerTabs: document.getElementById('splitWorkerTabs'),
  splitMetaBar: document.getElementById('splitMetaBar'),
  traceSearchInput: document.getElementById('traceSearchInput'),
  autoScrollBtn: document.getElementById('autoScrollBtn'),
  conversationStream: document.getElementById('conversationStream'),

  composerBar: document.getElementById('composerBar'),
  composerInput: document.getElementById('composerInput'),
  composerSendBtn: document.getElementById('composerSendBtn'),
  composerStatus: document.getElementById('composerStatus'),
};

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyTheme(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

function formatDuration(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatClock(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 8);
  return d.toTimeString().slice(0, 8);
}

function formatTokens(n) {
  const num = Number(n || 0);
  if (!num) return '0';
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
  return String(num);
}

function renderMarkdown(md) {
  if (!md) return '';
  const lines = String(md).split(/\r?\n/);
  const out = [];
  let inCode = false;
  let codeLines = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  const inline = (txt) =>
    esc(txt)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('```')) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        out.push(`<pre class="md-pre"><code>${esc(codeLines.join('\n'))}</code></pre>`);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(raw);
      continue;
    }
    if (!trimmed) {
      closeList();
      continue;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        out.push('<ul class="md-list">');
        inList = true;
      }
      out.push(`<li>${inline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
      continue;
    }
    closeList();
    if (trimmed.startsWith('### ')) {
      out.push(`<h4 class="md-h">${inline(trimmed.slice(4))}</h4>`);
    } else if (trimmed.startsWith('## ')) {
      out.push(`<h3 class="md-h">${inline(trimmed.slice(3))}</h3>`);
    } else if (trimmed.startsWith('# ')) {
      out.push(`<h3 class="md-h">${inline(trimmed.slice(2))}</h3>`);
    } else if (trimmed.startsWith('> ')) {
      out.push(`<blockquote class="md-quote">${inline(trimmed.slice(2))}</blockquote>`);
    } else {
      out.push(`<p class="md-p">${inline(trimmed)}</p>`);
    }
  }
  if (inCode) {
    out.push(`<pre class="md-pre"><code>${esc(codeLines.join('\n'))}</code></pre>`);
  }
  closeList();
  return out.join('');
}

function isAnyRunActive() {
  const runs = state.missionState?.runs || [];
  return runs.some((r) => r.status === 'running');
}

function renderMissionSelect() {
  const list = state.missions || [];
  if (list.length === 0) {
    el.missionSelect.innerHTML = '<option value="">暂无任务</option>';
    el.missionSelect.disabled = true;
    return;
  }
  el.missionSelect.disabled = false;
  const html = list
    .map((m) => {
      const activeDot = m.activeRuns > 0 ? '● ' : '';
      const pct = typeof m.progressPercent === 'number' ? ` (${m.progressPercent}%)` : '';
      const selected = m.missionId === state.missionId ? ' selected' : '';
      return `<option value="${esc(m.missionId)}"${selected}>${esc(activeDot + m.title + pct)}</option>`;
    })
    .join('');
  el.missionSelect.innerHTML = html;
}

function renderQuota() {
  const q = state.quota;
  if (!q || !q.ok || !Array.isArray(q.windows) || q.windows.length === 0) {
    el.quotaText.textContent = '查额度';
    el.quotaBtn.title = q?.error ? `额度查询失败：${q.error}（点击重试）` : '点击查询 ChatGPT 5h / 7d 剩余额度';
    return;
  }
  const parts = q.windows.map((w) => `${w.label} ${w.remainingPercent}%`);
  el.quotaText.textContent = parts.join(' · ');
  const tooltip = q.windows
    .map((w) => `[${w.label}] 剩余 ${w.remainingPercent}%（已用 ${w.usedPercent}%）刷新: ${w.resetsAt}`)
    .join('\n');
  el.quotaBtn.title = `ChatGPT (${q.planType || q.profile || 'SIWC'})\n${tooltip}\n点击刷新`;
}

function getWorkers() {
  return Array.isArray(state.missionState?.workers) ? state.missionState.workers : [];
}

function ownerDisplay(owner) {
  if (!owner) return '协同';
  return OWNER_LABELS[owner] || owner;
}

function ownerCssClass(owner) {
  if (owner === 'antigravity') return 'owner-antigravity';
  if (owner === 'dsh') return 'owner-dsh';
  if (owner === 'both' || !owner) return 'owner-both';
  return 'owner-worker';
}

function ensureSwarmTile(key, isAll) {
  const assets = window.__DSH_ASSETS__ || {};
  let tile = el.dshSwarmGrid.querySelector(`[data-worker-tile="${CSS.escape(key)}"]`);
  if (tile) return tile;

  tile = document.createElement('button');
  tile.className = 'swarm-tile';
  tile.type = 'button';
  tile.setAttribute('data-worker-tile', key);

  const coreHtml = isAll
    ? `<div class="avatar-core swarm-all-core">
        <img class="avatar-sprite" src="${assets.dshAll || ''}" alt="All" draggable="false" />
      </div>`
    : `<div class="avatar-core dsh-core">
        <img class="avatar-sprite sprite-waiting" src="${assets.dshWaiting || ''}" alt="DSH 等待中" draggable="false" />
        <span class="avatar-sprite sprite-working sprite-viewport" aria-label="DSH 工作中">
          <img class="sprite-sheet-img" src="${assets.dshWorking || ''}" alt="" draggable="false" />
        </span>
      </div>`;

  tile.innerHTML = `<div class="avatar-ring-wrap" data-status="idle">
      <svg class="avatar-ring-svg" viewBox="0 0 68 68" aria-hidden="true">
        <rect class="ring-track" x="3" y="3" width="62" height="62" rx="14" ry="14" pathLength="100" />
        <rect class="ring-arc" x="3" y="3" width="62" height="62" rx="14" ry="14" pathLength="100" />
      </svg>
      ${coreHtml}
      <span class="status-dot" data-status="idle"></span>
    </div>
    <span class="swarm-tile-name"></span>
    <span class="swarm-tile-model"></span>`;

  el.dshSwarmGrid.appendChild(tile);
  return tile;
}

const AVATAR_OVERRIDE_STORAGE_KEY = 'dsh_bridge_avatar_overrides_v1';

// 预设角色中文显示名（新增到 assets/models 的立绘会自动以文件名加入列表）
const AVATAR_SKIN_LABELS = {
  dsh: '🐟 大肥鱼 (默认)',
  chatgpt: 'ChatGPT',
  'chatgpt-alt': '🐉 ChatGPT 龙娘',
  claude: 'Claude',
  gemini: 'Gemini',
  glm: 'GLM',
  grok: 'Grok',
  hunyuan: '混元 Hunyuan',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  qwen: 'Qwen',
};

function loadAvatarOverrides() {
  try {
    const raw = window.localStorage?.getItem(AVATAR_OVERRIDE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveAvatarOverrides(map) {
  try {
    window.localStorage?.setItem(AVATAR_OVERRIDE_STORAGE_KEY, JSON.stringify(map || {}));
  } catch {
    // 某些沙盒环境可能禁用 localStorage，忽略即可
  }
}

const avatarOverrides = loadAvatarOverrides();

function normalizeModelOverrideKey(modelName) {
  const raw = String(modelName || '').trim().toLowerCase();
  return raw || '__default__';
}

function getActiveModelForSkinSelect() {
  const st = state.missionState;
  const workers = getWorkers();
  if (workers.length >= 2 && state.selectedWorkerId) {
    const w = workers.find((item) => item.workerId === state.selectedWorkerId);
    if (w) return w.model || '';
  }
  return st?.agents?.dsh?.model || '';
}

function populateAvatarSkinSelect() {
  if (!el.avatarSkinSelect) return;
  const assets = window.__DSH_ASSETS__ || {};
  const modelKeys = Object.keys(assets.models || {}).sort();
  const options = [
    { value: '', label: '🎨 头像: 自动' },
    { value: 'dsh', label: AVATAR_SKIN_LABELS.dsh },
    ...modelKeys.map((k) => ({
      value: k,
      label: AVATAR_SKIN_LABELS[k] || k,
    })),
  ];
  el.avatarSkinSelect.innerHTML = options
    .map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`)
    .join('');
}

function syncAvatarSkinSelectValue() {
  if (!el.avatarSkinSelect) return;
  const activeModel = getActiveModelForSkinSelect();
  const key = normalizeModelOverrideKey(activeModel);
  const assets = window.__DSH_ASSETS__ || {};
  const rawOverride = avatarOverrides[key] || '';
  const currentOverride =
    rawOverride === '' || rawOverride === 'dsh' || Boolean(assets.models?.[rawOverride])
      ? rawOverride
      : '';
  if (el.avatarSkinSelect.value !== currentOverride) {
    el.avatarSkinSelect.value = currentOverride;
  }
  const modelTip = activeModel ? `当前模型: ${activeModel}` : '当前默认模型';
  el.avatarSkinSelect.title = `手动切换头像（${modelTip}）`;
}

// 去掉供应商前缀（如 @huai_xin/...:: 或 zai::），只保留干净的模型型号
function stripProviderPrefix(modelName) {
  const s = String(modelName || '').trim();
  if (!s) return '未指定模型';
  const idx = s.lastIndexOf('::');
  return idx >= 0 ? s.slice(idx + 2) : s;
}

// 根据模型名推断 Agent + 模型 显示名称（如 DSH-GLM、DSH-DeepSeek、DSH-GPT）
function inferAgentDisplayName(modelName, explicitName) {
  const raw = String(modelName || '').toLowerCase();
  let family = '';
  if (/codex/.test(raw)) family = 'Codex';
  else if (/zcode/.test(raw)) family = 'ZCode';
  else if (/chatgpt|gpt-|openai/.test(raw)) family = 'GPT';
  else if (/claude|anthropic/.test(raw)) family = 'Claude';
  else if (/deepseek/.test(raw)) family = 'DeepSeek';
  else if (/glm|zhipu|zai::/.test(raw)) family = 'GLM';
  else if (/qwen|dashscope/.test(raw)) family = 'Qwen';
  else if (/hy\d|hunyuan/.test(raw)) family = 'Hunyuan';
  else if (/kimi|moonshot/.test(raw)) family = 'Kimi';
  else if (/minimax/.test(raw)) family = 'MiniMax';
  else if (/grok|xai/.test(raw)) family = 'Grok';
  else if (/gemini|google/.test(raw)) family = 'Gemini';
  if (family) return `DSH-${family}`;
  return explicitName || 'DSH';
}

// 格式化右侧模型详情（纯模型型号 + 最近一次耗时/速度）
function formatModelMeta(modelName, runs) {
  const base = stripProviderPrefix(modelName);
  const latest = Array.isArray(runs) && runs.length > 0 ? runs[runs.length - 1] : null;
  if (!latest || !latest.durationMs) return base;
  const sec = (latest.durationMs / 1000).toFixed(1);
  return `${base} · ${sec}s`;
}

// 根据模型名称解析对应的像素头像（优先使用手动指定，未匹配时自动回退到默认大肥鱼图标）
function resolveModelSprite(modelName) {
  const assets = window.__DSH_ASSETS__ || {};
  const fallback = {
    waiting: assets.dshWaiting || '',
    working: assets.dshWorking || '',
  };
  const models = assets.models || {};
  const overrideKey = avatarOverrides[normalizeModelOverrideKey(modelName)];
  if (overrideKey === 'dsh') return fallback;
  if (overrideKey && models[overrideKey]) {
    const manual = models[overrideKey];
    return {
      waiting: manual.waiting || fallback.waiting,
      working: manual.working || fallback.working,
    };
  }

  const raw = String(modelName || '').toLowerCase();
  if (!raw) return fallback;

  let key = null;
  if (/(^|[^a-z])(chatgpt|codex|gpt|openai|o1|o3|o4)([^a-z]|$)|gpt-|codex/.test(raw)) {
    key = 'chatgpt';
  } else if (/claude|anthropic/.test(raw)) {
    key = 'claude';
  } else if (/gemini|google/.test(raw)) {
    key = 'gemini';
  } else if (/glm|zhipu|zai::/.test(raw)) {
    key = 'glm';
  } else if (/grok|xai/.test(raw)) {
    key = 'grok';
  } else if (/hy\d|hunyuan/.test(raw)) {
    key = 'hunyuan';
  } else if (/kimi|moonshot/.test(raw)) {
    key = 'kimi';
  } else if (/minimax/.test(raw)) {
    key = 'minimax';
  } else if (/qwen|dashscope/.test(raw)) {
    key = 'qwen';
  }

  const hit = key ? models[key] : null;
  if (!hit) return fallback;
  return {
    waiting: hit.waiting || fallback.waiting,
    working: hit.working || fallback.working,
  };
}

// 按模型名动态更新卡片头像（仅在地址变化时赋值，避免重置 CSS 动画）
function applyAvatarSprites(container, modelName) {
  if (!container) return;
  const sprite = resolveModelSprite(modelName);
  const waitImg = container.querySelector('.sprite-waiting');
  const workImg = container.querySelector('.sprite-sheet-img');
  if (waitImg && sprite.waiting && waitImg.getAttribute('src') !== sprite.waiting) {
    waitImg.setAttribute('src', sprite.waiting);
  }
  if (workImg && sprite.working && workImg.getAttribute('src') !== sprite.working) {
    workImg.setAttribute('src', sprite.working);
  }
}

function updateSwarmTile(tile, { status, selected, name, model, title }) {
  tile.classList.toggle('selected', Boolean(selected));
  if (tile.dataset.status !== status) tile.dataset.status = status;
  if (tile.title !== title) tile.title = title;

  const ring = tile.querySelector('.avatar-ring-wrap');
  if (ring && ring.dataset.status !== status) ring.dataset.status = status;

  const dot = tile.querySelector('.status-dot');
  if (dot && dot.dataset.status !== status) dot.dataset.status = status;

  const nameEl = tile.querySelector('.swarm-tile-name');
  if (nameEl && nameEl.textContent !== name) nameEl.textContent = name;

  const modelEl = tile.querySelector('.swarm-tile-model');
  if (modelEl && modelEl.textContent !== model) modelEl.textContent = model;

  if (tile.getAttribute('data-worker-tile') !== '__all__') {
    applyAvatarSprites(tile, model);
  }
}

function renderDshSwarmGrid(workers) {
  const activeCount = workers.filter((w) =>
    ['booting', 'thinking', 'tool', 'responding'].includes(w.status)
  ).length;
  const allStatus = activeCount > 0 ? 'working' : workers.some((w) => w.status === 'error') ? 'error' : 'done';
  const expectedKeys = ['__all__', ...workers.map((w) => w.workerId)];
  const expectedSet = new Set(expectedKeys);

  // Remove stale tiles only when worker roster changes (e.g. mission switch)
  for (const existing of [...el.dshSwarmGrid.querySelectorAll('[data-worker-tile]')]) {
    const key = existing.getAttribute('data-worker-tile');
    if (!expectedSet.has(key)) {
      existing.remove();
    }
  }

  // Reconcile All tile in-place so CSS animations never reset on 900ms polls
  const allTile = ensureSwarmTile('__all__', true);
  updateSwarmTile(allTile, {
    status: allStatus,
    selected: state.selectedWorkerId === null,
    name: 'All',
    model: activeCount > 0 ? `${activeCount}/${workers.length} 运行` : `${workers.length} 个会话`,
    title: `查看全部 ${workers.length} 个 DSH 会话`,
  });

  // 按子代理数量自动分配对称列数（2~4人用2列，5~6人用3列实现“三三”排布，7~8人用4列）
  const cols = workers.length >= 7 ? 4 : workers.length >= 5 ? 3 : 2;
  el.dshSwarmGrid.dataset.cols = String(cols);

  // 动态更新 All 汇总框内的真实模型立绘合照（最多展示 8 个）
  const allCore = allTile.querySelector('.swarm-all-core');
  if (allCore) {
    const shown = workers.slice(0, 8);
    const tier = shown.length >= 7 ? 'lg' : shown.length >= 4 ? 'md' : 'sm';
    allTile.dataset.collageTier = tier;
    const collageKey = shown.map((w) => `${w.workerId}:${w.model || ''}`).join('|');
    if (allCore.dataset.collageKey !== collageKey) {
      allCore.dataset.collageKey = collageKey;
      const itemsHtml = shown
        .map((w) => {
          const sp = resolveModelSprite(w.model);
          return `<img class="collage-avatar" src="${esc(sp.waiting)}" alt="${esc(w.label || w.workerId)}" />`;
        })
        .join('');
      allCore.innerHTML = `<div class="swarm-collage" data-count="${shown.length}">${itemsHtml}</div>`;
    }
  }

  for (const w of workers) {
    const tile = ensureSwarmTile(w.workerId, false);
    const stLabel = DSH_STATUS_LABELS[w.status] || w.status;
    const cleanModel = stripProviderPrefix(w.model);
    const displayName = inferAgentDisplayName(w.model, w.label || w.workerId);
    updateSwarmTile(tile, {
      status: w.status,
      selected: state.selectedWorkerId === w.workerId,
      name: displayName,
      model: cleanModel,
      title: `${displayName} (${w.label || w.workerId}) · ${stLabel}\n模型: ${cleanModel}\n${w.activity || ''}`,
    });
    // 仍按完整模型名匹配对应像素立绘
    applyAvatarSprites(tile, w.model);
  }
}

function renderHeaderAndAvatars() {
  const st = state.missionState;
  if (!st) return;

  el.missionTitle.textContent = st.title || 'DSH 协同面板';
  el.missionGoal.textContent = st.goal || 'Antigravity ↔ DSH 实时协同';

  const workers = getWorkers();
  const isMulti = workers.length >= 2;
  const running = isAnyRunActive();
  const agy = st.agents?.antigravity || {};
  const dsh = st.agents?.dsh || {};
  const link = st.link || {};

  const agyStatus = agy.status || 'idle';
  const dshStatus = dsh.status || 'idle';

  // Top live badge
  let liveState = 'idle';
  let liveText = '已连接 · 待命';
  if (running) {
    liveState = 'running';
    const activeW = workers.filter((w) => ['booting', 'thinking', 'tool', 'responding'].includes(w.status)).length;
    liveText = isMulti
      ? `DSH 并行中 · ${activeW}/${workers.length} 路`
      : `DSH 执行中 · ${DSH_STATUS_LABELS[dshStatus] || dshStatus}`;
  } else if (dshStatus === 'error' || agyStatus === 'error') {
    liveState = 'error';
    liveText = '存在异常';
  } else if (agyStatus !== 'idle' && agyStatus !== 'done') {
    liveState = 'active';
    liveText = `Antigravity ${AGY_STATUS_LABELS[agyStatus] || agyStatus}`;
  } else if (agyStatus === 'done') {
    liveState = 'done';
    liveText = '协同已完成';
  }
  el.liveBadge.textContent = liveText;
  el.liveBadge.dataset.state = liveState;
  el.brandDot.dataset.state = liveState;

  const peerName = inferAgentDisplayName(dsh.model, dsh.name);
  const replacePeer = (text) => (peerName && peerName !== 'DSH' ? String(text || '').replace(/\bDSH\b/g, peerName) : String(text || ''));
  const agyStatusLabel = agyStatus === 'waiting' ? `等待 ${peerName}` : (AGY_STATUS_LABELS[agyStatus] || agyStatus);

  // Antigravity avatar
  el.cardAgy.dataset.status = agyStatus;
  el.agyAvatarWrap.dataset.status = agyStatus;
  el.agyStatusDot.dataset.status = agyStatus;
  el.agyStatusChip.dataset.status = agyStatus;
  el.agyName.textContent = agy.name || 'Antigravity';
  el.agyStatusChip.textContent = agyStatusLabel;
  el.agyActivity.textContent = replacePeer(agy.activity || '待命中');
  const agyModelLabel = !agy.model || agy.model === 'Gemini' || agy.model === 'Claude Sonnet 5.5 Low' ? 'Gemini 4 Neon Low' : agy.model;
  applyAvatarSprites(el.cardAgy, agyModelLabel);
  el.agyMeta.textContent = `${agy.role || '主控协调者'} · ${agyModelLabel}`;

  // DSH slot: 1<->1 single avatar OR 1<->N Swarm grid
  el.avatarGrid.classList.toggle('multi-worker', isMulti);
  el.cardDsh.classList.toggle('hidden', isMulti);
  el.dshSwarmGrid.classList.toggle('hidden', !isMulti);

  if (isMulti) {
    if (state.selectedWorkerId && !workers.some((w) => w.workerId === state.selectedWorkerId)) {
      state.selectedWorkerId = null;
    }
    renderDshSwarmGrid(workers);
  } else {
    state.selectedWorkerId = null;
    el.cardDsh.dataset.status = dshStatus;
    el.dshAvatarWrap.dataset.status = dshStatus;
    el.dshStatusDot.dataset.status = dshStatus;
    el.dshStatusChip.dataset.status = dshStatus;
    el.dshName.textContent = inferAgentDisplayName(dsh.model, dsh.name);
    el.dshStatusChip.textContent = DSH_STATUS_LABELS[dshStatus] || dshStatus;
    el.dshActivity.textContent = dsh.activity || '等待接收派发任务';
    el.dshMeta.textContent = formatModelMeta(dsh.model, st.runs);
    applyAvatarSprites(el.cardDsh, dsh.model);
  }
  syncAvatarSkinSelectValue();

  // Bridge connector
  const dir = link.direction || (running ? 'active' : 'idle');
  el.bridgeConnector.dataset.direction = dir;
  const arrowMap = {
    idle: '⇄',
    to_dsh: '➜',
    active: '⚡',
    to_agy: '⬅',
    error: '✕',
  };
  el.connectorArrow.textContent = arrowMap[dir] || '⇄';
  el.connectorLabel.textContent = replacePeer(link.label || (running ? `${peerName} 执行中` : '通道就绪'));

  // Message badge
  const chatCount = state.transcript.filter((m) => m.kind === 'prompt' || m.kind === 'reply' || m.kind === 'note').length;
  el.msgCountBadge.textContent = String(chatCount);
}

function renderPlan() {
  const st = state.missionState;
  const phases = Array.isArray(st?.phases) ? st.phases : [];
  const stats = state.planStats || { totalTasks: 0, doneTasks: 0, percent: 0 };

  el.planProgressSummary.textContent = `${stats.doneTasks} / ${stats.totalTasks} 任务`;
  el.planPercentPill.textContent = `${stats.percent}%`;
  el.segmentedBar.setAttribute('aria-valuenow', String(stats.percent));

  if (phases.length === 0) {
    el.segmentedBar.innerHTML = '<div class="seg-item" data-status="pending" style="flex:1"></div>';
    el.phaseList.innerHTML =
      '<div class="empty-hint">暂无总计划分段。Antigravity 启动协同任务时会自动生成分段计划。</div>';
    return;
  }

  // Segmented bar: one proportional segment per phase
  el.segmentedBar.innerHTML = phases
    .map((p) => {
      const tasks = Array.isArray(p.tasks) ? p.tasks : [];
      const weight = Math.max(1, tasks.length);
      const done = tasks.filter((t) => t.status === 'done').length;
      const ratio = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : p.status === 'done' ? 100 : 0;
      const tip = `${p.title}（${PHASE_STATUS_LABELS[p.status] || p.status} · ${ratio}%）`;
      return `<div class="seg-item" data-status="${esc(p.status)}" style="flex:${weight}" title="${esc(tip)}">
        <div class="seg-fill" style="width:${p.status === 'in_progress' ? Math.max(18, ratio) : p.status === 'done' ? 100 : 0}%"></div>
      </div>`;
    })
    .join('');

  // Phase cards
  el.phaseList.innerHTML = phases
    .map((p, idx) => {
      const tasks = Array.isArray(p.tasks) ? p.tasks : [];
      const doneCount = tasks.filter((t) => t.status === 'done').length;
      const defaultExpanded = p.status === 'in_progress' || p.status === 'blocked' || phases.length <= 2;
      const isExpanded = state.expandedPhases.has(p.id) ? state.expandedPhases.get(p.id) : defaultExpanded;
      const ownerText = ownerDisplay(p.owner);
      const statusText = PHASE_STATUS_LABELS[p.status] || p.status;
      const countText = tasks.length > 0 ? `${doneCount}/${tasks.length}` : statusText;

      const tasksHtml =
        tasks.length > 0
          ? `<div class="phase-tasks">
              ${tasks
                .map((t) => {
                  const icon =
                    t.status === 'done'
                      ? '✓'
                      : t.status === 'in_progress'
                        ? '●'
                        : t.status === 'blocked'
                          ? '!'
                          : '○';
                  const runBtn = t.runId
                    ? `<button class="task-run-link" type="button" data-open-run="${esc(t.runId)}" title="在分栏查看此次 DSH 对话">查看对话 ↗</button>`
                    : '';
                  return `<div class="task-row" data-status="${esc(t.status)}">
                    <span class="task-check" data-status="${esc(t.status)}">${icon}</span>
                    <span class="task-title">${esc(t.title)}</span>
                    <span class="task-owner ${esc(ownerCssClass(t.owner))}">${esc(ownerDisplay(t.owner))}</span>
                    ${runBtn}
                  </div>`;
                })
                .join('')}
            </div>`
          : '';

      return `<div class="phase-item${isExpanded ? ' expanded' : ''}" data-phase-id="${esc(p.id)}" data-status="${esc(p.status)}">
        <button class="phase-head" type="button" data-toggle-phase="${esc(p.id)}">
          <span class="phase-caret">${isExpanded ? '▾' : '▸'}</span>
          <span class="phase-index">P${idx + 1}</span>
          <span class="phase-title">${esc(p.title)}</span>
          <span class="phase-owner ${esc(ownerCssClass(p.owner))}">${esc(ownerText)}</span>
          <span class="phase-status" data-status="${esc(p.status)}">${esc(countText)}</span>
        </button>
        ${isExpanded && p.summary ? `<div class="phase-summary">${esc(p.summary)}</div>` : ''}
        ${isExpanded ? tasksHtml : ''}
      </div>`;
    })
    .join('');
}

function renderRuns() {
  const allRuns = Array.isArray(state.missionState?.runs) ? state.missionState.runs : [];
  const workers = getWorkers();
  const isMulti = workers.length >= 2;

  el.runsWorkerFilter.classList.toggle('hidden', !isMulti);
  if (isMulti) {
    const pills = [
      `<button class="worker-pill${state.selectedWorkerId === null ? ' active' : ''}" type="button" data-filter-worker="__all__">All (${allRuns.length})</button>`,
      ...workers.map((w) => {
        const cnt = allRuns.filter((r) => (r.workerId || 'default') === w.workerId).length;
        const active = state.selectedWorkerId === w.workerId;
        return `<button class="worker-pill${active ? ' active' : ''}" type="button" data-filter-worker="${esc(w.workerId)}">
          <span class="worker-pill-dot" data-status="${esc(w.status)}"></span>
          <span>${esc(w.label || w.workerId)} (${cnt})</span>
        </button>`;
      }),
    ];
    el.runsWorkerFilter.innerHTML = pills.join('');
  }

  const runs = state.selectedWorkerId
    ? allRuns.filter((r) => (r.workerId || 'default') === state.selectedWorkerId)
    : allRuns;

  const runningCount = allRuns.filter((r) => r.status === 'running').length;
  el.runsCountPill.textContent =
    runningCount > 1 ? `${runningCount} 路并行 · 共 ${allRuns.length} 次` : `${allRuns.length} 次调用`;

  if (runs.length === 0) {
    el.runsList.innerHTML =
      '<div class="empty-hint">当前筛选下尚无 DSH 执行记录。派发任务后，可在此实时看到工具调用与进度，点击即可查看完整对话。</div>';
    return;
  }

  const nowMs = Date.now();
  el.runsList.innerHTML = runs
    .map((r) => {
      const isRunning = r.status === 'running';
      const isSelected = state.splitOpen && state.selectedRunId === r.runId;
      const liveMs = isRunning && r.startedAt ? Math.max(0, nowMs - Date.parse(r.startedAt)) : r.durationMs || 0;
      const statusLabel = isRunning ? '执行中' : r.status === 'done' ? '已交付' : '失败';
      const totalTok = r.usage?.totalTokens || 0;
      const recent = Array.isArray(r.recentEvents) ? r.recentEvents.slice(-3) : [];
      const workerBadge = isMulti
        ? `<span class="meta-tag worker-tag">${esc(r.workerLabel || r.workerId || 'DSH')}</span>`
        : '';

      const miniFeedHtml =
        recent.length > 0
          ? `<div class="run-mini-feed">
              ${recent
                .map(
                  (ev) => `<div class="mini-ev" data-status="${esc(ev.status || '')}">
                    <span class="mini-ev-time">${esc(ev.time || '')}</span>
                    <span class="mini-ev-label">${esc(ev.label || '')}</span>
                  </div>`
                )
                .join('')}
            </div>`
          : '';

      const streamPreview =
        isRunning && r.liveStreamText
          ? `<div class="run-stream-preview">${esc(r.liveStreamText.slice(-180))}</div>`
          : !isRunning && r.replyPreview
            ? `<div class="run-reply-preview">${esc(r.replyPreview)}</div>`
            : '';

      return `<div class="run-card${isRunning ? ' running' : ''}${isSelected ? ' selected' : ''}" data-run-id="${esc(r.runId)}" data-status="${esc(r.status)}" role="button" tabindex="0">
        <div class="run-head">
          <div class="run-title-row">
            <span class="run-dot" data-status="${esc(r.status)}"></span>
            <span class="run-title">${esc(r.title || r.runId)}</span>
          </div>
          <span class="run-status-pill" data-status="${esc(r.status)}">${esc(statusLabel)}</span>
        </div>

        <div class="run-current-action">${esc(r.currentAction || (isRunning ? '正在执行…' : '已完成'))}</div>

        ${miniFeedHtml}
        ${streamPreview}

        <div class="run-footer">
          <div class="run-badges">
            ${workerBadge}
            <span class="meta-tag">${esc(r.model || 'gpt-6.2-sol')}</span>
            <span class="meta-tag">${esc(r.permissionMode || 'workspace-write')}</span>
            <span class="meta-tag" data-live-timer="${isRunning ? esc(r.startedAt || '') : ''}">⏱ ${esc(formatDuration(liveMs))}</span>
            <span class="meta-tag">🔧 ${r.toolCount || 0}</span>
            ${totalTok > 0 ? `<span class="meta-tag">🪙 ${esc(formatTokens(totalTok))}</span>` : ''}
          </div>
          <span class="open-split-hint">${isSelected ? '查看中' : '查看对话 →'}</span>
        </div>
      </div>`;
    })
    .join('');
}

function updateLiveTimersOnly() {
  const nodes = el.runsList.querySelectorAll('[data-live-timer]');
  const nowMs = Date.now();
  for (const node of nodes) {
    const started = node.getAttribute('data-live-timer');
    if (!started) continue;
    const ms = Math.max(0, nowMs - Date.parse(started));
    node.textContent = `⏱ ${formatDuration(ms)}`;
  }
}

function renderSplitPane() {
  el.workspaceSplit.classList.toggle('split-open', state.splitOpen);
  el.toggleSplitBtn.classList.toggle('active', state.splitOpen);
  if (!state.splitOpen) return;

  const runs = Array.isArray(state.missionState?.runs) ? state.missionState.runs : [];
  const workers = getWorkers();
  const isMulti = workers.length >= 2;
  const selectedRun = state.selectedRunId ? runs.find((r) => r.runId === state.selectedRunId) || null : null;
  const activeWorkerId = selectedRun ? selectedRun.workerId || 'default' : state.selectedWorkerId;
  const selectedWorker = activeWorkerId ? workers.find((w) => w.workerId === activeWorkerId) || null : null;

  // Render worker channel tabs when multiple workers exist
  el.splitWorkerTabs.classList.toggle('hidden', !isMulti);
  if (isMulti) {
    const tabAllActive = !selectedRun && state.selectedWorkerId === null;
    const tabsHtml = [
      `<button class="worker-pill${tabAllActive ? ' active' : ''}" type="button" data-channel-worker="__all__">🌐 全部时间轴</button>`,
      ...workers.map((w) => {
        const isTabActive = !selectedRun && state.selectedWorkerId === w.workerId;
        return `<button class="worker-pill${isTabActive ? ' active' : ''}" type="button" data-channel-worker="${esc(w.workerId)}">
          <span class="worker-pill-dot" data-status="${esc(w.status)}"></span>
          <span>${esc(w.label || w.workerId)}</span>
        </button>`;
      }),
    ].join('');
    el.splitWorkerTabs.innerHTML = tabsHtml;
  }

  if (selectedRun) {
    el.splitTitle.textContent = selectedRun.title || '单次 DSH 任务对话';
    el.splitSub.textContent = `${selectedRun.workerLabel ? `${selectedRun.workerLabel} · ` : ''}${selectedRun.runId.slice(0, 14)} · ${formatClock(selectedRun.startedAt)}`;
    el.splitScopeBtn.textContent = '查看全部';
    el.splitScopeBtn.classList.remove('hidden');

    const chips = [
      ...(isMulti && selectedRun.workerLabel ? [`<span class="meta-tag worker-tag">${esc(selectedRun.workerLabel)}</span>`] : []),
      `<span class="meta-tag">${esc(selectedRun.model || 'gpt-6.2-sol')}</span>`,
      `<span class="meta-tag">${esc(selectedRun.permissionMode || 'workspace-write')}</span>`,
      `<span class="meta-tag">⏱ ${esc(formatDuration(selectedRun.durationMs || 0))}</span>`,
      `<span class="meta-tag">🔧 ${selectedRun.toolCount || 0} 次工具</span>`,
    ];
    if (selectedRun.usage?.totalTokens) {
      chips.push(
        `<span class="meta-tag">🪙 ${esc(formatTokens(selectedRun.usage.totalTokens))} tok</span>`
      );
    }
    if (selectedRun.sessionId) {
      chips.push(`<span class="meta-tag mono" title="${esc(selectedRun.sessionId)}">SID ${esc(selectedRun.sessionId.slice(0, 14))}…</span>`);
    }
    el.splitMetaBar.innerHTML = chips.join('');
    el.splitMetaBar.classList.remove('hidden');
  } else if (selectedWorker) {
    el.splitTitle.textContent = `${selectedWorker.label || selectedWorker.workerId} 对话频道`;
    el.splitSub.textContent = `${DSH_STATUS_LABELS[selectedWorker.status] || selectedWorker.status} · ${selectedWorker.totalRuns || 0} 轮调用`;
    el.splitScopeBtn.textContent = '全部时间轴';
    el.splitScopeBtn.classList.remove('hidden');
    const chips = [
      `<span class="meta-tag worker-tag">${esc(selectedWorker.label || selectedWorker.workerId)}</span>`,
      `<span class="meta-tag">${esc(selectedWorker.model || '未指定模型')}</span>`,
    ];
    if (selectedWorker.sessionId) {
      chips.push(`<span class="meta-tag mono" title="${esc(selectedWorker.sessionId)}">SID ${esc(selectedWorker.sessionId.slice(0, 14))}…</span>`);
    }
    el.splitMetaBar.innerHTML = chips.join('');
    el.splitMetaBar.classList.remove('hidden');
  } else {
    el.splitTitle.textContent = isMulti ? '反重力 ↔ 全员 DSH 时间轴' : '反重力 ↔ DSH 对话记录';
    el.splitSub.textContent = isMulti
      ? `${workers.length} 个并发会话 · 共 ${runs.length} 轮调用`
      : `全部任务 · 共 ${runs.length} 轮调用`;
    el.splitScopeBtn.classList.add('hidden');
    const sid = state.missionState?.agents?.dsh?.sessionId || '';
    el.splitMetaBar.innerHTML = !isMulti && sid
      ? `<span class="meta-tag mono" title="${esc(sid)}">当前 DSH Session: ${esc(sid)}</span>`
      : '';
    el.splitMetaBar.classList.toggle('hidden', isMulti || !sid);
  }

  // Filter transcript
  const q = state.search.trim().toLowerCase();
  let items = state.transcript.filter((m) => {
    if (selectedRun) {
      if (m.runId && m.runId !== selectedRun.runId) return false;
    } else if (state.selectedWorkerId) {
      const msgWorker = m.workerId || m.meta?.workerId || '';
      if (msgWorker && msgWorker !== state.selectedWorkerId) return false;
      if (!msgWorker && m.kind !== 'note') return false;
    }
    if (state.filter === 'chat') {
      if (m.kind === 'tool_call' || m.kind === 'tool_result' || m.kind === 'thinking') return false;
    } else if (state.filter === 'tools') {
      if (m.kind !== 'tool_call' && m.kind !== 'tool_result' && m.kind !== 'thinking') return false;
    }
    if (q) {
      const hay = `${m.title || ''} ${m.text || ''} ${m.summary || ''} ${m.tool || ''} ${m.preview || ''} ${m.workerLabel || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Group contiguous tool/thinking events into clean collapsible accordions
  const blocks = [];
  let toolBucket = null;
  const flushTools = () => {
    if (toolBucket) {
      blocks.push(toolBucket);
      toolBucket = null;
    }
  };

  for (const item of items) {
    if (item.kind === 'tool_call' || item.kind === 'tool_result' || item.kind === 'thinking') {
      if (!toolBucket || toolBucket.runId !== item.runId) {
        flushTools();
        toolBucket = { type: 'tool_group', runId: item.runId, time: item.time, events: [] };
      }
      toolBucket.events.push(item);
    } else {
      flushTools();
      blocks.push({ type: 'message', item });
    }
  }
  flushTools();

  const htmlParts = blocks.map((blk) => {
    if (blk.type === 'tool_group') {
      const callCount = blk.events.filter((e) => e.kind === 'tool_call').length;
      const thinkCount = blk.events.filter((e) => e.kind === 'thinking').length;
      const runObj = runs.find((r) => r.runId === blk.runId);
      const isRunLive = runObj?.status === 'running';
      const summaryParts = [];
      if (callCount > 0) summaryParts.push(`${callCount} 次工具调用`);
      if (thinkCount > 0) summaryParts.push(`${thinkCount} 段推理`);
      const headText = summaryParts.join(' · ') || `${blk.events.length} 条执行轨迹`;

      const rows = blk.events
        .map((ev) => {
          if (ev.kind === 'thinking') {
            return `<div class="thinking-block">
              <div class="trace-row-head"><span>💭 推理片段</span><span class="trace-time">${esc(formatClock(ev.time))}</span></div>
              <div class="trace-body">${esc(ev.text || '')}</div>
            </div>`;
          }
          if (ev.kind === 'tool_call') {
            const inputStr = ev.input ? JSON.stringify(ev.input) : '';
            return `<div class="trace-row kind-call">
              <div class="trace-row-head">
                <span class="trace-badge">🔧 ${esc(ev.tool || 'tool')}</span>
                <span class="trace-summary">${esc(ev.summary || '')}</span>
                <span class="trace-time">${esc(formatClock(ev.time))}</span>
              </div>
              ${inputStr && inputStr !== '{}' ? `<pre class="trace-json">${esc(inputStr.slice(0, 320))}</pre>` : ''}
            </div>`;
          }
          return `<div class="trace-row kind-result" data-status="${esc(ev.status || 'completed')}">
            <div class="trace-row-head">
              <span class="trace-badge">${ev.status === 'completed' ? '✅ 返回' : '⚠️ 异常'}</span>
              <span class="trace-summary">${esc(ev.summary || ev.tool || '')}</span>
              <span class="trace-time">${esc(formatClock(ev.time))}</span>
            </div>
            ${ev.preview ? `<pre class="trace-json">${esc(ev.preview.slice(0, 420))}</pre>` : ''}
          </div>`;
        })
        .join('');

      return `<details class="tool-accordion"${isRunLive || state.filter === 'tools' ? ' open' : ''}>
        <summary class="tool-accordion-head">
          <span>⚙️ DSH 执行轨迹：${esc(headText)}</span>
          <span class="trace-time">${esc(formatClock(blk.time))}</span>
        </summary>
        <div class="tool-accordion-body">${rows}</div>
      </details>`;
    }

    const m = blk.item;
    const roleClass = `role-${m.role || 'system'}`;
    const isNote = m.kind === 'note';
    const wTag = m.workerLabel && m.workerLabel !== 'DSH' ? ` ${m.workerLabel}` : '';
    const speaker =
      m.role === 'antigravity'
        ? isNote
          ? 'Antigravity · 协作批注'
          : `Antigravity → 派发给${wTag || ' DSH'}`
        : m.role === 'dsh'
          ? `DSH${wTag} (${m.meta?.model || 'GPT-6.2'}) → 交付回复`
          : m.title || '系统消息';

    const metaTags = [];
    if (m.meta?.permissionMode) metaTags.push(m.meta.permissionMode);
    if (m.meta?.durationMs) metaTags.push(formatDuration(m.meta.durationMs));
    if (m.kind === 'prompt' && m.title) metaTags.push(m.title);

    return `<article class="msg-bubble ${esc(roleClass)}${isNote ? ' msg-note' : ''}">
      <div class="msg-head">
        <span class="msg-speaker">${esc(speaker)}</span>
        <span class="msg-time">${esc(formatClock(m.time))}</span>
      </div>
      ${metaTags.length > 0 ? `<div class="msg-submeta">${metaTags.map((t) => `<span class="meta-tag">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="msg-body">${renderMarkdown(m.text || '')}</div>
    </article>`;
  });

  // Live streaming card if active run(s) are currently outputting text
  const activeRuns = selectedRun
    ? selectedRun.status === 'running'
      ? [selectedRun]
      : []
    : runs.filter(
        (r) => r.status === 'running' && (!state.selectedWorkerId || (r.workerId || 'default') === state.selectedWorkerId)
      );
  if (activeRuns.length > 0 && state.filter !== 'tools') {
    for (const ar of activeRuns) {
      htmlParts.push(`<div class="live-stream-card">
        <div class="live-stream-head">
          <span class="run-dot" data-status="running"></span>
          <span>${esc(ar.workerLabel || 'DSH')} 正在实时工作：${esc(ar.currentAction || '执行中…')}</span>
        </div>
        ${ar.liveStreamText ? `<div class="msg-body">${renderMarkdown(ar.liveStreamText)}</div>` : ''}
      </div>`);
    }
  }

  if (htmlParts.length === 0) {
    el.conversationStream.innerHTML =
      '<div class="empty-hint">当前筛选条件下暂无对话或工具轨迹记录。</div>';
  } else {
    el.conversationStream.innerHTML = htmlParts.join('');
    if (state.autoScroll) {
      el.conversationStream.scrollTop = el.conversationStream.scrollHeight;
    }
  }
}

function renderAll() {
  renderMissionSelect();
  renderQuota();
  renderHeaderAndAvatars();
  renderPlan();
  renderRuns();
  renderSplitPane();
}

function openSplitForRun(runId) {
  state.selectedRunId = runId || null;
  state.splitOpen = true;
  renderRuns();
  renderSplitPane();
}

async function refreshMissionList() {
  const res = await app.callServerTool({
    name: 'bridge_list_missions',
    arguments: {},
  });
  const sc = res?.structuredContent;
  if (sc && Array.isArray(sc.missions)) {
    state.missions = sc.missions;
    // 自动跟随最新创建的任务或正在运行的任务
    const runningMission = sc.missions.find((m) => m.activeRuns > 0);
    const latestId = runningMission?.missionId || sc.activeMissionId || sc.missions[0]?.missionId || '';
    const prevTop = state.lastAutoMissionId || '';
    if (!state.missionId && latestId) {
      state.missionId = latestId;
      state.lastAutoMissionId = latestId;
    } else if (latestId && latestId !== prevTop && latestId !== state.missionId) {
      // 有全新的最新任务或新运行任务时自动切换过去
      state.lastAutoMissionId = latestId;
      state.missionId = latestId;
      state.selectedRunId = null;
      state.selectedWorkerId = null;
      renderMissionSelect();
      await syncState({ reset: true });
      return;
    } else if (latestId) {
      state.lastAutoMissionId = latestId;
    }
    renderMissionSelect();
  }
}

async function syncState({ reset = false, savePreference = false } = {}) {
  if (state.inFlight) return;
  state.inFlight = true;
  try {
    const sinceLine = reset ? 0 : state.transcriptTotal;
    const res = await app.callServerTool({
      name: 'bridge_get_state',
      arguments: {
        missionId: state.missionId || '',
        sinceLine,
        savePreference,
      },
    });
    const sc = res?.structuredContent;
    if (!sc) return;

    const switched = sc.missionId !== state.missionId;
    state.missionId = sc.missionId;
    state.missionState = sc.state;
    state.planStats = sc.planStats || state.planStats;
    if (sc.quota) state.quota = sc.quota;

    if (reset || switched || sc.transcriptTotal < state.transcriptTotal) {
      state.transcript = Array.isArray(sc.transcriptDelta) ? sc.transcriptDelta : [];
      state.transcriptTotal = sc.transcriptTotal || state.transcript.length;
    } else if (Array.isArray(sc.transcriptDelta) && sc.transcriptDelta.length > 0) {
      state.transcript.push(...sc.transcriptDelta);
      state.transcriptTotal = sc.transcriptTotal || state.transcript.length;
    }

    renderAll();
  } catch (err) {
    el.liveBadge.textContent = '同步重试中';
    el.liveBadge.dataset.state = 'error';
    console.error('syncState failed:', err);
  } finally {
    state.inFlight = false;
  }
}

async function refreshQuota(force = false) {
  el.quotaBtn.disabled = true;
  el.quotaText.textContent = '查询中…';
  try {
    const res = await app.callServerTool({
      name: 'bridge_check_quota',
      arguments: { force },
    });
    if (res?.structuredContent) {
      state.quota = res.structuredContent;
    }
  } catch (err) {
    state.quota = { ok: false, error: String(err), windows: [] };
  } finally {
    el.quotaBtn.disabled = false;
    renderQuota();
  }
}

function scheduleNextPoll() {
  if (state.pollTimer) clearTimeout(state.pollTimer);
  const delay = isAnyRunActive() ? 900 : 2200;
  state.pollTimer = setTimeout(async () => {
    await syncState();
    // 定期检查是否有新任务出现并自动跟随
    state.pollTicks = (state.pollTicks || 0) + 1;
    if (state.pollTicks % 2 === 0) {
      refreshMissionList().catch(() => {});
    }
    scheduleNextPoll();
  }, delay);
}

async function handleSendFollowup() {
  const text = el.composerInput.value.trim();
  if (!text || !state.canMessage) return;
  el.composerSendBtn.disabled = true;
  el.composerStatus.textContent = '发送中…';
  try {
    const runs = state.missionState?.runs || [];
    const sel = state.selectedRunId ? runs.find((r) => r.runId === state.selectedRunId) : null;
    const prefix = sel
      ? `[来自 DSH 协同面板 · 任务「${sel.title}」]\n`
      : '[来自 DSH 协同面板]\n';
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: prefix + text }],
    });
    el.composerInput.value = '';
    el.composerStatus.textContent = '已发送给 Antigravity';
    setTimeout(() => {
      el.composerStatus.textContent = '';
    }, 3000);
  } catch (err) {
    el.composerStatus.textContent = `发送失败：${String(err)}`;
  } finally {
    el.composerSendBtn.disabled = false;
  }
}

function bindEvents() {
  populateAvatarSkinSelect();
  syncAvatarSkinSelectValue();
  if (el.avatarSkinSelect) {
    el.avatarSkinSelect.addEventListener('change', () => {
      const activeModel = getActiveModelForSkinSelect();
      const key = normalizeModelOverrideKey(activeModel);
      const chosen = el.avatarSkinSelect.value;
      if (chosen) {
        avatarOverrides[key] = chosen;
      } else {
        delete avatarOverrides[key];
      }
      saveAvatarOverrides(avatarOverrides);
      renderHeaderAndAvatars();
    });
  }

  el.missionSelect.addEventListener('change', async () => {
    const nextId = el.missionSelect.value;
    if (!nextId) return;
    state.missionId = nextId;
    state.selectedRunId = null;
    await syncState({ reset: true, savePreference: true });
  });

  el.refreshBtn.addEventListener('click', async () => {
    await refreshMissionList();
    await syncState({ reset: true });
  });

  el.quotaBtn.addEventListener('click', () => refreshQuota(true));

  el.toggleSplitBtn.addEventListener('click', () => {
    state.splitOpen = !state.splitOpen;
    renderRuns();
    renderSplitPane();
  });

  el.closeSplitBtn.addEventListener('click', () => {
    state.splitOpen = false;
    renderRuns();
    renderSplitPane();
  });

  el.closeSplitIconBtn.addEventListener('click', () => {
    state.splitOpen = false;
    renderRuns();
    renderSplitPane();
  });

  el.splitScopeBtn.addEventListener('click', () => {
    state.selectedRunId = null;
    state.selectedWorkerId = null;
    renderHeaderAndAvatars();
    renderRuns();
    renderSplitPane();
  });

  el.cardAgy.addEventListener('click', () => {
    state.selectedWorkerId = null;
    openSplitForRun(null);
  });

  el.cardDsh.addEventListener('click', () => {
    const latest = state.missionState?.runs?.[0]?.runId || null;
    openSplitForRun(latest);
  });

  // Multi-worker Swarm grid clicks (All or individual worker tile)
  el.dshSwarmGrid.addEventListener('click', (e) => {
    const tile = e.target.closest('[data-worker-tile]');
    if (!tile) return;
    const wid = tile.getAttribute('data-worker-tile');
    state.selectedWorkerId = wid === '__all__' ? null : wid;
    state.selectedRunId = null;
    state.splitOpen = true;
    renderHeaderAndAvatars();
    renderRuns();
    renderSplitPane();
  });

  // Task window worker filter bar
  el.runsWorkerFilter.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter-worker]');
    if (!btn) return;
    const wid = btn.getAttribute('data-filter-worker');
    state.selectedWorkerId = wid === '__all__' ? null : wid;
    renderHeaderAndAvatars();
    renderRuns();
    if (state.splitOpen && !state.selectedRunId) {
      renderSplitPane();
    }
  });

  // Split-pane worker channel tabs
  el.splitWorkerTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-channel-worker]');
    if (!btn) return;
    const wid = btn.getAttribute('data-channel-worker');
    state.selectedWorkerId = wid === '__all__' ? null : wid;
    state.selectedRunId = null;
    renderHeaderAndAvatars();
    renderRuns();
    renderSplitPane();
  });

  // Delegate clicks inside phaseList (expand/collapse + jump to run)
  el.phaseList.addEventListener('click', (e) => {
    const runBtn = e.target.closest('[data-open-run]');
    if (runBtn) {
      e.stopPropagation();
      openSplitForRun(runBtn.getAttribute('data-open-run'));
      return;
    }
    const toggle = e.target.closest('[data-toggle-phase]');
    if (toggle) {
      const pid = toggle.getAttribute('data-toggle-phase');
      const card = toggle.closest('.phase-item');
      const currentlyOpen = card?.classList.contains('expanded');
      state.expandedPhases.set(pid, !currentlyOpen);
      renderPlan();
    }
  });

  // Delegate click & keyboard on DSH run cards -> open split pane
  el.runsList.addEventListener('click', (e) => {
    const card = e.target.closest('.run-card[data-run-id]');
    if (!card) return;
    openSplitForRun(card.getAttribute('data-run-id'));
  });
  el.runsList.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.run-card[data-run-id]');
    if (!card) return;
    e.preventDefault();
    openSplitForRun(card.getAttribute('data-run-id'));
  });

  // Split-pane filters
  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter || 'all';
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderSplitPane();
    });
  });

  el.traceSearchInput.addEventListener('input', () => {
    state.search = el.traceSearchInput.value;
    renderSplitPane();
  });

  el.autoScrollBtn.addEventListener('click', () => {
    state.autoScroll = !state.autoScroll;
    el.autoScrollBtn.classList.toggle('active', state.autoScroll);
    if (state.autoScroll) {
      el.conversationStream.scrollTop = el.conversationStream.scrollHeight;
    }
  });

  el.composerSendBtn.addEventListener('click', handleSendFollowup);
  el.composerInput.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSendFollowup();
    }
  });
}

// Register MCP App handlers BEFORE connect()
app.ontoolinput = ({ arguments: args }) => {
  if (args && typeof args.missionId === 'string' && args.missionId.trim()) {
    state.missionId = args.missionId.trim();
  }
};

app.ontoolresult = (result) => {
  const sc = result?.structuredContent;
  if (!sc) return;
  if (Array.isArray(sc.missions)) state.missions = sc.missions;
  if (sc.missionId) state.missionId = sc.missionId;
  renderMissionSelect();
  syncState({ reset: true });
};

app.onhostcontextchanged = (ctx) => {
  applyTheme(ctx);
};

async function bootstrap() {
  bindEvents();
  await app.connect();
  applyTheme(app.getHostContext());

  const caps = app.getHostCapabilities() || {};
  state.canMessage = Boolean(caps.message);
  el.composerBar.classList.toggle('hidden', !state.canMessage);

  await refreshMissionList();
  await syncState({ reset: true });

  // Live timer ticker for running DSH tasks
  state.tickTimer = setInterval(updateLiveTimersOnly, 1000);
  scheduleNextPoll();
}

bootstrap().catch((err) => {
  el.liveBadge.textContent = '初始化失败';
  el.liveBadge.dataset.state = 'error';
  el.missionGoal.textContent = String(err);
  console.error('DSH Bridge Monitor bootstrap error:', err);
});
