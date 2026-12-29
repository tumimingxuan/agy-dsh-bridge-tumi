import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const execFileAsync = promisify(execFile);
import {
  buildCodexSpawnSpec,
  formatCodexRuntimeDiagnostics,
} from '../src/engines.mjs';
import { resolveDshRuntime } from '../src/runner.mjs';
import {
  createDefaultState,
  readMissionState,
  readTranscriptIncremental,
  updateMissionState,
  updateWorkerState,
  writeMissionState,
} from '../src/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-bridge-selftest-'));

async function testRunnerStreaming() {
  const mockPath = path.join(tmpDir, 'mock-dsh.mjs');
  fs.writeFileSync(
    mockPath,
    `
const events = [
  { type: 'session', sessionId: 'session-test-001', cwd: process.cwd() },
  { type: 'status', phase: 'turn_start', turn: 1 },
  { type: 'status', phase: 'step_start', turn: 1, step: 1 },
  { type: 'tool_call', callId: 'call_1', tool: 'read', input: { file_path: 'src/server.mjs' } },
  { type: 'tool_result', callId: 'call_1', status: 'completed', result: 'ok content' },
  { type: 'status', phase: 'step_end', turn: 1, step: 1, usage: { inputTokens: 1200, outputTokens: 80, totalTokens: 1280, reasoningTokens: 20 } },
  { type: 'thinking', text: '正在检查结构' },
  { type: 'text', text: '已完成自测检查。' },
  { type: 'final', sessionId: 'session-test-001', text: '已完成自测检查。' }
];
for (const e of events) {
  console.log(JSON.stringify(e));
}
`,
    'utf8'
  );

  const out = execFileSync(
    process.execPath,
    [
      path.join(rootDir, 'src', 'runner.mjs'),
      '--data-dir',
      tmpDir,
      '--mission',
      'test-mission',
      '--mission-title',
      '自动化自测任务',
      '--title',
      '模拟流式调用',
      '--mock-script',
      mockPath,
      '--json',
      '--prompt',
      '请执行一次模拟审查',
    ],
    { encoding: 'utf8' }
  );

  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessionId, 'session-test-001');
  assert.equal(parsed.text, '已完成自测检查。');

  const st = readMissionState(tmpDir, 'test-mission');
  assert.equal(st.agents.dsh.status, 'done');
  assert.equal(st.agents.antigravity.status, 'reviewing');
  assert.equal(st.runs.length, 1);
  assert.equal(st.runs[0].toolCount, 1);
  assert.equal(st.runs[0].usage.totalTokens, 1280);

  const tr = readTranscriptIncremental(tmpDir, 'test-mission', 0);
  assert.ok(tr.total >= 5, `expected >=5 transcript entries, got ${tr.total}`);
  console.log('[PASS] runner.mjs streaming + atomic state + transcript');

  // Parallel multi-worker concurrency test (8 workers writing simultaneously to same mission phases)
  const taskList = Array.from({ length: 8 }, (_, idx) => ({
    id: `t${idx}`,
    title: `并发子任务 ${idx}`,
    status: 'pending',
  }));
  writeMissionState(
    tmpDir,
    'multi-mission',
    createDefaultState('multi-mission', {
      title: '8路并发测试',
      phases: [{ id: 'p1', title: '并发阶段', tasks: taskList }],
    })
  );

  const runWorker = (wid, label, model, taskId) =>
    new Promise((resolve, reject) => {
      const p = spawn(
        process.execPath,
        [
          path.join(rootDir, 'src', 'runner.mjs'),
          '--data-dir',
          tmpDir,
          '--mission',
          'multi-mission',
          '--phase',
          'p1',
          '--task',
          taskId,
          '--worker',
          wid,
          '--worker-label',
          label,
          '--model',
          model,
          '--mock-script',
          mockPath,
          '--json',
          '--prompt',
          `并发测试 ${wid}`,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );
      let stdout = '';
      p.stdout.on('data', (d) => (stdout += d.toString('utf8')));
      p.on('close', (code) => {
        if (code === 0) resolve(JSON.parse(stdout.trim()));
        else reject(new Error(`worker ${wid} exited ${code}`));
      });
    });

  const workerResults = await Promise.all(
    taskList.map((t, idx) =>
      runWorker(`w${idx}`, `@worker-${idx}`, idx % 2 === 0 ? 'gpt-6.2-sol' : 'DeepSeek V4.1 Flash', t.id)
    )
  );
  assert.equal(workerResults.length, 8);
  const multiSt = readMissionState(tmpDir, 'multi-mission');
  assert.equal(multiSt.workers.length, 8);
  assert.equal(multiSt.runs.length, 8);
  for (const t of multiSt.phases[0].tasks) {
    const matchedRun = multiSt.runs.find((r) => r.runId === t.runId && r.taskId === t.id);
    assert.ok(matchedRun, `missing run link for task ${t.id}`);
  }
  console.log('[PASS] parallel 8-worker zero-race concurrency & task/run link preservation');

  // Worker named "state" must NOT collide with mission state lock
  const stateWorkerOut = execFileSync(
    process.execPath,
    [
      path.join(rootDir, 'src', 'runner.mjs'),
      '--data-dir',
      tmpDir,
      '--mission',
      'lock-namespace-test',
      '--worker',
      'state',
      '--mock-script',
      mockPath,
      '--json',
      '--prompt',
      '测试 worker 命名为 state',
    ],
    { encoding: 'utf8' }
  );
  assert.equal(JSON.parse(stateWorkerOut.trim()).ok, true);
  console.log('[PASS] worker named "state" does not collide with mission state lock');

  // Unrecovered error after partial text must fail
  const errMockPath = path.join(tmpDir, 'mock-err-dsh.mjs');
  fs.writeFileSync(
    errMockPath,
    `
console.log(JSON.stringify({ type: 'text', text: 'partial output' }));
console.log(JSON.stringify({ type: 'error', message: 'stream failed mid-way' }));
`,
    'utf8'
  );
  let errOut = '';
  let errExit = 0;
  try {
    errOut = execFileSync(
      process.execPath,
      [
        path.join(rootDir, 'src', 'runner.mjs'),
        '--data-dir',
        tmpDir,
        '--mission',
        'err-mission',
        '--mock-script',
        errMockPath,
        '--json',
        '--prompt',
        '触发错误测试',
      ],
      { encoding: 'utf8' }
    );
  } catch (e) {
    errExit = e.status || 1;
    errOut = String(e.stdout || '');
  }
  assert.notEqual(errExit, 0);
  const errParsed = JSON.parse(errOut.trim());
  assert.equal(errParsed.ok, false);
  assert.equal(readMissionState(tmpDir, 'err-mission').runs[0].status, 'error');
  console.log('[PASS] unrecovered stream error after partial text fails cleanly');

  // Codex CLI engine JSONL event normalization test
  const codexMockPath = path.join(tmpDir, 'mock-codex.mjs');
  fs.writeFileSync(
    codexMockPath,
    `
const events = [
  { type: 'thread.started', thread_id: 'thread_codex_test_01' },
  { type: 'turn.started' },
  { type: 'item.started', item: { id: 'cmd_1', type: 'command_execution', command: 'npm test' } },
  { type: 'item.completed', item: { id: 'r_1', type: 'reasoning', text: 'Checking test results' } },
  { type: 'item.completed', item: { id: 'cmd_1', type: 'command_execution', exit_code: 0, aggregated_output: 'All green' } },
  { type: 'item.completed', item: { id: 'm_1', type: 'agent_message', text: 'Codex review complete.' } },
  { type: 'turn.completed', usage: { input_tokens: 500, cached_input_tokens: 200, output_tokens: 90 } }
];
for (const e of events) console.log(JSON.stringify(e));
`,
    'utf8'
  );
  const codexOut = execFileSync(
    process.execPath,
    [
      path.join(rootDir, 'src', 'runner.mjs'),
      '--engine',
      'codex',
      '--data-dir',
      tmpDir,
      '--mission',
      'codex-mission',
      '--worker',
      'reviewer',
      '--model',
      'gpt-5.4-codex',
      '--mock-script',
      codexMockPath,
      '--json',
      '--prompt',
      'Run Codex review',
    ],
    { encoding: 'utf8' }
  );
  const codexParsed = JSON.parse(codexOut.trim());
  assert.equal(codexParsed.ok, true);
  assert.equal(codexParsed.engine, 'codex');
  assert.equal(codexParsed.sessionId, 'thread_codex_test_01');
  assert.equal(codexParsed.text, 'Codex review complete.');
  const codexSt = readMissionState(tmpDir, 'codex-mission');
  assert.equal(codexSt.runs[0].engine, 'codex');
  assert.equal(codexSt.runs[0].toolCount, 1);
  assert.equal(codexSt.runs[0].usage.totalTokens, 590);
  console.log('[PASS] Codex CLI engine (--engine codex) JSONL event normalization');

  // OpenAI-compatible API engine SSE streaming + secret redaction test
  const apiSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c.toString('utf8')));
    req.on('end', () => {
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization, 'Bearer test-secret-key-999');
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'Planning reply' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello from ' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'API engine!' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 } })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((resolve) => apiSrv.listen(0, '127.0.0.1', resolve));
  const apiPort = apiSrv.address().port;
  try {
    const { stdout: apiOut } = await execFileAsync(
      process.execPath,
      [
        path.join(rootDir, 'src', 'runner.mjs'),
        '--engine',
        'api',
        '--data-dir',
        tmpDir,
        '--mission',
        'api-mission',
        '--worker',
        'api-writer',
        '--base-url',
        `http://127.0.0.1:${apiPort}/v1`,
        '--api-key',
        'test-secret-key-999',
        '--model',
        'qwen-3-coder',
        '--timeout',
        '15',
        '--json',
        '--prompt',
        'Say hi',
      ],
      { encoding: 'utf8' }
    );
    const apiParsed = JSON.parse(apiOut.trim());
    assert.equal(apiParsed.ok, true);
    assert.equal(apiParsed.engine, 'api');
    assert.equal(apiParsed.text, 'Hello from API engine!');
    const apiSt = readMissionState(tmpDir, 'api-mission');
    assert.equal(apiSt.runs[0].engine, 'api');
    assert.equal(apiSt.runs[0].usage.totalTokens, 150);
    console.log('[PASS] OpenAI-compatible API engine (--engine api) SSE streaming');
  } finally {
    apiSrv.close();
  }
}

