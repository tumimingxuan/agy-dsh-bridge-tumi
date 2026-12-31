import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  assertFields,
  ConnectionError,
  createConnectionStore,
  discoverCodexCatalog,
  discoverDshCatalog,
  discoverWorkBuddyModels,
} from './connections.mjs';
import { createConnectionChecks } from './connection-checks.mjs';
import {
  appendTranscript,
  computePhaseStatus,
  computePlanStats,
  createDefaultState,
  listMissions,
  listWorkers,
  missionExists,
  readMissionState,
  readTranscriptIncremental,
  recordOrphanTerminations,
  resolveActiveMissionId,
  resolveDataDir,
  sanitizeMissionId,
  updateMissionState,
  updateWorkerState,
  writePrefs,
} from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function getArgValue(prefix) {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length);
    }
  }
  return '';
}

const DATA_DIR = resolveDataDir(getArgValue('--data_dir=') || process.env.DSH_BRIDGE_DATA_DIR);
const APP_HTML_PATH = path.resolve(
  getArgValue('--app_html=') || process.env.DSH_BRIDGE_APP_HTML || path.join(ROOT_DIR, 'dist', 'app.html')
);
const QUOTA_SCRIPT_PATH = path.resolve(
  process.env.DSH_QUOTA_SCRIPT || path.join(ROOT_DIR, 'scripts', 'check-gpt-quota.mjs')
);

const APP_URI = 'ui://dsh-bridge/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

let cachedQuota = null;
let cachedQuotaAt = 0;
let connectionStoreInstance = null;
let connectionChecksInstance = null;

function getConnectionRuntime() {
  if (!connectionStoreInstance) {
    connectionStoreInstance = createConnectionStore();
    connectionChecksInstance = createConnectionChecks({ store: connectionStoreInstance });
  }
  return { store: connectionStoreInstance, checks: connectionChecksInstance };
}

const SERVER_VERSION = '1.3.5';
const APP_SESSION_TOKEN = randomBytes(24).toString('hex');
const pendingConfirmations = new Map();
const CONFIRM_TTL_MS = 60_000;

