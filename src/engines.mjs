import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { atomicWriteJson, tryAcquireProcessLock } from './store.mjs';

const REASONING_EFFORTS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

function findBinaryInPath(binName, pathEnv = process.env.PATH || '') {
  const dirs = String(pathEnv || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const full = path.join(dir, binName);
    if (fs.existsSync(full)) return full;
  }
  return '';
}

export function normalizeOpenAiBaseUrl(rawUrl) {
  let u = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!u) return '';
  if (u.endsWith('/chat/completions')) u = u.slice(0, -'/chat/completions'.length);
  if (u.endsWith('/responses')) u = u.slice(0, -'/responses'.length);
  return u;
}

export function redactSecret(text, secret) {
  const str = String(text ?? '');
  const sec = String(secret || '').trim();
  if (!sec || sec.length < 6) return str;
  return str.split(sec).join('***');
}

// ============================================================================
// Engine 1: Official OpenAI Codex CLI (`codex exec --json`)
// ============================================================================

let cachedWinCodexAppxBin = null;

function discoverCodexDesktopBins(home = os.homedir(), env = process.env) {
  const found = [];
  const push = (p) => {
    const clean = String(p || '').trim();
    if (clean && !found.includes(clean)) found.push(clean);
  };

  if (process.platform === 'win32') {
    const codexHome = env.CODEX_HOME || path.join(home, '.codex');
    const cfgPath = path.join(codexHome, 'config.toml');
    if (fs.existsSync(cfgPath)) {
      try {
        const cfg = fs.readFileSync(cfgPath, 'utf8');
        const m = /([A-Za-z]:[\\/]+[^"'\r\n]*?WindowsApps[\\/]+OpenAI\.Codex_[^\\/"'\r\n]+)/i.exec(cfg);
        if (m) {
          push(path.join(m[1].replace(/\\\\/g, '\\'), 'app', 'resources', 'codex.exe'));
        }
      } catch {}
    }

    const winAppsRoot = path.join(env.ProgramFiles || 'C:\\Program Files', 'WindowsApps');
    try {
      const dirs = fs
        .readdirSync(winAppsRoot)
        .filter((d) => /^OpenAI\.Codex_\d/i.test(d))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const d of dirs.slice(0, 3)) {
        push(path.join(winAppsRoot, d, 'app', 'resources', 'codex.exe'));
      }
    } catch {}

    const localApp = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    push(path.join(localApp, 'Programs', 'Codex', 'resources', 'codex.exe'));
    push(path.join(localApp, 'Programs', 'OpenAI Codex', 'resources', 'codex.exe'));

    if (!found.some((p) => fs.existsSync(p)) && fs.existsSync(codexHome)) {
      if (cachedWinCodexAppxBin === null) {
        try {
          const out = spawnSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              '(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation',
            ],
            { encoding: 'utf8', timeout: 3000, windowsHide: true }
          );
          const loc = out.status === 0 ? String(out.stdout || '').trim().split(/\r?\n/)[0]?.trim() : '';
          cachedWinCodexAppxBin = loc ? path.join(loc, 'app', 'resources', 'codex.exe') : '';
        } catch {
          cachedWinCodexAppxBin = '';
        }
      }
      if (cachedWinCodexAppxBin) push(cachedWinCodexAppxBin);
    }
  } else if (process.platform === 'darwin') {
    push('/Applications/Codex.app/Contents/Resources/codex');
    push(path.join(home, 'Applications', 'Codex.app', 'Contents', 'Resources', 'codex'));
  }

  return found;
}

