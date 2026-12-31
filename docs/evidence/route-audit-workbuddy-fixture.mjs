// Replays selected methods from the verified public archive with fictional I/O.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
const archive = process.argv[2];
assert.ok(archive, 'Pass the published WorkBuddy 0.8.8 archive path');
assert.equal(createHash('sha256').update(fs.readFileSync(archive)).digest('hex'),
  'c8fb4cfa45e730845b9737c3b9bd43288e49cd1359b067ed311747cc27919f9a', 'Unexpected public archive');
const read = (file) => execFileSync('tar.exe', ['-xOf', archive, 'package/src/llm/' + file],
  { encoding: 'utf8' }).replaceAll('\r\n', '\n');
const adapter = read('adapter.js');
const recovery = read('recovery.js').replace(/^export \{ .+ \}$/m, '').replace(/\bexport const /g, 'const ');
const method = (name) => {
  const found = adapter.match(new RegExp('^  (?:async \\*?)?' + name + '\\([^\\n]*\\n[\\s\\S]*?^  }', 'm'));
  assert.ok(found, name);
  return found[0];
};
const names = ['providerRetryPolicy', 'send', 'stream', 'recoverable', 'sendAcrossAccounts', 'streamRound'];
const failCodes = adapter.match(/^const FAILS_OVER = new Set\(\[.+\]\)$/m)[0];
const channel = adapter.match(/^function isUnapprovedChannel\(body\) \{[\s\S]+?^}/m)[0];
const source = [recovery, failCodes, channel, 'class Probe {', ...names.map(method), '}; Probe'].join('\n');
let active;
const Adapter = vm.runInNewContext(source, {
  fetch: (url, request) => active.fetch(url, request),
  freshToken: async (_, slot) => slot.token,
  refreshRegion: async (_, slot) => {
    active.refreshes++;
    if (!active.refresh) return {};
    slot.token = 'fictional-refreshed';
    return { refreshed: true };
  },
  dumpRejectedRequest: () => {},
  accountOf: (slot) => slot.id,
  PRIMARY_ACCOUNT: 'primary',
  FAIL_OVER_REASON: {},
  requestFailure: (_, status, body) => Object.assign(new Error('Fictional refusal'), {
    code: /14018/.test(body) ? 'QUOTA' : status === 401 || status === 403 ? 'AUTH' : 'SERVER',
  }),
  errorDetail: () => '',
});
const finish = (reason) => ({ type: 'finish', reason });
const normal = { status: 200, chunks: [{ type: 'text-delta', text: 'OK' }, finish({ kind: 'stop' })] };
const channelReject = { status: 400, body: '11128 Illegal API invocation from an unapproved channel' };
const cut = { status: 200, chunks: [
  { type: 'text-delta', text: 'fictional draft' }, finish({ kind: 'error', failure: { code: 'TRANSPORT' } }),
] };
const reasoning = { status: 200, chunks: [
  { type: 'reasoning-delta', text: 'fictional thought' }, finish({ kind: 'stop' }),
] };

async function scenario(label, rows, { accounts = 1, routes = 1, refresh = false, reject = false, aborted = false } = {}) {
  const probe = new Adapter();
  assert.equal(probe.providerRetryPolicy(), undefined);
  const slots = ['primary', 'secondary'].slice(0, accounts).map((id) => ({ id, token: 'fictional-' + id }));
  const posts = [];
  active = {
    refresh,
    refreshes: 0,
    async fetch(url, request) {
      assert.equal(request.method, 'POST');
      posts.push({ url, token: request.headers.test, body: JSON.parse(request.body) });
      const row = rows[posts.length - 1];
      assert.ok(row, 'unexpected extra POST');
      return { ...row, ok: row.status === 200, text: async () => row.body || '' };
    },
  };
  Object.assign(probe, {
    ctx: { logger: { info() {}, warn() {} } },
    region: { id: 'fictional-region', provider: 'fictional-provider' },
    sessionId: 'start',
    activeSlot: () => slots[0],
    accountOrder: () => slots,
    routes: () => Array.from({ length: routes }, (_, index) => ({ endpoint: 'http://127.0.0.1:9/fixture-' + index })),
    headers: (token) => ({ test: token }),
    rotateIdentity() { this.sessionId = 'rotated'; },
    rememberUnusable() {},
    async entryOf() { return {}; },
    async resolveImages() { return []; },
    buildBody({ messages, tools }, model) { return { model, messages, tools, session: this.sessionId }; },
    messageIdFor: () => 'fictional-message',
    async *consumeSse(response) { yield* response.chunks; },
  });
  const invoke = async () => {
    for await (const result of probe.stream({
      model: 'fictional-model', messages: [{ role: 'user', content: 'fictional prompt' }],
      tools: ['fictional-tool-disabled-on-continuation'], signal: { aborted },
    })) void result;
  };
  if (reject) await assert.rejects(invoke, /Fictional refusal/);
  else await invoke();
  assert.equal(posts.length, rows.length, label);
  assert.ok(posts.every(({ body }) => body.model === 'fictional-model'));
  const postedAccounts = new Set(posts.map(({ token }) => token === 'fictional-secondary' ? 'secondary' : 'primary'));
  const gateways = new Set(posts.map(({ url }) => url.match(/fixture-\d/)[0]));
  console.log(label + ' | POST ' + posts.length + ' | refresh ' + active.refreshes +
    ' | accounts ' + [...postedAccounts].join(',') + ' | gateways ' + [...gateways].join(','));
  return { posts, refreshes: active.refreshes };
}

await scenario('Normal', [normal]);
for (const [label, first] of [['Transport cutoff', cut], ['Reasoning-only stop', reasoning]]) {
  const { posts } = await scenario(label, [first, normal]);
  assert.equal(posts[1].body.messages.length, 2);
  assert.equal(posts[1].body.tools, undefined);
}
await scenario('Explicit cancel suppresses continuation', [cut], { aborted: true });
await scenario('Token-budget ending is not continued inside plugin', [
  { status: 200, chunks: [finish({ kind: 'max-tokens' })] },
]);
const rotatedSession = await scenario('Channel rejection rotates session', [channelReject, normal]);
assert.notEqual(rotatedSession.posts[0].body.session, rotatedSession.posts[1].body.session);
await scenario('Repeated channel rejection switches to secondary gateway',
  [channelReject, channelReject, normal], { routes: 2 });
for (const status of [401, 403]) {
  const { posts, refreshes } = await scenario('Auth ' + status + ' with successful refresh', [{ status }, normal],
    { refresh: true });
  assert.equal(refreshes, 1);
  assert.notEqual(posts[0].token, posts[1].token);
}
const quota = { status: 429, body: '14018' };
await scenario('Quota with one account', [quota], { reject: true });
await scenario('Quota with two accounts', [quota, normal], { accounts: 2 });
