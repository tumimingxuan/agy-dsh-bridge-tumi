import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { createConnectionChecks } from '../src/connection-checks.mjs';
import { createConnectionStore } from '../src/connections.mjs';
import { startSettings } from '../src/settings-server.mjs';
import { stopOwnedChild } from '../src/stop-child.mjs';
import { ROOT_DIR } from '../src/store.mjs';
import { apiFixture, closeServer, makeCliFixtures, settingsClient } from './connection-test.mjs';

const exec = promisify(execFile);

class BrowserDeadline extends Error {}
export class BrowserReportError extends Error {}
class BrowserCommandError extends Error {
  constructor(method, status) { super(status); this.method = method; }
}

async function withDeadline(action, ms) {
  let timer;
  try {
    return await Promise.race([Promise.resolve().then(action), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new BrowserDeadline()), ms);
    })]);
  } finally { clearTimeout(timer); }
}

async function runBrowserCase(action, cleanupTimeout = 7000) {
  const cleanup = new Map();
  const started = performance.now();
  let stage = 'setup';
  let first;
  try {
    await action((next) => { stage = next; }, (name, close) => { cleanup.set(name, close); });
  } catch (error) {
    const diagnostic = error instanceof BrowserCommandError ? ' ' + error.method + ' ' + error.message : '';
    first = 'page ' + stage + diagnostic + ' (' + Math.round(performance.now() - started) + ' ms)';
  }
  const failures = await Promise.all([...cleanup].map(async ([name, close]) => {
    const started = performance.now();
    try { await withDeadline(close, cleanupTimeout); }
    catch (error) {
      return 'cleanup ' + name + ' ' + (error instanceof BrowserDeadline ? 'timed out' : 'failed') +
        ' (' + Math.round(performance.now() - started) + ' ms)';
    }
  }));
  const report = [first, ...failures].filter(Boolean);
  if (report.length) throw new BrowserReportError(report.join(' | '));
}

export async function testBrowserFailureReporting() {
  for (const [pageFails, cleanupFails] of [[true, false], [false, true], [true, true]]) {
    let siblingClosed = false;
    const result = runBrowserCase(async (stage, defer) => {
      defer('browser', () => cleanupFails ? Promise.reject(new Error('FICTIONAL_TOKEN')) : undefined);
      defer('service', () => { siblingClosed = true; });
      stage('navigation');
      if (pageFails) throw new Error('FICTIONAL_PAGE_BODY');
    });
    await assert.rejects(result, ({ message }) => {
      assert.equal(message.startsWith('page navigation ('), pageFails);
      assert.equal(message.includes('cleanup browser failed ('), cleanupFails);
      assert.ok(!message.includes('FICTIONAL_'));
      return true;
    });
    assert.equal(siblingClosed, true);
  }
  await assert.rejects(runBrowserCase(async (_, defer) => {
    defer('browser', () => new Promise(() => {}));
  }, 15), /cleanup browser timed out \(\d+ ms\)/);
}

async function waitFor(action, label) {
  for (let attempt = 0; attempt < 250; attempt++) {
    const result = await action();
    if (result) return result;
    await delay(20);
  }
  assert.fail(label);
}