function verifyAppToken(candidate) {
  if (typeof candidate !== 'string' || !candidate) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(APP_SESSION_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

function normalizeProbeBinding(draft) {
  return {
    engine: String(draft?.engine || '').trim(),
    provider: draft?.engine === 'codex' ? 'codex-cli' : String(draft?.provider || '').trim(),
    model: String(draft?.model || '').trim(),
    effort: String(draft?.effort || '').trim(),
  };
}

function issueConfirmNonce(draft) {
  const now = Date.now();
  for (const [k, v] of pendingConfirmations.entries()) {
    if (now > v.expiresAt) pendingConfirmations.delete(k);
  }
  while (pendingConfirmations.size >= 32) {
    const oldest = pendingConfirmations.keys().next().value;
    if (oldest) pendingConfirmations.delete(oldest);
    else break;
  }
  const binding = normalizeProbeBinding(draft);
  if (binding.engine !== 'dsh' && binding.engine !== 'codex') throw new ConnectionError('INVALID_ENGINE');
  if (binding.engine === 'dsh' && (!binding.provider || !binding.model)) throw new ConnectionError('INVALID_MODEL');
  const nonce = randomBytes(16).toString('hex');
  pendingConfirmations.set(nonce, { binding, expiresAt: now + CONFIRM_TTL_MS });
  return { confirmNonce: nonce, binding, expiresInMs: CONFIRM_TTL_MS };
}

function consumeConfirmNonce(nonce, draft) {
  if (typeof nonce !== 'string' || !nonce) throw new ConnectionError('CONFIRMATION_REQUIRED');
  const entry = pendingConfirmations.get(nonce);
  pendingConfirmations.delete(nonce);
  if (!entry || Date.now() > entry.expiresAt) throw new ConnectionError('CONFIRMATION_EXPIRED');
  const actual = normalizeProbeBinding(draft);
  const b = entry.binding;
  if (actual.engine !== b.engine || actual.provider !== b.provider || actual.model !== b.model || actual.effort !== b.effort) {
    throw new ConnectionError('CONFIRMATION_MISMATCH');
  }
}

const APP_CONNECTION_OPS = new Map([
  ['list', []],
  ['save', ['draft', 'use', 'forgetCredential']],
  ['delete', ['id', 'revision']],
  ['use', ['id', 'revision']],
  ['inspect', ['engine']],
  ['validate', ['draft']],
  ['set-preferences', ['activeEngine', 'permissionMode']],
  ['reset-codex-path', []],
  ['current-route', ['draft', 'id', 'confirmed']],
  ['prepare-probe', ['draft']],
  ['live-probe', ['draft', 'id', 'confirmed', 'confirmNonce']],
  ['probe', ['draft', 'id']],
  ['models', ['draft', 'id']],
  ['cancel', ['id']],
]);

async function handleAppConnectionAction(body) {
  const op = body?.op;
  const requiredFields = APP_CONNECTION_OPS.get(op);
  if (!requiredFields) throw new ConnectionError('INVALID_OPERATION');
  const allowedKeys = op === 'set-preferences'
    ? ['op', 'appToken', 'activeEngine', 'permissionMode']
    : ['op', 'appToken', ...requiredFields];
  assertFields(body, allowedKeys);
  if (!verifyAppToken(body?.appToken)) throw new ConnectionError('APP_AUTH_REQUIRED');
  const { store, checks } = getConnectionRuntime();
  const buildListPayload = () => {
    const dshCatalog = discoverDshCatalog();
    const codexCatalog = discoverCodexCatalog();
    return {
      ...store.list(),
      preferences: store.preferences(),
      workbuddyCatalog: dshCatalog.workbuddy,
      dshCatalog,
      codexCatalog,
    };
  };
  switch (op) {
    case 'list':
      return buildListPayload();
    case 'save': {
      const saved = store.save(body.draft, body.use === true, body.forgetCredential === true);
      return { ...buildListPayload(), saved };
    }
    case 'delete':
      store.remove(body.id, body.revision);
      return buildListPayload();
    case 'use':
      store.use(body.id, body.revision);
      return buildListPayload();
    case 'set-preferences':
      return { preferences: store.setPreferences({ activeEngine: body.activeEngine, permissionMode: body.permissionMode }) };
    case 'inspect': {
      const inspected = await checks.inspect(body.engine);
      if (body.engine === 'dsh') {
        const dshCatalog = discoverDshCatalog();
        return { ...inspected, workbuddyCatalog: dshCatalog.workbuddy, dshCatalog };
      }
      if (body.engine === 'codex') {
        const codexCatalog = discoverCodexCatalog();
        const merged = [...new Set([...(inspected.models || []), ...(codexCatalog.models || [])])];
        return { ...inspected, models: merged, codexCatalog };
      }
      return inspected;
    }
    case 'validate': {
      const config = store.resolveDraft(body.draft);
      if (config.engine !== 'api') throw new ConnectionError('INVALID_ENGINE');
      return { ok: true };
    }
    case 'current-route':
      if (body.confirmed !== true) throw new ConnectionError('CONFIRMATION_REQUIRED');
      return checks.run(op, body.draft, body.id);
    case 'prepare-probe':
      return issueConfirmNonce(body.draft);
    case 'live-probe':
      if (body.confirmed !== true) throw new ConnectionError('CONFIRMATION_REQUIRED');
      consumeConfirmNonce(body.confirmNonce, body.draft);
      return checks.runLiveCliProbe(body.draft, body.id);
    case 'probe':
    case 'models':
      return checks.run(op, body.draft, body.id);
    case 'cancel':
      checks.cancel(body.id);
      return { ok: true };
    case 'reset-codex-path':
      store.setCodexPath('');
      return buildListPayload();
    default:
      throw new ConnectionError('INVALID_OPERATION');
  }
}

function parseQuotaOutput(rawStdout) {
  const result = {
    ok: false,
    profile: '',
    planType: '',
    bucket: '',
    windows: [],
    profiles: [],
    updatedAt: new Date().toISOString(),
    raw: '',
  };

  // Support structured JSON output if script provides it
  const trimmed = String(rawStdout || '').trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        const profiles = Array.isArray(parsed.profiles) ? parsed.profiles : [];
        const active = profiles.find((p) => Array.isArray(p.windows) && p.windows.length > 0) || null;
        if (active) {
          result.ok = true;
          result.profile = active.profile || '';
          result.planType = active.planType || '';
          result.bucket = active.bucket || '';
          result.windows = active.windows;
          result.profiles = profiles;
          if (active.updatedAt) result.updatedAt = active.updatedAt;
          return result;
        }
      }
    } catch {
      // fall through to text parser
    }
  }

  const lines = String(rawStdout || '').split(/\r?\n/);
  const sections = [];
  let current = null;
  const winLineRe = /\[([^\]]+)\]\s*已用\s*(\d+(?:\.\d+)?)%\s*\/\s*剩余\s*(\d+(?:\.\d+)?)%\s*\|\s*刷新时间:\s*(.+)$/;

  for (const line of lines) {
    const profileMatch = line.match(/===\s*Profile:\s*(\S+)/);
    if (profileMatch) {
      current = {
        profile: profileMatch[1],
        planType: '',
        bucket: '',
        windows: [],
        updatedAt: '',
      };
      sections.push(current);
      continue;
    }
    if (!current) {
      current = { profile: '', planType: '', bucket: '', windows: [], updatedAt: '' };
      sections.push(current);
    }
    const bucketMatch = line.match(/Bucket=(\S+)/);
    if (bucketMatch && !current.bucket) current.bucket = bucketMatch[1];

    const planMatch = line.match(/Plan=(\S+)/);
    if (planMatch && !current.planType) current.planType = planMatch[1];

    const updMatch = line.match(/UpdatedAt:\s*(.+)$/);
    if (updMatch) current.updatedAt = updMatch[1].trim();

    const m = line.match(winLineRe);
    if (m) {
      current.windows.push({
        label: m[1].trim(),
        usedPercent: Number(m[2]),
        remainingPercent: Number(m[3]),
        resetsAt: m[4].trim(),
      });
    }
  }

  result.profiles = sections;
  const matched = sections.find((s) => s.windows.length > 0) || sections[0] || null;
  if (matched) {
    result.profile = matched.profile;
    result.planType = matched.planType;
    result.bucket = matched.bucket;
    result.windows = matched.windows;
    if (matched.updatedAt) result.updatedAt = matched.updatedAt;
  }
  result.ok = result.windows.length > 0;
  return result;
}

function queryQuota(force = false) {
  const now = Date.now();
  if (!force && cachedQuota && now - cachedQuotaAt < 60_000) {
    return Promise.resolve({ ...cachedQuota, cached: true });
  }
  if (!fs.existsSync(QUOTA_SCRIPT_PATH)) {
    return Promise.resolve({
      ok: false,
      error: `未找到额度查询脚本：${QUOTA_SCRIPT_PATH}`,
      windows: [],
    });
  }
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [QUOTA_SCRIPT_PATH],
      { timeout: 15_000, windowsHide: true, maxBuffer: 512 * 1024 },
      (err, stdout, stderr) => {
        if (err && !stdout) {
          resolve({
            ok: false,
            error: String(stderr || err.message || err).trim().slice(0, 200),
            windows: [],
          });
          return;
        }
        const parsed = parseQuotaOutput(String(stdout || ''));
        if (!parsed.ok) {
          parsed.error = String(stderr || '未能解析额度信息').trim().slice(0, 200);
        }
        cachedQuota = parsed;
        cachedQuotaAt = Date.now();
        resolve({ ...parsed, cached: false });
      }
    );
  });
}