export function detectCodexCli({ customPath = '', home = os.homedir(), env = process.env } = {}) {
  const candidates = [];
  const push = (p, source) => {
    const clean = String(p || '').trim().replace(/^["']|["']$/g, '');
    if (clean && !candidates.some((c) => c.path === clean)) {
      candidates.push({ path: clean, source });
    }
  };

  if (customPath) push(customPath, 'custom');
  if (env.CODEX_CMD) push(env.CODEX_CMD, 'env');

  for (const name of process.platform === 'win32' ? ['codex.exe', 'codex.cmd', 'codex'] : ['codex']) {
    const hit = findBinaryInPath(name, env.PATH || '');
    if (hit) push(hit, 'path');
  }

  const localApp = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  if (process.platform === 'win32') {
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    push(path.join(appData, 'npm', 'codex.cmd'), 'npm-global');
    push(path.join(appData, 'npm', 'codex.exe'), 'npm-global');
    push(path.join(localApp, 'pnpm', 'codex.cmd'), 'pnpm-global');
    push(path.join(home, '.bun', 'bin', 'codex.exe'), 'bun-global');
  } else {
    push('/opt/homebrew/bin/codex', 'homebrew');
    push('/usr/local/bin/codex', 'usr-local');
    push(path.join(home, '.npm-global', 'bin', 'codex'), 'npm-global');
    push(path.join(home, '.local', 'bin', 'codex'), 'local-bin');
    push(path.join(home, '.bun', 'bin', 'codex'), 'bun-global');
  }

  for (const dp of discoverCodexDesktopBins(home, env)) {
    push(dp, 'desktop-app');
  }

  for (const cand of candidates) {
    if (fs.existsSync(cand.path)) {
      return { installed: true, binPath: path.resolve(cand.path), source: cand.source };
    }
  }
  return { installed: false, binPath: '', source: 'none' };
}

const codexCapabilitiesCache = new Map();

export function probeCodexCliCapabilities(binPath, { env = process.env } = {}) {
  const clean = String(binPath || '').trim();
  if (!clean) {
    return { supportsEffortFlag: false, supportsCdFlag: true, supportsConfigFlag: true };
  }
  if (codexCapabilitiesCache.has(clean)) {
    return codexCapabilitiesCache.get(clean);
  }
  const caps = { supportsEffortFlag: false, supportsCdFlag: true, supportsConfigFlag: true };
  try {
    let cmd = clean;
    let args = ['exec', '--help'];
    if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(clean)) {
      const npmEntry = path.join(path.dirname(clean), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (fs.existsSync(npmEntry)) {
        cmd = process.execPath;
        args = [npmEntry, 'exec', '--help'];
      }
    }
    const res = spawnSync(cmd, args, {
      encoding: 'utf8',
      env,
      timeout: 2500,
      windowsHide: true,
    });
    const helpText = `${res.stdout || ''}\n${res.stderr || ''}`;
    if (helpText) {
      caps.supportsEffortFlag = /--effort\b/.test(helpText);
      caps.supportsCdFlag = /(?:^|\s)(?:-C,\s*)?--cd\b/m.test(helpText);
      caps.supportsConfigFlag = /(?:^|\s)(?:-c,\s*)?--config\b/m.test(helpText);
    }
  } catch {}
  codexCapabilitiesCache.set(clean, caps);
  return caps;
}

export function formatCodexRuntimeDiagnostics(stderrText, { timedOut = false, sessionId = '', permissionMode = 'read-only' } = {}) {
  const raw = String(stderrText || '');
  const hints = [];
  if (/orchestrator_helper_exit_nonzero|Failed to create unified exec process/i.test(raw)) {
    hints.push(
      `[Windows Codex Sandbox Hint] Local Codex Desktop reported a restricted-token helper failure under --sandbox ${permissionMode} (sandbox was NOT relaxed for safety).`
    );
  }
  if (/approval request failed|configured to ask a human for approval/i.test(raw)) {
    hints.push(
      '[Codex Approval Hint] Thread approval policy conflicted with non-interactive exec; Bridge passes approval_policy="never" without disabling sandboxing.'
    );
  }
  if (sessionId && (timedOut || hints.length > 0)) {
    hints.push(
      `[Resume Hint] Preserved sessionId "${sessionId}" — resume the existing session via --session-id ${sessionId} instead of re-dispatching a duplicate task.`
    );
  }
  return hints.join('\n');
}

export function buildCodexSpawnSpec({
  detected,
  permissionMode = 'read-only',
  approvalPolicy = 'never',
  model = '',
  reasoningEffort = '',
  sessionId = '',
  cwd = '',
  capabilities = null,
  env = process.env,
} = {}) {
  if (!detected?.installed || !detected.binPath) {
    throw new Error(
      'Official OpenAI Codex CLI not found. Install via `npm i -g @openai/codex && codex login`, install Codex Desktop, or set CODEX_CMD.'
    );
  }
  const safePerm = ['read-only', 'workspace-write', 'danger-full-access'].includes(permissionMode)
    ? permissionMode
    : 'read-only';
  const safeApproval = ['never', 'on-request'].includes(String(approvalPolicy || '').trim())
    ? String(approvalPolicy).trim()
    : 'never';
  const cleanModel = String(model || '').trim();
  const useModel = cleanModel && cleanModel !== 'default' && /^[a-zA-Z0-9._:/-]{1,96}$/.test(cleanModel) ? cleanModel : '';
  const cleanEffort = String(reasoningEffort || '').trim().toLowerCase();
  const useEffort = cleanEffort && cleanEffort !== 'default' && REASONING_EFFORTS.has(cleanEffort) ? cleanEffort : '';
  const cleanSid = String(sessionId || '').trim();
  const isResume = Boolean(cleanSid && /^[a-zA-Z0-9._-]{4,120}$/.test(cleanSid));
  const cleanCwd = String(cwd || '').trim();

  const caps = capabilities || probeCodexCliCapabilities(detected.binPath, { env });
  const pushEffort = (target) => {
    if (!useEffort) return;
    if (caps.supportsEffortFlag) {
      target.push('--effort', useEffort);
    } else {
      target.push('-c', `model_reasoning_effort=${useEffort}`);
    }
  };
  const pushApprovalConfig = (target) => {
    if (caps.supportsConfigFlag !== false) {
      target.push('--config', `approval_policy="${safeApproval}"`);
    }
  };

  // Preserve strict --sandbox isolation (never emit --dangerously-bypass-approvals-and-sandbox).
  const args = ['-a', safeApproval, 'exec'];
  if (isResume) {
    args.push('--sandbox', safePerm, 'resume', '--json', '--skip-git-repo-check');
    pushApprovalConfig(args);
    if (useModel) args.push('-m', useModel);
    pushEffort(args);
    args.push(cleanSid, '-');
  } else {
    args.push('--json', '--skip-git-repo-check', '--sandbox', safePerm);
    pushApprovalConfig(args);
    if (cleanCwd && caps.supportsCdFlag !== false) {
      args.push('-C', cleanCwd);
    }
    if (useModel) args.push('-m', useModel);
    pushEffort(args);
    args.push('-');
  }

  const bin = detected.binPath;
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)) {
    const npmEntry = path.join(path.dirname(bin), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (fs.existsSync(npmEntry)) {
      return { command: process.execPath, args: [npmEntry, ...args], env, shell: false, windowsHide: true };
    }
    throw new Error(
      `Refusing to invoke Windows batch wrapper (${bin}) via shell. Install @openai/codex via npm or set CODEX_CMD to codex.exe.`
    );
  }
  return { command: bin, args, env, shell: false, windowsHide: true };
}

/**
 * Translate a Codex CLI `--json` event into zero or more normalized bridge events
 * compatible with runner.mjs's event loop.
 */
export function normalizeCodexEvent(ev, tracker) {
  if (!ev || typeof ev !== 'object' || typeof ev.type !== 'string') return [];
  const out = [];

  if (ev.type === 'thread.started' && ev.thread_id) {
    tracker.sessionId = String(ev.thread_id);
    out.push({ type: 'session', sessionId: tracker.sessionId });
    return out;
  }

  if (ev.type === 'turn.started') {
    tracker.lastAgentMessage = '';
    tracker.turn = (tracker.turn || 0) + 1;
    tracker.step = (tracker.step || 0) + 1;
    out.push({ type: 'status', phase: 'step_start', turn: tracker.turn, step: tracker.step });
    return out;
  }

  if (ev.type === 'item.started' && ev.item) {
    const it = ev.item;
    const callId = String(it.id || `codex-call-${++tracker.seq}`);
    if (it.type === 'command_execution') {
      out.push({
        type: 'tool_call',
        callId,
        tool: 'shell',
        input: { command: String(it.command || '') },
      });
    } else if (it.type === 'mcp_tool_call') {
      out.push({
        type: 'tool_call',
        callId,
        tool: String(it.tool || 'mcp'),
        input: it.arguments || {},
      });
    }
    return out;
  }

  if (ev.type === 'item.completed' && ev.item) {
    const it = ev.item;
    const callId = String(it.id || `codex-item-${++tracker.seq}`);
    if (it.type === 'reasoning' && it.text) {
      out.push({ type: 'thinking', text: String(it.text) });
    } else if (it.type === 'command_execution') {
      const ok = it.exit_code === 0 || it.exit_code === undefined;
      out.push({
        type: 'tool_result',
        callId,
        status: ok ? 'completed' : 'error',
        result: String(it.aggregated_output || (ok ? 'ok' : `exit ${it.exit_code}`)),
      });
    } else if (it.type === 'mcp_tool_call') {
      out.push({
        type: 'tool_result',
        callId,
        status: it.error ? 'error' : 'completed',
        result: it.error ? String(it.error) : JSON.stringify(it.result ?? 'ok'),
      });
    } else if (it.type === 'file_change') {
      const changes = Array.isArray(it.changes) ? it.changes : [];
      const paths = changes.map((c) => c?.path).filter(Boolean);
      const summaryPath = paths[0] || 'files';
      out.push({
        type: 'tool_call',
        callId,
        tool: 'edit',
        input: { file_path: summaryPath, changes: paths },
      });
      out.push({
        type: 'tool_result',
        callId,
        status: 'completed',
        result: paths.join(', ') || 'files updated',
      });
    } else if (it.type === 'agent_message' && it.text) {
      tracker.lastAgentMessage = String(it.text);
      out.push({ type: 'text', text: tracker.lastAgentMessage });
    } else if (it.type === 'error' && it.message) {
      const msg = String(it.message);
      if (!/^(?:Reconnecting\.\.\.|Falling back from WebSockets)/i.test(msg)) {
        out.push({ type: 'error', message: msg });
      }
    }
    return out;
  }

  if (ev.type === 'turn.completed') {
    if (ev.usage && typeof ev.usage === 'object') {
      const cached = Number(ev.usage.cached_input_tokens) || 0;
      const inRaw = Number(ev.usage.input_tokens) || 0;
      const outTok = Number(ev.usage.output_tokens) || 0;
      tracker.usage.inputTokens += Math.max(0, inRaw - cached);
      tracker.usage.cacheReadTokens += cached;
      tracker.usage.outputTokens += outTok;
      tracker.usage.totalTokens += inRaw + outTok;
      out.push({
        type: 'status',
        phase: 'step_end',
        turn: tracker.turn || 1,
        step: tracker.step || 1,
        usage: { ...tracker.usage },
      });
    }
    if (tracker.lastAgentMessage) {
      out.push({
        type: 'final',
        sessionId: tracker.sessionId || '',
        text: tracker.lastAgentMessage,
      });
    }
    return out;
  }

  if (ev.type === 'turn.failed' || ev.type === 'error') {
    const msg = String(ev.error?.message || ev.message || 'Codex execution failed');
    if (!(ev.type === 'error' && /^(?:Reconnecting\.\.\.|Falling back from WebSockets)/i.test(msg))) {
      out.push({ type: 'error', message: msg });
    }
    return out;
  }

  return out;
}

// ============================================================================
// Engine 2: Universal OpenAI-Compatible Chat Completions API (SSE Streaming)
// ============================================================================

async function* iterSseFromBody(body, signal) {
  const decoder = new StringDecoder('utf8');
  let buf = '';
  const flush = function* (final = false) {
    buf = buf.replace(/\r\n/g, '\n');
    let sep;
    while ((sep = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      const dataLines = [];
      for (const rawLine of frame.split('\n')) {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) yield dataLines.join('\n');
    }
    if (final && buf.trim()) {
      const dataLines = buf
        .replace(/\r/g, '')
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart());
      if (dataLines.length > 0) yield dataLines.join('\n');
      buf = '';
    }
  };

  for await (const chunk of body) {
    if (signal?.aborted) break;
    buf += Buffer.isBuffer(chunk) ? decoder.write(chunk) : decoder.write(Buffer.from(chunk));
    yield* flush(false);
  }
  buf += decoder.end();
  yield* flush(true);
}

function loadApiSessionMessages(dataDir, sessionId) {
  if (!sessionId || !/^[A-Za-z0-9._-]+$/.test(sessionId)) return [];
  const file = path.join(dataDir, 'api-sessions', `${sessionId}.json`);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('API session history is not an array.');
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function saveApiSessionMessages(dataDir, sessionId, messages) {
  if (!sessionId || !/^[A-Za-z0-9._-]+$/.test(sessionId)) return;
  const dir = path.join(dataDir, 'api-sessions');
  fs.mkdirSync(dir, { recursive: true });
  atomicWriteJson(path.join(dir, `${sessionId}.json`), messages.slice(-40), { allowInPlaceFallback: false });
}

export async function runOpenAiApiEngine(options) {
  const { dataDir, sessionId, onEvent } = options;
  const lock = dataDir && sessionId && /^[A-Za-z0-9._-]+$/.test(sessionId)
    ? path.join(dataDir, 'api-sessions', `${sessionId}.lock`) : '';
  const release = lock ? tryAcquireProcessLock(lock) : null;
  if (lock && !release) {
    onEvent({ type: 'error', message: 'API session is busy. Retry after the current turn finishes.' });
    return { exitCode: 1, sessionId };
  }
  try { return await runApiTurn(options); } finally { release?.(); }
}

/**
 * Call any OpenAI-compatible `/chat/completions` endpoint with SSE streaming
 * and emit normalized bridge events into `onEvent(evt)`.
 */
async function runApiTurn({
  baseUrl,
  apiKey = '',
  model,
  prompt,
  systemPrompt = '',
  reasoningEffort = '',
  sessionId = '',
  dataDir = '',
  signal,
  onEvent,
}) {
  const cleanBase = normalizeOpenAiBaseUrl(baseUrl);
  if (!cleanBase) {
    throw new Error('API engine requires --base-url (or DSH_API_BASE_URL / OPENAI_BASE_URL).');
  }
  if (!model) {
    throw new Error('API engine requires --model.');
  }

  const effSessionId = sessionId || `api-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  onEvent({ type: 'session', sessionId: effSessionId });
  onEvent({ type: 'status', phase: 'step_start', turn: 1, step: 1 });

  const history = dataDir && sessionId ? loadApiSessionMessages(dataDir, sessionId) : [];
  const messages = [];
  if (systemPrompt && !history.some((m) => m.role === 'system')) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push(...history, { role: 'user', content: prompt });

  const url = `${cleanBase}/chat/completions`;
  const buildBody = (includeStreamOptions) => {
    const body = {
      model,
      messages,
      stream: true,
    };
    if (includeStreamOptions) {
      body.stream_options = { include_usage: true };
    }
    if (reasoningEffort && REASONING_EFFORTS.has(reasoningEffort.toLowerCase())) {
      body.reasoning_effort = reasoningEffort.toLowerCase();
    }
    return JSON.stringify(body);
  };

  const headers = {
    'content-type': 'application/json',
    accept: 'text/event-stream, application/json',
  };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;

  let res = await fetch(url, { method: 'POST', headers, body: buildBody(true), signal });
  if (res.status === 400) {
    const errText = await res.text();
    if (/stream_options|unknown|unrecognized/i.test(errText)) {
      res = await fetch(url, { method: 'POST', headers, body: buildBody(false), signal });
    } else {
      throw new Error(`API HTTP 400: ${redactSecret(errText.slice(0, 300), apiKey)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text();
    let msg = errText.slice(0, 300);
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {}
    throw new Error(`API HTTP ${res.status}: ${redactSecret(msg, apiKey)}`);
  }

  let fullText = '';
  let finishReason;
  const fail = (message) => {
    onEvent({ type: 'error', message: redactSecret(message, apiKey) });
    return { exitCode: 1, sessionId: effSessionId };
  };
  const successfulEnd = (reason) => reason === 'stop' || reason === 'end_turn';
  let reasoningBuf = '';
  let usage = { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0, totalTokens: 0 };

  const ctype = String(res.headers.get('content-type') || '');
  if (!/text\/event-stream/i.test(ctype)) {
    const data = await res.json();
    if (data?.error) return fail(String(data.error.message || JSON.stringify(data.error)));
    const choice = data?.choices?.[0];
    finishReason = choice?.finish_reason;
    const msg = choice?.message || {};
    const rText = String(msg.reasoning_content || '').trim();
    if (rText) onEvent({ type: 'thinking', text: rText });
    fullText = typeof msg.content === 'string' ? msg.content : '';
    if (fullText) onEvent({ type: 'text', text: fullText });
    if (data?.usage) {
      const u = data.usage;
      const cached = Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0) || 0;
      const pTok = Number(u.prompt_tokens || 0) || 0;
      const cTok = Number(u.completion_tokens || 0) || 0;
      const rTok = Number(u.completion_tokens_details?.reasoning_tokens || 0) || 0;
      usage = {
        inputTokens: Math.max(0, pTok - cached),
        outputTokens: cTok,
        reasoningTokens: rTok,
        cacheReadTokens: cached,
        totalTokens: Number(u.total_tokens) || pTok + cTok,
      };
    }
  } else {
    let emittedThinking = false;
    let streamEnded = false;
    for await (const rawData of iterSseFromBody(res.body, signal)) {
      if (rawData.trim() === '[DONE]') {
        streamEnded = true;
        break;
      }
      let obj;
      try {
        obj = JSON.parse(rawData);
      } catch {
        continue;
      }
      if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) continue;
      if (obj.error) {
        const em = redactSecret(obj.error.message || JSON.stringify(obj.error), apiKey);
        onEvent({ type: 'error', message: em });
        return { exitCode: 1, sessionId: effSessionId };
      }
      const choice = obj.choices?.[0];
      const rawFinishReason = choice?.finish_reason;
      const reason = typeof rawFinishReason === 'string' ? rawFinishReason.trim() : rawFinishReason;
      if (successfulEnd(reason)) streamEnded = true;
      const delta = choice?.delta;
      if (delta) {
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
          reasoningBuf += delta.reasoning_content;
          if (!emittedThinking) {
            emittedThinking = true;
            onEvent({ type: 'thinking', text: '' });
          }
        }
        if (typeof delta.content === 'string' && delta.content) {
          if (reasoningBuf.trim()) {
            onEvent({ type: 'thinking', text: reasoningBuf.trim() });
            reasoningBuf = '';
          }
          fullText += delta.content;
          onEvent({ type: 'text', text: delta.content });
        }
      }
      if (reason != null && reason !== '' && !successfulEnd(reason)) {
        finishReason = reason;
        break;
      }
      if (obj.usage && typeof obj.usage === 'object') {
        const u = obj.usage;
        const cached = Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0) || 0;
        const pTok = Number(u.prompt_tokens || 0) || 0;
        const cTok = Number(u.completion_tokens || 0) || 0;
        const rTok = Number(u.completion_tokens_details?.reasoning_tokens || 0) || 0;
        usage = {
          inputTokens: Math.max(0, pTok - cached),
          outputTokens: cTok,
          reasoningTokens: rTok,
          cacheReadTokens: cached,
          totalTokens: Number(u.total_tokens) || pTok + cTok,
        };
      }
    }
    if (reasoningBuf.trim()) {
      onEvent({ type: 'thinking', text: reasoningBuf.trim() });
    }
    signal?.throwIfAborted();
    if (!streamEnded && finishReason == null) {
      onEvent({ type: 'error', message: 'API SSE stream ended before [DONE] or finish_reason' });
      return { exitCode: 1, sessionId: effSessionId };
    }
  }

  if (finishReason != null && finishReason !== '' && !successfulEnd(finishReason)) {
    if (finishReason === 'length' && fullText.trim()) {
      const result = fail('API response truncated (finish_reason: length). Partial text is available; retry or continue explicitly.');
      return { ...result, partial: true };
    }
    return fail(`API response incomplete (finish_reason: ${String(finishReason)})`);
  }
  if (!fullText.trim()) return fail('API response contained no deliverable text.');
  signal?.throwIfAborted();
  if (usage.totalTokens > 0) {
    onEvent({ type: 'status', phase: 'step_end', turn: 1, step: 1, usage });
  }
  if (fullText) {
    if (dataDir) {
      saveApiSessionMessages(dataDir, effSessionId, [...messages, { role: 'assistant', content: fullText }]);
    }
    onEvent({ type: 'final', sessionId: effSessionId, text: fullText });
  }
  return { exitCode: 0, sessionId: effSessionId };
}
