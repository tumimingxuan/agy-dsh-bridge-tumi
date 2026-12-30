import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import { readCleanupEvidence } from '../cleanup-evidence.mjs';

const app = new App({ name: 'DSH Bridge Monitor', version: '1.2.0' }, {});

const LANG_STORAGE_KEY = 'dsh_bridge_lang_v1';
const PIN_MISSION_STORAGE_KEY = 'dsh_bridge_pin_mission_v1';
const PIN_MISSION_ID_STORAGE_KEY = 'dsh_bridge_pin_mission_id_v1';

function loadPinnedPref() {
  try {
    return window.localStorage?.getItem(PIN_MISSION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function loadPinnedMissionId() {
  try {
    return String(window.localStorage?.getItem(PIN_MISSION_ID_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

function savePinnedPref(val, missionId = '') {
  try {
    window.localStorage?.setItem(PIN_MISSION_STORAGE_KEY, val ? '1' : '0');
    if (val && missionId) {
      window.localStorage?.setItem(PIN_MISSION_ID_STORAGE_KEY, String(missionId));
    } else if (!val) {
      window.localStorage?.removeItem(PIN_MISSION_ID_STORAGE_KEY);
    }
  } catch {}
}

function detectInitialLang() {
  try {
    const saved = window.localStorage?.getItem(LANG_STORAGE_KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch {}
  const navLang = String(navigator.language || navigator.userLanguage || '').toLowerCase();
  return navLang.startsWith('zh') ? 'zh' : 'en';
}

function saveLang(lang) {
  try {
    window.localStorage?.setItem(LANG_STORAGE_KEY, lang);
  } catch {}
}

const I18N = {
  zh: {
    appTitle: 'DSH 协同面板',
    defaultGoal: 'Antigravity ↔ DSH 实时协同',
    langSwitchText: 'EN',
    langSwitchTitle: 'Switch to English',
    missionSelectTitle: '切换协同任务',
    pinAutoTitle: '当前：🔄 自动跟随最新/运行中任务（点击固定当前任务）',
    pinLockedTitle: '当前：📌 已固定当前任务（点击恢复自动跟随）',
    noMissions: '暂无任务',
    quotaCheck: '查额度',
    quotaChecking: '查询中…',
    quotaTitleDefault: '点击查询 ChatGPT 5h / 7d 剩余额度',
    quotaFailTitle: (e) => `额度查询失败：${e}（点击重试）`,
    quotaWinTip: (w) => `[${w.label}] 剩余 ${w.remainingPercent}%（已用 ${w.usedPercent}%）刷新: ${w.resetsAt}`,
    quotaClickRefresh: '点击刷新',
    toggleSplitLabel: '对话分栏',
    toggleSplitTitle: '展开或收起对话记录分栏',
    demoTitle: '加载多引擎演示任务（DSH + Codex + API，无需账号）',
    refreshTitle: '立即同步',
    liveIdle: '已连接 · 待命',
    liveMultiRunning: (a, t) => `DSH 并行中 · ${a}/${t} 路`,
    liveSingleRunning: (st) => `DSH 执行中 · ${st}`,
    liveError: '存在异常',
    liveAgyActive: (st) => `Antigravity ${st}`,
    liveDone: '协同已完成',
    liveDoneWithErrors: (n) => `已完成（含 ${n} 路异常）`,
    liveRetry: '同步重试中',
    liveSyncError: '同步失败',
    selectMission: '请选择任务',
    liveBootFailed: '初始化失败',
    agyStatus: {
      idle: '待命',
      planning: '规划中',
      delegating: '派活中',
      waiting: '等待 DSH',
      reviewing: '审查验收',
      working: '执行中',
      done: '已完成',
      error: '异常',
    },
    agyWaitingPeer: (peer) => `等待 ${peer}`,
    dshStatus: {
      idle: '休眠',
      booting: '启动中',
      thinking: '思考中',
      tool: '调用工具',
      responding: '生成回复',
      done: '已交付',
      error: '执行失败',
    },
    phaseStatus: {
      pending: '待开始',
      in_progress: '进行中',
      done: '已完成',
      blocked: '受阻',
    },
    ownerLabels: {
      antigravity: 'Antigravity',
      dsh: 'DSH',
      both: '协同',
    },
    avatarAuto: '🎨 头像: 自动',
    avatarSkins: {
      dsh: '🐟 大肥鱼 (默认)',
      chatgpt: 'ChatGPT',
      'chatgpt-alt': '🐉 ChatGPT 龙娘 (无额度/降智)',
      claude: 'Claude',
      gemini: 'Gemini',
      glm: 'GLM',
      grok: 'Grok',
      hunyuan: '混元 Hunyuan',
      kimi: 'Kimi',
      minimax: 'MiniMax',
      qwen: 'Qwen',
    },
    avatarTip: (m) => `手动切换头像（${m ? `当前模型: ${m}` : '当前默认模型'}）`,
    defaultAgyRole: '主控协调者',
    defaultAgyActivity: '待命中',
    defaultDshActivity: '等待接收派发任务',
    defaultConnectorReady: '通道就绪',
    defaultConnectorRunning: (peer) => `${peer} 执行中`,
    unspecifiedModel: '未指定模型',
    swarmRunning: (a, t) => `${a}/${t} 运行`,
    swarmSessions: (t) => `${t} 个会话`,
    swarmAllTitle: (t) => `查看全部 ${t} 个 DSH 会话`,
    swarmTileModelPrefix: '模型',
    planHeading: '总计划分段进度',
    planSummary: (d, t) => `${d} / ${t} 任务`,
    planEmpty: '暂无总计划分段。Antigravity 启动协同任务时会自动生成分段计划。',
    taskViewChat: '查看对话 ↗',
    taskViewChatTitle: '在分栏查看此次 DSH 对话',
    runsHeading: 'DSH 任务进度窗口',
    runsSubtitle: '点击任务卡片展开对话分栏',
    runsCountMulti: (r, t) => `${r} 路并行 · 共 ${t} 次`,
    runsCountSingle: (t) => `${t} 次调用`,
    runsEmpty: '当前筛选下尚无 DSH 执行记录。派发任务后，可在此实时看到工具调用与进度，点击即可查看完整对话。',
    runStatusRunning: '执行中',
    runStatusDone: '已交付',
    runStatusFailed: '失败',
    runStatusCancelled: '任务已取消 (130)',
    runStatusTimedOut: '任务已超时 (124)',
    cleanupStatus: { confirmed: '进程树清理已确认', failed: '进程树清理失败', unknown: '进程树清理未确认' },
    cleanupReasons: {
      windows_tree_stopped: '系统报告树终止成功，且已观察到直属进程退出',
      tree_stop_rejected: '系统报告树终止失败',
      tree_stop_denied: '系统拒绝启动树终止工具',
      tree_stop_timeout: '树终止工具超时',
      tree_stop_unavailable: '树终止工具未返回有效结果',
      direct_exit_unobserved: '未观察到直属进程退出',
      direct_only: '仅向直属进程请求终止',
      child_already_exited: '直属进程先前已退出',
      child_not_started: '未观察到直属进程启动',
      no_local_child: '此次执行没有本地子进程',
      legacy_no_evidence: '旧记录缺少清理证据',
      invalid_evidence: '清理证据无效',
    },
    runDefaultRunning: '正在执行…',
    runDefaultDone: '已完成',
    runViewing: '查看中',
    runViewChat: '查看对话 →',
    closeSplitLabel: '总览',
    closeSplitTitle: '收起分栏',
    closeSplitIconTitle: '关闭分栏',
    splitScopeAll: '查看全部',
    splitScopeTimeline: '全部时间轴',
    splitScopeTitle: '切换查看单次任务或全部对话',
    splitTabAllTimeline: '🌐 全部时间轴',
    splitSingleTitle: '单次 DSH 任务对话',
    splitToolsCount: (n) => `${n} 次工具`,
    splitWorkerChannel: (label) => `${label} 对话频道`,
    splitWorkerSub: (st, n) => `${st} · ${n} 轮调用`,
    splitAllMultiTitle: '反重力 ↔ 全员 DSH 时间轴',
    splitAllSingleTitle: '反重力 ↔ DSH 对话记录',
    splitAllMultiSub: (w, r) => `${w} 个并发会话 · 共 ${r} 轮调用`,
    splitAllSingleSub: (r) => `全部任务 · 共 ${r} 轮调用`,
    splitCurrentSession: (sid) => `当前 DSH Session: ${sid}`,
    filterAll: '全部',
    filterChat: '仅对话',
    filterTools: '工具轨迹',
    searchPlaceholder: '搜索对话或文件…',
    autoScroll: '自动滚动',
    autoScrollTitle: '自动滚动到最新消息',
    traceToolCalls: (n) => `${n} 次工具调用`,
    traceThoughts: (n) => `${n} 段推理`,
    traceEventsFallback: (n) => `${n} 条执行轨迹`,
    traceHead: (txt) => `⚙️ DSH 执行轨迹：${txt}`,
    traceThinking: '💭 推理片段',
    traceResultOk: '✅ 返回',
    traceResultErr: '⚠️ 异常',
    speakerAgyNote: 'Antigravity · 协作批注',
    speakerAgyPrompt: (w) => `Antigravity → 派发给${w || ' DSH'}`,
    speakerDshReply: (w, m) => `DSH${w}${m ? ` (${m})` : ''} → 交付回复`,
    speakerSystem: '系统消息',
    liveStreamWorking: (w, act) => `${w} 正在实时工作：${act}`,
    splitEmpty: '当前筛选条件下暂无对话或工具轨迹记录。',
    composerPlaceholder: '给 Antigravity 留言（例如：让 DSH 接着补一下单测）… Ctrl+Enter 发送',
    composerSend: '发送指令',
    composerSending: '发送中…',
    composerSent: '已发送给 Antigravity',
    composerFailed: (e) => `发送失败：${e}`,
  },
  en: {
    appTitle: 'DSH Bridge Monitor',
    defaultGoal: 'Antigravity ↔ DSH Live Collaboration',
    langSwitchText: '中',
    langSwitchTitle: '切换为简体中文',
    missionSelectTitle: 'Switch mission',
    pinAutoTitle: 'Auto-follow latest/running mission (click to pin current)',
    pinLockedTitle: 'Pinned to current mission (click to resume auto-follow)',
    noMissions: 'No missions',
    quotaCheck: 'Quota',
    quotaChecking: 'Checking…',
    quotaTitleDefault: 'Click to check ChatGPT 5h / 7d remaining quota',
    quotaFailTitle: (e) => `Quota check failed: ${e} (click to retry)`,
    quotaWinTip: (w) => `[${w.label}] ${w.remainingPercent}% left (${w.usedPercent}% used) · Resets: ${w.resetsAt}`,
    quotaClickRefresh: 'Click to refresh',
    toggleSplitLabel: 'Logs',
    toggleSplitTitle: 'Toggle split-pane conversation & tool trace',
    demoTitle: 'Load multi-engine Swarm demo (DSH + Codex + API, no account required)',
    refreshTitle: 'Sync now',
    liveIdle: 'Connected · Idle',
    liveMultiRunning: (a, t) => `DSH Parallel · ${a}/${t}`,
    liveSingleRunning: (st) => `DSH Live · ${st}`,
    liveError: 'Error',
    liveAgyActive: (st) => `Antigravity ${st}`,
    liveDone: 'Completed',
    liveDoneWithErrors: (n) => `Completed (${n} failed)`,
    liveRetry: 'Retrying sync…',
    liveSyncError: 'Sync failed',
    selectMission: 'Select a mission',
    liveBootFailed: 'Init failed',
    agyStatus: {
      idle: 'Idle',
      planning: 'Planning',
      delegating: 'Delegating',
      waiting: 'Waiting DSH',
      reviewing: 'Reviewing',
      working: 'Working',
      done: 'Done',
      error: 'Error',
    },
    agyWaitingPeer: (peer) => `Waiting ${peer}`,
    dshStatus: {
      idle: 'Sleeping',
      booting: 'Booting',
      thinking: 'Thinking',
      tool: 'Running Tool',
      responding: 'Responding',
      done: 'Delivered',
      error: 'Failed',
    },
    phaseStatus: {
      pending: 'Pending',
      in_progress: 'In Progress',
      done: 'Done',
      blocked: 'Blocked',
    },
    ownerLabels: {
      antigravity: 'Antigravity',
      dsh: 'DSH',
      both: 'Shared',
    },
    avatarAuto: '🎨 Avatar: Auto',
    avatarSkins: {
      dsh: '🐟 Big Fish (Default)',
      chatgpt: 'ChatGPT',
      'chatgpt-alt': '🐉 ChatGPT Dragon Girl (0% Quota)',
      claude: 'Claude',
      gemini: 'Gemini',
      glm: 'GLM',
      grok: 'Grok',
      hunyuan: 'Hunyuan',
      kimi: 'Kimi',
      minimax: 'MiniMax',
      qwen: 'Qwen',
    },
    avatarTip: (m) => `Override avatar skin (${m ? `Current: ${m}` : 'Default model'})`,
    defaultAgyRole: 'Orchestrator',
    defaultAgyActivity: 'Idle',
    defaultDshActivity: 'Waiting for delegated tasks',
    defaultConnectorReady: 'Ready',
    defaultConnectorRunning: (peer) => `${peer} running`,
    unspecifiedModel: 'Unspecified model',
    swarmRunning: (a, t) => `${a}/${t} active`,
    swarmSessions: (t) => `${t} sessions`,
    swarmAllTitle: (t) => `View all ${t} DSH sessions`,
    swarmTileModelPrefix: 'Model',
    planHeading: 'Master Plan Progress',
    planSummary: (d, t) => `${d} / ${t} tasks`,
    planEmpty: 'No master plan phases yet. Phases appear automatically when Antigravity starts a mission.',
    taskViewChat: 'View chat ↗',
    taskViewChatTitle: 'Open this DSH run in split pane',
    runsHeading: 'DSH Live Task Window',
    runsSubtitle: 'Click a task card to inspect conversation & tools',
    runsCountMulti: (r, t) => `${r} parallel · ${t} runs`,
    runsCountSingle: (t) => `${t} runs`,
    runsEmpty: 'No DSH runs yet under this filter. Dispatched runs appear here in real time.',
    runStatusRunning: 'Running',
    runStatusDone: 'Delivered',
    runStatusFailed: 'Failed',
    runStatusCancelled: 'Task cancelled (130)',
    runStatusTimedOut: 'Task timed out (124)',
    cleanupStatus: { confirmed: 'Process tree cleanup confirmed', failed: 'Process tree cleanup failed', unknown: 'Process tree cleanup unconfirmed' },
    cleanupReasons: {
      windows_tree_stopped: 'System reported tree termination and the direct child was observed exiting',
      tree_stop_rejected: 'System reported tree termination failure',
      tree_stop_denied: 'System denied starting the tree termination utility',
      tree_stop_timeout: 'Tree termination utility timed out',
      tree_stop_unavailable: 'Tree termination utility returned no usable result',
      direct_exit_unobserved: 'Direct child exit was not observed',
      direct_only: 'Stop requested for the direct child only',
      child_already_exited: 'Direct child had already exited',
      child_not_started: 'No direct child was observed starting',
      no_local_child: 'This run had no local child process',
      legacy_no_evidence: 'Older record without cleanup evidence',
      invalid_evidence: 'Invalid cleanup evidence',
    },
    runDefaultRunning: 'Running…',
    runDefaultDone: 'Completed',
    runViewing: 'Viewing',
    runViewChat: 'View chat →',
    closeSplitLabel: 'Overview',
    closeSplitTitle: 'Close split pane',
    closeSplitIconTitle: 'Close split pane',
    splitScopeAll: 'View All',
    splitScopeTimeline: 'All Timeline',
    splitScopeTitle: 'Switch between single run and full timeline',
    splitTabAllTimeline: '🌐 All Timeline',
    splitSingleTitle: 'DSH Task Conversation',
    splitToolsCount: (n) => `${n} tools`,
    splitWorkerChannel: (label) => `${label} Channel`,
    splitWorkerSub: (st, n) => `${st} · ${n} runs`,
    splitAllMultiTitle: 'Antigravity ↔ All DSH Timeline',
    splitAllSingleTitle: 'Antigravity ↔ DSH Conversation',
    splitAllMultiSub: (w, r) => `${w} concurrent sessions · ${r} runs`,
    splitAllSingleSub: (r) => `All tasks · ${r} runs`,
    splitCurrentSession: (sid) => `Current DSH Session: ${sid}`,
    filterAll: 'All',
    filterChat: 'Chat',
    filterTools: 'Tools',
    searchPlaceholder: 'Search messages or files…',
    autoScroll: 'Auto-scroll',
    autoScrollTitle: 'Auto-scroll to latest message',
    traceToolCalls: (n) => `${n} tool call${n === 1 ? '' : 's'}`,
    traceThoughts: (n) => `${n} thought${n === 1 ? '' : 's'}`,
    traceEventsFallback: (n) => `${n} trace events`,
    traceHead: (txt) => `⚙️ DSH Trace: ${txt}`,
    traceThinking: '💭 Reasoning',
    traceResultOk: '✅ Result',
    traceResultErr: '⚠️ Error',
    speakerAgyNote: 'Antigravity · Note',
    speakerAgyPrompt: (w) => `Antigravity → Delegated to${w || ' DSH'}`,
    speakerDshReply: (w, m) => `DSH${w}${m ? ` (${m})` : ''} → Reply`,
    speakerSystem: 'System',
    liveStreamWorking: (w, act) => `${w} working live: ${act}`,
    splitEmpty: 'No messages or tool traces match the current filter.',
    composerPlaceholder: 'Send a follow-up to Antigravity (e.g. ask DSH to add unit tests)… Ctrl+Enter to send',
    composerSend: 'Send',
    composerSending: 'Sending…',
    composerSent: 'Sent to Antigravity',
    composerFailed: (e) => `Send failed: ${e}`,
  },
};

const state = {
  lang: detectInitialLang(),
  pinnedMission: loadPinnedPref(),
  pinnedMissionId: loadPinnedMissionId(),
  missionId: null,
  missions: [],
  missionState: null,
  planStats: { totalTasks: 0, doneTasks: 0, inProgressTasks: 0, blockedTasks: 0, percent: 0 },
  transcript: [],
  transcriptTotal: 0,
  transcriptCursor: '',
  renderedMissionId: '',
  missingMissionId: '',
  drafts: new Map(),
  sending: false,
  quota: null,
  splitOpen: false,
  selectedWorkerId: null, // null => All workers
  selectedRunId: null, // null => all runs (within selectedWorkerId)
  filter: 'all', // 'all' | 'chat' | 'tools'
  search: '',
  autoScroll: true,
  expandedPhases: new Map(), // phaseId -> boolean
  accordionState: new Map(), // accordionKey -> boolean
  lastSplitStreamKey: '',
  canMessage: false,
  pollTimer: null,
  tickTimer: null,
  inFlight: false,
  syncSeq: 0,
  syncError: '',
  pendingSyncOpts: null,
};

function dict() {
  return I18N[state.lang] || I18N.zh;
}

// Translate backend-generated Chinese system strings when viewing in English
function localizeSystemText(text) {
  const s = String(text ?? '');
  if (!s || state.lang !== 'en') return s;

  const exact = {
    'DSH 桥接协同面板': 'DSH Bridge Monitor',
    'DSH 协同面板': 'DSH Bridge Monitor',
    '尚未开始协同任务。下次遥控 DSH 里的 GPT 时，计划、双端头像状态与实时对话将自动呈现在这里。':
      'No active mission yet. Master plans, dual-agent avatars, and live logs will appear here once Antigravity delegates a task to DSH.',
    'Antigravity 与 DSH 模型协同执行任务': 'Antigravity & DSH live collaboration',
    '主控协调者': 'Orchestrator',
    '远程执行者': 'Remote Worker',
    '待命中，准备规划或派发任务': 'Idle, ready to plan or delegate',
    '休眠待命，等待接收任务': 'Sleeping, waiting for tasks',
    '等待接收派发任务': 'Waiting for delegated tasks',
    '待命中': 'Idle',
    '通道就绪': 'Ready',
    '调用出错': 'Execution error',
    '全部阶段已完成': 'All phases completed',
    '全部阶段已完成，待命中': 'All phases completed, idle',
    '本轮已完成': 'Round completed',
    '本轮已结束，待命中': 'Round ended, idle',
    '本轮已交付，待命中': 'Delivered, idle',
    '前次运行已退出，已自动收敛': 'Previous run exited (auto-settled)',
    '进程已退出，状态已自动收敛': 'Process exited (auto-settled)',
    '前次运行未正常结束，已自动回收': 'Previous run interrupted (reclaimed)',
    '✅ 已交付（自动收敛）': '✅ Delivered (auto-settled)',
    '⚠️ 进程已退出（自动收敛）': '⚠️ Process exited (auto-settled)',
    '✅ 已交付（自动回收）': '✅ Delivered (reclaimed)',
    '⚠️ 前次运行中断（已回收）': '⚠️ Interrupted (reclaimed)',
    '正在启动 DSH 会话…': 'Booting DSH session…',
    '🚀 接收 Antigravity 派发任务': '🚀 Received task from Antigravity',
    '会话已建立，等待模型思考…': 'Session ready, waiting for model…',
    '会话已建立，开始分析任务…': 'Session ready, analyzing task…',
    '深度推理中…': 'Deep reasoning…',
    '💭 深度推理中…': '💭 Deep reasoning…',
    '✍️ 正在生成回复…': '✍️ Generating reply…',
    '正在向 Antigravity 回传结果…': 'Sending result back to Antigravity…',
    '✅ 已向 Antigravity 交付回复': '✅ Reply delivered to Antigravity',
    '交付完成 · 等待 Antigravity 验收': 'Delivered · Awaiting Antigravity review',
    '更新内部待办': 'Update todo list',
    '读取文件': 'Read file',
    '写入文件': 'Write file',
    '编辑文件': 'Edit file',
    '检索代码': 'Search code',
    '执行终端命令': 'Run shell command',
    '联网检索': 'Web search',
    '工具执行': 'Tool execution',
    'Antigravity 协作批注': 'Antigravity Note',
  };
  if (exact[s]) return exact[s];

  const translateAction = (a) => {
    if (exact[a]) return exact[a];
    return a
      .replace(/^读取\s+/, 'Read ')
      .replace(/^写入\s+/, 'Write ')
      .replace(/^修改\s+/, 'Edit ')
      .replace(/^搜索\s+/, 'Search ')
      .replace(/^执行\s+/, 'Run ')
      .replace(/^调用工具\s+/, 'Call tool ');
  };

  let out = s;
  out = out.replace(/^阶段\s*(\d+)$/, 'Phase $1');
  out = out.replace(/^任务\s*(\d+)$/, 'Task $1');
  out = out.replace(/^(\d+)\s*路已交付$/, '$1 workers delivered');
  out = out.replace(/^(\d+)\s*路已交付\s*·\s*(\d+)\s*路异常$/, '$1 delivered · $2 failed');
  out = out.replace(/^(\d+)\s*路异常$/, '$1 worker(s) failed');
  out = out.replace(/^⚡\s*(\d+)\/(\d+)\s*并行中$/, '⚡ $1/$2 parallel');
  out = out.replace(/^(\d+)\/(\d+)\s*个会话并行执行中$/, '$1/$2 sessions running');
  out = out.replace(/^(\d+)\s*个会话异常$/, '$1 session(s) failed');
  out = out.replace(/^(\d+)\s*个会话待命中$/, '$1 sessions idle');
  out = out.replace(/^✅\s*已交付（耗时\s*([^）]+)）$/, '✅ Delivered ($1)');
  out = out.replace(/^❌\s*执行失败（退出码\s*([^）]+)）$/, '❌ Failed (exit $1)');
  out = out.replace(/^❌\s*异常退出\s*\(([^)]+)\)$/, '❌ Exited ($1)');
  out = out.replace(/^⏹️\s*已中断\s*\(([^)]+)\)$/, '⏹️ Interrupted ($1)');
  out = out.replace(/^已中断\s*\(([^)]+)\)，待命中$/, 'Interrupted ($1), idle');
  out = out.replace(/^收到中断信号\s*(\S+)，已停止$/, 'Stopped on signal $1');
  out = out.replace(/^正在启动 DSH 会话（([^）]+)）…$/, 'Booting DSH session ($1)…');
  out = out.replace(/^🔗\s*会话就绪\s*\(([^)]+)\)$/, '🔗 Session ready ($1)');
  out = out.replace(/^第\s*(\d+)\s*轮\s*·\s*步骤\s*(\d+)\s*推理中…$/, 'Turn $1 · Step $2 reasoning…');
  out = out.replace(/^💭\s*步骤\s*(\d+)\s*推理中…$/, '💭 Step $1 reasoning…');
  out = out.replace(/^派发任务给\s+(.+)$/, 'Delegated to $1');
  out = out.replace(/^已派发给\s+([^：]+)：(.+)$/, 'Delegated to $1: $2');
  out = out.replace(/^收到\s+(.+?)\s+交付，正在核查与验收…$/, 'Reviewing delivery from $1…');
  out = out.replace(/^(.+?)\s+调用异常，准备排查或重试$/, '$1 failed, preparing retry');
  out = out.replace(/^(.+?)\s+已交付，其余\s*(\d+)\s*路仍在运行…$/, '$1 delivered, $2 worker(s) still running…');
  out = out.replace(/^已交付「(.+)」，等待下一指令$/, 'Delivered "$1", idle');
  out = out.replace(/^(.+?)\s+执行失败\s*\(([^)]+)\)$/, '$1 failed ($2)');
  out = out.replace(/^DSH 进程异常退出（exitCode=([^）]+)）$/, 'DSH exited abnormally (code $1)');
  out = out.replace(/^DSH 正在(.+)$/, (_, rest) => `DSH: ${translateAction(rest)}`);
  out = out.replace(/^🔧\s*(.+)$/, (_, rest) => `🔧 ${translateAction(rest)}`);
  out = out.replace(/^✅\s*完成：(.+)$/, (_, rest) => `✅ Done: ${translateAction(rest)}`);
  out = out.replace(/^⚠️\s*工具异常：(.+)$/, (_, rest) => `⚠️ Tool error: ${translateAction(rest)}`);
  out = out.replace(/^已(.+?)，整理下一步…$/, (_, rest) => `Done: ${translateAction(rest)}, planning next…`);
  if (out === s) out = translateAction(out);
  return out;
}

const el = {
  brandDot: document.getElementById('brandDot'),
  missionTitle: document.getElementById('missionTitle'),
  missionGoal: document.getElementById('missionGoal'),
  liveBadge: document.getElementById('liveBadge'),
  missionSelect: document.getElementById('missionSelect'),
  pinMissionBtn: document.getElementById('pinMissionBtn'),
  avatarSkinSelect: document.getElementById('avatarSkinSelect'),
  quotaBtn: document.getElementById('quotaBtn'),
  quotaText: document.getElementById('quotaText'),
  toggleSplitBtn: document.getElementById('toggleSplitBtn'),
  toggleSplitLabel: document.getElementById('toggleSplitLabel'),
  msgCountBadge: document.getElementById('msgCountBadge'),
  demoBtn: document.getElementById('demoBtn'),
  langToggleBtn: document.getElementById('langToggleBtn'),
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

  planHeading: document.getElementById('planHeading'),
  planProgressSummary: document.getElementById('planProgressSummary'),
  planPercentPill: document.getElementById('planPercentPill'),
  segmentedBar: document.getElementById('segmentedBar'),
  phaseList: document.getElementById('phaseList'),

  runsHeading: document.getElementById('runsHeading'),
  runsSubtitle: document.getElementById('runsSubtitle'),
  runsCountPill: document.getElementById('runsCountPill'),
  runsWorkerFilter: document.getElementById('runsWorkerFilter'),
  runsList: document.getElementById('runsList'),

  splitPane: document.getElementById('splitPane'),
  closeSplitBtn: document.getElementById('closeSplitBtn'),
  closeSplitLabel: document.getElementById('closeSplitLabel'),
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

function renderPinButton() {
  if (!el.pinMissionBtn) return;
  const L = dict();
  const pinned = Boolean(state.pinnedMission);
  el.pinMissionBtn.textContent = pinned ? '📌' : '🔄';
  el.pinMissionBtn.classList.toggle('active', pinned);
  el.pinMissionBtn.setAttribute('aria-pressed', String(pinned));
  el.pinMissionBtn.title = pinned ? L.pinLockedTitle : L.pinAutoTitle;
}

function applyStaticI18n() {
  const L = dict();
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
  document.title = L.appTitle;
  renderConnectionShortcut();
  if (el.langToggleBtn) {
    el.langToggleBtn.textContent = L.langSwitchText;
    el.langToggleBtn.title = L.langSwitchTitle;
  }
  if (el.missionSelect) {
    el.missionSelect.title = L.missionSelectTitle;
    el.missionSelect.setAttribute('aria-label', L.missionSelectTitle);
  }
  if (el.toggleSplitBtn) el.toggleSplitBtn.title = L.toggleSplitTitle;
  if (el.toggleSplitLabel) el.toggleSplitLabel.textContent = L.toggleSplitLabel;
  if (el.demoBtn) {
    el.demoBtn.title = L.demoTitle;
    el.demoBtn.setAttribute('aria-label', L.demoTitle);
  }
  if (el.refreshBtn) {
    el.refreshBtn.title = L.refreshTitle;
    el.refreshBtn.setAttribute('aria-label', L.refreshTitle);
  }
  if (el.planHeading) el.planHeading.textContent = L.planHeading;
  if (el.runsHeading) el.runsHeading.textContent = L.runsHeading;
  if (el.runsSubtitle) el.runsSubtitle.textContent = L.runsSubtitle;
  if (el.closeSplitBtn) el.closeSplitBtn.title = L.closeSplitTitle;
  if (el.closeSplitLabel) el.closeSplitLabel.textContent = L.closeSplitLabel;
  if (el.closeSplitIconBtn) {
    el.closeSplitIconBtn.title = L.closeSplitIconTitle;
    el.closeSplitIconBtn.setAttribute('aria-label', L.closeSplitIconTitle);
  }
  if (el.splitScopeBtn) el.splitScopeBtn.title = L.splitScopeTitle;
  if (el.traceSearchInput) {
    el.traceSearchInput.placeholder = L.searchPlaceholder;
    el.traceSearchInput.setAttribute('aria-label', L.searchPlaceholder);
  }
  if (el.autoScrollBtn) {
    el.autoScrollBtn.textContent = L.autoScroll;
    el.autoScrollBtn.title = L.autoScrollTitle;
  }
  if (el.composerInput) el.composerInput.placeholder = L.composerPlaceholder;
  if (el.composerSendBtn) el.composerSendBtn.textContent = L.composerSend;
  document.querySelectorAll('.filter-btn').forEach((btn) => {
    const f = btn.dataset.filter;
    if (f === 'all') btn.textContent = L.filterAll;
    else if (f === 'chat') btn.textContent = L.filterChat;
    else if (f === 'tools') btn.textContent = L.filterTools;
  });
  populateAvatarSkinSelect();
  syncAvatarSkinSelectValue();
  renderPinButton();
}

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
  let listType = ''; // '' | 'ul' | 'ol'

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = '';
    }
  };

  const inline = (txt) => {
    const codeTokens = [];
    const safe = esc(txt).replace(/`([^`]+)`/g, (_m, code) => {
      const idx = codeTokens.push(`<code>${code}</code>`) - 1;
      return `\u0000CODE${idx}\u0000`;
    });
    return safe
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => codeTokens[Number(i)] || '');
  };

  const splitTableRow = (line) => {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '\\' && s[i + 1] === '|') {
        cur += '|';
        i += 1;
      } else if (s[i] === '|') {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += s[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  const isTableSep = (line, expectedCols) => {
    const t = line.trim();
    if (!t.includes('|') || !t.includes('-')) return false;
    const cells = splitTableRow(t);
    return cells.length >= 2 && cells.length === expectedCols && cells.every((c) => /^:?-{3,}:?$/.test(c));
  };

  const parseAlign = (cell) => {
    if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
    if (cell.endsWith(':')) return 'right';
    return 'left';
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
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
    // GFM Table: header row + separator row (matching column count) + 0+ body rows
    if (trimmed.includes('|') && i + 1 < lines.length) {
      const headers = splitTableRow(trimmed);
      if (headers.length >= 2 && isTableSep(lines[i + 1], headers.length)) {
        closeList();
        const aligns = splitTableRow(lines[i + 1]).map(parseAlign);
        i += 1;
        const bodyRows = [];
        while (i + 1 < lines.length) {
          const nextLine = lines[i + 1].trim();
          if (!nextLine || !nextLine.includes('|') || nextLine.startsWith('```')) break;
          bodyRows.push(splitTableRow(nextLine));
          i += 1;
        }
        const thead = `<thead><tr>${headers
          .map((h, idx) => `<th style="text-align:${aligns[idx] || 'left'}">${inline(h)}</th>`)
          .join('')}</tr></thead>`;
        const tbody =
          bodyRows.length > 0
            ? `<tbody>${bodyRows
                .map(
                  (row) =>
                    `<tr>${headers
                      .map((_, idx) => `<td style="text-align:${aligns[idx] || 'left'}">${inline(row[idx] ?? '')}</td>`)
                      .join('')}</tr>`
                )
                .join('')}</tbody>`
            : '';
        out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
        continue;
      }
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      if (listType !== 'ul') {
        closeList();
        out.push('<ul class="md-list">');
        listType = 'ul';
      }
      out.push(`<li>${inline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
      continue;
    }
    const olMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        closeList();
        const startNum = Number(olMatch[1]);
        out.push(startNum !== 1 ? `<ol class="md-list" start="${startNum}">` : '<ol class="md-list">');
        listType = 'ol';
      }
      out.push(`<li>${inline(olMatch[2])}</li>`);
      continue;
    }
    closeList();
    if (/^[-*_]{3,}$/.test(trimmed)) {
      out.push('<hr class="md-hr" />');
    } else if (trimmed.startsWith('### ')) {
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
  const L = dict();
  const list = state.missions || [];
  if (list.length === 0) {
    el.missionSelect.innerHTML = `<option value="">${esc(L.noMissions)}</option>`;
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
  el.missionSelect.innerHTML = state.missingMissionId
    ? `<option value="" selected disabled>${esc(L.selectMission)}</option>${html}`
    : html;
}

function isQuotaDepleted() {
  const q = state.quota;
  if (!q || !q.ok || !Array.isArray(q.windows) || q.windows.length === 0) return false;
  return q.windows.some((w) => typeof w.remainingPercent === 'number' && w.remainingPercent <= 0);
}

function renderQuota() {
  const L = dict();
  const q = state.quota;
  if (!q || !q.ok || !Array.isArray(q.windows) || q.windows.length === 0) {
    el.quotaText.textContent = L.quotaCheck;
    el.quotaBtn.title = q?.error ? L.quotaFailTitle(q.error) : L.quotaTitleDefault;
    return;
  }
  const parts = q.windows.map((w) => `${w.label} ${w.remainingPercent}%`);
  el.quotaText.textContent = parts.join(' · ');
  const tooltip = q.windows.map((w) => L.quotaWinTip(w)).join('\n');
  el.quotaBtn.title = `ChatGPT (${q.planType || q.profile || 'SIWC'})\n${tooltip}\n${L.quotaClickRefresh}`;
}

function getWorkers() {
  return Array.isArray(state.missionState?.workers) ? state.missionState.workers : [];
}

function ownerDisplay(owner) {
  const L = dict();
  if (!owner) return L.ownerLabels.both;
  return L.ownerLabels[owner] || owner;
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
  const L = dict();
  const assets = window.__DSH_ASSETS__ || {};
  const modelKeys = Object.keys(assets.models || {}).sort();
  const options = [
    { value: '', label: L.avatarAuto },
    { value: 'dsh', label: L.avatarSkins.dsh },
    ...modelKeys.map((k) => ({
      value: k,
      label: L.avatarSkins[k] || k,
    })),
  ];
  el.avatarSkinSelect.innerHTML = options
    .map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`)
    .join('');
}