function normalizePhases(phasesInput) {
  if (!Array.isArray(phasesInput)) return [];
  return phasesInput.map((p, idx) => {
    const phaseOwner = typeof p.owner === 'string' && p.owner.trim() ? p.owner.trim() : 'both';
    const tasks = Array.isArray(p.tasks)
      ? p.tasks.map((t, tidx) => ({
          id: String(t.id || `p${idx + 1}-t${tidx + 1}`),
          title: String(t.title || `任务 ${tidx + 1}`),
          status: ['pending', 'in_progress', 'done', 'blocked'].includes(t.status) ? t.status : 'pending',
          owner: typeof t.owner === 'string' && t.owner.trim() ? t.owner.trim() : phaseOwner,
          runId: t.runId ? String(t.runId) : null,
          note: t.note ? String(t.note) : '',
        }))
      : [];
    let phaseStatus = ['pending', 'in_progress', 'done', 'blocked'].includes(p.status) ? p.status : '';
    if (!phaseStatus) {
      phaseStatus = computePhaseStatus(tasks, 'pending');
    }
    return {
      id: String(p.id || `p${idx + 1}`),
      title: String(p.title || `阶段 ${idx + 1}`),
      owner: phaseOwner,
      status: phaseStatus,
      summary: p.summary ? String(p.summary) : '',
      tasks,
    };
  });
}

function buildStatePayload(missionId, sinceLine = 0, transcriptCursor = '') {
  if (!missionId) {
    const empty = createDefaultState('empty', {
      title: 'DSH 桥接协同面板',
      goal: '尚未开始协同任务。下次遥控 DSH 里的 GPT 时，计划、双端头像状态与实时对话将自动呈现在这里。',
    });
    return {
      missionId: null,
      state: empty,
      planStats: computePlanStats([]),
      transcriptTotal: 0,
      transcriptDelta: [],
      quota: cachedQuota,
      serverTime: new Date().toISOString(),
    };
  }
  const st = readMissionState(DATA_DIR, missionId);
  recordOrphanTerminations(DATA_DIR, missionId, st.runs);
  const tr = readTranscriptIncremental(DATA_DIR, missionId, sinceLine, transcriptCursor);
  return {
    missionId,
    state: st,
    planStats: computePlanStats(st.phases),
    transcriptTotal: tr.total,
    transcriptDelta: tr.items,
    transcriptCursor: tr.cursor,
    transcriptReset: tr.reset,
    quota: cachedQuota,
    serverTime: new Date().toISOString(),
  };
}

