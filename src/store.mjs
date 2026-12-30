import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

export function resolveDataDir(overrideDir) {
  return path.resolve(
    overrideDir ||
      process.env.DSH_BRIDGE_DATA_DIR ||
      path.join(ROOT_DIR, 'data')
  );
}

export function isSafeMissionId(id) {
  if (typeof id !== 'string' || !id.trim()) return false;
  if (id.startsWith('.') || id.includes('..') || id.includes('/') || id.includes('\\')) {
    return false;
  }
  return /^[A-Za-z0-9._-]+$/.test(id);
}

export function sanitizeMissionId(raw, { unique = false } = {}) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, unique ? 56 : 64);
  const rand = () => Math.random().toString(36).slice(2, 6);
  if (cleaned) return unique ? `${cleaned}-${rand()}` : cleaned;
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  return `mission-${stamp}-${rand()}`;
}

export function missionExists(dataDir, missionId) {
  if (!isSafeMissionId(missionId)) return false;
  try {
    const dir = missionDir(dataDir, missionId);
    return (
      fs.existsSync(path.join(dir, 'state.json')) ||
      fs.existsSync(path.join(dir, 'transcript.jsonl')) ||
      fs.existsSync(path.join(dir, 'workers'))
    );
  } catch {
    return false;
  }
}

const SLEEP_ARRAY = new Int32Array(new SharedArrayBuffer(4));
function sleepSyncMs(ms) {
  if (ms <= 0) return;
  Atomics.wait(SLEEP_ARRAY, 0, 0, ms);
}

export function computePhaseStatus(tasks, fallbackStatus = 'pending') {
  if (!Array.isArray(tasks) || tasks.length === 0) return fallbackStatus;
  if (tasks.every((t) => t.status === 'done')) return 'done';
  if (tasks.some((t) => t.status === 'blocked')) return 'blocked';
  if (tasks.some((t) => t.status === 'in_progress')) return 'in_progress';
  if (tasks.some((t) => t.status === 'done')) return 'in_progress';
  return 'pending';
}

function missionsRoot(dataDir) {
  return path.join(dataDir, 'missions');
}

function prefsPath(dataDir) {
  return path.join(dataDir, 'prefs.json');
}

export function missionDir(dataDir, missionId) {
  if (!isSafeMissionId(missionId)) {
    throw new Error(`Invalid missionId: ${missionId}`);
  }
  const root = path.resolve(missionsRoot(dataDir));
  const dir = path.resolve(root, missionId);
  if (!dir.startsWith(root + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return dir;
}

export function atomicWriteJson(filePath, obj, { allowInPlaceFallback = true, mode } = {}) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(obj, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode });
  let renameError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      renameError = err;
      if (attempt < 3) sleepSyncMs(8 + attempt * 6);
    }
  }
  if (!allowInPlaceFallback) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw renameError;
  }
  // Fallback on Windows if reader briefly locks target file
  fs.writeFileSync(filePath, payload, 'utf8');
  try {
    fs.unlinkSync(tmpPath);
  } catch {
    // ignore cleanup error
  }
}

export function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function readPrefs(dataDir) {
  return readJsonSafe(prefsPath(dataDir), {}) || {};
}

export function writePrefs(dataDir, patch) {
  const next = { ...readPrefs(dataDir), ...patch };
  atomicWriteJson(prefsPath(dataDir), next);
  return next;
}

export function createDefaultState(missionId, overrides = {}) {
  const now = new Date().toISOString();
  return {
    missionId,
    title: overrides.title || missionId,
    goal: overrides.goal || 'Antigravity 与 DSH 模型协同执行任务',
    createdAt: now,
    updatedAt: now,
    agents: {
      antigravity: {
        name: 'Antigravity',
        role: '主控协调者',
        model: process.env.AGY_MAIN_MODEL || 'Gemini 4 Neon Low',
        status: 'idle',
        activity: '待命中，准备规划或派发任务',
        updatedAt: now,
      },
      dsh: {
        name: 'DSH',
        role: '远程执行者',
        profile: 'web',
        provider: 'chatgpt-siwc',
        model: 'gpt-6.2-sol',
        reasoningEffort: 'high',
        sessionId: '',
        status: 'idle',
        activity: '休眠待命，等待接收任务',
        currentTool: '',
        turn: 0,
        step: 0,
        updatedAt: now,
      },
    },
    link: {
      direction: 'idle',
      label: '通道就绪',
    },
    phases: [],
    runs: [],
    ...overrides,
  };
}