function syncAvatarSkinSelectValue() {
  if (!el.avatarSkinSelect) return;
  const L = dict();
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
  el.avatarSkinSelect.title = L.avatarTip(activeModel);
}

// 去掉供应商前缀（如 @huai_xin/...:: 或 zai::），只保留干净的模型型号
function stripProviderPrefix(modelName) {
  const s = String(modelName || '').trim();
  if (!s) return dict().unspecifiedModel;
  const idx = s.lastIndexOf('::');
  return idx >= 0 ? s.slice(idx + 2) : s;
}

function engineBadgeHtml(engine) {
  const e = String(engine || 'dsh').toLowerCase();
  if (e === 'codex') return '<span class="meta-tag engine-tag" data-engine="codex">🧬 Codex</span>';
  if (e === 'api') return '<span class="meta-tag engine-tag" data-engine="api">🔌 API</span>';
  return '<span class="meta-tag engine-tag" data-engine="dsh">⚡ DSH</span>';
}

// 判断是否为有意义的自定义 Worker 标签（B8: 避免覆盖用户显式 --worker-label 如 WB-Pilot / WB-Batch / Codex-Review）
function isCustomWorkerLabel(explicitName) {
  const clean = String(explicitName || '').trim();
  if (!clean) return false;
  return !/^(?:dsh|codex|api|default|@default)$/i.test(clean);
}