async function testMcpServer() {
  const htmlPath = path.join(rootDir, 'dist', 'app.html');
  assert.ok(fs.existsSync(htmlPath), 'dist/app.html must exist before running selftest');

  const srv = spawn(
    process.execPath,
    [path.join(rootDir, 'src', 'server.mjs'), `--data_dir=${tmpDir}`, `--app_html=${htmlPath}`],
    { stdio: ['pipe', 'pipe', 'pipe'] }
  );

  const responses = new Map();
  let buf = '';
  srv.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && responses.has(msg.id)) {
        responses.get(msg.id)(msg);
        responses.delete(msg.id);
      }
    }
  });

  let nextId = 1;
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`RPC timeout: ${method}`)), 5000);
      responses.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });

  try {
    const init = await rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'selftest', version: '1.0.0' },
    });
    assert.ok(init.result?.capabilities?.tools);
    assert.ok(init.result?.capabilities?.resources);

    const tools = await rpc('tools/list');
    const toolNames = tools.result.tools.map((t) => t.name);
    assert.ok(toolNames.includes('open_dsh_bridge'));
    assert.ok(toolNames.includes('bridge_set_plan'));
    assert.ok(toolNames.includes('bridge_get_state'));

    const resRead = await rpc('resources/read', { uri: 'ui://dsh-bridge/app.html' });
    const content = resRead.result.contents[0];
    assert.equal(content.mimeType, 'text/html;profile=mcp-app');
    assert.ok(content.text.includes('DSH 协同面板'));
    assert.ok(!content.text.includes('/*__INLINE_CSS__*/'));
    assert.ok(!content.text.includes('/*__INLINE_JS__*/'));

    const planRes = await rpc('tools/call', {
      name: 'bridge_set_plan',
      arguments: {
        missionId: 'test-mission',
        title: '自动化自测任务',
        goal: '验证 MCP 服务端与面板状态',
        agyStatus: 'working',
        agyActivity: '正在执行自测',
        phases: [
          {
            id: 'p1',
            title: '阶段一',
            owner: 'both',
            tasks: [
              { id: 't1', title: '子任务 1', status: 'done', owner: 'antigravity' },
              { id: 't2', title: '子任务 2', status: 'in_progress', owner: 'dsh' },
            ],
          },
        ],
      },
    });
    assert.equal(planRes.result.structuredContent.planStats.percent, 50);

    const stateRes = await rpc('tools/call', {
      name: 'bridge_get_state',
      arguments: { missionId: 'test-mission', sinceLine: 0 },
    });
    assert.equal(stateRes.result.structuredContent.planStats.totalTasks, 2);
    assert.ok(stateRes.result.structuredContent.transcriptTotal >= 5);

    // Explicit non-existent missionId must fail without touching test-mission
    const badUpdate = await rpc('tools/call', {
      name: 'bridge_update_status',
      arguments: { missionId: 'non-existent-mission', taskId: 't1', status: 'pending', note: 'should fail' },
    });
    assert.equal(badUpdate.result?.isError, true);

    // Reopening tasks from done -> pending must also revert phase status to pending
    await rpc('tools/call', {
      name: 'bridge_update_status',
      arguments: { missionId: 'test-mission', phaseId: 'p1', taskId: 't2', status: 'done' },
    });
    for (const tid of ['t1', 't2']) {
      await rpc('tools/call', {
        name: 'bridge_update_status',
        arguments: { missionId: 'test-mission', phaseId: 'p1', taskId: tid, status: 'pending' },
      });
    }
    const reopened = await rpc('tools/call', {
      name: 'bridge_get_state',
      arguments: { missionId: 'test-mission', sinceLine: 0 },
    });
    assert.equal(reopened.result.structuredContent.state.phases[0].status, 'pending');

    // Review note for an earlier task must bind to that task's runId, not runs[0]
    await rpc('tools/call', {
      name: 'bridge_set_plan',
      arguments: {
        missionId: 'multi-mission',
        title: '8路并发测试',
        phases: [
          {
            id: 'p1',
            title: '并发阶段',
            tasks: [
              { id: 't0', title: '子任务 0', status: 'in_progress' },
              { id: 't7', title: '子任务 7', status: 'in_progress' },
            ],
          },
        ],
      },
    });
    const multiBeforeNote = readMissionState(tmpDir, 'multi-mission');
    const t0RunId = multiBeforeNote.phases[0].tasks.find((t) => t.id === 't0').runId;
    assert.ok(t0RunId);
    await rpc('tools/call', {
      name: 'bridge_update_status',
      arguments: { missionId: 'multi-mission', phaseId: 'p1', taskId: 't0', status: 'done', note: 'note-for-t0' },
    });
    const multiTr = readTranscriptIncremental(tmpDir, 'multi-mission', 0);
    const t0Note = multiTr.items.find((m) => m.kind === 'note' && m.text === 'note-for-t0');
    assert.ok(t0Note && t0Note.runId === t0RunId, 'note must bind to target task runId');

    // One-click Demo Mode tool must seed a 3-engine Swarm showcase
    const demoRes = await rpc('tools/call', { name: 'bridge_seed_demo', arguments: {} });
    assert.equal(demoRes.result.structuredContent.missionId, 'demo-multi-engine-swarm');
    const demoState = await rpc('tools/call', {
      name: 'bridge_get_state',
      arguments: { missionId: 'demo-multi-engine-swarm', sinceLine: 0 },
    });
    assert.equal(demoState.result.structuredContent.state.workers.length, 3);
    assert.ok(demoState.result.structuredContent.transcriptTotal >= 4);

    console.log('[PASS] MCP server stdio handshake, ui:// resource, plan, strict missionId, note routing, Demo seed & reopen sync');
  } finally {
    srv.kill();
  }
}

