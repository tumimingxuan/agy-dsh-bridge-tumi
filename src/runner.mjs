import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildCodexSpawnSpec,
  detectCodexCli,
  formatCodexRuntimeDiagnostics,
  normalizeCodexEvent,
  normalizeOpenAiBaseUrl,
  redactSecret,
  runOpenAiApiEngine,
} from './engines.mjs';
import {
  appendTranscript,
  computePhaseStatus,
  formatToolAction,
  listWorkers,
  resolveActiveMissionId,
  resolveDataDir,
  sanitizeMissionId,
  sanitizeWorkerId,
  tryAcquireProcessLock,
  updateMissionState,
  updateWorkerState,
  workerLockFilePath,
  writePrefs,
} from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_BASE_PATCH = path.join(ROOT_DIR, 'resources', 'web-as-headless-gpt62.patch.yml');

function findNpmDshBinScript(startDir) {
  const candidates = [];
  if (startDir) {
    candidates.push(path.join(startDir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
  }
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
  }
  if (process.env.NVM_SYMLINK) {
    candidates.push(path.join(process.env.NVM_SYMLINK, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
  }
  return candidates.find((p) => fs.existsSync(p)) || '';
}

let cachedWinDshRegDirs = null;

function discoverWindowsDshInstallDirs() {
  if (process.platform !== 'win32') return [];
  if (cachedWinDshRegDirs !== null) return cachedWinDshRegDirs;
  const found = [];
  const pushDir = (raw) => {
    let dir = String(raw || '').trim().replace(/^["']|["']$/g, '');
    if (!dir) return;
    if (/\.exe(?:,\d+)?$/i.test(dir)) {
      dir = path.dirname(dir.replace(/,\d+$/, ''));
    }
    if (dir && !found.includes(dir)) found.push(dir);
  };
  try {
    const psCmd =
      "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'DeepSeek\\s*Harness' } | ForEach-Object { if ($_.InstallLocation) { $_.InstallLocation }; if ($_.DisplayIcon) { $_.DisplayIcon } }";
    const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
      encoding: 'utf8',
      timeout: 2500,
      windowsHide: true,
    });
    if (res.status === 0 && res.stdout) {
      for (const line of String(res.stdout).split(/\r?\n/)) {
        pushDir(line);
      }
    }
  } catch {}
  cachedWinDshRegDirs = found;
  return found;
}

export function resolveDshRuntime({ env = process.env, extraInstallDirs = [] } = {}) {
  if (env.DSH_CMD && env.DSH_CMD.trim()) {
    return { mode: 'cmd', cmd: env.DSH_CMD.trim() };
  }
  const candidates = [
    env.DSH_INSTALL_DIR,
    ...extraInstallDirs,
    env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs', 'DeepSeekHarness') : '',
    env.ProgramFiles ? path.join(env.ProgramFiles, 'DeepSeekHarness') : '',
    'C:\\DeepSeekHarness',
    'D:\\DeepSeekHarness',
    ...discoverWindowsDshInstallDirs(),
  ].filter(Boolean);
  const seen = new Set();
  for (const dir of candidates) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const exe = path.join(dir, 'DeepSeek Harness.exe');
    const asar = path.join(dir, 'resources', 'app.asar');
    if (fs.existsSync(exe) && fs.existsSync(asar)) {
      return {
        mode: 'electron-node',
        exe,
        cliJs: path.join(asar, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js'),
      };
    }
    const cmd = path.join(dir, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd');
    if (fs.existsSync(cmd)) return { mode: 'cmd', cmd };
  }
  const npmBinJs = findNpmDshBinScript('');
  if (npmBinJs) {
    return { mode: 'node-script', script: npmBinJs };
  }
  return { mode: 'cmd', cmd: 'dsh' };
}

function parseArgs(argv) {
  const opts = {
    engine: '',
    mission: '',
    missionTitle: '',
    missionGoal: '',
    worker: '',
    workerLabel: '',
    title: '',
    phase: '',
    task: '',
    profile: 'web',
    provider: '',
    model: '',
    reasoningEffort: '',
    permissionMode: 'read-only',
    approvalPolicy: 'never',
    sessionId: '',
    cwd: process.cwd(),
    patch: DEFAULT_BASE_PATCH,
    dataDir: '',
    prompt: '',
    promptFile: '',
    systemPrompt: '',
    codexCmd: '',
    baseUrl: '',
    apiKey: '',
    apiKeyEnv: '',
    timeoutSec: 300,
    jsonOut: false,
    mockCommand: '',
  };

  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => (i + 1 < argv.length ? argv[++i] : '');
    if (arg === '--engine') opts.engine = next();
    else if (arg === '--mission') opts.mission = next();
    else if (arg === '--mission-title') opts.missionTitle = next();
    else if (arg === '--mission-goal') opts.missionGoal = next();
    else if (arg === '--worker') opts.worker = next();
    else if (arg === '--worker-label') opts.workerLabel = next();
    else if (arg === '--title') opts.title = next();
    else if (arg === '--phase') opts.phase = next();
    else if (arg === '--task') opts.task = next();
    else if (arg === '--profile') opts.profile = next();
    else if (arg === '--provider') opts.provider = next();
    else if (arg === '--model') opts.model = next();
    else if (arg === '--reasoning-effort') opts.reasoningEffort = next();
    else if (arg === '--permission-mode') opts.permissionMode = next();
    else if (arg === '--approval-policy') opts.approvalPolicy = next();
    else if (arg === '--session-id') opts.sessionId = next();
    else if (arg === '--cwd') opts.cwd = next();
    else if (arg === '--patch') opts.patch = next();
    else if (arg === '--data-dir') opts.dataDir = next();
    else if (arg === '--prompt') opts.prompt = next();
    else if (arg === '--prompt-file') opts.promptFile = next();
    else if (arg === '--system') opts.systemPrompt = next();
    else if (arg === '--codex-cmd') opts.codexCmd = next();
    else if (arg === '--base-url') opts.baseUrl = next();
    else if (arg === '--api-key') opts.apiKey = next();
    else if (arg === '--api-key-env') opts.apiKeyEnv = next();
    else if (arg === '--timeout') opts.timeoutSec = Math.max(10, Number(next()) || 300);
    else if (arg === '--json') opts.jsonOut = true;
    else if (arg === '--mock-script') opts.mockCommand = next();
    else positional.push(arg);
  }

  if (!opts.prompt && positional.length > 0) {
    opts.prompt = positional.join(' ');
  }
  return opts;
}

function truncateText(text, maxLen = 280) {
  const s = String(text ?? '').trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen) + '…';
}

function formatHHMMSS(date = new Date()) {
  return date.toTimeString().slice(0, 8);
}

function pushRecentEvent(run, eventItem) {
  const list = Array.isArray(run.recentEvents) ? run.recentEvents : [];
  list.push(eventItem);
  run.recentEvents = list.slice(-16);
}

function setTaskStatusInPhases(phases, phaseId, taskId, status, runId) {
  if (!Array.isArray(phases) || (!phaseId && !taskId)) return;
  for (const phase of phases) {
    if (phaseId && phase.id !== phaseId) continue;
    if (taskId && Array.isArray(phase.tasks)) {
      const target = phase.tasks.find((t) => t.id === taskId);
      if (target) {
        target.status = status;
        if (runId) target.runId = runId;
        delete phase.runId;
      }
      phase.status = computePhaseStatus(phase.tasks, phase.status);
    } else if (phaseId && phase.id === phaseId && status) {
      phase.status = status;
      phase.runId = runId;
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.promptFile) {
    opts.prompt = fs.readFileSync(path.resolve(opts.promptFile), 'utf8');
  }
  if (!opts.prompt || !opts.prompt.trim()) {
    console.error('Error: Must provide --prompt, --prompt-file, or positional prompt text.');
    process.exit(2);
  }

  // Resolve engine: dsh (default) | codex | api
  let effectiveEngine = String(opts.engine || '').trim().toLowerCase();
  if (!effectiveEngine) {
    effectiveEngine = opts.baseUrl ? 'api' : 'dsh';
  }
  if (!['dsh', 'codex', 'api'].includes(effectiveEngine)) {
    console.error(`Error: Unsupported --engine "${effectiveEngine}". Supported: dsh, codex, api.`);
    process.exit(2);
  }

  const resolvedBaseUrl = normalizeOpenAiBaseUrl(
    opts.baseUrl || process.env.DSH_API_BASE_URL || process.env.OPENAI_BASE_URL || ''
  );
  const resolvedApiKey =
    opts.apiKey ||
    (opts.apiKeyEnv ? process.env[opts.apiKeyEnv] || '' : '') ||
    process.env.DSH_API_KEY ||
    process.env.OPENAI_API_KEY ||
    '';

  const hasComposite = Boolean(opts.model && opts.model.includes('::'));
  if (effectiveEngine === 'dsh') {
    if (!opts.mockCommand && (!opts.model || (!opts.provider && !hasComposite))) {
      console.error('Error: Must explicitly specify --provider and --model (or --model "provider::model") to avoid falling back to paid/login defaults.');
      process.exit(2);
    }
  } else if (effectiveEngine === 'api') {
    if (!opts.mockCommand && (!resolvedBaseUrl || !opts.model)) {
      console.error('Error: API engine requires --base-url (or DSH_API_BASE_URL / OPENAI_BASE_URL) and --model.');
      process.exit(2);
    }
  }

  const dataDir = resolveDataDir(opts.dataDir);
  let missionId = opts.mission
    ? sanitizeMissionId(opts.mission)
    : resolveActiveMissionId(dataDir, '');
  if (!missionId) {
    missionId = sanitizeMissionId('');
  }

  const workerId = sanitizeWorkerId(opts.worker || 'default');
  const workerLockPath = workerLockFilePath(dataDir, missionId, workerId);
  const releaseLock = tryAcquireProcessLock(workerLockPath);
  if (!releaseLock) {
    console.error(`Error: Worker "${workerId}" is already running or its lock is unavailable in mission "${missionId}".`);
    process.exit(3);
  }

  let overridePatchPath = '';
  const cleanupTempPatch = () => {
    if (overridePatchPath && fs.existsSync(overridePatchPath)) {
      try {
        fs.unlinkSync(overridePatchPath);
      } catch {}
    }
  };
  const releaseWorkerLock = () => {
    cleanupTempPatch();
    releaseLock();
  };
  process.on('exit', releaseWorkerLock);
  const defaultWorkerLabel =
    effectiveEngine === 'codex' ? 'Codex' : effectiveEngine === 'api' ? 'API' : 'DSH';
  const workerLabel = opts.workerLabel
    ? opts.workerLabel.trim()
    : workerId === 'default'
      ? defaultWorkerLabel
      : `@${workerId}`;

  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const taskTitle = opts.title || truncateText(opts.prompt.replace(/\s+/g, ' '), 44);
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const effectiveSessionId = opts.sessionId || '';
  const modelDisplay =
    opts.model ||
    (effectiveEngine === 'codex' ? 'codex' : effectiveEngine === 'api' ? 'openai-api' : 'gpt-6.2-sol');
  const effReasoningEffort =
    opts.reasoningEffort || (effectiveEngine === 'dsh' ? 'high' : '');



  // Build optional override patch and unify effective profile/provider/model once
  const isCompositeModelKey = effectiveEngine === 'dsh' && modelDisplay.includes('::');
  const [parsedProvider, parsedModel] = isCompositeModelKey
    ? [modelDisplay.slice(0, modelDisplay.indexOf('::')), modelDisplay.slice(modelDisplay.indexOf('::') + 2)]
    : [
        opts.provider ||
          (effectiveEngine === 'codex' ? 'codex-cli' : effectiveEngine === 'api' ? 'openai-api' : 'chatgpt-siwc'),
        modelDisplay,
      ];
  const useHeadlessOnly =
    effectiveEngine === 'dsh' &&
    (isCompositeModelKey || parsedProvider.startsWith('@huai_xin/dsh-workbuddy/'));
  const effectiveProfile =
    effectiveEngine === 'codex'
      ? 'codex'
      : effectiveEngine === 'api'
        ? 'api'
        : useHeadlessOnly
          ? 'headless'
          : opts.profile;
  const effectiveProvider = parsedProvider;
  const needOverride =
    effectiveEngine === 'dsh' &&
    (isCompositeModelKey ||
      Boolean(opts.provider) ||
      modelDisplay !== 'gpt-6.2-sol' ||
      (effReasoningEffort && effReasoningEffort !== 'high'));

  if (needOverride && !opts.mockCommand) {
    overridePatchPath = path.join(os.tmpdir(), `dsh-bridge-override-${process.pid}-${Date.now()}.yml`);
    let yaml = '';
    if (isCompositeModelKey) {
      try {
        const extModPath = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agy-beautify', 'sidecars', 'beautify_hub', 'ext_subagent.mjs');
        if (fs.existsSync(extModPath)) {
          const extMod = await import(pathToFileURL(extModPath).href);
          if (typeof extMod.buildDshOverlayYaml === 'function') {
            yaml = extMod.buildDshOverlayYaml({ provider: parsedProvider, model: parsedModel });
          }
        }
      } catch {}
    }
    if (!yaml && parsedProvider.startsWith('@huai_xin/dsh-workbuddy/')) {
      const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
      const wbSrc = path.join(dshHome, 'profiles', 'desktop', 'node_modules', '@huai_xin', 'dsh-workbuddy', 'src', 'index.js');
      if (fs.existsSync(wbSrc)) {
        const wbUrl = pathToFileURL(wbSrc).href;
        yaml = [
          '- id: authorization',
          '  disabled: false',
          '- id: credentials',
          '  disabled: false',
          '- insert:',
          '    - id: dsh-workbuddy',
          `      name: "${wbUrl}"`,
          '      disabled: false',
          '- id: agent-default-model',
          '  config:',
          `    provider: "${parsedProvider}"`,
          `    model: "${parsedModel}"`,
          '',
        ].join('\n');
      }
    }
    if (!yaml) {
      yaml = [
        '- id: agent-default-model',
        '  name: "@deepseek-ai/dsh-agent-default-model"',
        '  config:',
        `    provider: "${parsedProvider}"`,
        `    model: "${parsedModel}"`,
        `    reasoningEffort: "${effReasoningEffort || 'high'}"`,
        '',
      ].join('\n');
    }
    fs.writeFileSync(overridePatchPath, yaml, 'utf8');
  }

  // 1) Initial state transition: isolated per-worker file + mission phase link
  const runRecord = {
    runId,
    pid: process.pid,
    engine: effectiveEngine,
    workerId,
    workerLabel,
    title: taskTitle,
    phaseId: opts.phase || '',
    taskId: opts.task || '',
    status: 'running',
    profile: effectiveProfile,
    provider: effectiveProvider,
    model: modelDisplay,
    reasoningEffort: effReasoningEffort,
    permissionMode: effectiveEngine === 'api' ? 'api-chat' : opts.permissionMode,
    sessionId: effectiveSessionId,
    startedAt,
    endedAt: null,
    durationMs: 0,
    turn: 0,
    step: 0,
    toolCount: 0,
    currentAction: `正在启动 ${defaultWorkerLabel} 会话…`,
    liveStreamText: '',
    recentEvents: [
      { time: formatHHMMSS(), kind: 'status', label: '🚀 接收 Antigravity 派发任务', status: 'running' },
    ],
    usage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0, totalTokens: 0 },
    promptPreview: truncateText(opts.prompt, 240),
    replyPreview: '',
    exitCode: null,
    error: null,
  };

  updateMissionState(dataDir, missionId, (st) => {
    if (opts.task) {
      const matches = st.phases
        .filter((phase) => !opts.phase || phase.id === opts.phase)
        .flatMap((phase) => (phase.tasks || []).filter((task) => task.id === opts.task).map(() => phase.id));
      if (matches.length !== 1) throw new Error('Task must match exactly one phase. Specify --phase with --task.');
      runRecord.phaseId = matches[0];
    }
    updateWorkerState(dataDir, missionId, workerId, (w) => {
      const now = new Date().toISOString();
      w.label = workerLabel;
      w.engine = effectiveEngine;
      w.pid = process.pid;
      w.profile = effectiveProfile;
      w.provider = effectiveProvider;
      w.model = modelDisplay;
      w.reasoningEffort = effReasoningEffort;
      w.sessionId = effectiveSessionId || w.sessionId || '';
      w.status = 'booting';
      w.activity = `正在启动 ${defaultWorkerLabel} 会话（${runRecord.permissionMode}）…`;
      w.currentTool = '';
      w.turn = 0;
      w.step = 0;
      w.updatedAt = now;
      const prevRuns = (Array.isArray(w.runs) ? w.runs : []).map((r) => {
        if (r && r.status === 'running') {
          return {
            ...r,
            status: r.replyPreview ? 'done' : 'error',
            orphaned: !r.replyPreview,
            endedAt: r.endedAt || now,
            liveStreamText: '',
            error: r.error || '前次运行未正常结束，已自动回收',
            currentAction: r.replyPreview ? '✅ 已交付（自动回收）' : '⚠️ 前次运行中断（已回收）',
          };
        }
        return r;
      });
      w.runs = [runRecord, ...prevRuns].slice(0, 25);
      return w;
    });

    if (opts.missionTitle) st.title = opts.missionTitle;
    if (opts.missionGoal) st.goal = opts.missionGoal;
    const now = new Date().toISOString();
    st.agents.antigravity = {
      ...st.agents.antigravity,
      status: 'waiting',
      activity: `已派发给 ${workerLabel}：${taskTitle}`,
      updatedAt: now,
    };
    st.link = {
      direction: 'to_dsh',
      label: `派发任务给 ${workerLabel}`,
    };
    setTaskStatusInPhases(st.phases, runRecord.phaseId, opts.task, 'in_progress', runId);
    return st;
  });

  writePrefs(dataDir, { activeMissionId: missionId });

  // Record Antigravity's outgoing delegation prompt immediately into transcript
  appendTranscript(dataDir, missionId, {
    runId,
    workerId,
    workerLabel,
    role: 'antigravity',
    kind: 'prompt',
    title: taskTitle,
    text: opts.prompt,
    meta: {
      engine: effectiveEngine,
      workerId,
      workerLabel,
      profile: effectiveProfile,
      provider: effectiveProvider,
      model: modelDisplay,
      reasoningEffort: effReasoningEffort,
      permissionMode: runRecord.permissionMode,
      phaseId: opts.phase || '',
      taskId: opts.task || '',
      sessionId: effectiveSessionId || '',
    },
  });

  // 2) Unified event processor shared by DSH, Codex CLI & OpenAI-compatible API engines
  let parsedSessionId = effectiveSessionId;
  let finalText = null;
  let hasUnrecoveredError = false;
  const textChunks = [];
  let eventCount = 0;
  const activeToolMap = new Map();
  const stderrLines = [];
  const codexTracker = {
    sessionId: effectiveSessionId,
    turn: 0,
    step: 0,
    seq: 0,
    lastAgentMessage: '',
    usage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0, totalTokens: 0 },
  };

  const mutateRun = (fn) => {
    updateWorkerState(dataDir, missionId, workerId, (w) => {
      const run = (w.runs || []).find((r) => r.runId === runId);
      if (run) {
        run.durationMs = Date.now() - startedMs;
        fn(w, run);
      }
      return w;
    });
  };

  const handleBridgeEvent = (evt) => {
    if (!evt || typeof evt !== 'object') return;
    eventCount += 1;
    const nowIso = new Date().toISOString();
    const hhmmss = formatHHMMSS();

    if (evt.sessionId && typeof evt.sessionId === 'string') {
      parsedSessionId = evt.sessionId;
    }

    if (evt.type === 'session') {
      mutateRun((w, run) => {
        run.sessionId = parsedSessionId;
        run.currentAction = '会话已建立，等待模型思考…';
        pushRecentEvent(run, {
          time: hhmmss,
          kind: 'session',
          label: `🔗 会话就绪 (${parsedSessionId.slice(0, 16)}…)`,
          status: 'completed',
        });
        w.sessionId = parsedSessionId;
        w.status = 'thinking';
        w.activity = '会话已建立，开始分析任务…';
        w.updatedAt = nowIso;
      });
      return;
    }

    if (evt.type === 'status') {
      const phase = evt.phase || '';
      mutateRun((w, run) => {
        if (typeof evt.turn === 'number') {
          run.turn = evt.turn;
          w.turn = evt.turn;
        }
        if (typeof evt.step === 'number') {
          run.step = evt.step;
          w.step = evt.step;
        }
        if (phase === 'step_start') {
          w.status = 'thinking';
          w.currentTool = '';
          w.activity = `第 ${run.turn || 1} 轮 · 步骤 ${run.step || 1} 推理中…`;
          w.updatedAt = nowIso;
          run.currentAction = `💭 步骤 ${run.step || 1} 推理中…`;
        } else if (phase === 'step_end' && evt.usage) {
          const u = evt.usage;
          run.usage = {
            inputTokens: Number(u.inputTokens || 0),
            outputTokens: Number(u.outputTokens || 0),
            reasoningTokens: Number(u.reasoningTokens || 0),
            cacheReadTokens: Number(u.cacheReadTokens || 0),
            totalTokens: Number(u.totalTokens || 0),
          };
        }
      });
      return;
    }

    if (evt.type === 'thinking') {
      const thought = typeof evt.text === 'string' ? evt.text.trim() : '';
      if (thought) {
        appendTranscript(dataDir, missionId, {
          runId,
          workerId,
          workerLabel,
          role: 'dsh',
          kind: 'thinking',
          text: thought,
        });
      }
      mutateRun((w, run) => {
        w.status = 'thinking';
        w.currentTool = '';
        w.activity = thought ? truncateText(thought, 48) : '深度推理中…';
        w.updatedAt = nowIso;
        run.currentAction = thought ? `💭 ${truncateText(thought, 54)}` : '💭 深度推理中…';
      });
      return;
    }

    if (evt.type === 'tool_call') {
      const toolName = String(evt.tool || 'tool');
      const callId = String(evt.callId || `call-${eventCount}`);
      const actionLabel = formatToolAction(toolName, evt.input);
      activeToolMap.set(callId, { tool: toolName, actionLabel });

      appendTranscript(dataDir, missionId, {
        runId,
        workerId,
        workerLabel,
        role: 'dsh',
        kind: 'tool_call',
        callId,
        tool: toolName,
        summary: actionLabel,
        input: evt.input || {},
      });

      mutateRun((w, run) => {
        run.toolCount = (run.toolCount || 0) + 1;
        run.currentAction = `🔧 ${actionLabel}`;
        pushRecentEvent(run, {
          time: hhmmss,
          kind: 'tool_call',
          callId,
          label: `🔧 ${actionLabel}`,
          status: 'running',
        });
        w.status = 'tool';
        w.currentTool = toolName;
        w.activity = actionLabel;
        w.updatedAt = nowIso;
      });
      return;
    }

    if (evt.type === 'tool_result') {
      const callId = String(evt.callId || '');
      const meta = activeToolMap.get(callId) || { tool: 'tool', actionLabel: '工具执行' };
      const resStatus = evt.status || 'completed';
      const resultStr =
        typeof evt.result === 'string'
          ? evt.result
          : JSON.stringify(evt.result ?? '');

      appendTranscript(dataDir, missionId, {
        runId,
        workerId,
        workerLabel,
        role: 'dsh',
        kind: 'tool_result',
        callId,
        tool: meta.tool,
        summary: meta.actionLabel,
        status: resStatus,
        preview: truncateText(resultStr, 600),
      });

      mutateRun((w, run) => {
        if (Array.isArray(run.recentEvents)) {
          const item = [...run.recentEvents].reverse().find((e) => e.callId === callId);
          if (item) {
            item.status = resStatus === 'completed' ? 'completed' : 'error';
          }
        }
        run.currentAction =
          resStatus === 'completed'
            ? `✅ 完成：${meta.actionLabel}`
            : `⚠️ 工具异常：${meta.actionLabel}`;
        w.status = 'thinking';
        w.currentTool = '';
        w.activity = `已${meta.actionLabel}，整理下一步…`;
        w.updatedAt = nowIso;
      });
      return;
    }

    if (evt.type === 'text' && typeof evt.text === 'string') {
      textChunks.push(evt.text);
      const joined = textChunks.join('');
      mutateRun((w, run) => {
        run.liveStreamText = truncateText(joined, 1200);
        run.replyPreview = truncateText(joined, 260);
        run.currentAction = '✍️ 正在生成回复…';
        w.status = 'responding';
        w.currentTool = '';
        w.activity = '正在向 Antigravity 回传结果…';
        w.updatedAt = nowIso;
      });
      return;
    }

    if (evt.type === 'final') {
      if (typeof evt.text === 'string') {
        finalText = evt.text;
        if (evt.text.trim()) {
          hasUnrecoveredError = false;
        }
      }
      return;
    }

    if (evt.type === 'error') {
      hasUnrecoveredError = true;
      const errMsg = evt.message || evt.error || JSON.stringify(evt);
      stderrLines.push(redactSecret(String(errMsg), resolvedApiKey));
    }
  };

  // 3) Execute selected engine (DSH | Codex CLI | OpenAI-compatible API)
  let child = null;
  let apiAbortController = null;
  let finalized = false;
  let timedOut = false;
  let killFollowupTimer = null;

  const stopChild = () => {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') {
      const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
      const result = spawnSync(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 3000,
      });
      if (result.status === 0) return;
    }
    try { child.kill('SIGTERM'); } catch {}
  };

  const timeoutTimer = setTimeout(() => {
    if (finalized) return;
    timedOut = true;
    stderrLines.push(`Execution timed out after ${opts.timeoutSec}s`);
    if (apiAbortController) {
      try { apiAbortController.abort(); } catch {}
    }
    if (child) {
      stopChild();
      killFollowupTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
      }, 3000);
      killFollowupTimer.unref?.();
    }
  }, opts.timeoutSec * 1000);
  timeoutTimer.unref?.();

  const handleAbortSignal = (sig) => {
    if (finalized) return;
    finalized = true;
    clearTimeout(timeoutTimer);
    if (killFollowupTimer) clearTimeout(killFollowupTimer);
    try { apiAbortController?.abort(); } catch {}
    stopChild();
    const now = new Date().toISOString();
    try {
      updateWorkerState(dataDir, missionId, workerId, (w) => {
        const run = (w.runs || []).find((r) => r.runId === runId);
        if (run && run.status === 'running') {
          run.status = 'error';
          run.endedAt = now;
          run.durationMs = Date.now() - startedMs;
          run.exitCode = 130;
          run.sessionId = parsedSessionId || run.sessionId;
          run.liveStreamText = '';
          run.error = `收到中断信号 ${sig}，已停止`;
          run.currentAction = `⏹️ 已中断 (${sig})`;
        }
        w.pid = null;
        w.status = 'error';
        w.currentTool = '';
        w.activity = `已中断 (${sig})，等待重试`;
        w.updatedAt = now;
        return w;
      });
    } catch {}
    try {
      updateMissionState(dataDir, missionId, (st) => st);
    } catch {}
    try {
      appendTranscript(dataDir, missionId, {
        runId, workerId, workerLabel, role: 'system', kind: 'error',
        title: `${workerLabel} 执行已中断`, text: `收到中断信号 ${sig}，已停止`,
      });
    } catch {}
    releaseWorkerLock();
    process.exit(130);
  };
  process.once('SIGINT', () => handleAbortSignal('SIGINT'));
  process.once('SIGTERM', () => handleAbortSignal('SIGTERM'));

  let exitCode = 1;
  let partial = false;
  let nativeCodex = false;
  let nativeCodexFinal = false;
  let nativeCodexFailed = false;
  if (effectiveEngine === 'api' && !opts.mockCommand) {
    apiAbortController = new AbortController();
    try {
      const apiRes = await runOpenAiApiEngine({
        baseUrl: resolvedBaseUrl,
        apiKey: resolvedApiKey,
        model: opts.model,
        prompt: opts.prompt,
        systemPrompt: opts.systemPrompt,
        reasoningEffort: effReasoningEffort,
        sessionId: effectiveSessionId,
        dataDir,
        signal: apiAbortController.signal,
        onEvent: handleBridgeEvent,
      });
      exitCode = timedOut ? 124 : apiRes.exitCode;
      partial = Boolean(apiRes.partial);
    } catch (err) {
      if (!timedOut) {
        hasUnrecoveredError = true;
        stderrLines.push(redactSecret(String(err?.message || err), resolvedApiKey));
      }
      exitCode = timedOut ? 124 : 1;
    }
  } else {
    if (opts.mockCommand) {
      child = spawn(process.execPath, [path.resolve(opts.mockCommand)], {
        cwd: opts.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } else if (effectiveEngine === 'codex') {
      const codexEnv = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (v === undefined) continue;
        if (/^(GITHUB_TOKEN|GH_TOKEN|ANTHROPIC_API_KEY|GEMINI_API_KEY)$/i.test(k)) continue;
        codexEnv[k] = v;
      }
      const detected = detectCodexCli({ customPath: opts.codexCmd, env: codexEnv });
      const spec = buildCodexSpawnSpec({
        detected,
        permissionMode: opts.permissionMode,
        approvalPolicy: opts.approvalPolicy,
        model: opts.model,
        reasoningEffort: effReasoningEffort,
        sessionId: effectiveSessionId,
        cwd: opts.cwd,
        env: codexEnv,
      });
      child = spawn(spec.command, spec.args, {
        cwd: opts.cwd,
        env: spec.env,
        shell: spec.shell,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      try {
        child.stdin.write(opts.prompt, 'utf8');
        child.stdin.end();
      } catch {}
    } else {
      const cliArgs = useHeadlessOnly
        ? ['--profile', 'headless']
        : ['--profile', effectiveProfile, '--patch', opts.patch];
      if (overridePatchPath) {
        cliArgs.push('--patch', overridePatchPath);
      }
      cliArgs.push(
        '--permission-mode',
        opts.permissionMode,
        '--approval-policy',
        opts.approvalPolicy,
        '--json'
      );
      if (effectiveSessionId) {
        cliArgs.push('--session-id', effectiveSessionId);
      }
      cliArgs.push(opts.prompt);

      const runtime = resolveDshRuntime();
      const safeEnv = { ELECTRON_RUN_AS_NODE: '1' };
      for (const [k, v] of Object.entries(process.env)) {
        if (v === undefined) continue;
        if (/^(GITHUB_TOKEN|GH_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY)$/i.test(k)) continue;
        if (!/^DSH_/i.test(k) && /(TOKEN|SECRET|PASSWORD|PRIVATE_KEY)$/i.test(k)) continue;
        safeEnv[k] = v;
      }
      if (runtime.mode === 'electron-node') {
        child = spawn(runtime.exe, ['--expose-internals', runtime.cliJs, ...cliArgs], {
          cwd: opts.cwd,
          env: safeEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } else if (runtime.mode === 'node-script') {
        child = spawn(process.execPath, [runtime.script, ...cliArgs], {
          cwd: opts.cwd,
          env: safeEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } else if (/\.(cmd|bat)$/i.test(runtime.cmd)) {
        const parentInstall = path.resolve(path.dirname(runtime.cmd), '..', '..', '..', '..');
        const siblingExe = path.join(parentInstall, 'DeepSeek Harness.exe');
        const siblingAsar = path.join(parentInstall, 'resources', 'app.asar');
        const siblingNpmBin = findNpmDshBinScript(path.dirname(runtime.cmd));
        if (fs.existsSync(siblingExe) && fs.existsSync(siblingAsar)) {
          child = spawn(
            siblingExe,
            [
              '--expose-internals',
              path.join(siblingAsar, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js'),
              ...cliArgs,
            ],
            {
              cwd: opts.cwd,
              env: safeEnv,
              stdio: ['ignore', 'pipe', 'pipe'],
              windowsHide: true,
            }
          );
        } else if (siblingNpmBin) {
          child = spawn(process.execPath, [siblingNpmBin, ...cliArgs], {
            cwd: opts.cwd,
            env: safeEnv,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          });
        } else {
          throw new Error(
            `Refusing to invoke Windows batch wrapper (${runtime.cmd}) via shell. Set DSH_INSTALL_DIR or point DSH_CMD to a direct executable.`
          );
        }
      } else {
        child = spawn(runtime.cmd, cliArgs, {
          cwd: opts.cwd,
          env: safeEnv,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
      }
    }

    const rlErr = readline.createInterface({ input: child.stderr });
    rlErr.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed.includes('did not activate')) return;
      stderrLines.push(redactSecret(trimmed, resolvedApiKey));
    });

    const rlOut = readline.createInterface({ input: child.stdout });
    rlOut.on('line', (rawLine) => {
      const trimmed = rawLine.trim();
      if (!trimmed || !trimmed.startsWith('{')) return;
      let evt;
      try {
        evt = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (effectiveEngine === 'codex' && typeof evt.type === 'string' && evt.type.includes('.')) {
        nativeCodex = true;
        if (evt.type === 'turn.started') {
          nativeCodexFinal = false;
          nativeCodexFailed = false;
        } else if (evt.type === 'turn.failed') {
          nativeCodexFailed = true;
        }
        for (const normalized of normalizeCodexEvent(evt, codexTracker)) {
          if (evt.type === 'turn.completed' && normalized.type === 'final' && normalized.text.trim()) {
            nativeCodexFinal = true;
          }
          handleBridgeEvent(normalized);
        }
      } else {
        handleBridgeEvent(evt);
      }
    });

    exitCode = await new Promise((resolve) => {
      child.on('close', (code) => resolve(timedOut ? 124 : (code ?? 1)));
      child.on('error', (err) => {
        stderrLines.push(String(err.message || err));
        resolve(1);
      });
    });
  }

  finalized = true;
  clearTimeout(timeoutTimer);
  if (killFollowupTimer) clearTimeout(killFollowupTimer);
  cleanupTempPatch();

  const replyText = finalText !== null ? finalText : textChunks.join('');
  if (exitCode === 0 && nativeCodex && (!nativeCodexFinal || nativeCodexFailed)) {
    exitCode = 1;
    stderrLines.push('Codex ended without a completed turn containing a final reply.');
  }
  const durationMs = Date.now() - startedMs;
  const ok = exitCode === 0 && !timedOut && !hasUnrecoveredError && Boolean(replyText && replyText.trim());
  const rawErrText = stderrLines.join('\n') || (timedOut ? `Execution timed out after ${opts.timeoutSec}s` : `${defaultWorkerLabel} 进程异常退出（exitCode=${exitCode}）`);
  const codexDiag =
    !ok && effectiveEngine === 'codex'
      ? formatCodexRuntimeDiagnostics(rawErrText, {
          timedOut,
          sessionId: parsedSessionId,
          permissionMode: opts.permissionMode,
        })
      : '';
  const errDetail = ok ? null : [rawErrText, codexDiag].filter(Boolean).join('\n');

  if (ok) {
    appendTranscript(dataDir, missionId, {
      runId,
      workerId,
      workerLabel,
      role: 'dsh',
      kind: 'reply',
      title: taskTitle,
      text: replyText,
      meta: {
        engine: effectiveEngine,
        workerId,
        workerLabel,
        model: modelDisplay,
        sessionId: parsedSessionId,
        durationMs,
        exitCode,
      },
    });
  } else {
    appendTranscript(dataDir, missionId, {
      runId,
      workerId,
      workerLabel,
      role: 'system',
      kind: 'error',
      title: `${workerLabel} 执行失败 (${exitCode})`,
      text: partial ? `${errDetail}\n\n${replyText}` : errDetail,
      ...(partial ? { meta: { partial: true, sessionId: parsedSessionId } } : {}),
    });
  }

  // Finalize per-worker state atomically
  updateWorkerState(dataDir, missionId, workerId, (w) => {
    const now = new Date().toISOString();
    const run = (w.runs || []).find((r) => r.runId === runId);
    if (run) {
      run.status = ok ? 'done' : 'error';
      run.endedAt = now;
      run.durationMs = durationMs;
      run.exitCode = exitCode;
      run.sessionId = parsedSessionId || run.sessionId;
      run.replyPreview = truncateText(replyText, 280);
      run.liveStreamText = '';
      run.error = errDetail;
      run.currentAction = ok
        ? `✅ 已交付（耗时 ${(durationMs / 1000).toFixed(1)}s）`
        : `❌ 执行失败（退出码 ${exitCode}）`;
      pushRecentEvent(run, {
        time: formatHHMMSS(),
        kind: ok ? 'done' : 'error',
        label: ok ? '✅ 已向 Antigravity 交付回复' : `❌ 异常退出 (${exitCode})`,
        status: ok ? 'completed' : 'error',
      });
    }
    w.sessionId = parsedSessionId || w.sessionId;
    w.pid = null;
    w.status = ok ? 'done' : 'error';
    w.currentTool = '';
    w.activity = ok
      ? `已交付「${truncateText(taskTitle, 24)}」，等待下一指令`
      : truncateText(errDetail, 56);
    w.updatedAt = now;
    return w;
  });

  // Update mission-level state (if other workers are still running, keep waiting)
  const remainingActive = listWorkers(dataDir, missionId).filter((w) =>
    ['booting', 'thinking', 'tool', 'responding'].includes(w.status)
  );
  updateMissionState(dataDir, missionId, (st) => {
    const now = new Date().toISOString();
    if (remainingActive.length === 0) {
      st.agents.antigravity = {
        ...st.agents.antigravity,
        status: ok ? 'reviewing' : 'working',
        activity: ok
          ? `收到 ${workerLabel} 交付，正在核查与验收…`
          : `${workerLabel} 调用异常，准备排查或重试`,
        updatedAt: now,
      };
      st.link = {
        direction: ok ? 'to_agy' : 'error',
        label: ok ? '交付完成 · 等待 Antigravity 验收' : '调用出错',
      };
    } else {
      st.agents.antigravity = {
        ...st.agents.antigravity,
        activity: `${workerLabel} ${ok ? '已交付' : '调用异常'}，其余 ${remainingActive.length} 路仍在运行…`,
        updatedAt: now,
      };
    }
    return st;
  });

  if (opts.jsonOut) {
    process.stdout.write(
      JSON.stringify({
        ok,
        engine: effectiveEngine,
        missionId,
        workerId,
        workerLabel,
        runId,
        sessionId: parsedSessionId,
        exitCode,
        durationMs,
        events: eventCount,
        text: replyText,
        ...(partial ? { partial: true } : {}),
        error: errDetail,
      }) + '\n'
    );
  } else {
    if (ok) {
      process.stdout.write(`[missionId] ${missionId}\n[workerId] ${workerId}\n[runId] ${runId}\n[sessionId] ${parsedSessionId}\n\n${replyText}\n`);
    } else {
      process.stderr.write(`${errDetail}\n`);
    }
  }

  process.exit(ok ? 0 : exitCode || 1);
}

function isDirectCliEntry(entryPath) {
  if (!entryPath) return false;
  const modulePath = fileURLToPath(import.meta.url);
  if (path.resolve(entryPath) === modulePath) return true;
  try {
    return fs.realpathSync.native(entryPath) === fs.realpathSync.native(modulePath);
  } catch {
    return false;
  }
}

if (import.meta.main ?? isDirectCliEntry(process.argv[1])) {
  main().catch((err) => {
    console.error('DSH bridge runner fatal error:', err);
    process.exit(1);
  });
}
