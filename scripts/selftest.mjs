import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
const execFileAsync = promisify(execFile);
import {
  buildCodexSpawnSpec,
  formatCodexRuntimeDiagnostics,
  runOpenAiApiEngine,
} from '../src/engines.mjs';
import { resolveDshRuntime } from '../src/runner.mjs';
import {
  appendTranscript,
  createDefaultState,
  isPidAlive,
  missionDir,
  readMissionState,
  readTranscriptIncremental,
  updateMissionState,
  updateWorkerState,
  writeMissionState,
  withMissionLock,
  missionStateLockPath,
  tryAcquireProcessLock,
} from '../src/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-bridge-selftest-'));

function testRunnerEntry() {
  const src = path.join(rootDir, 'src');
  const runner = path.join(src, 'runner.mjs');
  const mock = path.join(tmpDir, 'entry-mock.mjs');
  fs.writeFileSync(mock, "console.log(JSON.stringify({type:'final',text:'mock entry reply'}));");
  const run = (entry, id) => {
    const output = execFileSync(process.execPath, [
      entry, '--data-dir', tmpDir, '--mission', id, '--mock-script', mock, '--prompt', 'synthetic entry test', '--json',
    ], { encoding: 'utf8', timeout: 5000 });
    assert.equal(JSON.parse(output).text, 'mock entry reply');
  };
  run(runner, 'entry-real');
  if (process.platform === 'win32') {
    const alias = path.join(tmpDir, 'src-junction');
    fs.symlinkSync(src, alias, 'junction');
    try {
      run(path.join(alias, 'runner.mjs'), 'entry-junction');
    } finally {
      fs.unlinkSync(alias);
    }
  }
  const importer = path.join(tmpDir, 'import-runner.mjs');
  fs.writeFileSync(importer, [
    `import { resolveDshRuntime } from ${JSON.stringify(pathToFileURL(runner).href)};`,
    "console.log(typeof resolveDshRuntime);",
  ].join('\n'));
  assert.equal(execFileSync(process.execPath, [importer], { encoding: 'utf8', timeout: 5000 }).trim(), 'function');
  console.log('[PASS] direct runner entry, Windows junction and safe module import');
}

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
  const progressOnly = path.join(tmpDir, 'codex-progress.mjs');
  fs.writeFileSync(progressOnly, [
    "console.log(JSON.stringify({type:'thread.started',thread_id:'mock-progress'}));",
    "console.log(JSON.stringify({type:'turn.started'}));",
    "console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'synthetic progress'}}));",
  ].join('\n'));
  const incompleteArgs = [
    path.join(rootDir, 'src', 'runner.mjs'), '--engine', 'codex', '--mock-script', progressOnly,
    '--data-dir', tmpDir, '--mission', 'codex-progress', '--prompt', 'synthetic prompt', '--json',
  ];
  await assert.rejects(execFileAsync(process.execPath, incompleteArgs), (err) => {
    const result = JSON.parse(err.stdout);
    return err.code === 1 && !result.ok && /completed turn/.test(result.error);
  });
  assert.ok(readTranscriptIncremental(tmpDir, 'codex-progress').items.every((entry) => entry.kind !== 'reply'));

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