export function sanitizeWorkerId(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'default';
}

export function workersDir(dataDir, missionId) {
  return path.join(missionDir(dataDir, missionId), 'workers');
}

export function workerFilePath(dataDir, missionId, workerId) {
  const safeId = sanitizeWorkerId(workerId);
  return path.join(workersDir(dataDir, missionId), `${safeId}.json`);
}

const ACTIVE_WORKER_STATUSES = new Set(['booting', 'thinking', 'tool', 'responding']);
const ACTIVE_AGY_STATUSES = new Set(['planning', 'delegating', 'waiting', 'reviewing', 'working']);
const STALE_AGY_IDLE_MS = 10 * 60 * 1000; // 10 minutes without active workers -> settle to idle
const ORPHAN_RUN_GRACE_MS = 15 * 1000; // 15s grace for runs without recorded pid/lock

export function workerLockFilePath(dataDir, missionId, workerId) {
  if (!isSafeMissionId(missionId)) {
    throw new Error(`Invalid missionId: ${missionId}`);
  }
  const safeId = sanitizeWorkerId(workerId);
  return path.join(dataDir, 'locks', 'workers', missionId, `${safeId}.lock`);
}

export function missionStateLockPath(dataDir, missionId) {
  if (!isSafeMissionId(missionId)) {
    throw new Error(`Invalid missionId: ${missionId}`);
  }
  return path.join(dataDir, 'locks', 'missions', `${missionId}.lock`);
}

export function tryAcquireProcessLock(lockPath) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const record = JSON.stringify({ pid: process.pid, token });
  const temp = `${lockPath}.${token}.tmp`;
  const release = () => {
    try {
      if (fs.readFileSync(lockPath, 'utf8') === record) fs.unlinkSync(lockPath);
    } catch {}
  };
  fs.writeFileSync(temp, record, { flag: 'wx' });
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.linkSync(temp, lockPath);
        return release;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
      let raw;
      try {
        raw = fs.readFileSync(lockPath, 'utf8');
      } catch (err) {
        if (err.code === 'ENOENT') continue;
        // On Windows, a lock that existed at link() can be delete-pending at
        // open(). Treat this as contention and leave ownership untouched.
        if (process.platform === 'win32' && err.code === 'EPERM') return null;
        throw err;
      }
      let pid;
      try { const value = JSON.parse(raw); pid = Number(value?.pid || value); } catch {}
      if (!Number.isInteger(pid) || pid <= 0 || isPidAlive(pid)) return null;
      const guard = `${lockPath}.reap`;
      let fd;
      try { fd = fs.openSync(guard, 'wx'); } catch (err) {
        if (err.code === 'EEXIST') return null;
        throw err;
      }
      try {
        if (fs.readFileSync(lockPath, 'utf8') === raw) fs.unlinkSync(lockPath);
      } catch (err) {
        if (process.platform === 'win32' && err.code === 'EPERM') return null;
        if (err.code !== 'ENOENT') throw err;
      } finally {
        fs.closeSync(fd);
        fs.unlinkSync(guard);
      }
    }
    return null;
  } finally {
    fs.unlinkSync(temp);
  }
}