async function testV111Fixes() {
  // B1 & B2 & B3: Codex CLI spawn args (--effort capability, approval_policy="never", strict --sandbox, -C on exec only)
  const fakeDet = { installed: true, binPath: 'C:\\fake\\codex.exe', source: 'custom' };
  const modernSpec = buildCodexSpawnSpec({
    detected: fakeDet,
    permissionMode: 'read-only',
    approvalPolicy: 'never',
    model: 'default',
    reasoningEffort: 'medium',
    cwd: 'C:\\work\\repo',
    capabilities: { supportsEffortFlag: true, supportsCdFlag: true, supportsConfigFlag: true },
  });
  assert.ok(modernSpec.args.includes('--effort') && modernSpec.args.includes('medium'), 'B1: modern CLI uses --effort');
  assert.ok(!modernSpec.args.some((a) => a.includes('model_reasoning_effort=')), 'B1: must not emit deprecated config key');
  assert.ok(modernSpec.args.includes('--config') && modernSpec.args.includes('approval_policy="never"'), 'B2: explicit approval_policy');
  assert.ok(modernSpec.args.includes('--sandbox') && modernSpec.args.includes('read-only'), 'B2/B3: preserve read-only sandbox');
  assert.ok(!modernSpec.args.includes('--dangerously-bypass-approvals-and-sandbox'), 'B2/B3: never bypass sandbox');
  assert.ok(modernSpec.args.includes('-C') && modernSpec.args.includes('C:\\work\\repo'), 'B3: pass -C on fresh exec');

  const legacySpec = buildCodexSpawnSpec({
    detected: fakeDet,
    permissionMode: 'read-only',
    reasoningEffort: 'high',
    sessionId: '01a2c0d9-767f-7ad2-98d8-e9d619776532',
    cwd: 'C:\\work\\repo',
    capabilities: { supportsEffortFlag: false, supportsCdFlag: true, supportsConfigFlag: true },
  });
  assert.ok(legacySpec.args.includes('resume'), 'B3: resume subcommand');
  assert.ok(!legacySpec.args.includes('-C'), 'B3: resume must not pass -C');
  assert.ok(legacySpec.args.includes('model_reasoning_effort=high'), 'B1: legacy fallback preserved');

  const diag = formatCodexRuntimeDiagnostics('orchestrator_helper_exit_nonzero', {
    timedOut: true,
    sessionId: 'sid-1234',
    permissionMode: 'read-only',
  });
  assert.ok(diag.includes('NOT relaxed') && diag.includes('--session-id sid-1234'), 'B3: sandbox & resume hint');

  // B4: resolveDshRuntime discovers Electron app from extra/custom install dir
  const fakeDshDir = path.join(tmpDir, 'custom-dsh');
  fs.mkdirSync(path.join(fakeDshDir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(fakeDshDir, 'DeepSeek Harness.exe'), 'stub');
  fs.writeFileSync(path.join(fakeDshDir, 'resources', 'app.asar'), 'stub');
  const rt = resolveDshRuntime({ env: {}, extraInstallDirs: [fakeDshDir] });
  assert.equal(rt.mode, 'electron-node');
  assert.equal(rt.exe, path.join(fakeDshDir, 'DeepSeek Harness.exe'));

  // B5: Multi-worker aggregation keeps error while mission active, switches to partial-done once Antigravity marks done
  const b5Mission = 'b5-partial-mission';
  readMissionState(tmpDir, b5Mission);
  updateWorkerState(tmpDir, b5Mission, 'wb-pilot', (w) => {
    w.label = 'WB-Pilot';
    w.status = 'done';
    w.model = 'deepseek-v4.1-flash';
    return w;
  });
  updateWorkerState(tmpDir, b5Mission, 'fault-probe', (w) => {
    w.label = 'Fault-Probe';
    w.status = 'error';
    w.model = 'nonexistent-model';
    return w;
  });
  updateMissionState(tmpDir, b5Mission, (st) => {
    st.agents.antigravity.status = 'working';
    return st;
  });
  const whileWorking = readMissionState(tmpDir, b5Mission);
  assert.equal(whileWorking.agents.dsh.status, 'error', 'B5: active mission with failed worker must stay error');
  assert.equal(whileWorking.link.direction, 'error');

  updateMissionState(tmpDir, b5Mission, (st) => {
    st.agents.antigravity.status = 'done';
    return st;
  });
  const afterDone = readMissionState(tmpDir, b5Mission);
  assert.equal(afterDone.agents.dsh.status, 'done', 'B5: finalized mission with successful peers clears global red lock');
  assert.equal(afterDone.link.direction, 'idle');
  assert.ok(afterDone.link.label.includes('1 路已交付') && afterDone.link.label.includes('1 路异常'));
  assert.equal(afterDone.workers.find((w) => w.workerId === 'fault-probe').status, 'error', 'B5: failed worker stays red');

  // B7 & B8: UI resolveModelSprite engine/provider fallback & custom worker label preservation
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'ui', 'app.js'), 'utf8');
  const startIdx = appSrc.indexOf('// 判断是否为有意义的自定义 Worker 标签');
  const endIdx = appSrc.indexOf('// 按模型名与引擎元数据动态更新卡片头像');
  assert.ok(startIdx > 0 && endIdx > startIdx, 'UI helper markers must exist');
  const snippet = appSrc.slice(startIdx, endIdx);
  const ctx = {
    window: {
      __DSH_ASSETS__: {
        dshWaiting: 'dsh-wait.png',
        dshWorking: 'dsh-work.png',
        models: {
          chatgpt: { waiting: 'gpt-wait.png', working: 'gpt-work.png' },
          'chatgpt-alt': { waiting: 'dragon-wait.png', working: 'dragon-work.png' },
          qwen: { waiting: 'qwen-wait.png', working: 'qwen-work.png' },
        },
      },
    },
    avatarOverrides: {},
    normalizeModelOverrideKey: (s) => String(s || '').toLowerCase(),
    stripProviderPrefix: (s) => String(s || '').split('::').pop(),
    isQuotaDepleted: () => false,
  };
  vm.runInNewContext(snippet, ctx);

  // B7: Codex with model="default" must get chatgpt sprite (not fallback dsh Big Fish)
  const codexSprite = ctx.resolveModelSprite('default', { engine: 'codex', provider: 'codex-cli' });
  assert.equal(codexSprite.waiting, 'gpt-wait.png', 'B7: Codex default model uses chatgpt avatar');
  ctx.isQuotaDepleted = () => true;
  const dragonSprite = ctx.resolveModelSprite('default', { engine: 'codex', provider: 'codex-cli' });
  assert.equal(dragonSprite.waiting, 'dragon-wait.png', 'B7: Codex default model still triggers 0% quota Dragon Girl');
  const providerSprite = ctx.resolveModelSprite('custom-alias', { engine: 'api', provider: 'dashscope' });
  assert.equal(providerSprite.waiting, 'qwen-wait.png', 'B7: provider fallback works');

  // B8: Custom worker labels must not be overwritten by DSH-DeepSeek / Codex
  assert.equal(ctx.inferAgentDisplayName('deepseek-v4.1-flash', 'WB-Pilot', 'dsh'), 'WB-Pilot');
  assert.equal(ctx.inferAgentDisplayName('deepseek-v4.1-flash', 'WB-Batch', 'dsh'), 'WB-Batch');
  assert.equal(ctx.inferAgentDisplayName('default', 'Codex-Review', 'codex'), 'Codex-Review');
  assert.equal(ctx.inferAgentDisplayName('deepseek-v4.1-flash', 'DSH', 'dsh'), 'DSH-DeepSeek');
  assert.equal(ctx.inferAgentDisplayName('default', 'Codex', 'codex'), 'Codex');

  console.log('[PASS] v1.1.1 B1-B8 fixes (Codex args/sandbox, DSH registry/custom path, partial-done state, avatar fallback & custom labels)');
}

try {
  await testRunnerStreaming();
  await testMcpServer();
  await testV111Fixes();
  console.log('ALL SELFTESTS PASSED');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
