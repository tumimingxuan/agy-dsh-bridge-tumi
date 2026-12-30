import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { createConnectionChecks } from '../src/connection-checks.mjs';
import { createConnectionStore } from '../src/connections.mjs';
import { startSettings } from '../src/settings-server.mjs';
import { ROOT_DIR } from '../src/store.mjs';
import { apiFixture, closeServer, settingsClient } from './connection-test.mjs';

const exec = promisify(execFile);

async function waitFor(action, label) {
  for (let attempt = 0; attempt < 250; attempt++) {
    const result = await action();
    if (result) return result;
    await delay(20);
  }
  assert.fail(label);
}

async function startBrowser(binary, dir) {
  const profile = path.join(dir, 'isolated Chromium');
  const child = spawn(binary, [
    '--headless', '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--no-first-run', '--no-default-browser-check', '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profile, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  const closed = once(child, 'exit');
  const active = path.join(profile, 'DevToolsActivePort');
  let ws;
  try {
    const [port, browserPath] = await waitFor(() => fs.existsSync(active) &&
      fs.readFileSync(active, 'utf8').trim().split(/\r?\n/), 'Chromium debugging port unavailable');
    ws = new WebSocket('ws://127.0.0.1:' + port + browserPath);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const callbacks = new Map();
    let nextId = 0;
    ws.addEventListener('message', ({ data }) => {
      const { id, result, error } = JSON.parse(data);
      const callback = callbacks.get(id);
      if (!callback) return;
      callbacks.delete(id);
      callback(error, result);
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        callbacks.delete(id);
        reject(new Error('Chromium timed out in ' + method));
      }, 8000);
      callbacks.set(id, (error, result) => {
        clearTimeout(timer);
        if (error) reject(new Error('Chromium failed in ' + method));
        else resolve(result);
      });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => send(method, params, sessionId);
    const evaluate = async (expression) => {
      const result = await page('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error('Browser test script error');
      return result.result.value;
    };
    return { page, evaluate, close: async () => {
      try { await send('Browser.close'); } finally { ws.close(); await closed; }
    } };
  } catch (error) {
    ws?.close();
    child.kill();
    await closed.catch(() => {});
    throw error;
  }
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
  const mock = apiFixture('browser-fixture', process.platform === 'win32' ? secret : '');
  const origin = await mock.listen();
  const dirSettings = path.join(dir, 'settings fixture');
  const store = createConnectionStore(dirSettings);
  const mockChecks = createConnectionChecks({
    store,
    inspect: async (engine) => ({
      version: engine === 'codex' ? '1.2.3' : '4.5.6',
      installed: engine !== 'codex', login: 'UNKNOWN', source: 'path', probe: 'ISOLATION_UNAVAILABLE',
    }),
  });
  let service = await startSettings({ port: 0, store, checks: mockChecks });
  let browser;
  const shotDir = process.env.DSH_BRIDGE_TEST_SCREENSHOTS;
  try {
    browser = await startBrowser(binary, dir);
    const { page, evaluate } = browser;
    const click = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
    const fill = (id, value) => evaluate(`(() => {
      const input = document.getElementById(${JSON.stringify(id)});
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const text = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ')?.textContent || ""');
    const untilText = (id, contains) => waitFor(async () => (await text(id)).includes(contains), id + ' expected ' + contains);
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

    await layout(1280, 950);
    await open('en');
    await click('dshTab');
    await untilText('healthText', '4.5.6');
    await fill('name', 'Fictional DSH');
    await fill('provider', 'fictional-dsh');
    await fill('model', 'synthetic-dsh-model');
    await click('save');
    await untilText('feedback', 'Connection saved');
    await click('codexTab');
    await untilText('healthText', 'Not installed');
    await fill('name', 'Fictional Codex');
    await click('save');
    await untilText('feedback', 'Connection saved');
    await click('apiTab');
    await fill('name', 'Fictional API');
    await fill('provider', 'fictional-browser');
    await fill('baseUrl', origin + '/v1/');
    await click('loopback');
    await fill('model', 'manual-model');
    if (process.platform === 'win32') {
      await click('editSecret');
      await fill('secret', secret);
    } else {
      await fill('mode', 'anonymous');
    }
    await click('saveUse');
    await untilText('feedback', 'Default connection updated');
    const saved = store.list().connections.find((item) => item.engine === 'api');
    assert.equal(saved.model, 'manual-model');
    assert.equal(mock.calls.length, 0);
    assert.equal(await evaluate('document.querySelector("#secret").value'), '');
    assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);

    await fill('model', 'abandoned-model');
    await click('discard');
    assert.equal(await evaluate('document.querySelector("#model").value'), 'manual-model');
    await click('modelsBtn');
    await untilText('result', 'Model list fetched');
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#models option"), e => e.value)'), ['browser-fixture-model']);
    await fill('model', 'browser-fixture-model');
    await click('saveUse');
    await untilText('feedback', 'Default connection updated');
    await click('probe');
    await untilText('result', 'Probe succeeded');

    const screenshots = [
      ['connections-wide-en.png', 1280, 1130, 'en', 'api'],
      ['connections-wide-zh.png', 1280, 1130, 'zh', 'dsh'],
      ['connections-narrow-zh.png', 430, 1440, 'zh', 'api'],
      ['connections-narrow-en.png', 430, 980, 'en', 'codex'],
    ];
    let lang = 'en';
    for (const [name, width, height, nextLang, tab] of screenshots) {
      await layout(width, height);
      if (lang !== nextLang) { await click('language'); lang = nextLang; }
      await click(tab + 'Tab');
      assert.equal(await evaluate('document.documentElement.lang'), lang === 'en' ? 'en' : 'zh-CN');
      assert.equal(await evaluate('document.getElementById(' + JSON.stringify(tab + 'Tab') + ').getAttribute("aria-selected")'), 'true');
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'settings overflows viewport');
      assert.ok(!(await evaluate('document.documentElement.innerHTML')).includes(secret));
      if (shotDir) {
        fs.mkdirSync(shotDir, { recursive: true });
        const { data } = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.writeFileSync(path.join(shotDir, name), Buffer.from(data, 'base64'));
      }
    }

    await closeServer(service.server);
    service = await startSettings({ port: 0, store: createConnectionStore(dirSettings), checks: mockChecks });
    await open('en');
    assert.equal(await evaluate('document.querySelector("#model").value'), 'browser-fixture-model');
    assert.equal(await evaluate('document.querySelector("#secret").value'), '');
    assert.equal((await settingsClient(service)({ op: 'list' })).body.defaults.api, saved.id);
    const { stdout, stderr } = await exec(process.execPath, [path.join(ROOT_DIR, 'src', 'runner.mjs'),
      '--engine', 'api', '--connection', 'default', '--data-dir', path.join(dir, 'missions'),
      '--mission', 'browser-saved-fixture', '--prompt', 'Synthetic AGY dispatch', '--json'], {
      env: { ...process.env, DSH_BRIDGE_CONNECTIONS_DIR: dirSettings, OPENAI_API_KEY: 'SYNTHETIC_GLOBAL_UNUSED' },
      windowsHide: true, cwd: dir, timeout: 8000,
    });
    assert.equal(JSON.parse(stdout).text, 'browser-fixture synthetic output');
    assert.equal(mock.calls.at(-1).payload.model, 'browser-fixture-model');
    assert.equal(mock.calls.at(-1).auth, process.platform === 'win32' ? 'Bearer ' + secret : undefined);
    assert.ok(!(stdout + stderr).includes(secret));
    console.log('[PASS] Chromium completed DSH/Codex/API tabs, UI save, abandon, model selection, probe, restart and AGY runner');
  } finally {
    await Promise.all([browser?.close(), closeServer(service.server), closeServer(mock.server)]);
  }
}