// 根据模型名、引擎与自定义标签推断显示名称（优先保留用户自定义 --worker-label，否则按引擎+模型族推断）
function inferAgentDisplayName(modelName, explicitName, engine = '') {
  if (isCustomWorkerLabel(explicitName)) {
    return String(explicitName).trim();
  }
  const eng = String(engine || '').toLowerCase();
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
  if (eng === 'codex') return family && family !== 'Codex' ? `Codex-${family}` : 'Codex';
  if (eng === 'api') return family ? `API-${family}` : (explicitName || 'API');
  if (family) return `DSH-${family}`;
  return explicitName || 'DSH';
}

function formatSwarmModelSubtitle(modelName, engine = '', hasCustomLabel = false) {
  const clean = stripProviderPrefix(modelName);
  if (!hasCustomLabel) return clean;
  const eng = String(engine || '').toLowerCase();
  const prefix = eng === 'codex' ? '🧬 ' : eng === 'api' ? '🔌 ' : eng === 'dsh' ? '⚡ ' : '';
  return `${prefix}${clean}`;
}

// 格式化右侧模型详情（纯模型型号 + 最近一次耗时/速度；runs 已按最新优先排序）
function formatModelMeta(modelName, runs) {
  const base = stripProviderPrefix(modelName);
  const latest = Array.isArray(runs) ? runs.find((r) => r && r.durationMs) || runs[0] : null;
  if (!latest || !latest.durationMs) return base;
  const sec = (latest.durationMs / 1000).toFixed(1);
  return `${base} · ${sec}s`;
}

