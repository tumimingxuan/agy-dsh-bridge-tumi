import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDefaultState, readMissionState, readTranscriptIncremental, writeMissionState } from '../src/store.mjs';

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

    console.log('[PASS] MCP server stdio handshake, ui:// resource, plan, strict missionId, note routing & reopen sync');
  } finally {
    srv.kill();
  }
}

try {
  await testRunnerStreaming();
  await testMcpServer();
  console.log('ALL SELFTESTS PASSED');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