async function startBrowser(binary, dir, defer, denyProxy) {
  const profile = fs.mkdtempSync(path.join(fs.realpathSync(dir), 'isolated Chromium '));
  const child = spawn(binary, [
    '--headless', '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--no-first-run', '--no-default-browser-check', '--proxy-server=' + denyProxy,
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profile, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  let exited = false;
  let stopping = false;
  const closed = once(child, 'exit').catch(() => {}).then(() => { exited = true; });
  const active = path.join(profile, 'DevToolsActivePort');
  let ws;
  let send;
  defer('browser', async () => {
    stopping = true;
    try {
      if (send && ws.readyState === WebSocket.OPEN) {
        await withDeadline(async () => {
          // Chromium can exit before acknowledging Browser.close.
          const closing = send('Browser.close');
          await Promise.race([closing.catch(() => closed), closed]);
          await closed;
        }, 2200);
      } else if (!exited) {
        await stopOwnedChild(child);
        await withDeadline(() => closed, 1000);
      }
    } catch (error) {
      await stopOwnedChild(child);
      throw error;
    } finally {
      ws?.close();
      child.unref();
    }
  });
  const [port, browserPath] = await withDeadline(async () => {
    while (!exited && !stopping) {
      const lines = fs.existsSync(active) && fs.readFileSync(active, 'utf8').trim().split(/\r?\n/);
      if (lines && /^\d+$/.test(lines[0]) && lines[1]?.startsWith('/devtools/browser/')) return lines;
      await delay(35);
    }
    throw new BrowserCommandError('DevToolsActivePort', 'browser exited');
  }, 10_000).catch((error) => {
    if (error instanceof BrowserDeadline) throw new BrowserCommandError('DevToolsActivePort', 'timed out');
    throw error;
  });
  ws = new WebSocket('ws://127.0.0.1:' + port + browserPath);
  await withDeadline(() => new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  }), 5000);
  const callbacks = new Map();
  let runtimeErrors = 0;
  let nextId = 0;
  ws.addEventListener('message', ({ data }) => {
    const { id, result, error, method } = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') runtimeErrors++;
    const callback = callbacks.get(id);
    if (!callback) return;
    callbacks.delete(id);
    callback(error, result);
  });
  ws.addEventListener('close', () => {
    for (const callback of callbacks.values()) callback(true);
    callbacks.clear();
  });
  send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      callbacks.delete(id);
      reject(new BrowserCommandError(method, 'timed out'));
    }, 8000);
    callbacks.set(id, (error, result) => {
      clearTimeout(timer);
      if (error) reject(new BrowserCommandError(method, 'failed'));
      else resolve(result);
    });
    try { ws.send(JSON.stringify({ id, method, params, sessionId })); }
    catch {
      clearTimeout(timer);
      callbacks.delete(id);
      reject(new BrowserCommandError(method, 'disconnected'));
    }
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await page('Runtime.enable');
  const evaluate = async (expression) => {
    const result = await page('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new BrowserCommandError('Runtime.evaluate', 'script error');
    return result.result.value;
  };
  return { page, evaluate, runtimeErrors: () => runtimeErrors };
}