async function testLinkedRunRecovery() {
  const runner = path.join(rootDir, 'src', 'runner.mjs');
  const plan = (id) => writeMissionState(tmpDir, id, {
    ...createDefaultState(id),
    phases: [{ id: 'phase', status: 'pending', tasks: [{ id: 'task', status: 'pending' }] }],
  });
  const task = (id) => readMissionState(tmpDir, id).phases[0].tasks[0];
  const waitFor = async (ready, description) => {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (ready()) return;
      await delay(20);
    }
    assert.fail(description);
  };
  const start = (id, worker, mock, { preload = [], extra = [] } = {}) => {
    const child = spawn(process.execPath, [
      ...preload, runner, '--mock-script', mock, '--data-dir', tmpDir,
      '--mission', id, '--worker', worker, '--phase', 'phase', '--task', 'task',
      '--prompt', 'synthetic recovery test', ...extra,
    ], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    return { child, exited: once(child, 'exit') };
  };
  const fakeWorker = (name) => {
    const script = path.join(tmpDir, name + '.mjs');
    const gate = path.join(tmpDir, name + '.exit');
    fs.writeFileSync(script, [
      "import fs from 'node:fs';",
      "import { setTimeout as delay } from 'node:timers/promises';",
      'const deadline = Date.now() + 15000;',
      'while (Date.now() < deadline && !fs.existsSync(' + JSON.stringify(gate) + ')) await delay(20);',
      'process.exitCode = 1;',
    ].join('\n'));
    return { script, release: () => fs.writeFileSync(gate, '') };
  };
  const old = fakeWorker('old-worker');
  const newer = fakeWorker('new-worker');
  let first, second;
  try {
    plan('retry-race');
    first = start('retry-race', 'old', old.script);
    await waitFor(() => task('retry-race').status === 'in_progress', 'old run did not start');
    const oldId = task('retry-race').runId;
    second = start('retry-race', 'new', newer.script);
    await waitFor(() => task('retry-race').runId !== oldId, 'new run did not acquire task');
    const newId = task('retry-race').runId;
    old.release();
    assert.equal((await first.exited)[0], 1);
    assert.deepEqual([task('retry-race').runId, task('retry-race').status], [newId, 'in_progress']);
    newer.release();
    assert.equal((await second.exited)[0], 1);
    assert.deepEqual([task('retry-race').runId, task('retry-race').status], [newId, 'blocked']);
  } finally {
    old.release();
    newer.release();
    await Promise.all([first?.exited, second?.exited]);
  }

  const orphan = fakeWorker('orphan-worker');
  plan('orphan-run');
  const force = start('orphan-run', 'orphan', orphan.script);
  try {
    await waitFor(() => task('orphan-run').status === 'in_progress', 'orphan run did not start');
    const runId = task('orphan-run').runId;
    force.child.kill('SIGKILL');
    await force.exited;
    const st = readMissionState(tmpDir, 'orphan-run');
    assert.equal(st.runs.find((run) => run.runId === runId).status, 'error');
    assert.deepEqual([task('orphan-run').runId, task('orphan-run').status], [runId, 'blocked']);
    const persisted = JSON.parse(fs.readFileSync(path.join(missionDir(tmpDir, 'orphan-run'), 'state.json')));
    assert.equal(persisted.phases[0].tasks[0].status, 'blocked');
  } finally {
    orphan.release();
    await force.exited;
  }

  const signalPreload = path.join(tmpDir, 'mock-signal.mjs');
  fs.writeFileSync(signalPreload, "process.on('message', () => process.emit('SIGTERM'));");
  const checkStop = async (mode) => {
    const id = 'stop-' + mode;
    const script = path.join(tmpDir, id + '.mjs');
    const marker = path.join(tmpDir, id + '.pid');
    const release = path.join(tmpDir, id + '.release');
    const leaf = path.join(tmpDir, id + '-leaf.mjs');
    fs.writeFileSync(leaf, [
      "import fs from 'node:fs';",
      "import { setTimeout as delay } from 'node:timers/promises';",
      'fs.writeFileSync(' + JSON.stringify(marker) + ', String(process.pid));',
      'const deadline = Date.now() + 15000;',
      'while (Date.now() < deadline && !fs.existsSync(' + JSON.stringify(release) + ')) await delay(20);',
    ].join('\n'));
    fs.writeFileSync(script, [
      "import { spawn } from 'node:child_process';",
      "console.log(JSON.stringify({ type: 'session', sessionId: 'mock-stop-session' }));",
      'spawn(process.execPath, [' + JSON.stringify(leaf) + '], { stdio: "ignore", detached: process.platform === "win32", windowsHide: true });',
      'setTimeout(() => {}, 15000);',
    ].join('\n'));
    plan(id);
    const running = start(id, 'mock', script, {
      preload: ['--import', pathToFileURL(signalPreload).href], extra: ['--timeout', '10'],
    });
    let leafPid;
    try {
      await waitFor(() => fs.existsSync(marker) && readMissionState(tmpDir, id).runs[0]?.sessionId, 'mock tree did not start');
      leafPid = Number(fs.readFileSync(marker, 'utf8'));
      assert.ok(isPidAlive(leafPid));
      if (mode === 'cancel') running.child.send('stop');
      const [code] = await running.exited;
      const st = readMissionState(tmpDir, id);
      assert.equal(st.runs[0].status, 'error');
      assert.equal(st.runs[0].sessionId, 'mock-stop-session');
      assert.deepEqual([task(id).runId, task(id).status], [st.runs[0].runId, 'blocked']);
      if (mode === 'cancel') {
        assert.equal(code, 130);
        assert.ok(readTranscriptIncremental(tmpDir, id).items.some((entry) => entry.kind === 'error' && entry.runId === st.runs[0].runId));
      } else {
        assert.equal(code, 124);
        assert.match(st.runs[0].error, /timed out/i);
      }
      if (process.platform === 'win32') {
        await waitFor(() => !isPidAlive(leafPid), mode + ' left a mock descendant alive');
      }
    } finally {
      fs.writeFileSync(release, '');
      if (running.child.exitCode === null && running.child.signalCode === null) running.child.kill();
      await running.exited;
      if (leafPid && process.platform === 'win32') {
        await waitFor(() => !isPidAlive(leafPid), 'mock descendant did not exit after fixture release');
      }
    }
  };
  await checkStop('cancel');
  await checkStop('timeout');
  console.log('[PASS] linked task ownership, orphan recovery, cancellation and timeout');
}