function matchSpriteKeyFromString(text, models) {
  const raw = String(text || '').toLowerCase();
  if (!raw) return null;
  if (/(^|[^a-z])(chatgpt|codex|gpt|openai|o1|o3|o4)([^a-z]|$)|gpt-|codex/.test(raw)) {
    return isQuotaDepleted() && models['chatgpt-alt'] ? 'chatgpt-alt' : 'chatgpt';
  }
  if (/claude|anthropic/.test(raw)) return 'claude';
  if (/gemini|google/.test(raw)) return 'gemini';
  if (/glm|zhipu|zai::/.test(raw)) return 'glm';
  if (/grok|xai/.test(raw)) return 'grok';
  if (/hy\d|hunyuan/.test(raw)) return 'hunyuan';
  if (/kimi|moonshot/.test(raw)) return 'kimi';
  if (/minimax/.test(raw)) return 'minimax';
  if (/qwen|dashscope/.test(raw)) return 'qwen';
  return null;
}

// 根据模型名称 + 引擎/provider 兜底解析像素头像（B7: 修复 --engine codex --model default 误回退大肥鱼）
function resolveModelSprite(modelName, meta = {}) {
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

  let key = matchSpriteKeyFromString(modelName, models);
  if (!key && meta && typeof meta === 'object') {
    const eng = String(meta.engine || '').toLowerCase();
    if (eng === 'codex') {
      key = isQuotaDepleted() && models['chatgpt-alt'] ? 'chatgpt-alt' : 'chatgpt';
    } else if (meta.provider) {
      key = matchSpriteKeyFromString(meta.provider, models);
    }
  }

  const hit = key ? models[key] : null;
  if (!hit) return fallback;
  return {
    waiting: hit.waiting || fallback.waiting,
    working: hit.working || fallback.working,
  };
}