export async function testConnectionBrowser(dir, options) {
  const binary = process.env.DSH_BRIDGE_TEST_CHROME;
  if (!binary) {
    const message = 'Connection browser requires DSH_BRIDGE_TEST_CHROME';
    if (options.selected.includes('connections-browser')) throw new Error(message);
    console.log('[SKIP] ' + message);
    return 'skipped';
  }
  const secret = 'SYNTHETIC_BROWSER_ONLY_KEY_486';
  const rotatedApiKey = 'SYNTHETIC_BROWSER_API_ROTATED_157';
  await runBrowserCase(async (stage, defer) => {
    const mock = apiFixture('browser-fixture', process.platform === 'win32' ? secret : '');
    defer('api fixture', () => closeServer(mock.server));
    const origin = await mock.listen();
    const dirSettings = path.join(dir, 'settings fixture');
    const store = createConnectionStore(dirSettings);
    const cli = await makeCliFixtures(dir);
    defer('cli fixture', () => closeServer(cli.server));
    const cliKeys = { dsh: 'SYNTHETIC_BROWSER_DSH_KEY', codex: 'SYNTHETIC_BROWSER_CODEX_KEY' };
    const rotatedCliKeys = { dsh: 'SYNTHETIC_BROWSER_DSH_ROTATED', codex: 'SYNTHETIC_BROWSER_CODEX_ROTATED' };
    const cliModels = { dsh: 'deepseek-flash', codex: 'mock-codex' };
    const rotatedCliModels = { dsh: 'deepseek-v4-pro', codex: 'mock-codex-next' };
    const checksFor = (currentStore, simulate = true) => createConnectionChecks({
      store: currentStore, env: cli.env, request: cli.request, expectedDshProfile: cli.expectedDshProfile,
      expectedWorkBuddy: cli.expectedWorkBuddy,
      simulation: simulate, policyKnown: cli.policyKnown,
    });
    let service = await startSettings({ port: 0, store, checks: checksFor(store) });
    defer('settings server', () => closeServer(service.server));
    const shotDir = process.env.DSH_BRIDGE_TEST_SCREENSHOTS;
    stage('browser launch');
    // The loopback service rejects proxy requests and cannot forward them.
    const browser = await startBrowser(binary, dir, defer, service.origin);
    const { page, evaluate } = browser;
    const click = async (id) => {
      const point = await evaluate(`(() => {
        const button = document.getElementById(${JSON.stringify(id)});
        if (!button || button.disabled || !button.getClientRects().length) return null;
        button.scrollIntoView({ block: 'center' });
        const rect = button.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);
      assert.ok(point, id + ' is not available');
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
      }
    };
    const fill = (id, value) => evaluate(`(() => {
      const input = document.getElementById(${JSON.stringify(id)});
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const text = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ')?.textContent || ""');
    const confirmRoute = async () => {
      const count = cli.currentCalls.length;
      await click('currentProbe');
      assert.equal(cli.currentCalls.length, count);
      await click('confirmCurrentProbe');
    };
    const untilText = (id, contains) => waitFor(async () => (await text(id)).includes(contains), id + ' expected ' + contains);
    const enterKey = async (key) => {
      await click('editSecret');
      await fill('secret', key);
    };
    const keyInputEmpty = () => evaluate('document.querySelector("#secret").value === ""');
    const storedCliKey = (current, engine) => {
      const item = current.list().connections.find((entry) => entry.engine === engine);
      const { id, revision, name, model, provider, effort, probeMode } = item;
      return current.resolveCliProbe({ id, revision, engine, name, model, provider, effort, probeMode }).apiKey;
    };
    const dispatchApi = (mission) => exec(process.execPath, [path.join(ROOT_DIR, 'src', 'runner.mjs'),
      '--engine', 'api', '--connection', 'default', '--data-dir', path.join(dir, 'missions'),
      '--mission', mission, '--prompt', 'Synthetic AGY dispatch', '--json'], {
      env: { ...process.env, DSH_BRIDGE_CONNECTIONS_DIR: dirSettings, OPENAI_API_KEY: 'SYNTHETIC_GLOBAL_UNUSED' },
      windowsHide: true, cwd: dir, timeout: 8000,
    });
    const assertCliCall = (engine, key, model) => {
      const outgoing = cli.calls.at(-1);
      assert.equal(outgoing.payload.model, model);
      assert.ok((engine === 'dsh' ? outgoing.key : outgoing.bearer) ===
        (engine === 'dsh' ? key : 'Bearer ' + key), 'CLI probe used the wrong draft key');
    };
    const layout = (width, height) => page('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: width < 600, screenWidth: width, screenHeight: height,
    });
    const open = async (lang) => {
      await page('Page.navigate', { url: service.origin + '/#api-' + lang });
      await waitFor(() => evaluate('document.querySelector("#unlockForm") && document.readyState === "complete"'), 'unlock form missing');
      await fill('access', service.access);
      await evaluate('document.querySelector("#unlockForm").requestSubmit()');
      await waitFor(() => evaluate('!document.querySelector("#settings").hidden'), 'settings did not unlock');
      assert.equal(await evaluate('document.querySelector("#access").value'), '');
    };
    const screenshot = async (name) => {
      if (!shotDir) return;
      fs.mkdirSync(shotDir, { recursive: true });
      await evaluate('window.scrollTo(0, 0)');
      const { data } = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(shotDir, name), Buffer.from(data, 'base64'));
    };

    stage('unlock');
    await layout(1280, 950);
    await open('en');
    if (process.platform === 'win32') {
      for (const engine of ['dsh', 'codex']) {
        stage(engine + ' current route');
        await click(engine + 'Tab');
        if (engine === 'dsh') {
          await fill('provider', '@huai_xin/dsh-workbuddy/cn');
          await fill('model', 'fictional-wb');
        }
        const count = cli.currentCalls.length;
        assert.equal(await evaluate('document.querySelector("#credentialControls").hidden'), true);
        await untilText('currentProbe', 'Run simulation');
        await confirmRoute();
        await untilText('currentResult', 'Simulation passed');
        await untilText('normalDispatch', engine === 'dsh' ? 'headless' : 'Normal CLI user configuration');
        await untilText('settingsRoute', engine === 'dsh' ? 'Temporary headless profile' : 'The isolated default model may differ');
        await untilText('evidenceLogin', engine === 'dsh' ? 'Unknown' : 'Offline simulation · CLI reports ChatGPT sign-in');
        await untilText('evidenceCommand', 'Offline simulation · Exited with status 0');
        await untilText('evidenceModelResponse', 'Fictional response observed');
        await untilText('evidenceRoute', 'Unknown');
        await untilText('evidenceBilling', 'Unknown');
        await layout(1280, 1180);
        if (engine === 'dsh') {
          await click('language');
          await untilText('evidenceModelResponse', '仅观察到虚构回复');
          await untilText('evidenceRoute', '未知');
        }
        await screenshot(engine === 'dsh' ? 'round6-workbuddy-zh.png' : 'round6-codex-en.png');
        if (engine === 'dsh') await click('language');
        await layout(1280, 950);
        assert.equal(cli.currentCalls.length, count + 1);
        assert.equal(cli.calls.length, 0);
        assert.equal(mock.calls.length, 0);
        await fill('model', engine === 'dsh' ? 'fictional-next' : 'mock-codex-next');
        await untilText('currentResult', 'Not tested');
        cli.setCurrentBehavior('hold');
        await confirmRoute();
        await waitFor(() => cli.currentCalls.length === count + 2, 'current route did not start');
        await fill('model', engine === 'dsh' ? 'fictional-retarget' : 'mock-codex');
        cli.releaseCurrent();
        await waitFor(() => evaluate('!document.getElementById("currentProbe").disabled'), 'current route cancellation did not settle');
        await untilText('currentResult', 'Not tested');
        cli.setCurrentBehavior('OK');
        await click('new');
      }
    }
    for (const engine of ['dsh', 'codex']) {
      stage(engine + ' settings');
      await click(engine + 'Tab');
      await untilText('healthText', engine === 'dsh' ? '0.4.0-rc.2' : '0.180.0');
      await fill('name', engine === 'dsh' ? 'Fictional DSH' : 'Fictional Codex');
      if (engine === 'dsh') await fill('provider', 'deepseek-official');
      const options = await evaluate('Array.from(document.querySelectorAll("#models option"), e => e.value)');
      assert.ok(options.includes(cliModels[engine]));
      await fill('model', cliModels[engine]);
      const before = cli.calls.length;
      if (process.platform === 'win32') {
        await click('advancedToggle');
        await click('cliProbeRoute');
        await enterKey(cliKeys[engine]);
        await click('probe');
        await untilText('result', 'Probe succeeded');
        assert.equal(cli.calls.length, before + 1);
        assertCliCall(engine, cliKeys[engine], cliModels[engine]);
        assert.ok(await keyInputEmpty());
        assert.ok(!store.list().connections.some((item) => item.engine === engine));
        assert.equal(await text('credentialStatus'), 'New key pending');
      }
      await click('saveUse');
      await untilText('feedback', 'Default connection updated');
      assert.ok(await keyInputEmpty());
      await untilText('result', 'Not tested');
      if (process.platform === 'win32') {
        assert.ok(storedCliKey(store, engine) === cliKeys[engine], 'new CLI key not saved');
        // Change the route and return before saving. The key typed for the
        // abandoned route cannot be retained or silently replaced with the old one.
        await enterKey(rotatedCliKeys[engine]);
        await click('cliProbeRoute');
        await click('cliProbeRoute');
        assert.ok(await keyInputEmpty());
        assert.equal(await evaluate('document.querySelector("#probe").disabled'), true);
        await click('save');
        await untilText('feedback', 'Bind a key');
        await click('discard');
        await enterKey(rotatedCliKeys[engine]);
        await fill('model', rotatedCliModels[engine]);
        await click('probe');
        await untilText('result', 'Probe succeeded');
        assertCliCall(engine, rotatedCliKeys[engine], rotatedCliModels[engine]);
        assert.ok(storedCliKey(store, engine) === cliKeys[engine], 'CLI replacement persisted before save');
        await click('save');
        await untilText('feedback', 'Connection saved');
        assert.ok(storedCliKey(store, engine) === rotatedCliKeys[engine], 'CLI replacement not saved');
        await untilText('result', 'Not tested');
      }
    }
    stage('api settings');
    await click('apiTab');
    await fill('name', 'Fictional API');
    await fill('provider', 'fictional-browser');
    await fill('baseUrl', origin + '/v1/');
    await click('loopback');
    await fill('model', 'manual-model');
    if (process.platform === 'win32') await enterKey(secret);
    else await fill('mode', 'anonymous');
    await click('modelsBtn');
    await untilText('result', 'Model list fetched');
    assert.equal(store.list().defaults.api, undefined);
    assert.ok(await keyInputEmpty());
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#models option"), e => e.value)'), ['browser-fixture-model']);
    await fill('model', 'browser-fixture-model');
    await untilText('result', 'Not tested');
    await click('probe');
    await untilText('result', 'Probe succeeded');
    assert.ok(!store.list().connections.some((item) => item.engine === 'api'));
    await click('saveUse');
    await untilText('feedback', 'Default connection updated');
    const saved = store.list().connections.find((item) => item.engine === 'api');
    assert.equal(saved.model, 'browser-fixture-model');
    assert.ok(await keyInputEmpty());
    await untilText('result', 'Not tested');
    assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);

    if (process.platform === 'win32') {
      const originalTask = await dispatchApi('browser-original-api');
      assert.equal(JSON.parse(originalTask.stdout).text, 'browser-fixture synthetic output');
      assert.equal(mock.calls.at(-1).payload.model, 'browser-fixture-model');
      assert.ok(mock.calls.at(-1).auth === 'Bearer ' + secret, 'original formal API task used a different key');
      // A failed probe also leaves the draft intact for retry. Neither the
      // first failure nor the success may publish the new key before saving.
      await enterKey(rotatedApiKey);
      await click('probe');
      await untilText('result', 'Authentication failed');
      assert.ok(await keyInputEmpty());
      assert.equal(await text('credentialStatus'), 'New key pending');
      mock.setSecret(rotatedApiKey);
      await click('probe');
      await untilText('result', 'Probe succeeded');
      assert.ok(mock.calls.at(-1).auth === 'Bearer ' + rotatedApiKey);
      assert.ok(store.resolve('api', 'default').apiKey === secret, 'API replacement persisted before save');
      await click('save');
      await untilText('feedback', 'Connection saved');
      assert.ok(store.resolve('api', 'default').apiKey === rotatedApiKey, 'API replacement not saved');
      await untilText('result', 'Not tested');
      // Clearing an edited key through mode retargeting or expiry cannot
      // silently fall back to the persisted key. Discard is explicit.
      await enterKey(secret);
      await fill('mode', 'anonymous');
      await fill('mode', 'vault');
      await click('save');
      await untilText('feedback', 'Bind a key');
      await click('discard');
      await enterKey(rotatedApiKey);
      await click('probe');
      await untilText('result', 'Probe succeeded');
      await evaluate('globalThis.fixtureOriginalNow = Date.now; Date.now = () => fixtureOriginalNow() + 11*60*1000');
      try {
        await click('save');
        await untilText('feedback', 'Bind a key');
        await untilText('result', 'Not tested');
        assert.ok(await keyInputEmpty());
      } finally { await evaluate('Date.now = fixtureOriginalNow; delete globalThis.fixtureOriginalNow'); }
      await click('discard');
      await enterKey(secret);
      await click('forgetSecret');
      const beforeForgotten = mock.calls.length;
      await click('probe');
      await untilText('result', 'Bind a key');
      assert.equal(mock.calls.length, beforeForgotten);
      assert.ok(await keyInputEmpty());
      await click('discard');
      assert.ok(store.resolve('api', 'default').apiKey === rotatedApiKey);
    }

    // Change the provider, address and model while the old endpoint is
    // pending, then release its late response after cancellation.
    await click('new');
    await fill('name', 'Fictional pending API');
    await fill('provider', 'fictional-before');
    await fill('baseUrl', origin + '/hold/v1');
    await click('loopback');
    await fill('model', 'fixture-before');
    if (process.platform === 'win32') await enterKey(secret);
    else await fill('mode', 'anonymous');
    const beforeCancel = mock.calls.length;
    await click('probe');
    await waitFor(() => mock.calls.length === beforeCancel + 1, 'draft probe did not connect');
    await click('cancel');
    mock.release();
    await untilText('result', 'Cancelled');
    assert.ok(await keyInputEmpty());
    if (process.platform === 'win32') assert.equal(await text('credentialStatus'), 'New key pending');

    const beforeLate = mock.calls.length;
    await click('probe');
    await waitFor(() => mock.calls.length === beforeLate + 1, 'draft did not retry after cancellation');
    if (process.platform === 'win32') assert.ok(mock.calls.at(-1).auth === 'Bearer ' + secret);
    await fill('provider', 'fictional-after');
    await fill('baseUrl', origin + '/anonymous/v1');
    await fill('model', 'fixture-after');
    mock.release();
    await untilText('result', 'Not tested');
    assert.ok((await text('target')).includes('fixture-after'));
    assert.ok(await keyInputEmpty());
    assert.ok(!store.list().connections.some((item) => item.name === 'Fictional pending API'));
    await evaluate('Array.from(document.querySelectorAll("#list button")).find(e => e.textContent.startsWith("Fictional API")).click()');
    await click('probe');
    await untilText('result', 'Probe succeeded');

    stage('screenshots');
    const layouts = [
      [1280, 1200, 'en', { api: 'connections-wide-en.png' }],
      [1280, 1200, 'zh', { dsh: 'connections-wide-zh.png' }],
      [430, 1580, 'zh', { api: 'connections-narrow-zh.png' }],
      [430, 1400, 'en', { codex: 'connections-narrow-en.png' }],
    ];
    let lang = 'en';
    for (const [width, height, nextLang, screenshots] of layouts) {
      await layout(width, height);
      if (lang !== nextLang) { await click('language'); lang = nextLang; }
      for (const tab of ['dsh', 'codex', 'api']) {
        if (await evaluate('document.querySelector("[aria-selected=true]").id') !== tab + 'Tab') {
          await click(tab + 'Tab');
        }
        assert.equal(await evaluate('document.documentElement.lang'), lang === 'en' ? 'en' : 'zh-CN');
        assert.equal(await evaluate('document.getElementById(' + JSON.stringify(tab + 'Tab') + ').getAttribute("aria-selected")'), 'true');
        assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'settings overflows viewport');
        const name = screenshots[tab];
        if (name && tab !== 'api' && process.platform === 'win32') {
          await click('new');
          if (tab === 'dsh') {
            await fill('provider', '@huai_xin/dsh-workbuddy/intl');
            await fill('model', 'fictional-screenshot-model');
          }
          await confirmRoute();
          await untilText('currentResult', lang === 'en' ? 'Simulation passed' : '模拟通过');
        }
        const html = await evaluate('document.documentElement.innerHTML');
        for (const key of [secret, ...Object.values(cliKeys)]) assert.ok(!html.includes(key));
        if (name) await screenshot(name);
      }
    }

    stage('navigation history');
    if (process.platform === 'win32') {
      await click('apiTab');
      await enterKey(secret);
      const history = await page('Page.getNavigationHistory');
      const entryId = history.entries[history.currentIndex].id;
      await page('Page.navigate', { url: 'about:blank' });
      await waitFor(() => evaluate('location.href === "about:blank"'), 'settings page did not close');
      await page('Page.navigateToHistoryEntry', { entryId });
      await waitFor(() => evaluate('document.querySelector("#settings")?.hidden && !document.querySelector("#unlock").hidden'),
        'return to settings restored an unlocked page');
      assert.ok(await keyInputEmpty());
    }
    stage('settings restart');
    await closeServer(service.server);
    const restarted = createConnectionStore(dirSettings);
    service = await startSettings({ port: 0, store: restarted, checks: checksFor(restarted) });
    await open('en');
    assert.equal(await evaluate('document.querySelector("#model").value'), 'browser-fixture-model');
    assert.equal(await evaluate('document.querySelector("#secret").value'), '');
    assert.equal((await settingsClient(service)({ op: 'list' })).body.defaults.api, saved.id);
    const { stdout, stderr } = await dispatchApi('browser-saved-fixture');
    assert.equal(JSON.parse(stdout).text, 'browser-fixture synthetic output');
    assert.equal(mock.calls.at(-1).payload.model, 'browser-fixture-model');
    assert.equal(mock.calls.at(-1).auth, process.platform === 'win32' ? 'Bearer ' + rotatedApiKey : undefined);
    assert.ok(![secret,rotatedApiKey].some((key) => (stdout + stderr).includes(key)));
    if (process.platform === 'win32') {
      for (const engine of ['dsh', 'codex']) {
        await click(engine + 'Tab');
        await untilText('currentResult', 'Not tested');
        assert.equal(await evaluate('document.querySelector("#model").value'), rotatedCliModels[engine]);
        assert.ok(await keyInputEmpty());
        assert.ok(storedCliKey(restarted, engine) === rotatedCliKeys[engine]);
        assert.equal(restarted.resolve(engine, 'default').apiKey, undefined);
        await waitFor(() => evaluate('!document.querySelector("#probe").disabled'), 'saved CLI probe unavailable');
        await click('probe');
        await untilText('result', 'Probe succeeded');
        assertCliCall(engine, rotatedCliKeys[engine], rotatedCliModels[engine]);
        const { stdout: formalOutput } = await exec(process.execPath, [path.join(ROOT_DIR, 'src', 'runner.mjs'),
          '--engine', engine, '--connection', 'default', '--data-dir', path.join(dir, 'missions'),
          '--mission', 'browser-' + engine, '--prompt', 'Synthetic AGY dispatch', '--json'],
        { env: { ...cli.env, DSH_BRIDGE_CONNECTIONS_DIR: dirSettings }, windowsHide: true, cwd: dir, timeout: 8000 });
        assert.match(JSON.parse(formalOutput).text, /Synthetic (DSH|Codex) task/);
        const launch = JSON.parse(fs.readFileSync(cli.target, 'utf8'));
        assert.ok(engine === 'dsh' ? launch.patch.includes('model: "' + rotatedCliModels[engine] + '"') :
          launch.args.includes(rotatedCliModels[engine]));
        const output = formalOutput + JSON.stringify(launch);
        assert.ok(![cliKeys[engine],rotatedCliKeys[engine],secret,rotatedApiKey].some((key) => output.includes(key)));
      }
    }
    const rawSettings = fs.readFileSync(path.join(dirSettings, 'settings.json'), 'utf8');
    for (const key of [secret, rotatedApiKey, ...Object.values(cliKeys), ...Object.values(rotatedCliKeys)]) {
      assert.ok(!rawSettings.includes(key), 'plaintext fixture key persisted');
      assert.ok(!(await evaluate('document.documentElement.innerHTML')).includes(key), 'fixture key echoed by settings page');
    }
    assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
    if (process.platform === 'win32') {
      stage('production account route result and preflight refusal');
      await closeServer(service.server);
      const production = createConnectionStore(path.join(dir, 'production settings fixture'));
      service = await startSettings({ port: 0, store: production, checks: checksFor(production, false) });
      const counters = [cli.currentCalls.length, cli.calls.length, mock.calls.length];
      await layout(1280, 1180);
      await open('zh');
      for (const [engine, lang, width, height] of [
        ['dsh', 'zh', 1280, 1180],
        ['codex', 'en', 430, 1500],
      ]) {
        stage(engine + ' production settings with fictional CLI');
        await layout(width, height);
        if (lang === 'en') await click('language');
        if (engine === 'dsh') {
          const patch = path.join(cli.testHome, 'cordis.patch.yml');
          fs.writeFileSync(patch, JSON.stringify([{ insert: [{ id: 'fixture-extra', name: 'fixture-extension' }] }]), { flag: 'wx' });
          try {
            await click('dshTab');
            await fill('provider', '@huai_xin/dsh-workbuddy/cn');
            await fill('model', 'fictional-wb');
            await untilText('currentHint', '确认后 DSH 会在本机检查补丁');
            await click('currentProbe');
            assert.deepEqual([cli.currentCalls.length, cli.calls.length, mock.calls.length], counters);
            await click('confirmCurrentProbe');
            await untilText('currentResult', '生效配置与隔离基准不同');
            await untilText('currentResult', '生效行增减');
            await untilText('currentResult', '其他生效设置');
            await untilText('currentResult', '未发出请求');
            await untilText('evidenceCommand', '未启动模型命令');
            assert.equal(await evaluate('document.querySelector("#currentConfirm").hidden'), true);
            assert.deepEqual([cli.currentCalls.length, cli.calls.length, mock.calls.length], counters);
            await screenshot('route-preflight-dsh-zh.png');
            await click('language');
            await untilText('currentResult', 'Effective rows added or removed');
            await untilText('evidenceBilling', 'Unknown');
            await click('language');
            const packageFile = path.join(path.dirname(cli.pluginEntry), '..', 'package.json');
            const original = fs.readFileSync(packageFile);
            try {
              const pkg = JSON.parse(original);
              pkg.version = '99.0.0';
              fs.writeFileSync(packageFile, JSON.stringify(pkg));
              await confirmRoute();
              await untilText('currentResult', 'WorkBuddy 版本未经本功能审核');
              await untilText('currentResult', '未发出请求');
              await click('language');
              await untilText('currentResult', 'The installed WorkBuddy version has not been reviewed');
              await click('language');
              assert.deepEqual([cli.currentCalls.length, cli.calls.length, mock.calls.length], counters);
            } finally { fs.writeFileSync(packageFile, original); }
            fs.writeFileSync(patch, JSON.stringify([{ id: 'agent-default-model', config: { model: 'fixture-home-default' } }]));
          } catch (error) {
            fs.unlinkSync(patch);
            throw error;
          }
        } else await click(engine + 'Tab');
        await waitFor(() => evaluate('!document.querySelector("#currentProbe").disabled'), 'production route test unavailable');
        assert.equal(await evaluate('document.querySelector("#credentialControls").hidden'), true);
        await click('currentProbe');
        assert.equal(cli.currentCalls.length, counters[0] + (engine === 'codex' ? 1 : 0));
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
        await screenshot('route-confirm-' + engine + '-' + lang + '.png');
        await click('confirmCurrentProbe');
        await untilText('currentResult', lang === 'en' ? 'unverified' : '未核实');
        await screenshot('route-unverified-' + engine + '-' + lang + '.png');
        if (engine === 'dsh') fs.unlinkSync(path.join(cli.testHome, 'cordis.patch.yml'));
        if (engine === 'codex') {
          fs.writeFileSync(cli.statusMarker, 'API key configured');
          try {
            await confirmRoute();
            await untilText('currentResult', 'No request sent');
            await screenshot('route-preflight-codex-en.png');
          } finally { fs.unlinkSync(cli.statusMarker); }
        }
      }
      assert.deepEqual([cli.currentCalls.length, cli.calls.length, mock.calls.length], [counters[0] + 2, counters[1], counters[2]]);
      assert.equal(production.list().connections.length, 0);
    }
    assert.equal(browser.runtimeErrors(), 0);
  });
  console.log('[PASS] browser API/DSH/Codex drafts, cancellation, restart, formal tasks and zero uncaught page errors');
}