async function testApiStreamTermination() {
  let chunks;
  let jsonResponse;
  let pending;
  let entered;
  const server = http.createServer((req, res) => {
    req.resume();
    if (pending) {
      entered();
      pending.then(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(jsonResponse));
      });
      return;
    }
    if (jsonResponse) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(jsonResponse));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(chunks.map((part) => 'data: ' + (typeof part === 'string' ? part : JSON.stringify(part)) + '\n\n').join(''));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const dataDir = path.join(tmpDir, 'sse-test');
  const sessionId = 'mock-session';
  const run = (onEvent) => runOpenAiApiEngine({ baseUrl, dataDir, sessionId, model: 'mock', prompt: 'mock', onEvent });
  try {
    const partial = { choices: [{ delta: { content: 'partial' } }] };
    chunks = [partial];
    const events = [];
    assert.equal((await run((event) => events.push(event))).exitCode, 1);
    const sessionFile = path.join(dataDir, 'api-sessions', sessionId + '.json');
    assert.ok(!fs.existsSync(sessionFile));
    assert.ok(events.some((event) => event.type === 'error' && /finish_reason/.test(event.message)));
    assert.ok(events.every((event) => event.type !== 'final'));
    chunks = [partial, { choices: [{ delta: {}, finish_reason: 'stop' }] }, { usage: { total_tokens: 11 } }];
    assert.equal((await run(() => {})).exitCode, 0);
    chunks = [partial, { choices: [{ delta: {}, finish_reason: '' }] }, '[DONE]'];
    assert.equal((await run(() => {})).exitCode, 0);
    const history = fs.readFileSync(sessionFile, 'utf8');
    const invalidFrames = [null, false, 7, '"not a data object"', [], '{broken'];
    for (const [tail, expected] of [
      [['[DONE]'], /no deliverable text/],
      [[partial], /ended before/],
      [[{ error: { message: 'synthetic SSE refusal' } }, '[DONE]'], /synthetic SSE refusal/],
    ]) {
      chunks = [...invalidFrames, ...tail];
      const seen = [];
      assert.equal((await run((event) => seen.push(event))).exitCode, 1);
      assert.ok(seen.some((event) => event.type === 'error' && expected.test(event.message)));
      assert.ok(seen.every((event) => event.type !== 'final'));
      assert.equal(fs.readFileSync(sessionFile, 'utf8'), history);
    }
    for (const finishReason of ['error', 'content_filter', 'length', 'tool_calls']) {
      const failedEvents = [];
      chunks = [partial, { choices: [{ delta: {}, finish_reason: finishReason }] }, '[DONE]'];
      assert.equal((await run((event) => failedEvents.push(event))).exitCode, 1);
      assert.ok(failedEvents.some((event) => event.type === 'error' && event.message.includes(finishReason)));
      assert.ok(failedEvents.every((event) => event.type !== 'final'));
      assert.equal(fs.readFileSync(sessionFile, 'utf8'), history);
    }
    chunks = [partial, { error: { message: 'Mock provider error' } }, '[DONE]'];
    assert.equal((await run(() => {})).exitCode, 1);
    assert.equal(fs.readFileSync(sessionFile, 'utf8'), history);
    chunks = [partial];
    assert.equal((await run(() => {})).exitCode, 1);
    assert.equal(fs.readFileSync(sessionFile, 'utf8'), history);
    for (const content of [null, '', '  ', undefined]) {
      chunks = [{ choices: [{ delta: { content }, finish_reason: 'end_turn' }] }, '[DONE]'];
      assert.equal((await run(() => {})).exitCode, 1);
      jsonResponse = { choices: [{ message: { content }, finish_reason: 'stop' }] };
      assert.equal((await run(() => {})).exitCode, 1);
      jsonResponse = null;
      assert.equal(fs.readFileSync(sessionFile, 'utf8'), history);
    }
    jsonResponse = { error: { message: 'fake HTTP 200 error' }, choices: [{ message: { content: 'decoy' } }] };
    assert.equal((await run(() => {})).exitCode, 1);
    for (const reason of ['error', 'content_filter', 'length']) {
      jsonResponse = { choices: [{ message: { content: 'visible partial' }, finish_reason: reason }] };
      const visible = [];
      const failed = await run((event) => visible.push(event));
      assert.equal(failed.exitCode, 1);
      if (reason === 'length') {
        assert.equal(failed.partial, true);
        assert.ok(visible.some((event) => event.type === 'text' && event.text === 'visible partial'));
      }
      assert.equal(fs.readFileSync(sessionFile, 'utf8'), history);
    }
    let release;
    pending = new Promise((resolve) => { release = resolve; });
    const started = new Promise((resolve) => { entered = resolve; });
    jsonResponse = { choices: [{ message: { content: 'confirmed' }, finish_reason: 'end_turn' }] };
    const active = run(() => {});
    await started;
    try {
      const conflict = [];
      assert.equal((await run((event) => conflict.push(event))).exitCode, 1);
      assert.ok(conflict.some((event) => /session is busy/.test(event.message || '')));
      assert.equal(fs.readFileSync(sessionFile, 'utf8'), history);
    } finally {
      release();
    }
    assert.equal((await active).exitCode, 0);
    assert.equal(JSON.parse(fs.readFileSync(sessionFile)).at(-1).content, 'confirmed');
    pending = null;
    jsonResponse = null;
    chunks = [...invalidFrames, { choices: [{ delta: { content: 'confirmed stream' }, finish_reason: 'end_turn' }] }];
    assert.equal((await run(() => {})).exitCode, 0);
    const confirmed = fs.readFileSync(sessionFile, 'utf8');
    assert.equal(JSON.parse(confirmed).at(-1).content, 'confirmed stream');
    const renameSync = fs.renameSync;
    try {
      fs.renameSync = (from, to) => {
        if (to === sessionFile) throw Object.assign(new Error('synthetic atomic replace failure'), { code: 'EPERM' });
        return renameSync(from, to);
      };
      await assert.rejects(run(() => {}), /synthetic atomic replace failure/);
    } finally {
      fs.renameSync = renameSync;
    }
    assert.equal(fs.readFileSync(sessionFile, 'utf8'), confirmed);

    for (const format of ['json', 'sse']) {
      const mission = 'partial-' + format;
      const partialText = 'synthetic text retained for retry';
      jsonResponse = format === 'json'
        ? { choices: [{ message: { content: partialText }, finish_reason: 'length' }] } : null;
      chunks = [{ choices: [{ delta: { content: partialText }, finish_reason: 'length' }] }, '[DONE]'];
      const cli = [
        path.join(rootDir, 'src', 'runner.mjs'), '--engine', 'api', '--data-dir', tmpDir,
        '--mission', mission, '--base-url', baseUrl, '--model', 'mock', '--session-id', mission,
        '--prompt', 'synthetic prompt', '--json',
      ];
      await assert.rejects(execFileAsync(process.execPath, cli), (err) => {
        const result = JSON.parse(err.stdout);
        return err.code === 1 && !result.ok && result.exitCode === 1 &&
          result.partial === true && result.text === partialText;
      });
      const items = readTranscriptIncremental(tmpDir, mission).items;
      assert.ok(items.some((entry) => entry.kind === 'error' && entry.meta?.partial && entry.text.includes(partialText)));
      assert.ok(items.every((entry) => entry.kind !== 'reply'));
      assert.ok(!fs.existsSync(path.join(tmpDir, 'api-sessions', mission + '.json')));
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  console.log('[PASS] SSE finish_reason compatibility and truncated-session handling');
}

function testLiveMissionLock() {
  const lock = missionStateLockPath(tmpDir, 'aged-lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const held = JSON.stringify({ pid: process.pid, ts: Date.now() - 120_000, token: 'live-owner' });
  fs.writeFileSync(lock, held);
  const past = new Date(Date.now() - 120_000);
  fs.utimesSync(lock, past, past);
  assert.throws(() => withMissionLock(tmpDir, 'aged-lock', () => assert.fail('stole active lock'), { timeoutMs: 40 }), /Timed out/);
  assert.equal(fs.readFileSync(lock, 'utf8'), held);
  fs.unlinkSync(lock);
  const release = tryAcquireProcessLock(lock);
  assert.equal(JSON.parse(fs.readFileSync(lock)).pid, process.pid);
  fs.unlinkSync(lock);
  fs.writeFileSync(lock, held);
  release();
  assert.equal(fs.readFileSync(lock, 'utf8'), held);
  fs.unlinkSync(lock);
  console.log('[PASS] aged mission lock remains owned by its live holder');
}

async function testUiPollingErrors() {
  const source = fs.readFileSync(path.join(rootDir, 'src', 'ui', 'app.js'), 'utf8');
  const syncState = source.slice(source.indexOf('async function syncState('), source.indexOf('async function refreshQuota('));
  const state = { missionId: 'mock', syncSeq: 0, transcriptTotal: 10, transcript: [{ text: 'old' }] };
  const el = { liveBadge: { dataset: {} }, brandDot: { dataset: {} } };
  let response = { isError: true, content: [{ type: 'text', text: 'Mock mission unavailable' }] };
  let args;
  const app = { callServerTool: async (request) => { args = request.arguments; return response; } };
  const composer = source.slice(source.indexOf('function canOperateOnMission('), source.indexOf('async function handleSendFollowup('));
  const context = { state, el, app, renderAll() {}, console };
  const poll = vm.runInNewContext(syncState + composer + '\nsyncState', context);
  await poll();
  assert.equal(el.liveBadge.dataset.state, 'error');
  assert.equal(el.liveBadge.textContent, 'Mock mission unavailable');
  assert.equal(state.transcriptTotal, 10);
  const transcriptDelta = [{ index: 0, text: 'new' }, { index: 1, text: 'also new' }];
  response = { structuredContent: {
    missionId: 'mock', state: {}, transcriptTotal: 2, transcriptDelta, transcriptCursor: 'shorter',
  } };
  await poll();
  assert.equal(state.syncError, '');
  assert.deepEqual(state.transcript, transcriptDelta);
  assert.equal(state.transcriptTotal, 2);
  const replacement = [{ index: 0, text: 'rewritten' }, { index: 1, text: 'replaced' }];
  response = { structuredContent: {
    missionId: 'mock', state: {}, transcriptTotal: 2, transcriptDelta: replacement,
    transcriptCursor: 'rewritten', transcriptReset: true,
  } };
  await poll();
  assert.equal(args.sinceLine, 2);
  assert.equal(args.transcriptCursor, 'shorter');
  assert.deepEqual(state.transcript, replacement);
  assert.equal(state.transcriptCursor, 'rewritten');
  response = { structuredContent: {
    missionId: 'mock', state: {}, transcriptTotal: 3, transcriptDelta: [{ index: 2, text: 'append' }],
    transcriptCursor: 'appended', transcriptReset: false,
  } };
  await poll();
  assert.equal(args.transcriptCursor, 'rewritten');
  assert.deepEqual(state.transcript.map((entry) => entry.text), ['rewritten', 'replaced', 'append']);
  console.log('[PASS] UI business error, transcript replacement and incremental append');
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
    const resetTranscript = await rpc('tools/call', {
      name: 'bridge_get_state',
      arguments: { missionId: 'test-mission', sinceLine: 10000 },
    });
    assert.deepEqual(
      resetTranscript.result.structuredContent.transcriptDelta,
      stateRes.result.structuredContent.transcriptDelta
    );
    const missingState = await rpc('tools/call', {
      name: 'bridge_get_state',
      arguments: { missionId: 'missing-mission' },
    });
    assert.equal(missingState.result.isError, true);
    assert.equal(missingState.result.structuredContent.errorCode, 'MISSION_NOT_FOUND');

    const phaseOwner = 'phase-owner';
    const setPlan = (missionId, phases) => rpc('tools/call', {
      name: 'bridge_set_plan', arguments: { missionId, phases },
    });
    const getState = async (missionId) => (await rpc('tools/call', {
      name: 'bridge_get_state', arguments: { missionId, sinceLine: 0 },
    })).result.structuredContent;
    const phase = { id: 'standalone', title: 'Original', status: 'in_progress', tasks: [] };
    await setPlan(phaseOwner, [phase]);
    updateMissionState(tmpDir, phaseOwner, (st) => {
      st.phases[0].runId = 'current-phase';
      return st;
    });
    await setPlan(phaseOwner, [{ ...phase, title: 'Updated' }]);
    const staleReview = await rpc('tools/call', {
      name: 'bridge_update_status',
      arguments: { missionId: phaseOwner, phaseId: phase.id, runId: 'old-phase', status: 'done', note: 'stale note' },
    });
    assert.equal(staleReview.result.isError, true);
    const phaseView = await getState(phaseOwner);
    assert.deepEqual([phaseView.state.phases[0].runId, phaseView.state.phases[0].status], ['current-phase', 'in_progress']);
    assert.ok(phaseView.transcriptDelta.every((entry) => entry.text !== 'stale note'));

    const legacy = 'mixed-legacy';
    writeMissionState(tmpDir, legacy, {
      ...createDefaultState(legacy),
      phases: [{ id: 'phase', status: 'in_progress', tasks: [{ id: 'old', status: 'in_progress', runId: 'legacy-run' }] }],
      runs: [{ runId: 'legacy-run', status: 'running', startedAt: new Date(Date.now() - 120_000).toISOString(), liveStreamText: 'stale' }],
    });
    updateWorkerState(tmpDir, legacy, 'modern', (worker) => ({
      ...worker, status: 'done', runs: [{ runId: 'modern-run', status: 'done' }],
    }));
    for (let read = 0; read < 2; read++) {
      const snapshot = await getState(legacy);
      assert.equal(snapshot.state.runs.find((run) => run.runId === 'legacy-run').status, 'error');
      assert.equal(snapshot.state.runs.find((run) => run.runId === 'modern-run').status, 'done');
      assert.equal(snapshot.state.phases[0].tasks[0].status, 'blocked');
      assert.equal(snapshot.transcriptDelta.filter((entry) => entry.runId === 'legacy-run' && entry.kind === 'error').length, 1);
    }

    const duplicate = 'duplicate-dispatch';
    await setPlan(duplicate, ['one', 'two'].map((id) => ({
      id, title: id, tasks: [{ id: 'same', title: 'Same ID', status: 'pending' }],
    })));
    const beforeDuplicate = await getState(duplicate);
    const argv = [path.join(rootDir, 'src', 'runner.mjs'), '--data-dir', tmpDir, '--mission', duplicate,
      '--task', 'same', '--mock-script', path.join(tmpDir, 'entry-mock.mjs'), '--prompt', 'synthetic dispatch'];
    await assert.rejects(execFileAsync(process.execPath, argv), /exactly one phase/);
    const afterDuplicate = await getState(duplicate);
    assert.deepEqual(afterDuplicate.state.phases, beforeDuplicate.state.phases);
    assert.deepEqual(afterDuplicate.transcriptDelta, beforeDuplicate.transcriptDelta);
    assert.deepEqual(afterDuplicate.state.runs, []);

    const logMission = 'transcript-rewrite';
    writeMissionState(tmpDir, logMission, createDefaultState(logMission));
    const logFile = path.join(missionDir(tmpDir, logMission), 'transcript.jsonl');
    const tail = { id: 'shared-tail', text: 'shared tail', time: '2000-01-01T00:00:00.000Z' };
    const rewrite = (id, extra = false) => {
      fs.writeFileSync(logFile, '');
      appendTranscript(tmpDir, logMission, { id, text: id });
      appendTranscript(tmpDir, logMission, tail);
      if (extra) appendTranscript(tmpDir, logMission, { id: 'extra', text: 'extra' });
    };
    const getLog = async (prev) => (await rpc('tools/call', {
      name: 'bridge_get_state',
      arguments: {
        missionId: logMission,
        sinceLine: prev?.transcriptTotal || 0,
        transcriptCursor: prev?.transcriptCursor,
      },
    })).result.structuredContent;
    rewrite('old-first');
    const oldLog = await getLog();
    assert.equal(oldLog.transcriptTotal, 2);
    assert.ok(oldLog.transcriptCursor);
    rewrite('equal-first');
    const equalLog = await getLog(oldLog);
    assert.equal(equalLog.transcriptReset, true);
    assert.deepEqual(equalLog.transcriptDelta.map((line) => line.id), ['equal-first', 'shared-tail']);
    rewrite('longer-first', true);
    const longerLog = await getLog(equalLog);
    assert.equal(longerLog.transcriptReset, true);
    assert.deepEqual(longerLog.transcriptDelta.map((line) => line.id), ['longer-first', 'shared-tail', 'extra']);
    const noChange = await getLog(longerLog);
    assert.equal(noChange.transcriptReset, false);
    assert.equal(noChange.transcriptCursor, longerLog.transcriptCursor);
    assert.deepEqual(noChange.transcriptDelta, []);
    appendTranscript(tmpDir, logMission, { id: 'appended', text: 'appended' });
    const appended = await getLog(longerLog);
    assert.equal(appended.transcriptReset, false);
    assert.deepEqual(appended.transcriptDelta.map((line) => line.id), ['appended']);
    const legacyLog = await getLog({ transcriptTotal: 3 });
    assert.deepEqual(legacyLog.transcriptDelta, appended.transcriptDelta);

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

    console.log('[PASS] MCP handshake, UI resource, plan, missionId, note routing, demo and transcript cursors');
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
  testLiveMissionLock();
  testRunnerEntry();
  await testRunnerStreaming();
  await testLinkedRunRecovery();
  await testApiStreamTermination();
  await testUiPollingErrors();
  await testMcpServer();
  await testV111Fixes();
  console.log('ALL SELFTESTS PASSED');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