export function withMissionLock(dataDir, missionId, fn, { timeoutMs = 10_000 } = {}) {
  const lockPath = missionStateLockPath(dataDir, missionId);
  const deadline = Date.now() + timeoutMs;
  let release;
  while (!(release = tryAcquireProcessLock(lockPath))) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for mission state lock (${missionId})`);
    sleepSyncMs(8 + Math.floor(Math.random() * 14));
  }
  try { return fn(); } finally { release(); }
}

export function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    // EPERM means process exists but owned by another user
    return err && err.code === 'EPERM';
  }
}

function readLiveLockPid(dataDir, missionId, workerId) {
  const lockPath = workerLockFilePath(dataDir, missionId, workerId);
  if (!fs.existsSync(lockPath)) return 0;
  try {
    const value = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    const pid = Number(value?.pid || value);
    if (isPidAlive(pid)) return pid;
    return 0;
  } catch {
    return 0;
  }
}

function reconcileWorkerFile(dataDir, missionId, w) {
  const filePath = workerFilePath(dataDir, missionId, w.workerId);
  const originalRuns = JSON.stringify(w.runs || []);
  const originalUpdatedAt = w.updatedAt;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const liveLockPid = readLiveLockPid(dataDir, missionId, w.workerId);
  const workerPidAlive = liveLockPid > 0 || isPidAlive(w.pid);
  let dirty = false;

  const runs = Array.isArray(w.runs) ? w.runs : [];
  for (const r of runs) {
    if (!r || r.status !== 'running') continue;
    const runPid = Number(r.pid || 0);
    const hasRunPid = Number.isInteger(runPid) && runPid > 0;
    const runAlive = hasRunPid ? isPidAlive(runPid) : workerPidAlive;
    const refTs = Date.parse(r.updatedAt || r.startedAt || w.updatedAt || 0) || 0;
    const staleWithoutPid = !hasRunPid && !liveLockPid && (nowMs - refTs > ORPHAN_RUN_GRACE_MS);

    if ((hasRunPid && !runAlive) || (!hasRunPid && !workerPidAlive && staleWithoutPid) || (!runAlive && !ACTIVE_WORKER_STATUSES.has(w.status))) {
      const hasReply = Boolean(r.replyPreview && String(r.replyPreview).trim());
      r.status = hasReply ? 'done' : 'error';
      r.orphaned = !hasReply;
      r.endedAt = r.endedAt || nowIso;
      if (!r.durationMs && r.startedAt) {
        const sMs = Date.parse(r.startedAt);
        if (Number.isFinite(sMs)) r.durationMs = Math.max(0, nowMs - sMs);
      }
      r.liveStreamText = '';
      if (!hasReply && !r.error) {
        r.error = '进程已退出，状态已自动收敛';
      }
      r.currentAction = hasReply ? '✅ 已交付（自动收敛）' : '⚠️ 进程已退出（自动收敛）';
      dirty = true;
    }
  }

  const stillRunningRuns = runs.filter((r) => r && r.status === 'running');
  if (ACTIVE_WORKER_STATUSES.has(w.status) && !workerPidAlive && stillRunningRuns.length === 0) {
    const latestRun = runs[0];
    w.status = latestRun?.status === 'error' ? 'error' : latestRun?.status === 'done' ? 'done' : 'idle';
    w.currentTool = '';
    w.pid = null;
    w.activity = w.status === 'done' ? '本轮已交付，待命中' : w.status === 'error' ? '前次运行已退出，已自动收敛' : '待命中';
    w.updatedAt = nowIso;
    dirty = true;
  } else if (!workerPidAlive && w.pid) {
    w.pid = null;
    dirty = true;
  }

  if (dirty) {
    let release;
    try {
      release = tryAcquireProcessLock(workerLockFilePath(dataDir, missionId, w.workerId));
      if (release) {
        const current = readJsonSafe(filePath);
        if (!current || (current.updatedAt && current.updatedAt !== originalUpdatedAt) ||
            JSON.stringify(current.runs || []) !== originalRuns) return current || { ...w, runs };
        atomicWriteJson(filePath, { ...w, runs });
      }
    } catch {
      // ignore persistence failure on read path
    } finally {
      release?.();
    }
  }
  return { ...w, runs };
}

export function createDefaultWorker(workerId, overrides = {}) {
  const safeId = sanitizeWorkerId(workerId);
  const now = new Date().toISOString();
  return {
    workerId: safeId,
    label: overrides.label || (safeId === 'default' ? 'DSH' : `@${safeId}`),
    profile: 'web',
    provider: 'chatgpt-siwc',
    model: 'gpt-6.2-sol',
    reasoningEffort: 'high',
    sessionId: '',
    status: 'idle',
    activity: '等待接收派发任务',
    currentTool: '',
    turn: 0,
    step: 0,
    createdAt: now,
    updatedAt: now,
    runs: [],
    ...overrides,
  };
}

export function readWorkerState(dataDir, missionId, workerId) {
  const safeId = sanitizeWorkerId(workerId);
  const fp = workerFilePath(dataDir, missionId, safeId);
  const existing = readJsonSafe(fp, null);
  const base = createDefaultWorker(safeId);
  if (!existing) return base;
  return {
    ...base,
    ...existing,
    workerId: safeId,
    runs: Array.isArray(existing.runs) ? existing.runs : [],
  };
}

export function writeWorkerState(dataDir, missionId, workerId, state) {
  const safeId = sanitizeWorkerId(workerId);
  const fp = workerFilePath(dataDir, missionId, safeId);
  const next = {
    ...state,
    workerId: safeId,
    updatedAt: new Date().toISOString(),
  };
  atomicWriteJson(fp, next);
  return next;
}

export function updateWorkerState(dataDir, missionId, workerId, updater) {
  const current = readWorkerState(dataDir, missionId, workerId);
  const updated = updater(current) || current;
  return writeWorkerState(dataDir, missionId, workerId, updated);
}

export function listWorkers(dataDir, missionId) {
  const dir = workersDir(dataDir, missionId);
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const workers = [];
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue;
    const raw = readJsonSafe(path.join(dir, e.name), null);
    if (!raw) continue;
    const id = sanitizeWorkerId(raw.workerId || e.name.replace(/\.json$/, ''));
    workers.push({ ...createDefaultWorker(id), ...raw, workerId: id, runs: Array.isArray(raw.runs) ? raw.runs : [] });
  }
  workers.sort((a, b) => (Date.parse(a.createdAt || 0) || 0) - (Date.parse(b.createdAt || 0) || 0));
  return workers;
}

export function readMissionState(dataDir, missionId, { persistReconcile = true } = {}) {
  const dir = missionDir(dataDir, missionId);
  const stateFile = path.join(dir, 'state.json');
  const existing = readJsonSafe(stateFile, null);
  const base = createDefaultState(missionId);
  const merged = existing
    ? {
        ...base,
        ...existing,
        agents: {
          antigravity: { ...base.agents.antigravity, ...(existing.agents?.antigravity || {}) },
          dsh: { ...base.agents.dsh, ...(existing.agents?.dsh || {}) },
        },
        link: { ...base.link, ...(existing.link || {}) },
        phases: Array.isArray(existing.phases) ? existing.phases : [],
        runs: Array.isArray(existing.runs) ? existing.runs : [],
      }
    : base;

  // Merge per-worker isolated state files (zero write-contention under parallel DSH runs)
  const workerFiles = listWorkers(dataDir, missionId).map((w) => reconcileWorkerFile(dataDir, missionId, w));
  let stateDirty = false;
  const workerRunIds = new Set(workerFiles.flatMap((worker) => (worker.runs || []).map((run) => run?.runId)));
  // Recover legacy runs only when there is no authoritative worker record.
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  for (const r of merged.runs) {
    if (r && r.status === 'running' && !workerRunIds.has(r.runId)) {
      const runPid = Number(r.pid || 0);
      const alive = runPid > 0 ? isPidAlive(runPid) : false;
      const refTs = Date.parse(r.updatedAt || r.startedAt || merged.updatedAt || 0) || 0;
      if (!alive && nowMs - refTs > ORPHAN_RUN_GRACE_MS) {
        r.status = r.replyPreview ? 'done' : 'error';
        r.orphaned = r.status === 'error';
        r.liveStreamText = '';
        r.error ||= r.orphaned ? '进程已退出，状态已自动收敛' : null;
        r.endedAt = r.endedAt || nowIso;
        r.currentAction = r.status === 'done' ? '✅ 已交付（自动收敛）' : '⚠️ 进程已退出（自动收敛）';
        stateDirty = true;
      }
    }
  }
  let allRuns = merged.runs;
  if (workerFiles.length > 0) {
    const runMap = new Map();
    for (const r of merged.runs) {
      if (r && r.runId) runMap.set(r.runId, r);
    }
    for (const w of workerFiles) {
      for (const r of w.runs || []) {
        if (r && r.runId) {
          runMap.set(r.runId, {
            workerId: w.workerId,
            workerLabel: w.label,
            ...r,
          });
        }
      }
    }
    allRuns = [...runMap.values()];
    allRuns.sort((a, b) => {
      const aRun = a.status === 'running' ? 1 : 0;
      const bRun = b.status === 'running' ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      return (Date.parse(b.startedAt || 0) || 0) - (Date.parse(a.startedAt || 0) || 0);
    });
    merged.runs = allRuns.slice(0, 60);

    merged.workers = workerFiles.map((w) => {
      const wRuns = w.runs || [];
      return {
        workerId: w.workerId,
        label: w.label,
        engine: w.engine || 'dsh',
        profile: w.profile,
        provider: w.provider,
        model: w.model,
        reasoningEffort: w.reasoningEffort,
        sessionId: w.sessionId,
        status: w.status,
        activity: w.activity,
        currentTool: w.currentTool,
        turn: w.turn,
        step: w.step,
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
        activeRuns: wRuns.filter((r) => r.status === 'running').length,
        totalRuns: wRuns.length,
      };
    });

    const activeWorkers = merged.workers.filter((w) =>
      ['booting', 'thinking', 'tool', 'responding'].includes(w.status)
    );
    const errorWorkers = merged.workers.filter((w) => w.status === 'error');
    const doneWorkers = merged.workers.filter((w) => w.status === 'done');

    if (merged.workers.length === 1) {
      const only = merged.workers[0];
      merged.agents.dsh = {
        ...merged.agents.dsh,
        name: only.label || 'DSH',
        engine: only.engine || 'dsh',
        profile: only.profile,
        provider: only.provider,
        model: only.model,
        reasoningEffort: only.reasoningEffort,
        sessionId: only.sessionId || merged.agents.dsh.sessionId,
        status: only.status,
        activity: only.activity,
        currentTool: only.currentTool,
        turn: only.turn,
        step: only.step,
        updatedAt: only.updatedAt,
      };
      if (activeWorkers.length > 0) {
        merged.link = { direction: 'active', label: `DSH 正在${only.activity || '执行'}`.slice(0, 32) };
      } else if (errorWorkers.length > 0) {
        merged.link = { direction: 'error', label: '调用出错' };
      }
    } else {
      // Multi-worker aggregate summary (B5: preserve per-worker error visibility while avoiding
      // permanent full-red mission lock when Antigravity has finalized a mission with successful peers)
      const latestUpdated = merged.workers.reduce(
        (acc, w) => ((Date.parse(w.updatedAt || 0) || 0) > (Date.parse(acc.updatedAt || 0) || 0) ? w : acc),
        merged.workers[0]
      );
      const missionFinalized = (merged.agents?.antigravity?.status || 'idle') === 'done';
      const partialFinalized = missionFinalized && doneWorkers.length > 0 && errorWorkers.length > 0;
      merged.agents.dsh = {
        ...merged.agents.dsh,
        name: 'DSH',
        model: latestUpdated.model,
        sessionId: latestUpdated.sessionId || merged.agents.dsh.sessionId,
        status:
          activeWorkers.length > 0
            ? activeWorkers[0].status
            : partialFinalized
              ? 'done'
              : errorWorkers.length > 0
                ? 'error'
                : doneWorkers.length > 0
                  ? 'done'
                  : 'idle',
        activity:
          activeWorkers.length > 0
            ? `${activeWorkers.length}/${merged.workers.length} 个会话并行执行中`
            : partialFinalized
              ? `${doneWorkers.length} 路已交付 · ${errorWorkers.length} 路异常`
              : errorWorkers.length > 0
                ? `${errorWorkers.length} 个会话异常`
                : `${merged.workers.length} 个会话待命中`,
        updatedAt: latestUpdated.updatedAt,
      };
      if (activeWorkers.length > 0) {
        merged.link = {
          direction: 'active',
          label: `⚡ ${activeWorkers.length}/${merged.workers.length} 并行中`,
        };
      } else if (partialFinalized) {
        merged.link = {
          direction: 'idle',
          label: `${doneWorkers.length} 路已交付 · ${errorWorkers.length} 路异常`,
        };
      } else if (errorWorkers.length > 0) {
        merged.link = { direction: 'error', label: `${errorWorkers.length} 路异常` };
      } else if (doneWorkers.length === merged.workers.length) {
        merged.link = { direction: 'idle', label: `${merged.workers.length} 路已交付` };
      }
    }
  } else {
    merged.workers = [];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (ACTIVE_WORKER_STATUSES.has(merged.agents.dsh.status)) {
      const refTs = Date.parse(merged.agents.dsh.updatedAt || merged.updatedAt || 0) || 0;
      const anyLiveRun = merged.runs.some((r) => r && r.status === 'running');
      if (!anyLiveRun && nowMs - refTs > ORPHAN_RUN_GRACE_MS) {
        merged.agents.dsh.status = 'idle';
        merged.agents.dsh.currentTool = '';
        merged.agents.dsh.activity = '待命中';
        merged.agents.dsh.updatedAt = nowIso;
        stateDirty = true;
      }
    }
  }

  // Run IDs on the plan determine which execution can terminate each item.
  const failedRuns = new Set(allRuns.filter((run) => run?.status === 'error').map((run) => run.runId).filter(Boolean));
  for (const phase of merged.phases) {
    const tasks = Array.isArray(phase.tasks) ? phase.tasks : [];
    let taskChanged = false;
    for (const task of tasks) {
      if (task.status === 'in_progress' && failedRuns.has(task.runId)) {
        task.status = 'blocked';
        taskChanged = true;
      }
    }
    if (phase.status === 'in_progress' && failedRuns.has(phase.runId)) {
      phase.status = 'blocked';
      stateDirty = true;
    } else if (taskChanged) {
      phase.status = computePhaseStatus(tasks, phase.status);
    }
    stateDirty ||= taskChanged;
  }

  // Reconcile mission-level Antigravity / link status so completed or stale rounds never stay stuck "running"
  const anyLiveWorker = merged.workers.some((w) => ACTIVE_WORKER_STATUSES.has(w.status));
  const anyLiveRun = merged.runs.some((r) => r && r.status === 'running');
  if (!anyLiveWorker && !anyLiveRun) {
    const stats = computePlanStats(merged.phases);
    const agyStatus = merged.agents?.antigravity?.status || 'idle';
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const agyUpdatedMs = Date.parse(merged.agents?.antigravity?.updatedAt || merged.updatedAt || 0) || 0;

    if (stats.totalTasks > 0 && stats.doneTasks === stats.totalTasks && ACTIVE_AGY_STATUSES.has(agyStatus)) {
      merged.agents.antigravity.status = 'done';
      merged.agents.antigravity.activity = '全部阶段已完成，待命中';
      merged.agents.antigravity.updatedAt = nowIso;
      merged.link = { direction: 'idle', label: '全部阶段已完成' };
      stateDirty = true;
    } else if (ACTIVE_AGY_STATUSES.has(agyStatus) && agyUpdatedMs > 0 && nowMs - agyUpdatedMs > STALE_AGY_IDLE_MS) {
      merged.agents.antigravity.status = 'idle';
      merged.agents.antigravity.activity = '本轮已结束，待命中';
      merged.agents.antigravity.updatedAt = nowIso;
      if (merged.link && merged.link.direction !== 'error') {
        merged.link = { direction: 'idle', label: '通道就绪' };
      }
      stateDirty = true;
    } else if ((agyStatus === 'done' || agyStatus === 'idle') && merged.link && ['active', 'to_dsh', 'to_agy'].includes(merged.link.direction)) {
      merged.link = { direction: 'idle', label: agyStatus === 'done' ? '本轮已完成' : '通道就绪' };
      stateDirty = true;
    }
  }

  if (stateDirty && existing && persistReconcile) {
    try {
      withMissionLock(
        dataDir,
        missionId,
        () => {
          const fresh = readMissionState(dataDir, missionId, { persistReconcile: false });
          const toPersist = { ...fresh };
          delete toPersist.workers;
          atomicWriteJson(stateFile, { ...toPersist, missionId, updatedAt: new Date().toISOString() });
        },
        { timeoutMs: 1500 }
      );
    } catch {
      // ignore persistence failure on read path
    }
  }

  return merged;
}

export function writeMissionState(dataDir, missionId, state) {
  const dir = missionDir(dataDir, missionId);
  const stateFile = path.join(dir, 'state.json');
  const { workers: _ephemeralWorkers, ...persistable } = state || {};
  const next = {
    ...persistable,
    missionId,
    updatedAt: new Date().toISOString(),
  };
  atomicWriteJson(stateFile, next);
  return next;
}

export function updateMissionState(dataDir, missionId, updater) {
  return withMissionLock(dataDir, missionId, () => {
    const current = readMissionState(dataDir, missionId, { persistReconcile: false });
    const updated = updater(current) || current;
    return writeMissionState(dataDir, missionId, updated);
  });
}

export function appendTranscript(dataDir, missionId, entry) {
  const dir = missionDir(dataDir, missionId);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'transcript.jsonl');
  const record = {
    id: entry.id || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    time: entry.time || new Date().toISOString(),
    ...entry,
  };
  fs.appendFileSync(filePath, JSON.stringify(record) + '\n', 'utf8');
  return record;
}

export function recordOrphanTerminations(dataDir, missionId, runs) {
  const orphans = runs.filter((run) => run?.orphaned && run.status === 'error');
  if (!orphans.length) return;
  withMissionLock(dataDir, missionId, () => {
    const logged = new Set(readTranscriptIncremental(dataDir, missionId).items
      .filter((entry) => ['reply', 'error'].includes(entry.kind)).map((entry) => entry.runId));
    for (const run of orphans) {
      if (logged.has(run.runId)) continue;
      appendTranscript(dataDir, missionId, {
        id: `orphan-${run.runId}`, runId: run.runId, workerId: run.workerId,
        role: 'system', kind: 'error', title: '运行异常终止',
        text: run.error || '进程已退出，状态已自动收敛',
      });
      logged.add(run.runId);
    }
  });
}

export function readTranscriptIncremental(dataDir, missionId, sinceLine = 0, cursor = '') {
  const dir = missionDir(dataDir, missionId);
  const filePath = path.join(dir, 'transcript.jsonl');
  const requestedStart = Math.max(0, Number.isFinite(sinceLine) ? Math.floor(sinceLine) : 0);
  let raw = '';
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  // Verify the prefix the client already holds, even when a rewrite regrows past its line count.
  const prefix = createHash('sha256').update(lines.slice(0, requestedStart).join('\n'));
  const reset = requestedStart > lines.length ||
    Boolean(requestedStart && cursor && cursor !== prefix.copy().digest('hex'));
  const start = reset ? 0 : requestedStart;
  const slice = lines.slice(start);
  const items = [];
  for (let i = 0; i < slice.length; i++) {
    try {
      items.push({ index: start + i, ...JSON.parse(slice[i]) });
    } catch {
      items.push({
        index: start + i,
        id: `raw-${start + i}`,
        role: 'system',
        kind: 'note',
        time: new Date().toISOString(),
        text: slice[i],
      });
    }
  }
  if (requestedStart < lines.length) {
    if (requestedStart > 0) prefix.update('\n');
    prefix.update(lines.slice(requestedStart).join('\n'));
  }
  return { total: lines.length, items, cursor: prefix.digest('hex'), reset };
}

export function computePlanStats(phases = []) {
  let totalTasks = 0;
  let doneTasks = 0;
  let inProgressTasks = 0;
  let blockedTasks = 0;
  for (const phase of phases) {
    const tasks = Array.isArray(phase.tasks) ? phase.tasks : [];
    if (tasks.length === 0) {
      totalTasks += 1;
      if (phase.status === 'done') doneTasks += 1;
      else if (phase.status === 'in_progress') inProgressTasks += 1;
      else if (phase.status === 'blocked') blockedTasks += 1;
    } else {
      for (const task of tasks) {
        totalTasks += 1;
        if (task.status === 'done') doneTasks += 1;
        else if (task.status === 'in_progress') inProgressTasks += 1;
        else if (task.status === 'blocked') blockedTasks += 1;
      }
    }
  }
  const percent = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
  return { totalTasks, doneTasks, inProgressTasks, blockedTasks, percent };
}

export function listMissions(dataDir) {
  const root = missionsRoot(dataDir);
  if (!fs.existsSync(root)) return [];
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const list = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const id = entry.name;
    if (!isSafeMissionId(id)) continue;

    const stateFile = path.join(root, id, 'state.json');
    const transcriptFile = path.join(root, id, 'transcript.jsonl');
    const parsed = readMissionState(dataDir, id);
    let mtime = 0;
    try {
      mtime = Math.max(
        fs.existsSync(stateFile) ? fs.statSync(stateFile).mtimeMs : 0,
        fs.existsSync(transcriptFile) ? fs.statSync(transcriptFile).mtimeMs : 0
      );
    } catch {
      mtime = 0;
    }

    const stats = computePlanStats(parsed?.phases || []);
    const activeRuns = Array.isArray(parsed?.runs)
      ? parsed.runs.filter((r) => r.status === 'running').length
      : 0;

    list.push({
      missionId: id,
      title: parsed?.title || id,
      goal: parsed?.goal || '',
      updatedAt: parsed?.updatedAt || new Date(mtime || Date.now()).toISOString(),
      updatedMs: parsed?.updatedAt ? Date.parse(parsed.updatedAt) || mtime : mtime,
      dshStatus: parsed?.agents?.dsh?.status || 'idle',
      agyStatus: parsed?.agents?.antigravity?.status || 'idle',
      workerCount: Array.isArray(parsed?.workers) ? parsed.workers.length : 0,
      activeRuns,
      totalRuns: Array.isArray(parsed?.runs) ? parsed.runs.length : 0,
      progressPercent: stats.percent,
      doneTasks: stats.doneTasks,
      totalTasks: stats.totalTasks,
    });
  }

  list.sort((a, b) => b.updatedMs - a.updatedMs);
  return list;
}

export function resolveActiveMissionId(dataDir, requestedId, { strict = false } = {}) {
  const trimmed = typeof requestedId === 'string' ? requestedId.trim() : '';
  if (trimmed) {
    if (missionExists(dataDir, trimmed)) {
      return trimmed;
    }
    if (strict) {
      return null;
    }
  }
  const prefs = readPrefs(dataDir);
  if (prefs.activeMissionId && missionExists(dataDir, prefs.activeMissionId)) {
    return prefs.activeMissionId;
  }
  const missions = listMissions(dataDir);
  return missions.length > 0 ? missions[0].missionId : null;
}

export function formatToolAction(toolName, input) {
  const name = String(toolName || 'tool').toLowerCase();
  const obj = input && typeof input === 'object' ? input : {};
  const filePath = obj.file_path || obj.path || obj.filePath || obj.target || '';
  const baseName = filePath ? path.basename(String(filePath)) : '';
  const query = obj.pattern || obj.query || obj.command || obj.cmd || '';

  if (name.includes('todo')) {
    return '更新内部待办';
  }
  if (name.includes('read') || name.includes('view')) {
    return baseName ? `读取 ${baseName}` : '读取文件';
  }
  if (name.includes('write') || name.includes('create')) {
    return baseName ? `写入 ${baseName}` : '写入文件';
  }
  if (name.includes('edit') || name.includes('patch') || name.includes('replace')) {
    return baseName ? `修改 ${baseName}` : '编辑文件';
  }
  if (name.includes('grep') || name.includes('search') || name.includes('glob') || name.includes('find')) {
    const q = String(query || baseName || '').slice(0, 32);
    return q ? `搜索 ${q}` : '检索代码';
  }
  if (name.includes('pwsh') || name.includes('bash') || name.includes('shell') || name.includes('exec') || name.includes('cmd')) {
    const cmd = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 36);
    return cmd ? `执行 ${cmd}` : '执行终端命令';
  }
  if (name.includes('web') || name.includes('fetch')) {
    return '联网检索';
  }
  return baseName ? `${toolName}: ${baseName}` : `调用工具 ${toolName}`;
}
