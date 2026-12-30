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
import { apiFixture, closeServer, makeCliFixtures, settingsClient } from './connection-test.mjs';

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
  const rotatedApiKey = 'SYNTHETIC_BROWSER_API_ROTATED_157';
  const mock = apiFixture('browser-fixture', process.platform === 'win32' ? secret : '');
  const origin = await mock.listen();
  const dirSettings = path.join(dir, 'settings fixture');
  const store = createConnectionStore(dirSettings);
  const cli = await makeCliFixtures(dir);
  const cliKeys = { dsh: 'SYNTHETIC_BROWSER_DSH_KEY', codex: 'SYNTHETIC_BROWSER_CODEX_KEY' };
  const rotatedCliKeys = { dsh: 'SYNTHETIC_BROWSER_DSH_ROTATED', codex: 'SYNTHETIC_BROWSER_CODEX_ROTATED' };
  const cliModels = { dsh: 'deepseek-flash', codex: 'mock-codex' };
  const rotatedCliModels = { dsh: 'deepseek-v4-pro', codex: 'mock-codex-next' };
  const checksFor = (currentStore) => createConnectionChecks({
    store: currentStore, env: cli.env, request: cli.request, expectedDshProfile: cli.expectedDshProfile,
  });
  let service = await startSettings({ port: 0, store, checks: checksFor(store) });
  let browser;
  const shotDir = process.env.DSH_BRIDGE_TEST_SCREENSHOTS;
  try {
    browser = await startBrowser(binary, dir);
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

    await layout(1280, 950);
    await open('en');
    for (const engine of ['dsh', 'codex']) {
      await click(engine + 'Tab');
      await untilText('healthText', engine === 'dsh' ? '0.4.0-rc.2' : '0.180.0');
      await fill('name', engine === 'dsh' ? 'Fictional DSH' : 'Fictional Codex');
      if (engine === 'dsh') await fill('provider', 'deepseek-official');
      const options = await evaluate('Array.from(document.querySelectorAll("#models option"), e => e.value)');
      assert.ok(options.includes(cliModels[engine]));
      await fill('model', cliModels[engine]);
      const before = cli.calls.length;
      if (process.platform === 'win32') {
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

    const screenshots = [
      ['connections-wide-en.png', 1280, 1200, 'en', 'api'],
      ['connections-wide-zh.png', 1280, 1200, 'zh', 'dsh'],
      ['connections-narrow-zh.png', 430, 1580, 'zh', 'api'],
      ['connections-narrow-en.png', 430, 1400, 'en', 'codex'],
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
      if (tab !== 'api' && process.platform === 'win32') {
        await waitFor(() => evaluate('!document.getElementById("probe").disabled'), 'CLI probe unavailable');
        await click('probe');
        await untilText('result', lang === 'en' ? 'Probe succeeded' : '测通成功');
      }
      for (const key of Object.values(cliKeys)) assert.ok(!(await evaluate('document.documentElement.innerHTML')).includes(key));
      if (shotDir) {
        fs.mkdirSync(shotDir, { recursive: true });
        await evaluate('window.scrollTo(0, 0)');
        const { data } = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.writeFileSync(path.join(shotDir, name), Buffer.from(data, 'base64'));
      }
    }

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
    console.log('[PASS] browser API/DSH/Codex draft probe and models before save, rotation, cancel/retarget/expiry, restart and formal tasks');
  } finally {
    await Promise.all([browser?.close(), closeServer(service.server), closeServer(mock.server), closeServer(cli.server)]);
  }
}