// 按模型名与引擎元数据动态更新卡片头像（仅在地址变化时赋值，避免重置 CSS 动画）
function applyAvatarSprites(container, modelName, meta = {}) {
  if (!container) return;
  const sprite = resolveModelSprite(modelName, meta);
  const waitImg = container.querySelector('.sprite-waiting');
  const workImg = container.querySelector('.sprite-sheet-img');
  if (waitImg && sprite.waiting && waitImg.getAttribute('src') !== sprite.waiting) {
    waitImg.setAttribute('src', sprite.waiting);
  }
  if (workImg && sprite.working && workImg.getAttribute('src') !== sprite.working) {
    workImg.setAttribute('src', sprite.working);
  }
}

function updateSwarmTile(tile, { status, selected, name, model, title, spriteModel, engine, provider }) {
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
    applyAvatarSprites(tile, spriteModel !== undefined ? spriteModel : model, { engine, provider });
  }
}

function renderDshSwarmGrid(workers, agyStatus = 'idle') {
  const L = dict();
  const activeCount = workers.filter((w) =>
    ['booting', 'thinking', 'tool', 'responding'].includes(w.status)
  ).length;
  const errorCount = workers.filter((w) => w.status === 'error').length;
  const doneCount = workers.filter((w) => w.status === 'done').length;
  const allStatus =
    activeCount > 0
      ? 'working'
      : errorCount > 0 && doneCount > 0 && agyStatus === 'done'
        ? 'partial'
        : errorCount > 0
          ? 'error'
          : 'done';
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
    model: activeCount > 0 ? L.swarmRunning(activeCount, workers.length) : L.swarmSessions(workers.length),
    title: L.swarmAllTitle(workers.length),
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
    const quotaDepletedFlag = isQuotaDepleted() ? '1' : '0';
    const collageKey =
      quotaDepletedFlag +
      '|' +
      shown
        .map((w) => `${w.workerId}:${w.engine || ''}:${w.provider || ''}:${w.model || ''}:${avatarOverrides[normalizeModelOverrideKey(w.model)] || ''}`)
        .join('|');
    if (allCore.dataset.collageKey !== collageKey) {
      allCore.dataset.collageKey = collageKey;
      const itemsHtml = shown
        .map((w) => {
          const sp = resolveModelSprite(w.model, { engine: w.engine, provider: w.provider });
          return `<img class="collage-avatar" src="${esc(sp.waiting)}" alt="${esc(w.label || w.workerId)}" />`;
        })
        .join('');
      allCore.innerHTML = `<div class="swarm-collage" data-count="${shown.length}">${itemsHtml}</div>`;
    }
  }

  for (const w of workers) {
    const tile = ensureSwarmTile(w.workerId, false);
    const stLabel = L.dshStatus[w.status] || w.status;
    const cleanModel = stripProviderPrefix(w.model);
    const hasCustom = isCustomWorkerLabel(w.label);
    const displayName = inferAgentDisplayName(w.model, w.label || w.workerId, w.engine);
    const subtitleModel = formatSwarmModelSubtitle(w.model, w.engine, hasCustom);
    updateSwarmTile(tile, {
      status: w.status,
      selected: state.selectedWorkerId === w.workerId,
      name: displayName,
      model: subtitleModel,
      spriteModel: w.model,
      engine: w.engine,
      provider: w.provider,
      title: `${displayName} (${w.label || w.workerId}) · ${stLabel}\n${L.swarmTileModelPrefix}: ${cleanModel}\n${localizeSystemText(w.activity || '')}`,
    });
  }
}