const server = new Server(
  {
    name: 'dsh-bridge-monitor',
    version: SERVER_VERSION,
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

server.setRequestHandler(ListResourcesRequestSchema, async () => {
  return {
    resources: [
      {
        uri: APP_URI,
        name: 'DSH Bridge Monitor App',
        description: 'Swarm-style live monitor UI for Antigravity <-> DSH collaboration',
        mimeType: APP_MIME,
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  };
});

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  if (request.params.uri !== APP_URI) {
    throw new Error(`Unknown resource URI: ${request.params.uri}`);
  }
  let html;
  if (!fs.existsSync(APP_HTML_PATH)) {
    html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DSH Bridge Monitor</title></head><body style="font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;padding:24px;line-height:1.6"><h2>UI 构建产物缺失 / UI bundle missing</h2><p>未找到 <code>dist/app.html</code>。请在插件目录运行 <code>npm run build:ui</code> 后重启或重新启用插件。</p><p>Could not find <code>dist/app.html</code>. Run <code>npm run build:ui</code> in the plugin directory and reload the plugin.</p></body></html>`;
  } else {
    html = fs.readFileSync(APP_HTML_PATH, 'utf8');
    const verMatch = /<!--\s*dsh-bridge-ui-version:\s*([0-9A-Za-z._-]+)\s*-->/.exec(html);
    const builtVer = verMatch?.[1] || '';
    const missingTokenSlot = !html.includes('"__DSH_APP_TOKEN__"');
    if (builtVer !== SERVER_VERSION || missingTokenSlot) {
      const label = builtVer ? `${builtVer} vs ${SERVER_VERSION}` : `legacy/unstamped vs ${SERVER_VERSION}`;
      const banner = `<div data-dsh-stale-ui="1" style="background:#7c2d12;color:#fef3c7;padding:8px 14px;font:600 12px/1.5 system-ui,sans-serif;border-bottom:1px solid #f59e0b">⚠️ 检测到前端构建包版本 (${label}) 落后或缺少新版授权令牌，请在插件目录运行 <code>npm run build:ui</code> 并重开面板。 / Stale or legacy UI bundle (${label}); run <code>npm run build:ui</code> and reload.</div>`;
      html = html.replace(/<body([^>]*)>/i, `<body$1>${banner}`);
    }
    html = html.replace('"__DSH_APP_TOKEN__"', () => JSON.stringify(APP_SESSION_TOKEN));
  }
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: html,
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'open_dsh_bridge',
        description:
          '打开或刷新「DSH 协同面板」（Swarm 风格监控面板：分段总计划进度、Antigravity 与 DSH 双头像实时状态、DSH 任务进度卡片与点击展开对话分栏）。参数均可选，空参数自动加载最近活跃协同任务。',
        inputSchema: {
          type: 'object',
          properties: {
            missionId: {
              type: 'string',
              description: '可选：指定要展示的协同任务 ID',
            },
          },
        },
        _meta: {
          ui: {
            resourceUri: APP_URI,
            visibility: ['model', 'app'],
          },
          'com.google.antigravity/ui': {
            entrypoints: [
              { type: 'aux_pane', title: 'DSH 协同面板' },
              { type: 'global', title: 'DSH 桥接总览' },
            ],
          },
        },
      },
      {
        name: 'bridge_set_plan',
        description:
          '创建或更新 DSH 桥接协同任务的总计划分段进度与 Antigravity 当前状态，并自动设为面板当前活跃任务。',
        inputSchema: {
          type: 'object',
          required: ['title', 'phases'],
          properties: {
            missionId: {
              type: 'string',
              description: '任务 ID（英文短标识，例如 20261204-dsh-ui；不传则自动生成或复用当前）',
            },
            title: { type: 'string', description: '协同任务标题' },
            goal: { type: 'string', description: '一句话总目标' },
            agyStatus: {
              type: 'string',
              enum: ['idle', 'planning', 'delegating', 'waiting', 'reviewing', 'working', 'done', 'error'],
              description: 'Antigravity 头像当前状态',
            },
            agyActivity: { type: 'string', description: 'Antigravity 当前动作简述' },
            dshModel: { type: 'string', description: '预期调用的 DSH 模型名（默认 gpt-6.2-sol）' },
            phases: {
              type: 'array',
              description: '总计划的分段数组',
              items: {
                type: 'object',
                required: ['title'],
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                  owner: { type: 'string', description: '负责人（antigravity / dsh / both 或具体 Worker 如 @frontend）' },
                  status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'blocked'] },
                  summary: { type: 'string' },
                  tasks: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['title'],
                      properties: {
                        id: { type: 'string' },
                        title: { type: 'string' },
                        status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'blocked'] },
                        owner: { type: 'string', description: '负责人（antigravity / dsh / both 或具体 Worker 如 @frontend）' },
                        note: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        _meta: {
          ui: { visibility: ['model'] },
        },
      },
      {
        name: 'bridge_update_status',
        description:
          '轻量更新 Antigravity / DSH 头像状态、某个分段或子任务进度，或追加一条反重力验收/协作批注到对话流中。',
        inputSchema: {
          type: 'object',
          properties: {
            missionId: { type: 'string', description: '可选，默认更新当前活跃任务' },
            agyStatus: {
              type: 'string',
              enum: ['idle', 'planning', 'delegating', 'waiting', 'reviewing', 'working', 'done', 'error'],
            },
            agyActivity: { type: 'string' },
            dshStatus: {
              type: 'string',
              enum: ['idle', 'booting', 'thinking', 'tool', 'responding', 'done', 'error'],
            },
            dshActivity: { type: 'string' },
            linkDirection: { type: 'string', enum: ['idle', 'to_dsh', 'active', 'to_agy', 'error'] },
            linkLabel: { type: 'string' },
            phaseId: { type: 'string' },
            taskId: { type: 'string' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'blocked'] },
            note: { type: 'string', description: '可选：写入对话分栏的一条 Antigravity 协作/验收批注' },
            runId: { type: 'string', description: '可选：关联某次 DSH 执行 ID' },
          },
        },
        _meta: {
          ui: { visibility: ['model'] },
        },
      },
      {
        name: 'bridge_get_summary',
        description: '读取当前协同任务的摘要（阶段进度、最近一次 DSH sessionId 与运行记录）。',
        inputSchema: {
          type: 'object',
          properties: {
            missionId: { type: 'string' },
          },
        },
        _meta: {
          ui: { visibility: ['model'] },
        },
      },
      {
        name: 'bridge_list_missions',
        description: '仅面板前端调用：列出全部协同任务摘要。',
        inputSchema: { type: 'object', properties: {} },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'bridge_get_state',
        description: '仅面板前端调用：增量获取指定协同任务的实时状态与对话轨迹。',
        inputSchema: {
          type: 'object',
          properties: {
            missionId: { type: 'string' },
            sinceLine: { type: 'integer', minimum: 0 },
            transcriptCursor: { type: 'string', description: '上一次状态响应返回的日志游标，可选' },
            savePreference: { type: 'boolean' },
          },
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'bridge_check_quota',
        description: '仅面板前端调用：查询 ChatGPT SIWC 5 小时与 7 天剩余额度。',
        inputSchema: {
          type: 'object',
          properties: {
            force: { type: 'boolean' },
          },
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'bridge_seed_demo',
        description: '仅面板前端调用：一键生成多引擎（DSH + Codex + OpenAI API）Swarm 演示任务，无需登录账号即可体验面板全部功能。',
        inputSchema: {
          type: 'object',
          properties: {},
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'bridge_connections_action',
        description: '仅面板前端私有调用：在本机管理 DSH / Codex CLI / OpenAI 兼容 API 连接、工作模式、拉取 /models 与一键测通（凭据经系统加密存储，绝不暴露给模型）。',
        inputSchema: {
          type: 'object',
          required: ['op'],
          properties: {
            op: {
              type: 'string',
              enum: [...APP_CONNECTION_OPS.keys()],
            },
            appToken: { type: 'string' },
            engine: { type: 'string' },
            id: { type: 'string' },
            revision: { type: 'number' },
            draft: { type: 'object' },
            use: { type: 'boolean' },
            forgetCredential: { type: 'boolean' },
            confirmed: { type: 'boolean' },
            confirmNonce: { type: 'string' },
            activeEngine: { type: 'string' },
            permissionMode: { type: 'string' },
          },
        },
        _meta: { ui: { visibility: ['app'] } },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  if (name === 'open_dsh_bridge') {
    const requestedId = typeof args.missionId === 'string' ? args.missionId.trim() : '';
    if (requestedId && !missionExists(DATA_DIR, requestedId)) {
      return {
        content: [{ type: 'text', text: `未找到指定的协同任务「${requestedId}」。` }],
        isError: true,
      };
    }
    const activeId = resolveActiveMissionId(DATA_DIR, requestedId, { strict: Boolean(requestedId) });
    if (requestedId && activeId === requestedId) {
      writePrefs(DATA_DIR, { activeMissionId: activeId });
    }
    const missions = listMissions(DATA_DIR);
    const activeMeta = missions.find((m) => m.missionId === activeId) || null;
    const summaryText = activeMeta
      ? `DSH 协同面板已就绪：当前任务「${activeMeta.title}」（进度 ${activeMeta.progressPercent}%，DSH 状态：${activeMeta.dshStatus}）。`
      : 'DSH 协同面板已打开，当前暂无活跃协同任务。';

    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: {
        missionId: activeId,
        missions,
        serverTime: new Date().toISOString(),
      },
    };
  }

  if (name === 'bridge_set_plan') {
    const requestedId = typeof args.missionId === 'string' ? args.missionId.trim() : '';
    let missionId = requestedId ? sanitizeMissionId(requestedId) : '';
    if (!missionId) {
      const currentActiveId = resolveActiveMissionId(DATA_DIR, '');
      if (currentActiveId) {
        const curState = readMissionState(DATA_DIR, currentActiveId);
        const sameTitle =
          typeof args.title === 'string' && args.title.trim() && curState.title === args.title.trim();
        if (sameTitle) {
          missionId = currentActiveId;
        }
      }
    }
    if (!missionId) {
      const candidate = sanitizeMissionId(args.title || '');
      if (missionExists(DATA_DIR, candidate)) {
        const existingState = readMissionState(DATA_DIR, candidate);
        const sameTitle =
          typeof args.title === 'string' && args.title.trim() && existingState.title === args.title.trim();
        missionId = sameTitle ? candidate : sanitizeMissionId(args.title || '', { unique: true });
      } else {
        missionId = candidate;
      }
    }
    const phases = normalizePhases(args.phases);
    const now = new Date().toISOString();

    const updated = updateMissionState(DATA_DIR, missionId, (st) => {
      st.title = String(args.title || st.title || missionId);
      if (typeof args.goal === 'string') st.goal = args.goal;
      // Preserve existing runId links on matching tasks if omitted
      const oldRunMap = new Map();
      const oldPhaseRuns = new Map();
      for (const op of st.phases || []) {
        if (op.runId) oldPhaseRuns.set(op.id, op.runId);
        for (const ot of op.tasks || []) {
          if (ot.runId) oldRunMap.set(`${op.id}:${ot.id}`, ot.runId);
        }
      }
      st.phases = phases.map((p) => ({
        ...p,
        ...(oldPhaseRuns.has(p.id) ? { runId: oldPhaseRuns.get(p.id) } : {}),
        tasks: p.tasks.map((t) => ({
          ...t,
          runId: t.runId || oldRunMap.get(`${p.id}:${t.id}`) || null,
        })),
      }));

      if (args.agyStatus) st.agents.antigravity.status = args.agyStatus;
      if (typeof args.agyActivity === 'string') st.agents.antigravity.activity = args.agyActivity;
      st.agents.antigravity.updatedAt = now;

      const nextStats = computePlanStats(st.phases);
      const anyActiveWorker = (st.workers || []).some((w) => ['booting', 'thinking', 'tool', 'responding'].includes(w.status));
      if (nextStats.totalTasks > 0 && nextStats.doneTasks === nextStats.totalTasks && !anyActiveWorker) {
        if (!args.agyStatus || ['planning', 'delegating', 'waiting', 'reviewing', 'working'].includes(args.agyStatus)) {
          st.agents.antigravity.status = 'done';
          if (typeof args.agyActivity !== 'string') {
            st.agents.antigravity.activity = '全部阶段已完成，待命中';
          }
        }
        st.link = { direction: 'idle', label: '全部阶段已完成' };
      }

      if (typeof args.dshModel === 'string' && args.dshModel.trim()) {
        st.agents.dsh.model = args.dshModel.trim();
        st.agents.dsh.name = 'DSH';
      }
      return st;
    });

    writePrefs(DATA_DIR, { activeMissionId: missionId });
    const stats = computePlanStats(updated.phases);
    return {
      content: [
        {
          type: 'text',
          text: `已更新任务「${updated.title}」(${missionId}) 的分段计划：共 ${updated.phases.length} 个阶段、${stats.doneTasks}/${stats.totalTasks} 项完成（${stats.percent}%）。`,
        },
      ],
      structuredContent: { missionId, planStats: stats },
    };
  }

  if (name === 'bridge_update_status') {
    const requestedId = typeof args.missionId === 'string' ? args.missionId.trim() : '';
    const missionId = requestedId
      ? resolveActiveMissionId(DATA_DIR, requestedId, { strict: true })
      : resolveActiveMissionId(DATA_DIR, '');
    if (!missionId) {
      return {
        content: [
          {
            type: 'text',
            text: requestedId
              ? `未找到指定任务「${requestedId}」，已拒绝修改其他任务。`
              : '当前没有活跃任务，请先调用 bridge_set_plan 创建计划。',
          },
        ],
        isError: true,
      };
    }

    const now = new Date().toISOString();
    let validationError = '';
    let resolvedTaskRunId = '';
    const updated = updateMissionState(DATA_DIR, missionId, (st) => {
      // Validate phaseId / taskId before applying any mutation
      let matchedTasks = [];
      let matchedPhase = null;
      if (args.phaseId || args.taskId) {
        const phases = Array.isArray(st.phases) ? st.phases : [];
        if (args.phaseId) {
          matchedPhase = phases.find((p) => p.id === args.phaseId) || null;
          if (!matchedPhase) {
            validationError = `任务「${missionId}」中不存在阶段「${args.phaseId}」。`;
            return st;
          }
          if (args.taskId) {
            const t = (matchedPhase.tasks || []).find((item) => item.id === args.taskId);
            if (!t) {
              validationError = `阶段「${args.phaseId}」中不存在子任务「${args.taskId}」。`;
              return st;
            }
            matchedTasks.push({ phase: matchedPhase, task: t });
          }
        } else if (args.taskId) {
          for (const p of phases) {
            const t = (p.tasks || []).find((item) => item.id === args.taskId);
            if (t) matchedTasks.push({ phase: p, task: t });
          }
          if (matchedTasks.length === 0) {
            validationError = `任务「${missionId}」中不存在子任务「${args.taskId}」。`;
            return st;
          }
          if (matchedTasks.length > 1) {
            validationError = `任务「${missionId}」中子任务「${args.taskId}」匹配多个阶段，请同时指定 phaseId。`;
            return st;
          }
        }
      }

      if (matchedTasks.length === 1) {
        if (args.runId && matchedTasks[0].task.runId && args.runId !== matchedTasks[0].task.runId) {
          validationError = `指定的 runId (${args.runId}) 已过期，子任务「${matchedTasks[0].task.id}」当前已关联更新的执行记录 (${matchedTasks[0].task.runId})，已拒绝覆盖。`;
          return st;
        }
        if (matchedTasks[0].task.runId) {
          resolvedTaskRunId = matchedTasks[0].task.runId;
        }
      } else if (!args.taskId && matchedPhase && Array.isArray(matchedPhase.tasks)) {
        const withRun = [...matchedPhase.tasks].reverse().find((t) => t.runId);
        resolvedTaskRunId = matchedPhase.runId || withRun?.runId || '';
        if (args.runId && resolvedTaskRunId && args.runId !== resolvedTaskRunId) {
          validationError = `指定的 runId (${args.runId}) 已过期，阶段「${matchedPhase.id}」当前关联 ${resolvedTaskRunId}。`;
          return st;
        }
      }

      if (args.agyStatus) st.agents.antigravity.status = args.agyStatus;
      if (typeof args.agyActivity === 'string') st.agents.antigravity.activity = args.agyActivity;
      if (args.agyStatus || typeof args.agyActivity === 'string') {
        st.agents.antigravity.updatedAt = now;
      }

      if (args.dshStatus) st.agents.dsh.status = args.dshStatus;
      if (typeof args.dshActivity === 'string') st.agents.dsh.activity = args.dshActivity;
      if (args.dshStatus || typeof args.dshActivity === 'string') {
        st.agents.dsh.updatedAt = now;
      }

      if (args.linkDirection) st.link.direction = args.linkDirection;
      if (typeof args.linkLabel === 'string') st.link.label = args.linkLabel;

      if (args.status) {
        if (matchedTasks.length > 0) {
          for (const { phase, task } of matchedTasks) {
            task.status = args.status;
            if (args.runId) task.runId = args.runId;
            phase.status = computePhaseStatus(phase.tasks, phase.status);
          }
        } else if (matchedPhase) {
          matchedPhase.status = args.status;
        }
      }

      const nextStats = computePlanStats(st.phases);
      const anyActiveWorker = (st.workers || []).some((w) => ['booting', 'thinking', 'tool', 'responding'].includes(w.status));
      if (nextStats.totalTasks > 0 && nextStats.doneTasks === nextStats.totalTasks && !anyActiveWorker) {
        if (!args.agyStatus || ['planning', 'delegating', 'waiting', 'reviewing', 'working'].includes(st.agents.antigravity.status)) {
          st.agents.antigravity.status = 'done';
          if (typeof args.agyActivity !== 'string') {
            st.agents.antigravity.activity = '全部阶段已完成，待命中';
          }
          st.agents.antigravity.updatedAt = now;
        }
        if (!args.linkDirection) {
          st.link = { direction: 'idle', label: '全部阶段已完成' };
        }
      } else if ((st.agents.antigravity.status === 'done' || st.agents.antigravity.status === 'idle') && !anyActiveWorker && !args.linkDirection) {
        if (['active', 'to_dsh', 'to_agy'].includes(st.link?.direction)) {
          st.link = { direction: 'idle', label: st.agents.antigravity.status === 'done' ? '本轮已完成' : '通道就绪' };
        }
      }
      return st;
    });

    if (validationError) {
      return {
        content: [{ type: 'text', text: validationError }],
        isError: true,
      };
    }

    if (typeof args.note === 'string' && args.note.trim()) {
      const targetRunId =
        args.runId ||
        resolvedTaskRunId ||
        (!args.taskId && !args.phaseId ? updated.runs?.[0]?.runId || '' : '');
      const linkedRun = targetRunId
        ? (updated.runs || []).find((r) => r.runId === targetRunId) || null
        : null;
      appendTranscript(DATA_DIR, missionId, {
        runId: targetRunId,
        ...(linkedRun?.workerId ? { workerId: linkedRun.workerId } : {}),
        ...(linkedRun?.workerLabel ? { workerLabel: linkedRun.workerLabel } : {}),
        role: 'antigravity',
        kind: 'note',
        title: 'Antigravity 协作批注',
        text: args.note.trim(),
      });
    }

    if (args.dshStatus || typeof args.dshActivity === 'string') {
      const existingWorkers = listWorkers(DATA_DIR, missionId);
      if (existingWorkers.length === 1) {
        updateWorkerState(DATA_DIR, missionId, existingWorkers[0].workerId, (w) => {
          if (args.dshStatus) w.status = args.dshStatus;
          if (typeof args.dshActivity === 'string') w.activity = args.dshActivity;
          w.updatedAt = now;
          return w;
        });
      }
    }

    const stats = computePlanStats(updated.phases);
    return {
      content: [
        {
          type: 'text',
          text: `已更新任务 ${missionId} 状态（Antigravity: ${updated.agents.antigravity.status} / DSH: ${updated.agents.dsh.status} / 进度 ${stats.percent}%）。`,
        },
      ],
      structuredContent: { missionId, planStats: stats },
    };
  }

  if (name === 'bridge_get_summary') {
    const requestedId = typeof args.missionId === 'string' ? args.missionId.trim() : '';
    const missionId = requestedId
      ? resolveActiveMissionId(DATA_DIR, requestedId, { strict: true })
      : resolveActiveMissionId(DATA_DIR, '');
    if (!missionId) {
      if (requestedId) {
        return {
          content: [{ type: 'text', text: `未找到指定任务「${requestedId}」。` }],
          isError: true,
        };
      }
      return {
        content: [{ type: 'text', text: '暂无协同任务记录。' }],
        structuredContent: { missionId: null },
      };
    }
    const st = readMissionState(DATA_DIR, missionId);
    const stats = computePlanStats(st.phases);
    const summary = {
      missionId,
      title: st.title,
      goal: st.goal,
      dshSessionId: st.agents?.dsh?.sessionId || '',
      agyStatus: st.agents?.antigravity?.status,
      dshStatus: st.agents?.dsh?.status,
      workers: (st.workers || []).map((w) => ({
        workerId: w.workerId,
        label: w.label,
        model: w.model,
        status: w.status,
        sessionId: w.sessionId,
        activeRuns: w.activeRuns,
      })),
      planStats: stats,
      recentRuns: (st.runs || []).slice(0, 8).map((r) => ({
        runId: r.runId,
        workerId: r.workerId || 'default',
        workerLabel: r.workerLabel || 'DSH',
        title: r.title,
        status: r.status,
        sessionId: r.sessionId,
        durationMs: r.durationMs,
        toolCount: r.toolCount,
      })),
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
      structuredContent: summary,
    };
  }

  if (name === 'bridge_list_missions') {
    const missions = listMissions(DATA_DIR);
    const activeId = resolveActiveMissionId(DATA_DIR, '');
    return {
      content: [{ type: 'text', text: `共 ${missions.length} 个协同任务。` }],
      structuredContent: { missions, activeMissionId: activeId },
    };
  }

  if (name === 'bridge_get_state') {
    const requestedId = typeof args.missionId === 'string' ? args.missionId.trim() : '';
    const activeId = requestedId
      ? resolveActiveMissionId(DATA_DIR, requestedId, { strict: true })
      : resolveActiveMissionId(DATA_DIR, '');
    if (requestedId && !activeId) {
      return {
        content: [{ type: 'text', text: `未找到指定任务「${requestedId}」。` }],
        isError: true,
        structuredContent: { errorCode: 'MISSION_NOT_FOUND', missionId: requestedId },
      };
    }
    if (args.savePreference && activeId) {
      writePrefs(DATA_DIR, { activeMissionId: activeId });
    }
    const sinceLine = typeof args.sinceLine === 'number' ? args.sinceLine : 0;
    const transcriptCursor = typeof args.transcriptCursor === 'string' ? args.transcriptCursor : '';
    const payload = buildStatePayload(activeId, sinceLine, transcriptCursor);
    return {
      content: [{ type: 'text', text: `已同步任务 ${activeId || 'none'}。` }],
      structuredContent: payload,
    };
  }

  if (name === 'bridge_check_quota') {
    const quota = await queryQuota(Boolean(args.force));
    return {
      content: [{ type: 'text', text: quota.ok ? '已刷新 ChatGPT 额度。' : `额度查询失败：${quota.error}` }],
      structuredContent: quota,
    };
  }

  if (name === 'bridge_seed_demo') {
    const demoId = 'demo-multi-engine-swarm';
    const now = Date.now();
    const iso = (offsetSec) => new Date(now + offsetSec * 1000).toISOString();
    const runCodex = 'demo-run-codex-1';
    const runDsh = 'demo-run-dsh-1';
    const runApi = 'demo-run-api-1';

    updateMissionState(DATA_DIR, demoId, (st) => {
      st.title = 'Demo: Multi-Engine Swarm (DSH + Codex + API)';
      st.goal = 'Antigravity orchestrating Codex CLI review, DSH DeepSeek coding & OpenAI-compatible API benchmark in parallel';
      st.agents.antigravity = {
        ...st.agents.antigravity,
        status: 'done',
        activity: 'All 3 engines delivered & independently verified!',
        updatedAt: iso(0),
      };
      st.link = { direction: 'idle', label: '3 workers delivered' };
      st.phases = [
        {
          id: 'p1',
          title: 'Phase 1 · Parallel Implementation & Audit',
          owner: 'both',
          status: 'done',
          summary: 'DSH implements core patch while Codex audits edge cases and API summarizes docs.',
          tasks: [
            { id: 't1', title: 'Implement cross-process state lock', status: 'done', owner: '@dev-dsh', runId: runDsh, note: '' },
            { id: 't2', title: 'Independent regression audit via Codex CLI', status: 'done', owner: '@reviewer-codex', runId: runCodex, note: '' },
            { id: 't3', title: 'Generate bilingual release summary via API', status: 'done', owner: '@writer-api', runId: runApi, note: '' },
          ],
        },
        {
          id: 'p2',
          title: 'Phase 2 · Antigravity Verification',
          owner: 'antigravity',
          status: 'done',
          summary: 'All 21 regression checks passed.',
          tasks: [
            { id: 't4', title: 'Run selftest & publish v1.1.0', status: 'done', owner: 'antigravity', runId: null, note: '' },
          ],
        },
      ];
      return st;
    });

    updateWorkerState(DATA_DIR, demoId, 'reviewer-codex', (w) => {
      w.label = '@reviewer-codex';
      w.engine = 'codex';
      w.profile = 'codex';
      w.provider = 'codex-cli';
      w.model = 'gpt-5.4-codex';
      w.sessionId = 'thread_demo_codex_01';
      w.status = 'done';
      w.activity = 'Delivered audit report, idle';
      w.updatedAt = iso(-8);
      w.runs = [
        {
          runId: runCodex,
          engine: 'codex',
          workerId: 'reviewer-codex',
          workerLabel: '@reviewer-codex',
          title: 'Codex CLI Security & Concurrency Audit',
          phaseId: 'p1',
          taskId: 't2',
          status: 'done',
          profile: 'codex',
          provider: 'codex-cli',
          model: 'gpt-5.4-codex',
          permissionMode: 'read-only',
          sessionId: 'thread_demo_codex_01',
          startedAt: iso(-52),
          endedAt: iso(-8),
          durationMs: 44_200,
          turn: 2,
          step: 3,
          toolCount: 4,
          currentAction: '✅ Delivered (44.2s)',
          recentEvents: [
            { time: '13:10:12', kind: 'tool_call', label: '🔧 Read src/store.mjs', status: 'completed' },
            { time: '13:10:25', kind: 'tool_call', label: '🔧 Run node scripts/selftest.mjs', status: 'completed' },
            { time: '13:10:56', kind: 'done', label: '✅ Reply delivered to Antigravity', status: 'completed' },
          ],
          usage: { inputTokens: 8420, outputTokens: 1120, reasoningTokens: 480, cacheReadTokens: 4100, totalTokens: 9540 },
          replyPreview: 'All 16 regression checks passed across 3 rounds of 8-worker concurrency.',
        },
      ];
      return w;
    });

    updateWorkerState(DATA_DIR, demoId, 'dev-dsh', (w) => {
      w.label = '@dev-dsh';
      w.engine = 'dsh';
      w.profile = 'headless';
      w.provider = 'deepseek';
      w.model = 'DeepSeek-V4.1';
      w.sessionId = 'sess_demo_dsh_01';
      w.status = 'done';
      w.activity = 'Delivered lock implementation, idle';
      w.updatedAt = iso(-15);
      w.runs = [
        {
          runId: runDsh,
          engine: 'dsh',
          workerId: 'dev-dsh',
          workerLabel: '@dev-dsh',
          title: 'DSH DeepSeek Lock Implementation',
          phaseId: 'p1',
          taskId: 't1',
          status: 'done',
          profile: 'headless',
          provider: 'deepseek',
          model: 'DeepSeek-V4.1',
          permissionMode: 'workspace-write',
          sessionId: 'sess_demo_dsh_01',
          startedAt: iso(-48),
          endedAt: iso(-15),
          durationMs: 33_100,
          turn: 1,
          step: 2,
          toolCount: 3,
          currentAction: '✅ Delivered (33.1s)',
          recentEvents: [
            { time: '13:10:18', kind: 'tool_call', label: '🔧 Edit src/store.mjs', status: 'completed' },
            { time: '13:10:39', kind: 'tool_call', label: '🔧 Edit src/runner.mjs', status: 'completed' },
            { time: '13:10:49', kind: 'done', label: '✅ Reply delivered to Antigravity', status: 'completed' },
          ],
          usage: { inputTokens: 6150, outputTokens: 980, reasoningTokens: 320, cacheReadTokens: 2800, totalTokens: 7130 },
          replyPreview: 'Separated mission and worker lock namespaces under locks/missions and locks/workers.',
        },
      ];
      return w;
    });

    updateWorkerState(DATA_DIR, demoId, 'writer-api', (w) => {
      w.label = '@writer-api';
      w.engine = 'api';
      w.profile = 'api';
      w.provider = 'openai-api';
      w.model = 'qwen-3-coder';
      w.sessionId = 'api_demo_01';
      w.status = 'done';
      w.activity = 'Delivered bilingual summary, idle';
      w.updatedAt = iso(-22);
      w.runs = [
        {
          runId: runApi,
          engine: 'api',
          workerId: 'writer-api',
          workerLabel: '@writer-api',
          title: 'OpenAI-Compatible API Release Summary',
          phaseId: 'p1',
          taskId: 't3',
          status: 'done',
          profile: 'api',
          provider: 'openai-api',
          model: 'qwen-3-coder',
          permissionMode: 'api-chat',
          sessionId: 'api_demo_01',
          startedAt: iso(-34),
          endedAt: iso(-22),
          durationMs: 11_800,
          turn: 1,
          step: 1,
          toolCount: 0,
          currentAction: '✅ Delivered (11.8s)',
          recentEvents: [
            { time: '13:10:30', kind: 'session', label: '🔗 Session ready (api_demo_01…)', status: 'completed' },
            { time: '13:10:42', kind: 'done', label: '✅ Reply delivered to Antigravity', status: 'completed' },
          ],
          usage: { inputTokens: 1840, outputTokens: 520, reasoningTokens: 0, cacheReadTokens: 0, totalTokens: 2360 },
          replyPreview: 'Generated concise EN/ZH release notes with engine comparison table.',
        },
      ];
      return w;
    });

    // Seed clean demo transcript only if empty
    const existingTr = readTranscriptIncremental(DATA_DIR, demoId, 0);
    if (existingTr.total === 0) {
      appendTranscript(DATA_DIR, demoId, {
        runId: runCodex,
        workerId: 'reviewer-codex',
        workerLabel: '@reviewer-codex',
        role: 'antigravity',
        kind: 'prompt',
        title: 'Codex CLI Security & Concurrency Audit',
        text: 'Audit `src/store.mjs` and `src/server.mjs` for 8-worker concurrency safety, stale runId handling, and lock namespace isolation.',
        meta: { engine: 'codex', model: 'gpt-5.4-codex', permissionMode: 'read-only' },
      });
      appendTranscript(DATA_DIR, demoId, {
        runId: runCodex,
        workerId: 'reviewer-codex',
        workerLabel: '@reviewer-codex',
        role: 'dsh',
        kind: 'tool_call',
        tool: 'shell',
        summary: 'Run node scripts/selftest.mjs',
        input: { command: 'node scripts/selftest.mjs' },
      });
      appendTranscript(DATA_DIR, demoId, {
        runId: runCodex,
        workerId: 'reviewer-codex',
        workerLabel: '@reviewer-codex',
        role: 'dsh',
        kind: 'tool_result',
        tool: 'shell',
        summary: 'Run node scripts/selftest.mjs',
        status: 'completed',
        preview: 'ALL SELFTESTS PASSED (5/5) + 24/24 parallel worker links verified',
      });
      appendTranscript(DATA_DIR, demoId, {
        runId: runCodex,
        workerId: 'reviewer-codex',
        workerLabel: '@reviewer-codex',
        role: 'dsh',
        kind: 'reply',
        title: 'Codex CLI Security & Concurrency Audit',
        text: '### Multi-Engine Benchmark Summary\n\n| Engine | Model | Mode | Status |\n| --- | --- | --- | --- |\n| 🧬 Codex CLI | `gpt-5.4-codex` | `read-only` | ✅ 16/16 checks PASS |\n| ⚡ DSH | `DeepSeek-V4.1` | `workspace-write` | ✅ 24/24 links PASS |\n| 🔌 API | `qwen-3-coder` | `api-chat` | ✅ SSE streaming OK |',
        meta: { engine: 'codex', model: 'gpt-5.4-codex', durationMs: 44_200 },
      });
      appendTranscript(DATA_DIR, demoId, {
        runId: runApi,
        workerId: 'writer-api',
        workerLabel: '@writer-api',
        role: 'dsh',
        kind: 'reply',
        title: 'OpenAI-Compatible API Release Summary',
        text: 'Release **v1.1.0** adds native `--engine codex` (OpenAI Codex CLI), `--engine api` (any OpenAI-compatible SSE endpoint such as DeepSeek, OpenRouter, Ollama & LM Studio), and one-click Demo Mode.',
        meta: { engine: 'api', model: 'qwen-3-coder', durationMs: 11_800 },
      });
    }

    writePrefs(DATA_DIR, { activeMissionId: demoId });
    return {
      content: [{ type: 'text', text: 'Demo multi-engine Swarm mission ready.' }],
      structuredContent: { missionId: demoId },
    };
  }

  if (name === 'bridge_connections_action') {
    try {
      const result = await handleAppConnectionAction(args);
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: result,
      };
    } catch (error) {
      const code = error instanceof ConnectionError ? error.code : 'SETTINGS_UNAVAILABLE';
      return {
        isError: true,
        content: [{ type: 'text', text: code }],
        structuredContent: { code },
      };
    }
  }

  throw new Error(`Unknown tool: ${name}`);
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('DSH Bridge Monitor MCP server error:', err);
  process.exit(1);
});
