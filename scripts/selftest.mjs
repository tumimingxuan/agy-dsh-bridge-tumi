import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { StringDecoder } from 'node:string_decoder';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
const execFileAsync = promisify(execFile);
import {
  buildCodexSpawnSpec,
  formatCodexRuntimeDiagnostics,
  runOpenAiApiEngine,
} from '../src/engines.mjs';
import { resolveDshRuntime } from '../src/runner.mjs';
import { readCleanupEvidence } from '../src/cleanup-evidence.mjs';
import { denyFixtureTermination, taskkillAccessDenied } from './windows-stop-diagnostic.mjs';
import { testApiConnections, testCliConnections, testCurrentRoutes } from './connection-test.mjs';
import { BrowserReportError, testBrowserFailureReporting, testConnectionBrowser } from './connection-browser-test.mjs';
import { testHeadlessPanel } from './headless-panel-test.mjs';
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
  workerFilePath,
  missionStateLockPath,
  tryAcquireProcessLock,
} from '../src/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
function createEntryMock(tmpDir) {
  const mock = path.join(tmpDir, 'entry-mock.mjs');
  fs.writeFileSync(mock, "console.log(JSON.stringify({type:'final',text:'mock entry reply'}));");
  return mock;
}

function testRunnerEntry(tmpDir) {
  const src = path.join(rootDir, 'src');
  const runner = path.join(src, 'runner.mjs');
  const mock = createEntryMock(tmpDir);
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

function createStreamingMock(tmpDir) {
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

  return mockPath;
}

function testRunnerStreaming(tmpDir) {
  const mockPath = createStreamingMock(tmpDir);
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

}

async function testParallelWorkers(tmpDir) {
  const mockPath = createStreamingMock(tmpDir);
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

  const workerResults = await Promise.allSettled(
    taskList.map((t, idx) =>
      runWorker(`w${idx}`, `@worker-${idx}`, idx % 2 === 0 ? 'gpt-6.2-sol' : 'DeepSeek V4.1 Flash', t.id)
    )
  );
  assert.equal(workerResults.length, 8);
  const failures = workerResults.filter((result) => result.status === 'rejected');
  if (failures.length) throw new AggregateError(failures.map((result) => result.reason), 'parallel worker checks failed');
  const multiSt = readMissionState(tmpDir, 'multi-mission');
  assert.equal(multiSt.workers.length, 8);
  assert.equal(multiSt.runs.length, 8);
  for (const t of multiSt.phases[0].tasks) {
    const matchedRun = multiSt.runs.find((r) => r.runId === t.runId && r.taskId === t.id);
    assert.ok(matchedRun, `missing run link for task ${t.id}`);
  }
  console.log('[PASS] parallel 8-worker zero-race concurrency & task/run link preservation');

}

function testStateWorker(tmpDir) {
  const mockPath = createStreamingMock(tmpDir);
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

}

function testStreamError(tmpDir) {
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

function testCodexEvents(tmpDir) {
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
}

async function testCodexIncomplete(tmpDir) {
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

}

async function testApiStreaming(tmpDir) {
  // Legacy anonymous OpenAI-compatible API SSE streaming test
  const apiSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c.toString('utf8')));
    req.on('end', () => {
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization, undefined);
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

async function testLinkedRunRecovery(tmpDir) {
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

  console.log('[PASS] linked task ownership and orphan recovery');
}

const stopMarker = 'SYNTH_PRIVATE_cleanup_';
const stopCases = [
  { id: 'stop-cancel', cancel: true, reason: 'windows_tree_stopped', status: 'confirmed' },
  { id: 'stop-timeout', cancel: false, reason: 'windows_tree_stopped', status: 'confirmed' },
  ...(process.platform === 'win32' ? [
    { id: 'stop-denied', cancel: true, fault: 'denied', reason: 'tree_stop_rejected', status: 'failed' },
    { id: 'stop-denied-timeout', cancel: false, fault: 'denied', reason: 'tree_stop_rejected', status: 'failed' },
    { id: 'stop-tool-timeout', cancel: true, fault: 'tool-timeout', reason: 'tree_stop_timeout', status: 'unknown' },
    { id: 'stop-missing-exit', cancel: true, fault: 'missing-exit', reason: 'direct_exit_unobserved', status: 'unknown' },
    { id: 'stop-launch-denied', cancel: true, fault: 'launch-denied', reason: 'tree_stop_denied', status: 'failed' },
  ] : []),
].map((test) => process.platform === 'win32' ? test : { ...test, reason: 'direct_only', status: 'unknown' });

async function waitForFixture(ready, description) {
  for (let attempt = 0; attempt < 250; attempt++) {
    if (ready()) return;
    await delay(20);
  }
  assert.fail(description);
}

function assertStopState(test, state, transcript) {
  const expected = { status: test.status, reason: test.reason };
  const resultCode = test.cancel ? 130 : 124;
  const runs = state.runs.filter((run) => run.workerId === 'target');
  assert.equal(runs.length, 1, test.id + ' must not retry');
  const [run] = runs;
  assert.deepEqual([run.status, run.exitCode, run.sessionId], ['error', resultCode, 'mock-stop-session']);
  assert.deepEqual(run.cleanup, expected);
  assert.equal(run.error, test.cancel ? 'Execution cancelled' : 'Execution timed out after 10s');
  const task = state.phases[0].tasks.find((entry) => entry.id === 'target');
  assert.deepEqual([task.status, task.runId], ['blocked', run.runId]);
  const terminals = transcript.filter((entry) => entry.runId === run.runId && ['reply', 'error'].includes(entry.kind));
  assert.equal(terminals.length, 1, test.id + ' must record exactly one terminal event');
  assert.equal(terminals[0].kind, 'error');
  assert.deepEqual(terminals[0].meta, { exitCode: resultCode, cleanup: expected });
  assert.equal(terminals[0].text, run.error);
  assert.ok(!JSON.stringify({ state, transcript }).includes(stopMarker));
  return run;
}

async function checkStop(tmpDir, test, options) {
  const { id, cancel } = test;
  const realTree = process.platform === 'win32' && !test.fault;
  const fault = realTree ? options.simulation || test.fault : test.fault;
  const dir = path.join(tmpDir, id);
  fs.mkdirSync(dir);
  const leaf = path.join(dir, 'leaf.mjs');
  const mock = path.join(dir, 'target.mjs');
  const bystanderMock = path.join(dir, 'bystander.mjs');
  const preload = path.join(dir, 'preload.mjs');
  const gate = path.join(dir, 'release');
  const targetPidFile = path.join(dir, 'target.pid');
  const leafPidFile = path.join(dir, 'leaf.pid');
  const bystanderPidFile = path.join(dir, 'bystander.pid');
  const attemptsFile = path.join(dir, 'attempts');
  const deniedFile = path.join(dir, 'denied');
  let codePages = fault === 'restricted-zh' ? [936] : [];
  if (realTree && options.restricted && !fault) {
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      const pages = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
        '[Console]::OutputEncoding.CodePage; (Get-WinSystemLocale).TextInfo.OEMCodePage; (Get-WinSystemLocale).TextInfo.ANSICodePage'],
      { windowsHide: true, encoding: 'ascii', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
      codePages = pages.trim().split(/\s+/).filter((page) => /^\d{2,5}$/.test(page)).map(Number);
    } catch { /* Unavailable code page metadata leaves UTF-8 and BOM decoding. */ }
  }
  const fixtureWait = `
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline && !fs.existsSync(${JSON.stringify(gate)})) await delay(20);
  `;
  const fixtureImports = `
    import fs from 'node:fs';
    import { setTimeout as delay } from 'node:timers/promises';
  `;
  for (const [script, marker] of [[leaf, leafPidFile], [bystanderMock, bystanderPidFile]]) {
    fs.writeFileSync(script, `${fixtureImports}
      fs.writeFileSync(${JSON.stringify(marker)}, String(process.pid));
      ${fixtureWait}
      console.log(JSON.stringify({ type: 'final', text: 'fixture released' }));
    `);
  }
  fs.writeFileSync(mock, `${fixtureImports}
    import { spawn } from 'node:child_process';
    fs.writeFileSync(${JSON.stringify(targetPidFile)}, String(process.pid));
    spawn(process.execPath, [${JSON.stringify(leaf)}], {
      stdio: ${JSON.stringify(fault === 'denied' && !cancel ? 'inherit' : 'ignore')},
      windowsHide: true, detached: process.platform === 'win32',
    });
    console.error(${JSON.stringify(`"C:\\synthetic path\\${stopMarker}command.exe" --workdir "C:\\${stopMarker}path" --token ${stopMarker}credential`)});
    console.log(JSON.stringify({ type: 'session', sessionId: 'mock-stop-session' }));
    ${fixtureWait}
  `);
  fs.writeFileSync(preload, `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import path from 'node:path';
    import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { taskkillAccessDenied } from ${JSON.stringify(new URL('./windows-stop-diagnostic.mjs', import.meta.url).href)};
    const spawn = cp.spawn;
    const recordDenial = (utility) => {
      const chunks = [];
      let length = 0;
      utility.stderr.on('data', (chunk) => {
        length += chunk.length;
        if (length <= 8192) chunks.push(chunk);
      });
      utility.stderr.on('end', () => {
        if (length <= 8192 && taskkillAccessDenied(Buffer.concat(chunks), ${JSON.stringify(codePages)})) {
          fs.writeFileSync(${JSON.stringify(deniedFile)}, '');
        }
      });
      return utility;
    };
    cp.spawn = (file, args, options) => {
      if (path.basename(file).toLowerCase() !== 'taskkill.exe') return spawn(file, args, options);
      const target = fs.readFileSync(${JSON.stringify(targetPidFile)}, 'utf8');
      assert.deepEqual(args, ['/PID', target, '/T', '/F']);
      assert.equal(options.stdio, 'ignore');
      fs.appendFileSync(${JSON.stringify(attemptsFile)}, 'attempt\\n');
      switch (${JSON.stringify(fault)}) {
        case 'denied':
          return spawn(process.execPath, ['-e', 'console.error(process.argv[1]); process.exit(1)', ${JSON.stringify('Access is denied ' + stopMarker)}], options);
        case 'restricted':
        case 'restricted-zh':
        case 'unexpected':
          return recordDenial(spawn(process.execPath, ['-e',
            'process.stderr.write(Buffer.from(process.argv[1], "hex")); process.exitCode = 1',
            ${JSON.stringify(fault === 'restricted-zh' ? 'b4edcef33a20bedcbef8b7c3ceca' :
              Buffer.from(fault === 'restricted' ? 'ERROR: Access is denied.' : 'Reason: unknown failure').toString('hex'))}],
          { ...options, stdio: ['ignore', 'ignore', 'pipe'] }));
        case 'tool-timeout':
          return spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], options);
        case 'missing-exit':
          return spawn(process.execPath, ['-e', 'process.exit(0)'], options);
        case 'launch-denied':
          throw Object.assign(new Error(${JSON.stringify(stopMarker)}), { code: 'EACCES' });
        default:
          return ${realTree && options.restricted} ?
            recordDenial(spawn(file, args, { ...options, stdio: ['ignore', 'ignore', 'pipe'] })) :
            spawn(file, args, options);
      }
    };
    syncBuiltinESMExports();
    process.on('message', () => process.emit('SIGTERM'));
  `);
  writeMissionState(tmpDir, id, {
    ...createDefaultState(id),
    phases: [{ id: 'phase', tasks: ['target', 'bystander'].map((taskId) => ({ id: taskId, status: 'pending' })) }],
  });

  const start = (worker, script, nodeArgs, timeout) => {
    const child = spawn(process.execPath, [
      ...nodeArgs, path.join(rootDir, 'src', 'runner.mjs'), '--mock-script', script, '--data-dir', tmpDir,
      '--mission', id, '--worker', worker, '--phase', 'phase', '--task', worker,
      '--prompt', 'synthetic stop test', '--timeout', String(timeout), '--json',
    ], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
    const result = { child, closed: once(child, 'close'), stdout: '', stderr: '' };
    for (const channel of ['stdout', 'stderr']) {
      child[channel].setEncoding('utf8').on('data', (chunk) => { result[channel] += chunk; });
    }
    return result;
  };

  const bystander = start('bystander', bystanderMock, [], 25);
  const target = start('target', mock, ['--import', pathToFileURL(preload).href], 10);
  const started = Date.now();
  const pids = () => [targetPidFile, leafPidFile, bystanderPidFile]
    .map((marker) => fs.existsSync(marker) ? Number(fs.readFileSync(marker, 'utf8')) : null);
  try {
    await waitForFixture(() => {
      assert.equal(target.child.exitCode, null, id + ' target exited before fixture startup: ' + target.stderr);
      return pids().every(Boolean) && readMissionState(tmpDir, id).runs
        .some((run) => run.sessionId === 'mock-stop-session');
    }, id + ' mock tree did not start');
    const [directPid, leafPid, bystanderPid] = pids();
    assert.ok(pids().every(isPidAlive));
    const before = readMissionState(tmpDir, id).phases[0].tasks.find((task) => task.id === 'bystander');
    const stopStarted = cancel ? Date.now() : started + 10000;
    if (cancel) {
      target.child.send('stop');
      if (fault === 'tool-timeout') target.child.send('stop again');
    }
    const [code] = await target.closed;
    const elapsed = Date.now() - stopStarted;
    assert.ok(elapsed < 6000, id + ' must stop even when descendant stdio is open');
    assert.equal(code, cancel ? 130 : 124);
    assert.ok(!target.stdout.includes(stopMarker) && !target.stderr.includes(stopMarker));
    const cli = JSON.parse(target.stdout);
    const limited = realTree && options.restricted &&
      (cli.cleanup?.reason === 'tree_stop_denied' ||
        (cli.cleanup?.reason === 'tree_stop_rejected' && fs.existsSync(deniedFile)));
    const expected = limited ? { ...test, status: 'failed', reason: cli.cleanup.reason } : test;
    assert.deepEqual(cli.cleanup, { status: expected.status, reason: expected.reason });
    assert.equal(cli.exitCode, code);

    const state = readMissionState(tmpDir, id);
    const transcript = readTranscriptIncremental(tmpDir, id).items;
    const run = assertStopState(expected, state, transcript);
    assert.deepEqual(state.phases[0].tasks.find((task) => task.id === 'bystander'), before);
    assert.equal(before.status, 'in_progress');
    assert.ok(isPidAlive(bystander.child.pid) && isPidAlive(bystanderPid));
    await waitForFixture(() => !isPidAlive(directPid), id + ' direct child is alive');
    if (expected.status === 'confirmed') {
      await waitForFixture(() => !isPidAlive(leafPid), id + ' confirmed but descendant is alive');
    } else if (!limited) {
      assert.ok(isPidAlive(leafPid), id + ' direct fallback should only end the direct child');
    }
    const descendant = isPidAlive(leafPid) ? 'alive' : 'exited';
    if (process.platform === 'win32') assert.equal(fs.readFileSync(attemptsFile, 'utf8'), 'attempt\n');

    const persisted = JSON.parse(fs.readFileSync(workerFilePath(tmpDir, id, 'target'), 'utf8'));
    assert.deepEqual(persisted.runs[0].cleanup, run.cleanup);
    assert.equal(persisted.pid, null);
    const folder = missionDir(tmpDir, id);
    for (const name of ['state.json', 'transcript.jsonl']) {
      assert.ok(!fs.readFileSync(path.join(folder, name), 'utf8').includes(stopMarker));
    }
    assert.ok(!JSON.stringify(persisted).includes(stopMarker));
    console.log(`[${limited ? 'UNVERIFIED' : 'PASS'}] ${id}: exit ${code}, ${expected.status}/${expected.reason}, ` +
      `direct exited, descendant ${descendant}, bystander alive, one terminal, ${elapsed}ms` +
      (limited ? ' (Windows permission denied; tree success unverified)' : ''));
    return limited ? 'unverified' : 'passed';
  } finally {
    fs.writeFileSync(gate, '');
    await Promise.all([target.closed, bystander.closed]);
    await waitForFixture(() => pids().every((pid) => !pid || !isPidAlive(pid)), id + ' owned fixture did not self-exit');
  }
}

async function testCleanupEvidence() {
  assert.ok(taskkillAccessDenied(Buffer.from('ERROR: Access is denied.\r\n'), [437]));
  assert.ok(taskkillAccessDenied(Buffer.from('错误: 拒绝访问\r\n')));
  assert.ok(taskkillAccessDenied(Buffer.from('b4edcef33a20bedcbef8b7c3ceca0d0a', 'hex'), [936]));
  assert.ok(taskkillAccessDenied(Buffer.from('錯誤：拒絕存取。\r'), [65001]));
  assert.ok(taskkillAccessDenied(Buffer.from('\ufeffERROR: Access is denied.\r\n', 'utf16le').swap16()));
  assert.ok(taskkillAccessDenied(Buffer.from('错误: 拒绝访问', 'utf16le'), [1200]));
  assert.ok(taskkillAccessDenied(Buffer.from('ERROR: synthetic failure\r\nReason: Access is denied.\r\n')));
  assert.ok(taskkillAccessDenied(Buffer.from('原因：拒绝访问。\n')));
  assert.ok(taskkillAccessDenied(Buffer.from('d4add2f23a20bedcbef8b7c3cecaa1a3', 'hex'), [936]));
  assert.ok(taskkillAccessDenied(Buffer.from('adeca65d3a20a9dab5b4a673a8faa143', 'hex'), [950]));
  assert.ok(taskkillAccessDenied(Buffer.from('\ufeff原因: 拒绝访问。', 'utf16le')));
  assert.equal(taskkillAccessDenied(Buffer.from('Reason: Access is denied while looking up an unrelated process.')), false);
  assert.equal(taskkillAccessDenied(Buffer.from('原因: 找不到进程。')), false);
  assert.equal(taskkillAccessDenied(Buffer.from('ERROR: Access is denied. (other operation)')), false);
  assert.equal(taskkillAccessDenied(Buffer.from('错误: 拒绝访问其他文件')), false);
  assert.equal(taskkillAccessDenied(Buffer.from('prefix ERROR: Access is denied.')), false);
  assert.deepEqual(readCleanupEvidence(), { status: 'unknown', reason: 'legacy_no_evidence' });
  assert.deepEqual(readCleanupEvidence({ status: 'confirmed', reason: 'tree_stop_rejected' }),
    { status: 'unknown', reason: 'invalid_evidence' });
  assert.deepEqual(readCleanupEvidence({ status: 'confirmed', reason: stopMarker }),
    { status: 'unknown', reason: 'invalid_evidence' });
  if (process.platform !== 'win32') return;

  const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const powershell = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const fixture = spawn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(denyFixtureTermination, 'utf16le').toString('base64')], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  fixture.stdin.on('error', () => {});
  const closed = once(fixture, 'close').catch(() => []);
  let ready = '';
  fixture.stdout.on('data', (chunk) => { ready += chunk.toString('ascii'); });
  try {
    await waitForFixture(() => ready.includes('\n') || fixture.exitCode !== null, 'Native taskkill fixture did not start');
    const status = /^READY (\d+) (\d+)\r?\n$/.exec(ready);
    assert.ok(status && fixture.pid && fixture.exitCode === null, 'Native fixture could not deny termination on its own process');
    const taskkill = spawnSync(path.join(system, 'taskkill.exe'), ['/PID', String(fixture.pid), '/T', '/F'], {
      timeout: 3000, windowsHide: true, maxBuffer: 8192,
    });
    assert.ok(taskkill.status && !taskkill.error, 'Native taskkill did not return a rejection');
    assert.ok(taskkillAccessDenied(taskkill.stderr, status.slice(1).map(Number)), 'Native taskkill rejection was not recognized');
    assert.equal(fixture.exitCode, null, 'Native taskkill fixture should still be alive');
  } finally { fixture.stdin.end(); await closed; }
  assert.equal(fixture.exitCode, 0, 'Native taskkill fixture did not self-exit');
  console.log('[PASS] native taskkill denial captured and classified using an owned self-exiting fixture');
}

async function testApiCancellation(tmpDir) {
  const id = 'stop-api';
  const session = 'mock-stop-session';
  const preload = path.join(tmpDir, 'api-stop-preload.mjs');
  fs.writeFileSync(preload, "process.on('message', () => process.emit('SIGTERM'));");
  writeMissionState(tmpDir, id, {
    ...createDefaultState(id),
    phases: [{ id: 'phase', tasks: [{ id: 'target', status: 'pending' }] }],
  });
  const server = http.createServer();
  const requested = once(server, 'request');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const runner = spawn(process.execPath, [
    '--import', pathToFileURL(preload).href, path.join(rootDir, 'src', 'runner.mjs'),
    '--engine', 'api', '--base-url', `http://127.0.0.1:${server.address().port}/v1`, '--model', 'fixture',
    '--data-dir', tmpDir, '--mission', id, '--worker', 'target',
    '--phase', 'phase', '--task', 'target', '--session-id', session,
    '--timeout', '10', '--prompt', 'synthetic API cancellation test',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
  const exited = once(runner, 'exit');
  try {
    assert.equal(await Promise.race([requested.then(() => 'request'), exited.then(() => 'exit')]), 'request');
    runner.send('stop');
    assert.equal((await exited)[0], 130);
    assertStopState({ id, cancel: true, reason: 'no_local_child', status: 'unknown' },
      readMissionState(tmpDir, id), readTranscriptIncremental(tmpDir, id).items);
    assert.deepEqual(fs.readdirSync(path.join(tmpDir, 'api-sessions')), []);
    console.log('[PASS] loopback API cancellation released its session lock and recorded no local child');
  } finally {
    await exited;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testApiStreamTermination(tmpDir) {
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

function testLiveMissionLock(tmpDir) {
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

function testWindowsLockReleaseRace(tmpDir) {
  if (process.platform !== 'win32') {
    console.log('[SKIP] Delete-pending lock fixture is Windows-specific');
    return 'skipped';
  }
  const id = 'delete-pending';
  const lock = missionStateLockPath(tmpDir, id);
  const release = tryAcquireProcessLock(lock);
  assert.ok(release);
  const read = fs.readFileSync;
  let injected = false;
  fs.readFileSync = (file, ...args) => {
    if (file !== lock || injected) return read(file, ...args);
    injected = true;
    release();
    throw Object.assign(new Error('synthetic delete-pending lock read'), { code: 'EPERM' });
  };
  try {
    assert.equal(withMissionLock(tmpDir, id, () => 'acquired', { timeoutMs: 250 }), 'acquired');
    assert.ok(injected);
    assert.ok(!fs.existsSync(lock));
  } finally {
    fs.readFileSync = read;
    release();
  }
  console.log('[PASS] Windows delete-pending mission lock is retried without taking another owner’s lock');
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

function seedMcpFixtures(tmpDir) {
  for (let line = 0; line < 6; line++) {
    appendTranscript(tmpDir, 'test-mission', { id: 'initial-' + line, kind: 'note', text: 'Synthetic line ' + line });
  }
  const tasks = ['t0', 't7'].map((id) => ({ id, status: 'done', runId: 'fixture-' + id }));
  writeMissionState(tmpDir, 'multi-mission', {
    ...createDefaultState('multi-mission'),
    phases: [{ id: 'p1', tasks }],
    runs: tasks.map(({ id, runId }) => ({ runId, taskId: id, phaseId: 'p1', status: 'done' })),
  });
  for (const test of stopCases) {
    const runId = 'fixture-' + test.id;
    const exitCode = test.cancel ? 130 : 124;
    const error = test.cancel ? 'Execution cancelled' : 'Execution timed out after 10s';
    const cleanup = { status: test.status, reason: test.reason };
    writeMissionState(tmpDir, test.id, {
      ...createDefaultState(test.id),
      phases: [{ id: 'phase', title: 'Synthetic review', tasks: [{ id: 'target', title: 'Synthetic task', status: 'blocked', runId }] }],
      runs: [{ runId, workerId: 'target', phaseId: 'phase', taskId: 'target', model: 'mock-model',
        status: 'error', exitCode, error, cleanup, sessionId: 'mock-stop-session' }],
    });
    appendTranscript(tmpDir, test.id, { runId, role: 'system', kind: 'error', text: error,
      meta: { exitCode, cleanup } });
  }
}

async function testMcpServer(tmpDir) {
  const htmlPath = path.join(rootDir, 'dist', 'app.html');
  assert.ok(fs.existsSync(htmlPath), 'dist/app.html must exist before running selftest');

  const entryMock = createEntryMock(tmpDir);
  seedMcpFixtures(tmpDir);
  const srv = spawn(
    process.execPath,
    [path.join(rootDir, 'src', 'server.mjs'), `--data_dir=${tmpDir}`, `--app_html=${htmlPath}`],
    { stdio: ['pipe', 'pipe', 'pipe'] }
  );

  const responses = new Map();
  let buf = '';
  const decoder = new StringDecoder('utf8');
  srv.stdout.on('data', (chunk) => {
    buf += decoder.write(chunk);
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
    // Model-visible tools must NEVER expose connection/probe capabilities; app-only tools must strictly declare visibility:['app']
    const modelVisibleTools = tools.result.tools.filter((t) => {
      const vis = t._meta?.ui?.visibility;
      return !Array.isArray(vis) || vis.includes('model');
    });
    assert.ok(modelVisibleTools.every((t) => !/connection|probe/i.test(t.name)), 'connection tools must never be visible to model');
    const connTool = tools.result.tools.find((t) => t.name === 'bridge_connections_action');
    assert.deepEqual(connTool?._meta?.ui?.visibility, ['app'], 'bridge_connections_action must be app-only');
    for (const name of ['bridge_test_connection', 'bridge_test_current_route', 'bridge_save_connection']) {
      const refused = await rpc('tools/call', { name, arguments: { engine: 'codex' } });
      assert.ok(refused.error || refused.result?.isError);
    }

    const resRead = await rpc('resources/read', { uri: 'ui://dsh-bridge/app.html' });
    const content = resRead.result.contents[0];
    assert.equal(content.mimeType, 'text/html;profile=mcp-app');
    assert.match(content.text, /window\.__DSH_APP_TOKEN__\s*=\s*"[a-f0-9]{48}"/);
    assert.equal(
      content.text.replace(/window\.__DSH_APP_TOKEN__\s*=\s*"[a-f0-9]{48}"/, 'window.__DSH_APP_TOKEN__ = "__DSH_APP_TOKEN__"'),
      fs.readFileSync(htmlPath, 'utf8')
    );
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
    assert.equal(stateRes.result.structuredContent.transcriptTotal, 6);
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
    const snapshots = new Map();
    for (const test of stopCases) {
      const snapshot = await getState(test.id);
      assertStopState(test, snapshot.state, snapshot.transcriptDelta);
      snapshots.set(test.id, snapshot);
    }
    const browser = process.env.DSH_BRIDGE_TEST_CHROME;
    if (browser) {
      const reasons = {
        windows_tree_stopped: '系统报告树终止成功',
        tree_stop_rejected: '系统报告树终止失败',
        tree_stop_denied: '系统拒绝启动树终止工具',
        tree_stop_timeout: '树终止工具超时',
        direct_exit_unobserved: '未观察到直属进程退出',
        direct_only: '仅向直属进程请求终止',
      };
      const statuses = { confirmed: '进程树清理已确认', failed: '进程树清理失败', unknown: '进程树清理未确认' };
      const panels = stopCases.map(({ id, cancel, status, reason }) => ({
        snapshot: snapshots.get(id), lang: 'zh',
        task: cancel ? '任务已取消 (130)' : '任务已超时 (124)', cleanup: statuses[status], reason: reasons[reason],
      }));
      for (const id of ['legacy-stop', 'invalid-stop']) {
        const runId = id + '-run';
        const legacy = id === 'legacy-stop';
        const error = legacy ? '收到中断信号 SIGTERM，已停止' : 'Execution cancelled';
        const cleanup = { status: 'confirmed', reason: stopMarker };
        writeMissionState(tmpDir, id, {
          ...createDefaultState(id),
          phases: [{ id: 'phase', tasks: [{ id: 'task', title: 'Synthetic', status: 'blocked', runId }] }],
          runs: [{
            runId, workerId: 'target', phaseId: 'phase', taskId: 'task', status: 'error', exitCode: 130, error,
            ...(!legacy ? { cleanup } : {}),
          }],
        });
        appendTranscript(tmpDir, id, { runId, role: 'system', kind: 'error', text: error,
          ...(!legacy ? { meta: { exitCode: 130, cleanup } } : {}),
        });
        panels.push({
          snapshot: await getState(id), lang: 'zh', task: '任务已取消 (130)', cleanup: statuses.unknown,
          reason: legacy ? '旧记录缺少清理证据' : '清理证据无效',
        });
      }
      panels.push({
        snapshot: snapshots.get('stop-cancel'), lang: 'en', task: 'Task cancelled (130)',
        cleanup: process.platform === 'win32' ? 'Process tree cleanup confirmed' : 'Process tree cleanup unconfirmed',
        reason: process.platform === 'win32' ? 'System reported tree termination' : 'Stop requested for the direct child only',
      });
      await testHeadlessPanel(browser, tmpDir, content.text, panels, stopMarker);
    }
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
      '--task', 'same', '--mock-script', entryMock, '--prompt', 'synthetic dispatch'];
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

async function testV111Fixes(tmpDir) {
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

async function testInPanelConnections(tmpDir) {
  const { renderPanel } = await import('../src/panel-resource.mjs');
  const stamp = '<!-- dsh-bridge-ui-version: 1.3.4 -->';
  const slot = 'window.__DSH_APP_TOKEN__ = "__DSH_APP_TOKEN__";';
  const token = 'synthetic-token';
  for (const html of ['', '<body>legacy v1.3.3</body>', stamp, stamp + slot + slot, slot,
                      stamp.replace('1.3.4', '1.3.3') + slot]) {
    const guide = renderPanel(html, '1.3.4', token);
    assert.match(guide, /npm run build:ui/);
    assert.ok(!guide.includes(token));
  }
  assert.ok(renderPanel(stamp + slot, '1.3.4', token).includes(token));

  const connDir = path.join(tmpDir, 'inpanel-conn');
  const dshHome = path.join(tmpDir, 'inpanel-dsh-home');
  const wbDir = path.join(dshHome, 'dsh-workbuddy');
  fs.mkdirSync(wbDir, { recursive: true });
  fs.writeFileSync(
    path.join(wbDir, 'enabled-cn.json'),
    JSON.stringify({ enabled: ['deepseek-v4.1-flash', 'qwen4-max'] }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(wbDir, 'catalog-cn.json'),
    JSON.stringify([
      { id: 'deepseek-v4.1-flash', name: 'DeepSeek-V4.1-Flash', credits: '0' },
      { id: 'qwen4-max', name: 'Qwen4-Max', credits: '1' },
    ]),
    'utf8'
  );
  // Plant a decoy credentials file to ensure discoverWorkBuddyModels never leaks it
  fs.writeFileSync(path.join(wbDir, 'credentials.json'), JSON.stringify({ secret: 'SHOULD_NEVER_APPEAR_999' }), 'utf8');

  // Plant a desktop cordis.patch.yml with default model + custom llm-pi-ai provider + decoy apiKey
  const desktopDir = path.join(dshHome, 'profiles', 'desktop');
  fs.mkdirSync(desktopDir, { recursive: true });
  fs.writeFileSync(
    path.join(desktopDir, 'cordis.patch.yml'),
    [
      '- id: agent-default-model',
      '  config:',
      '    provider: "@huai_xin/dsh-workbuddy/cn"',
      '    model: deepseek-v4.1-flash',
      '- id: llm-pi-ai',
      '  config:',
      '    providers:',
      '      zai:',
      '        displayName: 智谱 GLM',
      '        apiKey: sk-DECOY_PI_AI_SECRET_777',
      '        baseURL: https://open.bigmodel.cn/api/paas/v4',
      '        models:',
      '          - id: glm-5.3-flash',
      '            name: GLM-5.3-Flash',
      '      other-sibling:',
      '        displayName: Sibling Provider',
      '        apiKey: sk-SIBLING_PROVIDER_SECRET_666',
      '        baseURL: https://sibling.invalid/v1',
      '        models:',
      '          - id: sibling-model',
      '- id: llm-deepseek',
      '  config:',
      '    models:',
      '      - id: deepseek-flash',
      '        name: DeepSeek-V4.1-Flash',
      '',
    ].join('\n'),
    'utf8'
  );

  // Plant a fake CODEX_HOME with models_cache.json + decoy auth.json to verify discoverCodexCatalog zero-leak
  const codexHome = path.join(tmpDir, 'fake-codex-home');
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(path.join(codexHome, 'config.toml'), 'model = "gpt-6.2-sol"\n', 'utf8');
  fs.writeFileSync(
    path.join(codexHome, 'models_cache.json'),
    JSON.stringify({ models: [{ slug: 'gpt-6.3-astra' }, { slug: 'gpt-6.2-sol' }] }),
    'utf8'
  );
  fs.writeFileSync(path.join(codexHome, 'auth.json'), JSON.stringify({ access_token: 'CODEX_SECRET_DO_NOT_LEAK_888' }), 'utf8');

  const srv = spawn(process.execPath, [path.join(rootDir, 'src', 'server.mjs'), `--data_dir=${tmpDir}`], {
    env: { ...process.env, DSH_BRIDGE_CONNECTIONS_DIR: connDir, DSH_HOME: dshHome, CODEX_HOME: codexHome },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const responses = new Map();
  let buf = '';
  const decoder = new StringDecoder('utf8');
  srv.stdout.on('data', (chunk) => {
    buf += decoder.write(chunk);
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
      const timer = setTimeout(() => reject(new Error(`RPC timeout: ${method}`)), 8000);
      responses.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });

  try {
    await rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'selftest-v130', version: '1.3.0' },
    });

    // 0. Server-side independent authorization: reject missing/wrong appToken; extract token only from MCP UI resource
    const unauth = await rpc('tools/call', { name: 'bridge_connections_action', arguments: { op: 'list' } });
    assert.equal(unauth.result.isError, true);
    assert.equal(unauth.result.structuredContent.code, 'APP_AUTH_REQUIRED');
    const badAuth = await rpc('tools/call', { name: 'bridge_connections_action', arguments: { op: 'list', appToken: 'wrong-token' } });
    assert.equal(badAuth.result.isError, true);
    assert.equal(badAuth.result.structuredContent.code, 'APP_AUTH_REQUIRED');

    const uiRes = await rpc('resources/read', { uri: 'ui://dsh-bridge/app.html' });
    const uiHtml = uiRes.result.contents[0].text;
    const tokMatch = /window\.__DSH_APP_TOKEN__\s*=\s*"([a-f0-9]{48})"/.exec(uiHtml);
    assert.ok(tokMatch, 'resources/read must inject per-process 48-hex appToken into app HTML');
    const appToken = tokMatch[1];

    // 1. List initial connections, default preferences, and full DSH catalog (zero credential leak)
    const listed = await rpc('tools/call', { name: 'bridge_connections_action', arguments: { op: 'list', appToken } });
    const listStr = JSON.stringify(listed);
    assert.ok(!listStr.includes('SHOULD_NEVER_APPEAR_999'), 'must never read or leak credentials.json');
    assert.ok(!listStr.includes('sk-DECOY_PI_AI_SECRET_777'), 'must never read or leak llm-pi-ai apiKey');
    assert.ok(!listStr.includes('sk-SIBLING_PROVIDER_SECRET_666'), 'must never read or leak sibling llm-pi-ai apiKey');
    assert.ok(!listStr.includes('CODEX_SECRET_DO_NOT_LEAK_888'), 'must never read or leak codex auth.json');
    assert.equal(listed.result.structuredContent.preferences.permissionMode, 'read-only');
    assert.equal(listed.result.structuredContent.workbuddyCatalog.length, 1);
    assert.equal(listed.result.structuredContent.workbuddyCatalog[0].models[0].id, 'deepseek-v4.1-flash');
    const dshCat = listed.result.structuredContent.dshCatalog;
    assert.equal(dshCat.desktopDefault.provider, '@huai_xin/dsh-workbuddy/cn');
    assert.equal(dshCat.desktopDefault.model, 'deepseek-v4.1-flash');
    assert.equal(dshCat.customProviders.length, 2);
    assert.equal(dshCat.customProviders[0].provider, 'zai');
    assert.equal(dshCat.customProviders[0].models[0].id, 'glm-5.3-flash');

    // 1b. Verify MCP tool schema enum matches runtime ops (including prepare-probe & live-probe)
    const toolsListed = await rpc('tools/list', {});
    const connTool = toolsListed.result.tools.find((t) => t.name === 'bridge_connections_action');
    assert.ok(connTool, 'bridge_connections_action must be registered');
    assert.deepEqual(connTool._meta?.ui?.visibility, ['app']);
    const opEnum = connTool.inputSchema?.properties?.op?.enum || [];
    for (const reqOp of ['list', 'save', 'delete', 'use', 'inspect', 'validate', 'set-preferences', 'reset-codex-path', 'current-route', 'prepare-probe', 'live-probe', 'probe', 'models', 'cancel']) {
      assert.ok(opEnum.includes(reqOp), `bridge_connections_action op.enum missing "${reqOp}"`);
    }
    const codexCat = listed.result.structuredContent.codexCatalog;
    assert.equal(codexCat.defaultModel, 'gpt-6.2-sol');
    assert.ok(codexCat.models.includes('gpt-6.3-astra'));

    // 2. Save work mode preference & verify persistence
    const prefRes = await rpc('tools/call', {
      name: 'bridge_connections_action',
      arguments: { op: 'set-preferences', appToken, activeEngine: 'dsh', permissionMode: 'workspace-write' },
    });
    assert.equal(prefRes.result.structuredContent.preferences.permissionMode, 'workspace-write');

    // 3. Save a DSH WorkBuddy connection & a local Ollama anonymous API connection
    const saveDsh = await rpc('tools/call', {
      name: 'bridge_connections_action',
      arguments: {
        op: 'save',
        appToken,
        use: true,
        forgetCredential: false,
        draft: {
          engine: 'dsh',
          name: 'WorkBuddy CN',
          provider: '@huai_xin/dsh-workbuddy/cn',
          model: 'deepseek-v4.1-flash',
          effort: '',
        },
      },
    });
    assert.equal(saveDsh.result.isError, undefined);
    assert.equal(saveDsh.result.structuredContent.defaults.dsh, saveDsh.result.structuredContent.saved.id);

    const saveOllama = await rpc('tools/call', {
      name: 'bridge_connections_action',
      arguments: {
        op: 'save',
        appToken,
        use: true,
        forgetCredential: false,
        draft: {
          engine: 'api',
          name: 'Local Ollama',
          provider: 'ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
          loopback: true,
          mode: 'anonymous',
          model: 'qwen3-coder:latest',
          effort: '',
        },
      },
    });
    assert.equal(saveOllama.result.isError, undefined);
    assert.equal(saveOllama.result.structuredContent.saved.credentialStatus, 'anonymous');

    // 4. Reject unconfirmed current-route call
    const unconfirmed = await rpc('tools/call', {
      name: 'bridge_connections_action',
      arguments: {
        op: 'current-route',
        appToken,
        id: '11111111-1111-4111-8111-111111111111',
        confirmed: false,
        draft: { engine: 'dsh', provider: '@huai_xin/dsh-workbuddy/cn', model: 'deepseek-v4.1-flash', effort: '' },
      },
    });
    assert.equal(unconfirmed.result.isError, true);
    assert.equal(unconfirmed.result.structuredContent.code, 'CONFIRMATION_REQUIRED');

    // 5. Reject unconfirmed live-probe call AND reject target-drift confirmation mismatch
    const unconfirmedLive = await rpc('tools/call', {
      name: 'bridge_connections_action',
      arguments: {
        op: 'live-probe',
        appToken,
        id: '22222222-2222-4222-8222-222222222222',
        confirmed: false,
        confirmNonce: '',
        draft: { engine: 'dsh', provider: 'deepseek-account', model: 'deepseek-flash', effort: '' },
      },
    });
    assert.equal(unconfirmedLive.result.isError, true);
    assert.equal(unconfirmedLive.result.structuredContent.code, 'CONFIRMATION_REQUIRED');

    const prepared = await rpc('tools/call', {
      name: 'bridge_connections_action',
      arguments: {
        op: 'prepare-probe',
        appToken,
        draft: { engine: 'dsh', provider: 'deepseek-account', model: 'deepseek-flash', effort: '' },
      },
    });
    assert.ok(prepared.result.structuredContent.confirmNonce, 'prepare-probe must return confirmNonce');
    const drifted = await rpc('tools/call', {
      name: 'bridge_connections_action',
      arguments: {
        op: 'live-probe',
        appToken,
        id: '33333333-3333-4333-8333-333333333333',
        confirmed: true,
        confirmNonce: prepared.result.structuredContent.confirmNonce,
        draft: { engine: 'dsh', provider: 'deepseek-account', model: 'deepseek-v4-pro', effort: '' },
      },
    });
    assert.equal(drifted.result.isError, true);
    assert.equal(drifted.result.structuredContent.code, 'CONFIRMATION_MISMATCH');

    // 6. Production parser strictness: zero false positives on failure / non-zero exit / non-OK / truncation
    const { parseLiveCliOutput } = await import(pathToFileURL(path.join(rootDir, 'src', 'connection-checks.mjs')).href);
    const { buildDshProviderOverlay, createConnectionStore } = await import(pathToFileURL(path.join(rootDir, 'src', 'connections.mjs')).href);
    const codexFailedAfterOk = parseLiveCliOutput(
      'codex',
      [
        JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'OK' } }),
        JSON.stringify({ type: 'turn.failed', message: 'fixture' }),
      ].join('\n'),
      '',
      1
    );
    assert.notEqual(codexFailedAfterOk.code, 'OK', 'Codex turn.failed + exit 1 must never report OK');
    const dshExit1 = parseLiveCliOutput('dsh', JSON.stringify({ type: 'final', text: 'OK' }), '', 1);
    assert.notEqual(dshExit1.code, 'OK', 'DSH exit 1 must never report OK');
    const dshNonOkText = parseLiveCliOutput('dsh', JSON.stringify({ type: 'final', text: 'request unavailable' }), '', 0);
    assert.equal(dshNonOkText.code, 'PROTOCOL_ERROR', 'DSH non-OK reply must return PROTOCOL_ERROR');
    const dshTruncated = parseLiveCliOutput('dsh', JSON.stringify({ type: 'final', text: 'OK' }), '', 0, { truncated: true });
    assert.equal(dshTruncated.code, 'UNKNOWN', 'Truncated stream must return UNKNOWN');
    const codexNoCompletion = parseLiveCliOutput(
      'codex',
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'OK' } }),
      '',
      0
    );
    assert.equal(codexNoCompletion.code, 'UNKNOWN', 'Codex missing turn.completed must return UNKNOWN');
    const codexGood = parseLiveCliOutput(
      'codex',
      [
        JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'OK' } }),
        JSON.stringify({ type: 'turn.completed' }),
      ].join('\n'),
      '',
      0
    );
    assert.equal(codexGood.code, 'OK');

    // 7. Single-provider llm-pi-ai overlay isolation + blank effort truly follows config (no forced "high")
    const singleOverlay = buildDshProviderOverlay({
      provider: 'zai',
      model: 'glm-5.3-flash',
      effort: '',
      env: { ...process.env, DSH_HOME: dshHome },
    });
    assert.ok(singleOverlay.includes('zai:'), 'overlay should include selected provider');
    assert.ok(!singleOverlay.includes('other-sibling'), 'overlay must never copy sibling provider');
    assert.ok(!singleOverlay.includes('sk-SIBLING_PROVIDER_SECRET_666'), 'overlay must never copy sibling provider key');
    assert.ok(!singleOverlay.includes('reasoningEffort:'), 'blank effort must omit reasoningEffort instead of forcing high');

    // 8. Atomic resolveWithPreferences snapshot
    const directStore = createConnectionStore(connDir);
    const snap = directStore.resolveWithPreferences('dsh', 'default');
    assert.equal(snap.connection.provider, '@huai_xin/dsh-workbuddy/cn');
    assert.equal(snap.preferences.permissionMode, 'workspace-write');

    console.log('[PASS] v1.3.4 server appToken auth, target-bound probe nonce, blank effort preservation, schema parity & overlay isolation');
  } finally {
    srv.kill();
  }
}

const suites = new Map([
  ['mission-lock', testLiveMissionLock],
  ['windows-lock-release-race', testWindowsLockReleaseRace],
  ['runner-entry', testRunnerEntry],
  ['runner-stream', testRunnerStreaming],
  ['parallel-workers', testParallelWorkers],
  ['state-worker', testStateWorker],
  ['stream-error', testStreamError],
  ['codex-events', testCodexEvents],
  ['codex-incomplete', testCodexIncomplete],
  ['api-stream', testApiStreaming],
  ['linked-recovery', testLinkedRunRecovery],
  ...stopCases.map((test) => [test.id, (dir, options) => checkStop(dir, test, options)]),
  ['cleanup-evidence', testCleanupEvidence],
  ['api-cancel', testApiCancellation],
  ['api-termination', testApiStreamTermination],
  ['ui-polling', testUiPollingErrors],
  ['mcp', testMcpServer],
  ['v130-inpanel-connections', testInPanelConnections],
  ['v111-regressions', testV111Fixes],
  ['connections-api', testApiConnections],
  ['connections-cli', testCliConnections],
  ['connections-current-route', testCurrentRoutes],
  ['connections-browser-cleanup', testBrowserFailureReporting],
  ['connections-browser', testConnectionBrowser],
]);

function parseTestOptions(args) {
  const options = { restricted: false, reverse: false, selected: [], simulation: '', list: false };
  for (const arg of args) {
    if (arg === '--restricted') options.restricted = true;
    else if (arg === '--reverse') options.reverse = true;
    else if (arg === '--list') options.list = true;
    else if (arg.startsWith('--suite=')) options.selected.push(arg.slice(8));
    else if (arg.startsWith('--simulate=')) options.simulation = arg.slice(11);
    else throw new Error('Unknown option: ' + arg);
  }
  for (const id of options.selected) {
    if (!suites.has(id)) throw new Error('Unknown suite: ' + id);
  }
  if (options.simulation && (!['restricted', 'restricted-zh', 'unexpected'].includes(options.simulation) || process.platform !== 'win32')) {
    throw new Error('Simulation must be restricted, restricted-zh or unexpected, on Windows');
  }
  return options;
}

async function runSuites(options) {
  const ids = options.selected.length ? [...new Set(options.selected)] : [...suites.keys()];
  if (options.reverse) ids.reverse();
  if (options.list) {
    console.log(ids.join('\n'));
    return;
  }
  const totals = { passed: 0, failed: 0, unverified: 0, skipped: 0 };
  for (const id of ids) {
    let dir;
    let result;
    let failure;
    try {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-bridge-selftest-'));
      result = await suites.get(id)(dir, options);
    } catch (error) {
      failure = error;
    } finally {
      try { if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); }
      catch (error) {
        failure = failure ? new AggregateError([failure, error], 'check and fixture cleanup failed') : error;
      }
    }
    if (failure) {
      totals.failed++;
      console.error('[FAIL] suite ' + id, failure instanceof BrowserReportError ? failure.message : failure);
    } else if (result === 'unverified') totals.unverified++;
    else if (result === 'skipped') totals.skipped++;
    else {
      totals.passed++;
      console.log('[PASS] suite ' + id);
    }
  }
  console.log(`SELFTEST ${options.restricted ? 'restricted' : 'strict'}: ` +
    `${totals.passed} passed, ${totals.failed} failed, ${totals.unverified} unverified, ${totals.skipped} skipped`);
  if (totals.failed) process.exitCode = 1;
}

try {
  await runSuites(parseTestOptions(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