function renderHeaderAndAvatars() {
  const L = dict();
  const st = state.missionState;
  if (!st) return;

  el.missionTitle.textContent = localizeSystemText(st.title || L.appTitle);
  el.missionGoal.textContent = localizeSystemText(st.goal || L.defaultGoal);

  const workers = getWorkers();
  const isMulti = workers.length >= 2;
  const running = isAnyRunActive();
  const agy = st.agents?.antigravity || {};
  const dsh = st.agents?.dsh || {};
  const link = st.link || {};

  const agyStatus = agy.status || 'idle';
  const dshStatus = dsh.status || 'idle';

  // Top live badge (B5: finalized mission with successful peers + historical failed worker shows amber partial)
  const failedWorkerCount = workers.filter((w) => w.status === 'error').length;
  const deliveredWorkerCount = workers.filter((w) => w.status === 'done').length;
  const partialFinalized = isMulti && agyStatus === 'done' && deliveredWorkerCount > 0 && failedWorkerCount > 0;
  let liveState = 'idle';
  let liveText = L.liveIdle;
  if (running) {
    liveState = 'running';
    const activeW = workers.filter((w) => ['booting', 'thinking', 'tool', 'responding'].includes(w.status)).length;
    liveText = isMulti
      ? L.liveMultiRunning(activeW, workers.length)
      : L.liveSingleRunning(L.dshStatus[dshStatus] || dshStatus);
  } else if (partialFinalized) {
    liveState = 'partial';
    liveText = L.liveDoneWithErrors(failedWorkerCount);
  } else if (dshStatus === 'error' || agyStatus === 'error') {
    liveState = 'error';
    liveText = L.liveError;
  } else if (agyStatus !== 'idle' && agyStatus !== 'done') {
    liveState = 'active';
    liveText = L.liveAgyActive(L.agyStatus[agyStatus] || agyStatus);
  } else if (agyStatus === 'done') {
    liveState = 'done';
    liveText = L.liveDone;
  }
  el.liveBadge.textContent = state.syncError || liveText;
  el.liveBadge.title = state.syncError || '';
  el.liveBadge.dataset.state = state.syncError ? 'error' : liveState;
  el.brandDot.dataset.state = el.liveBadge.dataset.state;

  const peerName = inferAgentDisplayName(dsh.model, dsh.name, dsh.engine);
  const replacePeer = (text) => (peerName && peerName !== 'DSH' ? String(text || '').replace(/\bDSH\b/g, peerName) : String(text || ''));
  const agyStatusLabel = agyStatus === 'waiting' ? L.agyWaitingPeer(peerName) : (L.agyStatus[agyStatus] || agyStatus);

  // Antigravity avatar
  el.cardAgy.dataset.status = agyStatus;
  el.agyAvatarWrap.dataset.status = agyStatus;
  el.agyStatusDot.dataset.status = agyStatus;
  el.agyStatusChip.dataset.status = agyStatus;
  el.agyName.textContent = agy.name || 'Antigravity';
  el.agyStatusChip.textContent = agyStatusLabel;
  el.agyActivity.textContent = replacePeer(localizeSystemText(agy.activity || L.defaultAgyActivity));
  const agyModelLabel = !agy.model || agy.model === 'Gemini' || agy.model === 'Claude Sonnet 5.5 Low' ? 'Gemini 4 Neon Low' : agy.model;
  applyAvatarSprites(el.cardAgy, agyModelLabel);
  const agyRoleLabel = localizeSystemText(agy.role || L.defaultAgyRole);
  el.agyMeta.textContent = `${agyRoleLabel} · ${agyModelLabel}`;

  // DSH slot: 1<->1 single avatar OR 1<->N Swarm grid
  el.avatarGrid.classList.toggle('multi-worker', isMulti);
  el.cardDsh.classList.toggle('hidden', isMulti);
  el.dshSwarmGrid.classList.toggle('hidden', !isMulti);

  if (isMulti) {
    if (state.selectedWorkerId && !workers.some((w) => w.workerId === state.selectedWorkerId)) {
      state.selectedWorkerId = null;
    }
    renderDshSwarmGrid(workers, agyStatus);
  } else {
    state.selectedWorkerId = null;
    el.cardDsh.dataset.status = dshStatus;
    el.dshAvatarWrap.dataset.status = dshStatus;
    el.dshStatusDot.dataset.status = dshStatus;
    el.dshStatusChip.dataset.status = dshStatus;
    el.dshName.textContent = inferAgentDisplayName(dsh.model, dsh.name, dsh.engine);
    el.dshStatusChip.textContent = L.dshStatus[dshStatus] || dshStatus;
    el.dshActivity.textContent = localizeSystemText(dsh.activity || L.defaultDshActivity);
    el.dshMeta.textContent = formatModelMeta(dsh.model, st.runs);
    applyAvatarSprites(el.cardDsh, dsh.model, { engine: dsh.engine, provider: dsh.provider });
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
  const rawConnLabel = link.label || (running ? L.defaultConnectorRunning(peerName) : L.defaultConnectorReady);
  el.connectorLabel.textContent = replacePeer(localizeSystemText(rawConnLabel));

  // Message badge
  const chatCount = state.transcript.filter((m) => m.kind === 'prompt' || m.kind === 'reply' || m.kind === 'note').length;
  el.msgCountBadge.textContent = String(chatCount);
}

function renderPlan() {
  const L = dict();
  const st = state.missionState;
  const phases = Array.isArray(st?.phases) ? st.phases : [];
  const stats = state.planStats || { totalTasks: 0, doneTasks: 0, percent: 0 };

  el.planProgressSummary.textContent = L.planSummary(stats.doneTasks, stats.totalTasks);
  el.planPercentPill.textContent = `${stats.percent}%`;
  el.segmentedBar.setAttribute('aria-valuenow', String(stats.percent));

  if (phases.length === 0) {
    el.segmentedBar.innerHTML = '<div class="seg-item" data-status="pending" style="flex:1"></div>';
    el.phaseList.innerHTML = `<div class="empty-hint">${esc(L.planEmpty)}</div>`;
    return;
  }

  // Segmented bar: one proportional segment per phase
  el.segmentedBar.innerHTML = phases
    .map((p) => {
      const tasks = Array.isArray(p.tasks) ? p.tasks : [];
      const weight = Math.max(1, tasks.length);
      const done = tasks.filter((t) => t.status === 'done').length;
      const ratio = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : p.status === 'done' ? 100 : 0;
      const tip = `${localizeSystemText(p.title)} (${L.phaseStatus[p.status] || p.status} · ${ratio}%)`;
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
      const statusText = L.phaseStatus[p.status] || p.status;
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
                    ? `<button class="task-run-link" type="button" data-open-run="${esc(t.runId)}" title="${esc(L.taskViewChatTitle)}">${esc(L.taskViewChat)}</button>`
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
          <span class="phase-title">${esc(localizeSystemText(p.title))}</span>
          <span class="phase-owner ${esc(ownerCssClass(p.owner))}">${esc(ownerText)}</span>
          <span class="phase-status" data-status="${esc(p.status)}">${esc(countText)}</span>
        </button>
        ${isExpanded && p.summary ? `<div class="phase-summary">${esc(p.summary)}</div>` : ''}
        ${isExpanded ? tasksHtml : ''}
      </div>`;
    })
    .join('');
}

function getStopLabels(record) {
  const exitCode = record?.exitCode;
  if (exitCode !== 130 && exitCode !== 124) return null;
  if (!Object.prototype.hasOwnProperty.call(record, 'cleanup')) {
    // An engine can also exit with one of these codes on its own.
    const legacyStop = exitCode === 130
      ? /^收到中断信号 SIG(?:INT|TERM)，已停止$/.test(record.error || '')
      : /^Execution timed out after [0-9.e+]+s$/m.test(record.error || '');
    if (!legacyStop) return null;
  }
  const L = dict();
  const evidence = readCleanupEvidence(record.cleanup);
  return {
    task: exitCode === 130 ? L.runStatusCancelled : L.runStatusTimedOut,
    cleanup: L.cleanupStatus[evidence.status],
    reason: L.cleanupReasons[evidence.reason],
  };
}

function renderRuns() {
  const L = dict();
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
    runningCount > 1 ? L.runsCountMulti(runningCount, allRuns.length) : L.runsCountSingle(allRuns.length);

  if (runs.length === 0) {
    el.runsList.innerHTML = `<div class="empty-hint">${esc(L.runsEmpty)}</div>`;
    return;
  }

  const nowMs = Date.now();
  el.runsList.innerHTML = runs
    .map((r) => {
      const isRunning = r.status === 'running';
      const isSelected = state.splitOpen && state.selectedRunId === r.runId;
      const liveMs = isRunning && r.startedAt ? Math.max(0, nowMs - Date.parse(r.startedAt)) : r.durationMs || 0;
      const stop = r.status === 'error' ? getStopLabels(r) : null;
      const statusLabel = stop?.task ?? (isRunning ? L.runStatusRunning : r.status === 'done' ? L.runStatusDone : L.runStatusFailed);
      const totalTok = r.usage?.totalTokens || 0;
      const recent = Array.isArray(r.recentEvents) ? r.recentEvents.slice(-3) : [];
      const workerBadge = isMulti
        ? `<span class="meta-tag worker-tag">${esc(r.workerLabel || r.workerId || 'DSH')}</span>`
        : '';
      const cleanModel = stripProviderPrefix(r.model);

      const miniFeedHtml =
        recent.length > 0
          ? `<div class="run-mini-feed">
              ${recent
                .map(
                  (ev) => `<div class="mini-ev" data-status="${esc(ev.status || '')}">
                    <span class="mini-ev-time">${esc(ev.time || '')}</span>
                    <span class="mini-ev-label">${esc(localizeSystemText(ev.label || ''))}</span>
                  </div>`
                )
                .join('')}
            </div>`
          : '';

      const streamPreview =
        isRunning && r.liveStreamText
          ? `<div class="run-stream-preview">${esc(r.liveStreamText.slice(-180))}</div>`
          : !isRunning && !stop && r.replyPreview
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

        <div class="run-current-action">${esc(stop
          ? `${stop.cleanup} · ${stop.reason}`
          : localizeSystemText(r.currentAction || (isRunning ? L.runDefaultRunning : L.runDefaultDone)))}</div>

        ${miniFeedHtml}
        ${streamPreview}

        <div class="run-footer">
          <div class="run-badges">
            ${workerBadge}
            ${engineBadgeHtml(r.engine)}
            <span class="meta-tag" title="${esc(r.model || '')}">${esc(cleanModel)}</span>
            <span class="meta-tag">${esc(r.permissionMode || 'read-only')}</span>
            <span class="meta-tag" data-live-timer="${isRunning ? esc(r.startedAt || '') : ''}">⏱ ${esc(formatDuration(liveMs))}</span>
            <span class="meta-tag">🔧 ${r.toolCount || 0}</span>
            ${totalTok > 0 ? `<span class="meta-tag">🪙 ${esc(formatTokens(totalTok))}</span>` : ''}
          </div>
          <span class="open-split-hint">${esc(isSelected ? L.runViewing : L.runViewChat)}</span>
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

function renderSplitPane({ forceStream = false } = {}) {
  const L = dict();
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
      `<button class="worker-pill${tabAllActive ? ' active' : ''}" type="button" data-channel-worker="__all__">${esc(L.splitTabAllTimeline)}</button>`,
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
    el.splitTitle.textContent = selectedRun.title || L.splitSingleTitle;
    el.splitSub.textContent = `${selectedRun.workerLabel ? `${selectedRun.workerLabel} · ` : ''}${selectedRun.runId.slice(0, 14)} · ${formatClock(selectedRun.startedAt)}`;
    el.splitScopeBtn.textContent = L.splitScopeAll;
    el.splitScopeBtn.classList.remove('hidden');

    const chips = [
      ...(isMulti && selectedRun.workerLabel ? [`<span class="meta-tag worker-tag">${esc(selectedRun.workerLabel)}</span>`] : []),
      engineBadgeHtml(selectedRun.engine),
      `<span class="meta-tag" title="${esc(selectedRun.model || '')}">${esc(stripProviderPrefix(selectedRun.model))}</span>`,
      `<span class="meta-tag">${esc(selectedRun.permissionMode || 'read-only')}</span>`,
      `<span class="meta-tag">⏱ ${esc(formatDuration(selectedRun.durationMs || 0))}</span>`,
      `<span class="meta-tag">🔧 ${esc(L.splitToolsCount(selectedRun.toolCount || 0))}</span>`,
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
    el.splitTitle.textContent = L.splitWorkerChannel(selectedWorker.label || selectedWorker.workerId);
    el.splitSub.textContent = L.splitWorkerSub(L.dshStatus[selectedWorker.status] || selectedWorker.status, selectedWorker.totalRuns || 0);
    el.splitScopeBtn.textContent = L.splitScopeTimeline;
    el.splitScopeBtn.classList.remove('hidden');
    const chips = [
      `<span class="meta-tag worker-tag">${esc(selectedWorker.label || selectedWorker.workerId)}</span>`,
      `<span class="meta-tag" title="${esc(selectedWorker.model || '')}">${esc(stripProviderPrefix(selectedWorker.model))}</span>`,
    ];
    if (selectedWorker.sessionId) {
      chips.push(`<span class="meta-tag mono" title="${esc(selectedWorker.sessionId)}">SID ${esc(selectedWorker.sessionId.slice(0, 14))}…</span>`);
    }
    el.splitMetaBar.innerHTML = chips.join('');
    el.splitMetaBar.classList.remove('hidden');
  } else {
    el.splitTitle.textContent = isMulti ? L.splitAllMultiTitle : L.splitAllSingleTitle;
    el.splitSub.textContent = isMulti
      ? L.splitAllMultiSub(workers.length, runs.length)
      : L.splitAllSingleSub(runs.length);
    el.splitScopeBtn.classList.add('hidden');
    const sid = state.missionState?.agents?.dsh?.sessionId || '';
    el.splitMetaBar.innerHTML = !isMulti && sid
      ? `<span class="meta-tag mono" title="${esc(sid)}">${esc(L.splitCurrentSession(sid))}</span>`
      : '';
    el.splitMetaBar.classList.toggle('hidden', isMulti || !sid);
  }

  // Live streaming runs matching current scope
  const activeRuns = selectedRun
    ? selectedRun.status === 'running'
      ? [selectedRun]
      : []
    : runs.filter(
        (r) => r.status === 'running' && (!state.selectedWorkerId || (r.workerId || 'default') === state.selectedWorkerId)
      );

  // Skip rewriting conversationStream DOM when nothing relevant changed (preserves text selection & scroll)
  const liveSig = activeRuns
    .map((r) => `${r.runId}:${r.currentAction || ''}:${(r.liveStreamText || '').length}:${(r.liveStreamText || '').slice(-32)}`)
    .join('|');
  const streamKey = [
    state.lang,
    state.missionId || '',
    state.selectedRunId || '',
    state.selectedWorkerId || '',
    state.filter,
    state.search.trim().toLowerCase(),
    state.transcript.length,
    state.transcriptTotal,
    liveSig,
  ].join('::');

  if (!forceStream && streamKey === state.lastSplitStreamKey) {
    return;
  }
  state.lastSplitStreamKey = streamKey;

  // Filter transcript
  const q = state.search.trim().toLowerCase();
  const items = state.transcript.filter((m) => {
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
        toolBucket = { type: 'tool_group', runId: item.runId, time: item.time, firstId: item.id || item.index || '', events: [] };
      }
      toolBucket.events.push(item);
    } else {
      flushTools();
      blocks.push({ type: 'message', item });
    }
  }
  flushTools();

  const htmlParts = blocks.map((blk, blkIdx) => {
    if (blk.type === 'tool_group') {
      const callCount = blk.events.filter((e) => e.kind === 'tool_call').length;
      const thinkCount = blk.events.filter((e) => e.kind === 'thinking').length;
      const runObj = runs.find((r) => r.runId === blk.runId);
      const isRunLive = runObj?.status === 'running';
      const summaryParts = [];
      if (callCount > 0) summaryParts.push(L.traceToolCalls(callCount));
      if (thinkCount > 0) summaryParts.push(L.traceThoughts(thinkCount));
      const headText = summaryParts.join(' · ') || L.traceEventsFallback(blk.events.length);
      const accKey = `${blk.runId || 'run'}:${blk.firstId || blkIdx}`;
      const isOpen = state.accordionState.has(accKey)
        ? state.accordionState.get(accKey)
        : (isRunLive || state.filter === 'tools');

      const rows = blk.events
        .map((ev) => {
          if (ev.kind === 'thinking') {
            return `<div class="thinking-block">
              <div class="trace-row-head"><span>${esc(L.traceThinking)}</span><span class="trace-time">${esc(formatClock(ev.time))}</span></div>
              <div class="trace-body">${esc(ev.text || '')}</div>
            </div>`;
          }
          if (ev.kind === 'tool_call') {
            const inputStr = ev.input ? JSON.stringify(ev.input) : '';
            return `<div class="trace-row kind-call">
              <div class="trace-row-head">
                <span class="trace-badge">🔧 ${esc(ev.tool || 'tool')}</span>
                <span class="trace-summary">${esc(localizeSystemText(ev.summary || ''))}</span>
                <span class="trace-time">${esc(formatClock(ev.time))}</span>
              </div>
              ${inputStr && inputStr !== '{}' ? `<pre class="trace-json">${esc(inputStr.slice(0, 320))}</pre>` : ''}
            </div>`;
          }
          return `<div class="trace-row kind-result" data-status="${esc(ev.status || 'completed')}">
            <div class="trace-row-head">
              <span class="trace-badge">${esc(ev.status === 'completed' ? L.traceResultOk : L.traceResultErr)}</span>
              <span class="trace-summary">${esc(localizeSystemText(ev.summary || ev.tool || ''))}</span>
              <span class="trace-time">${esc(formatClock(ev.time))}</span>
            </div>
            ${ev.preview ? `<pre class="trace-json">${esc(ev.preview.slice(0, 420))}</pre>` : ''}
          </div>`;
        })
        .join('');

      return `<details class="tool-accordion" data-acc-key="${esc(accKey)}"${isOpen ? ' open' : ''}>
        <summary class="tool-accordion-head">
          <span>${esc(L.traceHead(headText))}</span>
          <span class="trace-time">${esc(formatClock(blk.time))}</span>
        </summary>
        <div class="tool-accordion-body">${rows}</div>
      </details>`;
    }

    const m = blk.item;
    const roleClass = `role-${m.role || 'system'}`;
    const isNote = m.kind === 'note';
    const stop = m.kind === 'error'
      ? getStopLabels(m.meta) || getStopLabels(runs.find((run) => run.runId === m.runId && run.status === 'error'))
      : null;
    const wTag = m.workerLabel && m.workerLabel !== 'DSH' ? ` ${m.workerLabel}` : '';
    const replyModel = m.meta?.model ? stripProviderPrefix(m.meta.model) : '';
    const speaker =
      m.role === 'antigravity'
        ? isNote
          ? L.speakerAgyNote
          : L.speakerAgyPrompt(wTag)
        : m.role === 'dsh'
          ? L.speakerDshReply(wTag, replyModel)
          : stop?.task ?? localizeSystemText(m.title || L.speakerSystem);

    const metaTags = [];
    if (m.meta?.permissionMode) metaTags.push(m.meta.permissionMode);
    if (m.meta?.durationMs) metaTags.push(formatDuration(m.meta.durationMs));
    if (m.kind === 'prompt' && m.title) metaTags.push(m.title);
    if (stop) metaTags.push(stop.cleanup);

    return `<article class="msg-bubble ${esc(roleClass)}${isNote ? ' msg-note' : ''}">
      <div class="msg-head">
        <span class="msg-speaker">${esc(speaker)}</span>
        <span class="msg-time">${esc(formatClock(m.time))}</span>
      </div>
      ${metaTags.length > 0 ? `<div class="msg-submeta">${metaTags.map((t) => `<span class="meta-tag">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="msg-body">${stop ? esc(stop.reason) : renderMarkdown(m.text || '')}</div>
    </article>`;
  });

  if (activeRuns.length > 0 && state.filter !== 'tools') {
    for (const ar of activeRuns) {
      htmlParts.push(`<div class="live-stream-card">
        <div class="live-stream-head">
          <span class="run-dot" data-status="running"></span>
          <span>${esc(L.liveStreamWorking(ar.workerLabel || 'DSH', localizeSystemText(ar.currentAction || L.runDefaultRunning)))}</span>
        </div>
        ${ar.liveStreamText ? `<div class="msg-body">${renderMarkdown(ar.liveStreamText)}</div>` : ''}
      </div>`);
    }
  }

  if (htmlParts.length === 0) {
    el.conversationStream.innerHTML = `<div class="empty-hint">${esc(L.splitEmpty)}</div>`;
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
  if (!canOperateOnMission()) return;
  state.selectedRunId = runId || null;
  state.splitOpen = true;
  renderRuns();
  renderSplitPane();
}

async function refreshMissionList() {
  if (connectionsDialog?.open) return;
  const res = await app.callServerTool({
    name: 'bridge_list_missions',
    arguments: {},
  });
  if (connectionsDialog?.open) return;
  const sc = res?.structuredContent;
  if (sc && Array.isArray(sc.missions)) {
    state.missions = sc.missions;
    // 自动跟随最新创建的任务或新启动的运行中任务（手动切换或固定当前任务时不抢焦点）
    const runningMission = sc.missions.find((m) => m.activeRuns > 0);
    const latestId = runningMission?.missionId || sc.activeMissionId || sc.missions[0]?.missionId || '';
    const prevTop = state.lastAutoMissionId || '';
    if (state.missingMissionId) {
      renderMissionSelect();
      return;
    }
    if (!state.missionId) {
      if (state.pinnedMission && state.pinnedMissionId) {
        state.missionId = state.pinnedMissionId;
        if (latestId) state.lastAutoMissionId = latestId;
      } else if (latestId) {
        state.missionId = latestId;
        state.lastAutoMissionId = latestId;
      }
    } else if (!state.pinnedMission && latestId && latestId !== prevTop && latestId !== state.missionId) {
      state.lastAutoMissionId = latestId;
      state.missionId = latestId;
      state.selectedRunId = null;
      state.selectedWorkerId = null;
      renderMissionSelect();
      await syncState({ reset: true, missionId: latestId });
      return;
    } else if (latestId) {
      state.lastAutoMissionId = latestId;
    }
    renderMissionSelect();
  }
}

async function syncState({ reset = false, savePreference = false, missionId } = {}) {
  if (state.missingMissionId && !missionId && !state.missionId) return;
  const targetMissionId = missionId !== undefined ? missionId : (state.missionId || '');
  if (state.inFlight) {
    const isSwitch = targetMissionId !== (state.activeReqMissionId || '');
    // Queue user-initiated reset / mission switch & invalidate stale in-flight response
    if (reset || savePreference || isSwitch) {
      state.syncSeq = (state.syncSeq || 0) + 1;
      state.pendingSyncOpts = {
        missionId: targetMissionId,
        reset: Boolean(reset || isSwitch || state.pendingSyncOpts?.reset),
        savePreference: Boolean(savePreference || state.pendingSyncOpts?.savePreference),
      };
      updateComposerAvailability();
    }
    return;
  }
  state.inFlight = true;
  updateComposerAvailability();
  const seq = ++state.syncSeq;
  state.activeReqMissionId = targetMissionId;
  try {
    const sinceLine = reset ? 0 : state.transcriptTotal;
    const res = await app.callServerTool({
      name: 'bridge_get_state',
      arguments: {
        missionId: targetMissionId,
        sinceLine,
        ...(sinceLine && state.transcriptCursor ? { transcriptCursor: state.transcriptCursor } : {}),
        savePreference,
      },
    });
    if (seq !== state.syncSeq) return;
    if (res?.isError) {
      const detail = res.content?.find((item) => item.type === 'text' && item.text)?.text;
      state.syncError = detail || dict().liveSyncError;
      el.liveBadge.textContent = state.syncError;
      el.liveBadge.title = state.syncError;
      el.liveBadge.dataset.state = 'error';
      el.brandDot.dataset.state = 'error';
      if (res.structuredContent?.errorCode === 'MISSION_NOT_FOUND' && targetMissionId) {
        state.missingMissionId = targetMissionId;
        state.missionId = '';
        state.selectedRunId = null;
        state.selectedWorkerId = null;
        if (state.pinnedMissionId === targetMissionId) {
          state.pinnedMission = false;
          state.pinnedMissionId = '';
          savePinnedPref(false);
          renderPinButton();
        }
        state.missions = state.missions.filter((mission) => mission.missionId !== targetMissionId);
        renderMissionSelect();
        refreshMissionList().catch(() => {});
      }
      return;
    }
    const sc = res?.structuredContent;
    if (!sc) return;
    state.syncError = '';

    const switched = sc.missionId !== state.missionId;
    if (sc.missionId !== state.renderedMissionId) {
      state.selectedRunId = null;
      state.selectedWorkerId = null;
      if (el.composerInput) el.composerInput.value = state.drafts?.get(sc.missionId) || '';
    }
    state.renderedMissionId = sc.missionId;
    state.missionId = sc.missionId;
    state.missionState = sc.state;
    state.planStats = sc.planStats || state.planStats;
    if (sc.quota) state.quota = sc.quota;

    if (reset || switched || sc.transcriptReset || sc.transcriptTotal < state.transcriptTotal) {
      state.transcript = Array.isArray(sc.transcriptDelta) ? sc.transcriptDelta : [];
      state.transcriptTotal = sc.transcriptTotal || state.transcript.length;
      state.lastSplitStreamKey = '';
    } else if (Array.isArray(sc.transcriptDelta) && sc.transcriptDelta.length > 0) {
      state.transcript.push(...sc.transcriptDelta);
      state.transcriptTotal = sc.transcriptTotal || state.transcript.length;
    }
    state.transcriptCursor = sc.transcriptCursor || '';

    renderAll();
  } catch (err) {
    if (seq === state.syncSeq && typeof el !== 'undefined' && el.liveBadge) {
      state.syncError = dict().liveRetry;
      el.liveBadge.textContent = state.syncError;
      el.liveBadge.title = '';
      el.liveBadge.dataset.state = 'error';
      el.brandDot.dataset.state = 'error';
    }
    console.error('syncState failed:', err);
  } finally {
    state.inFlight = false;
    updateComposerAvailability();
    if (state.pendingSyncOpts) {
      const nextOpts = state.pendingSyncOpts;
      state.pendingSyncOpts = null;
      if (nextOpts.missionId !== undefined) {
        state.missionId = nextOpts.missionId;
      }
      await syncState(nextOpts);
    }
  }
}

async function refreshQuota(force = false) {
  el.quotaBtn.disabled = true;
  el.quotaText.textContent = dict().quotaChecking;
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
    // Re-render avatars so ChatGPT Dragon Girl auto-easter-egg reacts immediately to 0% quota
    renderHeaderAndAvatars();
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

function canOperateOnMission() {
  return Boolean(state.missionId && state.renderedMissionId === state.missionId &&
    !state.missingMissionId && !state.pendingSyncOpts);
}

function updateComposerAvailability() {
  const available = canOperateOnMission();
  if (el.composerSendBtn) el.composerSendBtn.disabled = !available || state.sending;
  if (el.composerInput) el.composerInput.disabled = !available;
  if (el.runsList) el.runsList.inert = !available;
}

async function handleSendFollowup() {
  const L = dict();
  const text = el.composerInput.value.trim();
  if (!text || !state.canMessage || !canOperateOnMission() || state.sending) return;
  const missionId = state.renderedMissionId;
  state.sending = true;
  updateComposerAvailability();
  el.composerStatus.textContent = L.composerSending;
  try {
    const runs = state.missionState?.runs || [];
    const sel = state.selectedRunId ? runs.find((r) => r.runId === state.selectedRunId) : null;
    const prefix = sel
      ? `[来自 DSH 协同面板 · ${missionId} · 任务「${sel.title}」]\n`
      : `[来自 DSH 协同面板 · ${missionId}]\n`;
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: prefix + text }],
    });
    if (state.drafts.get(missionId)?.trim() === text) state.drafts.delete(missionId);
    if (state.renderedMissionId === missionId && el.composerInput.value.trim() === text) {
      el.composerInput.value = '';
    }
    el.composerStatus.textContent = L.composerSent;
    setTimeout(() => {
      el.composerStatus.textContent = '';
    }, 3000);
  } catch (err) {
    el.composerStatus.textContent = L.composerFailed(String(err));
  } finally {
    state.sending = false;
    updateComposerAvailability();
  }
}

const connectionsDialog = document.getElementById('connectionsDialog');
const connectionsBtn = document.getElementById('connectionsBtn');
const connectionTabIds = ['connectDsh', 'connectCodex', 'connectApi'];
let connectionTab = 0;

function renderConnectionShortcut() {
  if (!connectionsDialog) return;
  const en = state.lang === 'en';
  const title = en ? 'Connections' : '连接设置';
  connectionsBtn.textContent = title;
  document.getElementById('connectionsTitle').textContent = title;
  document.getElementById('connectionsClose').textContent = en ? 'Close' : '关闭';
  const summaries = en ? [
    'Check DSH installation and set an explicit provider and model.',
    'Check Codex CLI installation and choose a model or follow the CLI configuration.',
    'Manage API connections, model lists and one-time probes.',
  ] : [
    '检查 DSH 安装，设置明确的服务商与模型。',
    '检查 Codex CLI 安装，指定模型或跟随 CLI 配置。',
    '管理 API 连接、模型列表和一次性测通。',
  ];
  const panel = document.getElementById('connectionsIntro');
  panel.setAttribute('aria-labelledby', connectionTabIds[connectionTab]);
  document.getElementById('connectionsSummary').textContent = summaries[connectionTab];
  document.getElementById('connectionsInstructions').textContent = en
    ? 'Start the protected settings window from your local terminal, then use the session code shown there.'
    : '在本机终端启动受保护的设置窗，再输入终端显示的会话码。';
  document.getElementById('connectionsOpen').textContent = en ? 'Open local settings' : '打开本机设置';
  document.getElementById('connectionsAddress').textContent = 'http://127.0.0.1:47841/';
  connectionTabIds.forEach((id, index) => {
    const tab = document.getElementById(id);
    tab.setAttribute('aria-selected', String(index === connectionTab));
    tab.tabIndex = index === connectionTab ? 0 : -1;
  });
}

function bindConnectionShortcut() {
  if (!connectionsDialog) return;
  connectionsBtn.addEventListener('click', () => {
    document.getElementById('connectionsFeedback').textContent = '';
    connectionsBtn.focus({ preventScroll: true });
    connectionsDialog.showModal();
  });
  document.getElementById('connectionsClose').addEventListener('click', () => connectionsDialog.close());
  connectionsDialog.addEventListener('close', () => connectionsBtn.focus({ preventScroll: true }));
  const tabs = document.getElementById('connectionsTabs');
  tabs.addEventListener('click', (event) => {
    const index = connectionTabIds.indexOf(event.target.id);
    if (index < 0) return;
    connectionTab = index;
    renderConnectionShortcut();
  });
  tabs.addEventListener('keydown', (event) => {
    const next = { Home: 0, End: 2, ArrowLeft: (connectionTab + 2) % 3, ArrowRight: (connectionTab + 1) % 3 }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    connectionTab = next;
    renderConnectionShortcut();
    document.getElementById(connectionTabIds[next]).focus();
  });
  document.getElementById('connectionsOpen').addEventListener('click', async () => {
    const engine = document.getElementById(connectionTabIds[connectionTab]).dataset.engine;
    try {
      const reply = await app.openLink({ url: 'http://127.0.0.1:47841/#' + engine + '-' + state.lang });
      if (reply?.isError) throw new Error();
    } catch {
      document.getElementById('connectionsFeedback').textContent = state.lang === 'en'
        ? 'Open the address above in your local browser.' : '请在本机浏览器打开上面的地址。';
    }
  });
}


function bindEvents() {
  applyStaticI18n();
  bindConnectionShortcut();
  if (el.langToggleBtn) {
    el.langToggleBtn.addEventListener('click', () => {
      state.lang = state.lang === 'zh' ? 'en' : 'zh';
      saveLang(state.lang);
      state.lastSplitStreamKey = '';
      applyStaticI18n();
      renderAll();
    });
  }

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

  if (el.pinMissionBtn) {
    el.pinMissionBtn.addEventListener('click', () => {
      state.pinnedMission = !state.pinnedMission;
      state.pinnedMissionId = state.pinnedMission ? (state.missionId || '') : '';
      savePinnedPref(state.pinnedMission, state.pinnedMissionId);
      renderPinButton();
      if (!state.pinnedMission) {
        // Re-sync auto-follow anchor so currently running mission can be followed if user unpins
        state.lastAutoMissionId = '';
        refreshMissionList().catch(() => {});
      }
    });
  }

  el.missionSelect.addEventListener('change', async () => {
    const nextId = el.missionSelect.value;
    if (!nextId) return;
    state.missingMissionId = '';
    state.missionId = nextId;
    state.pinnedMission = true;
    state.pinnedMissionId = nextId;
    try {
      if (typeof savePinnedPref === 'function') savePinnedPref(true, nextId);
      if (typeof renderPinButton === 'function') renderPinButton();
    } catch {}
    state.selectedRunId = null;
    state.selectedWorkerId = null;
    state.lastSplitStreamKey = '';
    await syncState({ reset: true, savePreference: true, missionId: nextId });
  });

  // Track manually toggled <details> accordions so polling preserves user's open/close choice
  el.conversationStream.addEventListener(
    'toggle',
    (e) => {
      const target = e.target;
      if (target && target.tagName === 'DETAILS') {
        const key = target.getAttribute('data-acc-key');
        if (key) state.accordionState.set(key, target.open);
      }
    },
    true
  );

  if (el.demoBtn) {
    el.demoBtn.addEventListener('click', async () => {
      el.demoBtn.disabled = true;
      try {
        const res = await app.callServerTool({ name: 'bridge_seed_demo', arguments: {} });
        const demoId = res?.structuredContent?.missionId;
        if (demoId) {
          state.missingMissionId = '';
          state.missionId = demoId;
          state.pinnedMission = true;
          state.pinnedMissionId = demoId;
          savePinnedPref(true, demoId);
          renderPinButton();
          state.selectedRunId = null;
          state.selectedWorkerId = null;
          state.lastSplitStreamKey = '';
          await refreshMissionList();
          await syncState({ reset: true, savePreference: true, missionId: demoId });
        }
      } catch (err) {
        console.error('Demo seed failed:', err);
      } finally {
        el.demoBtn.disabled = false;
      }
    });
  }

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
  el.composerInput.addEventListener('input', () => {
    if (canOperateOnMission()) state.drafts.set(state.renderedMissionId, el.composerInput.value);
  });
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

  scheduleNextPoll();
  await refreshMissionList().catch((err) => console.error('Initial mission list failed:', err));
  if (!state.missionId && state.pinnedMission && state.pinnedMissionId) {
    state.missionId = state.pinnedMissionId;
  }
  await syncState({ reset: true });

  // Live timer ticker for running DSH tasks
  state.tickTimer = setInterval(updateLiveTimersOnly, 1000);
}

bootstrap().catch((err) => {
  el.liveBadge.textContent = dict().liveBootFailed;
  el.liveBadge.dataset.state = 'error';
  el.missionGoal.textContent = String(err);
  console.error('DSH Bridge Monitor bootstrap error:', err);
});
