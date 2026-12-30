import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';

function testHost(panels, marker, shot = false) {
  const iframe = document.querySelector('iframe');
  const result = document.querySelector('#result');
  let active;
  let openedUrl;
  window.addEventListener('message', ({ source, data }) => {
    if (source !== iframe.contentWindow || data?.jsonrpc !== '2.0' || data.id == null) return;
    const state = active.snapshot;
    let reply;
    if (data.method === 'ui/initialize') {
      reply = {
        protocolVersion: data.params.protocolVersion,
        hostInfo: { name: 'Local panel test host', version: '1.0.0' },
        hostCapabilities: { serverTools: {} },
        hostContext: {},
      };
    } else if (data.method === 'ui/open-link') {
      openedUrl = data.params.url;
      reply = {};
    } else if (data.method === 'tools/call') {
      const { name, arguments: args } = data.params;
      if (name === 'bridge_list_missions') {
        reply = { structuredContent: { activeMissionId: state.missionId,
          missions: [{ missionId: state.missionId, title: state.state.title || state.missionId }] } };
      }
      if (name === 'bridge_get_state') {
        reply = { structuredContent: args.sinceLine ? { ...state, transcriptDelta: [] } : state };
      }
    }
    if (reply) source.postMessage({ jsonrpc: '2.0', id: data.id, result: reply }, location.origin);
  });

  const check = (condition, description) => {
    if (!condition) throw new Error(description);
  };
  const waitFor = async (query, description) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const value = query();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(description);
  };
  const seen = [];
  (async () => {
    for (const panel of panels) {
      active = panel;
      localStorage.setItem('dsh_bridge_lang_v1', panel.lang);
      const loaded = new Promise((resolve) => iframe.addEventListener('load', resolve, { once: true }));
      iframe.src = '/panel?visit=' + seen.length;
      await loaded;
      const doc = iframe.contentDocument;
      const run = panel.snapshot.state.runs.find((entry) => entry.workerId === 'target');
      const card = await waitFor(() => doc.querySelector(`.run-card[data-run-id="${run.runId}"]`), 'run card missing');
      check(card.getClientRects().length > 0 && card.innerText.includes(panel.task) &&
        card.innerText.includes(panel.cleanup) && card.innerText.includes(panel.reason), 'run card labels');
      check(doc.querySelector(`.task-row[data-status="blocked"] [data-open-run="${run.runId}"]`), 'blocked task ownership');
      card.click();
      const terminal = await waitFor(() => doc.querySelector('#conversationStream .msg-bubble.role-system'), 'terminal message missing');
      check(doc.querySelectorAll('#conversationStream .msg-bubble.role-system').length === 1, 'duplicate terminal message');
      check(terminal.getClientRects().length > 0 && terminal.innerText.includes(panel.task) &&
        terminal.innerText.includes(panel.cleanup) && terminal.innerText.includes(panel.reason), 'terminal labels');
      check(!doc.body.innerText.includes(marker) && !doc.body.innerHTML.includes(marker), 'private marker leaked');
      if (!seen.length || panel.lang === 'en') {
        const button = doc.querySelector('#connectionsBtn');
        const dialog = doc.querySelector('#connectionsDialog');
        const picker = doc.querySelector('#missionSelect');
        const pin = doc.querySelector('#pinMissionBtn');
        if (pin.getAttribute('aria-pressed') === 'false') pin.click();
        const mission = picker.value;
        const pane = doc.querySelector('#overviewPane');
        const initialScroll = pane.scrollTop;
        button.click();
        check(dialog.open && button.textContent === (panel.lang === 'en' ? 'Connections' : '连接设置'), 'connection shortcut');
        doc.querySelector('#connectApi').click();
        if (shot) return;
        openedUrl = undefined;
        doc.querySelector('#connectionsOpen').click();
        await waitFor(() => openedUrl === 'http://127.0.0.1:47841/#api-' + panel.lang, 'local settings URL');
        doc.querySelector('#connectionsClose').click();
        await waitFor(() => !dialog.open && doc.activeElement === button, 'restore keyboard focus');
        check(pin.getAttribute('aria-pressed') === 'true' && picker.value === mission, 'restore pinned mission');
        check(pane.scrollTop === initialScroll && terminal.isConnected, 'restore overview and conversation');
        pin.click();
      }
      seen.push(panel.snapshot.missionId + '/' + panel.lang);
    }
    result.textContent = 'PASS ' + seen.join(' ');
  })().catch((error) => { result.textContent = 'FAIL ' + active.snapshot.missionId + ' ' + error.message; });
}

export async function testHeadlessPanel(browser, tmpDir, appHtml, panels, marker) {
  const input = JSON.stringify([panels, marker]).replaceAll('<', '\\u003c');
  const hostHtml = `<!doctype html><meta charset="utf-8"><title>Local panel test</title>
    <iframe width="1300" height="850"></iframe><pre id="result">PENDING</pre>
    <script>(${testHost.toString()})(...${input})</script>`;
  const screenshotHost = (panel) => {
    const params = JSON.stringify([[panel], marker, true]).replaceAll('<', '\\u003c');
    return `<!doctype html><meta charset="utf-8"><style>
      html, body, iframe { width:100%; height:100%; margin:0; border:0; overflow:hidden; }
      pre { display:none; }</style><iframe></iframe><pre id="result"></pre>
      <script>(${testHost.toString()})(...${params})</script>`;
  };
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url?.startsWith('/panel?')) res.end(appHtml);
    else if (req.url === '/') res.end(hostHtml);
    else if (req.url === '/shot-en') res.end(screenshotHost(panels.find((panel) => panel.lang === 'en')));
    else if (req.url === '/shot-zh') res.end(screenshotHost(panels.find((panel) => panel.lang === 'zh')));
    else { res.statusCode = 404; res.end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const flags = [
      '--headless', '--disable-background-networking', '--disable-component-update', '--disable-sync',
      '--no-first-run', '--no-default-browser-check', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--virtual-time-budget=20000',
    ];
    const origin = 'http://127.0.0.1:' + server.address().port;
    const opts = { windowsHide: true, encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 };
    const { stdout } = await promisify(execFile)(browser, [...flags, '--window-size=1440,1024', '--dump-dom',
      `--user-data-dir=${path.join(tmpDir, 'headless-profile')}`, origin + '/'], opts);
    const result = stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    const expected = 'PASS ' + panels.map(({ snapshot, lang }) => snapshot.missionId + '/' + lang).join(' ');
    assert.equal(result, expected);
    const shots = process.env.DSH_BRIDGE_TEST_SCREENSHOTS;
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      for (const [name, width, lang] of [['dashboard-drawer-wide-en.png', 1280, 'en'], ['dashboard-drawer-narrow-zh.png', 500, 'zh']]) {
        await promisify(execFile)(browser, [...flags, '--window-size=' + width + ',950',
          '--screenshot=' + path.join(shots, name), `--user-data-dir=${path.join(tmpDir, 'headless-shot-' + lang)}`,
          origin + '/shot-' + lang], opts);
      }
    }
    console.log('[PASS] Chromium loaded MCP HTML, blocked tasks, run cards and terminal messages: ' + result.slice(5));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
