import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';

function testHost(panels, marker) {
  const iframe = document.querySelector('iframe');
  const result = document.querySelector('#result');
  let active;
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
    } else if (data.method === 'tools/call') {
      const { name, arguments: args } = data.params;
      if (name === 'bridge_list_missions') {
        reply = { structuredContent: { activeMissionId: state.missionId, missions: [{ missionId: state.missionId }] } };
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
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url?.startsWith('/panel?')) res.end(appHtml);
    else if (req.url === '/') res.end(hostHtml);
    else { res.statusCode = 404; res.end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const { stdout } = await promisify(execFile)(browser, [
      '--headless', '--disable-background-networking', '--disable-component-update', '--disable-sync',
      '--no-first-run', '--no-default-browser-check', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--window-size=1440,1024', '--virtual-time-budget=20000', '--dump-dom',
      `--user-data-dir=${path.join(tmpDir, 'headless-profile')}`,
      `http://127.0.0.1:${server.address().port}/`,
    ], { windowsHide: true, encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
    const result = stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    const expected = 'PASS ' + panels.map(({ snapshot, lang }) => snapshot.missionId + '/' + lang).join(' ');
    assert.equal(result, expected);
    console.log('[PASS] Chromium loaded MCP HTML, blocked tasks, run cards and terminal messages: ' + result.slice(5));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
