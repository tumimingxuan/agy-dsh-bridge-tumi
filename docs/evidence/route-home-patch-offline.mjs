import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCurrentRoute } from '../../src/cli-probe.mjs';

// Only run native help and configuration dumps in a newly created fictional home.
const install = process.argv[2];
assert.ok(install, 'Pass the trusted DSH Desktop installation directory.');
const executable = path.join(path.resolve(install), 'DeepSeek Harness.exe');
const cli = path.join(path.resolve(install), 'resources', 'app.asar', 'dsh', 'node_modules',
  '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');
const tempRoot = fs.realpathSync(os.tmpdir());
const root = fs.mkdtempSync(path.join(tempRoot, 'bridge-home-fixture-'));
const home = path.join(root, 'home');
const cwd = path.join(root, 'work');
const profile = path.join(home, 'profiles', 'bridge-fixture');
const homePatch = path.join(home, 'cordis.patch.yml');
const overlay = path.join(root, 'fictional-overlay.yml');
const extension = path.join(root, 'fictional-extension.cjs');
const activated = path.join(root, 'unexpected-extension-start');
const guard = path.join(root, 'offline-network.cjs');
const networkGuardInstalled = path.join(root, 'native-network-guard-installed');
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(SystemRoot|Windir|SystemDrive|ComSpec|PATH|PATHEXT)$/i.test(key))),
  HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, DSH_HOME: home, DSH_AGENTS_HOME: home,
  TEMP: root, TMP: root, DSH_TELEMETRY_DISABLED: '1', OTEL_SDK_DISABLED: 'true', ELECTRON_RUN_AS_NODE: '1',
  NODE_OPTIONS: '--require="' + guard.replaceAll('\\', '/') + '"',
};

function invoke(args) {
  assert.ok(['--help', '--version', '--dump-config', '--dump-default-config'].includes(args.at(-1)));
  const result = spawnSync(executable, ['--expose-internals', cli, ...args], {
    cwd, env, windowsHide: true, timeout: 5000, maxBuffer: 256 * 1024,
  });
  assert.equal(typeof result.status, 'number', 'Native offline command did not finish.');
  return { status: result.status, stdout: result.stdout.toString('utf8'),
    stdoutBytes: result.stdout, stderrBytes: result.stderr };
}

const routeRow = (provider, model) => ({ id: 'agent-default-model', config: { provider, model } });
const dump = (...flags) => invoke(['--profile', 'bridge-fixture', ...flags, '--dump-config']);
const row = (stdout, id) => stdout.split(/(?=^- id: )/m).find((entry) => entry.startsWith('- id: ' + id + '\n'));
const provider = '@huai_xin/dsh-workbuddy/cn';

try {
  fs.writeFileSync(guard, `
    const deny = () => { throw Error('Offline fixture disallows network'); };
    require('node:net').Socket.prototype.connect = deny;
    require('node:dgram').createSocket = deny;
    globalThis.fetch = deny;
    if (process.versions.electron) require('node:fs').writeFileSync(${JSON.stringify(networkGuardInstalled)}, 'ready');
  `, { flag: 'wx' });
  fs.mkdirSync(profile, { recursive: true });
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-bridge-fixture', private: true, dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless'] } },
  }), { flag: 'wx' });
  fs.writeFileSync(path.join(profile, 'cordis.patch.yml'), JSON.stringify([
    routeRow('fictional-profile-provider', 'fictional-profile-model'),
  ]), { flag: 'wx' });
  fs.writeFileSync(overlay, JSON.stringify([
    routeRow(provider, 'fictional-confirmed-model'), { id: 'tool-bash', disabled: true },
  ]), { flag: 'wx' });
  fs.writeFileSync(extension,
    'require("node:fs").writeFileSync(' + JSON.stringify(activated) + ', "fictional");', { flag: 'wx' });

  assert.match(invoke(['--version']).stdout, /\b0\.4\.0-rc\.2\b/);
  assert.ok(fs.existsSync(networkGuardInstalled), 'Native DSH did not install the offline network guard.');
  const help = invoke(['--help']);
  const profileHelp = invoke(['--profile', 'bridge-fixture', '--help']);
  assert.equal(help.status, 0);
  assert.equal(profileHelp.status, 0);
  assert.match(help.stdout, /--dump-default-config/);
  assert.match(help.stdout, /--dump-config/);
  assert.doesNotMatch(help.stdout + profileHelp.stdout, /--(?:ignore|skip|no)-(?:home|user)[-\w]*/);

  const desktopPlugin = path.join(home, 'profiles', 'desktop', 'node_modules', '@huai_xin', 'dsh-workbuddy');
  const plugin = path.join(desktopPlugin, 'src', 'index.js');
  fs.mkdirSync(path.dirname(plugin), { recursive: true });
  fs.writeFileSync(plugin, 'throw new Error("Fictional plugin must not mount.");', { flag: 'wx' });
  fs.writeFileSync(path.join(desktopPlugin, 'package.json'), JSON.stringify({
    name: '@huai_xin/dsh-workbuddy', version: '0.8.8',
  }), { flag: 'wx' });
  const files = ['package.json', 'src/index.js'];
  const hash = createHash('sha256');
  for (const file of files) {
    const data = fs.readFileSync(path.join(desktopPlugin, file));
    hash.update(file + '\0' + data.length + '\0').update(data);
  }
  const expectedWorkBuddy = { files, digest: hash.digest('hex') };
  const capturedOverlay = path.join(root, 'captured-fictional-production-overlay.yml');
  const wrapper = path.join(root, 'offline-cli.cjs');
  fs.writeFileSync(wrapper, [
    'const fs = require("node:fs"), { spawnSync } = require("node:child_process");',
    'const exe = ' + JSON.stringify(executable) + ', cli = ' + JSON.stringify(cli) + ', capture = ' +
      JSON.stringify(capturedOverlay) + '; const args = process.argv.slice(2);',
    'if (!["--dump-config", "--dump-default-config"].includes(args.at(-1))) {',
    '  process.stdin.resume(); console.log(JSON.stringify({ type: "final", text: "OK" }));',
    '} else {',
    '  if (args.at(-1) === "--dump-config") fs.copyFileSync(args[args.indexOf("--patch") + 1], capture);',
    '  const result = spawnSync(exe, ["--expose-internals", cli, ...args], { stdio: "inherit", timeout: 5000 });',
    '  process.exitCode = result.status ?? 90;',
    '}',
  ].join('\n'), { flag: 'wx' });
  const route = { engine: 'dsh', provider, model: 'fictional-confirmed-model', effort: 'high' };
  const launchFixture = async (name, targetHome = home, targetPlugin = plugin) => {
    const probeRoot = path.join(root, name);
    const baselineHome = path.join(probeRoot, 'baseline-home');
    fs.mkdirSync(baselineHome, { recursive: true });
    return runCurrentRoute({
      entry: { cmd: process.execPath, args: [wrapper], entry: wrapper, source: 'npm' },
      assets: { root: probeRoot, cwd, env: { ...env, DSH_HOME: baselineHome } }, route,
      home: targetHome, plugin: targetPlugin, signal: AbortSignal.timeout(15000), selectionCurrent: () => true,
      simulation: true, expectedWorkBuddy,
    });
  };
  const productionPlan = await launchFixture('unpatched');
  assert.equal(productionPlan.code, 'SIMULATED_OK');
  assert.equal(productionPlan.profileCleanup, 'confirmed');
  assert.ok(fs.existsSync(capturedOverlay));
  console.log('[PASS] Production overlay accepted by the native offline CLI; model launch replaced by a fictional response.');

  const cases = [
    ['no home patch', null, 'fictional-profile-model'],
    ['benign WorkBuddy selection', [routeRow(provider, 'fictional-existing-model')], 'fictional-existing-model'],
    ['different provider and model', [routeRow('fictional-other-provider', 'fictional-other-model')], 'fictional-other-model'],
    ['tool re-enable and extra extension', [
      { id: 'tool-bash', disabled: false },
      { insert: [{ id: 'fictional-extra', name: pathToFileURL(extension).href }] },
    ], 'fictional-profile-model'],
    ['unknown patch format', 'not a patch sequence', null],
  ];
  for (const [label, patch, model] of cases) {
    if (patch !== null) fs.writeFileSync(homePatch, typeof patch === 'string' ? patch : JSON.stringify(patch));
    const before = dump();
    const after = dump('--patch', overlay);
    const baseline = invoke(['--profile', 'bridge-fixture', '--dump-default-config']);
    assert.equal(baseline.status, 0);
    assert.doesNotMatch(baseline.stdout, /fictional-(?:profile|existing|other|confirmed|extra)/);
    assert.equal(before.status, model ? 0 : 1);
    assert.equal(after.status, model ? 0 : 1);
    if (model) {
      assert.ok(row(before.stdout.replace(/\r\n/g, '\n'), 'agent-default-model')?.includes(model));
      const effective = row(after.stdout.replace(/\r\n/g, '\n'), 'agent-default-model');
      assert.ok(effective?.includes(provider) && effective.includes('fictional-confirmed-model'));
    }
    if (label === 'tool re-enable and extra extension') {
      const tool = row(after.stdout.replace(/\r\n/g, '\n'), 'tool-bash');
      assert.match(tool, /^  disabled: true$/m);
      assert.match(after.stdout, /^- id: fictional-extra\r?$/m);
    }
    assert.equal(fs.existsSync(activated), false);
    console.log('[PASS] ' + label);
  }

  // The same filename is essential: even the renderer's provenance comments match.
  const defaultRow = routeRow(provider, 'fictional-existing-model');
  const snapshot = (rows) => {
    fs.writeFileSync(homePatch, JSON.stringify(rows));
    return [dump(), dump('--patch', overlay), dump('--patch', capturedOverlay)];
  };
  const sameDumps = (left, right) => left.every((result, index) => {
    const other = right[index];
    return result.status === 0 && other.status === 0 && !result.stderrBytes.length &&
      result.stdoutBytes.equals(other.stdoutBytes) && result.stderrBytes.equals(other.stderrBytes);
  });
  const oneEdit = snapshot([defaultRow]);
  const duplicateEdit = snapshot([
    routeRow('fictional-overwritten-provider', 'fictional-overwritten-model'), defaultRow,
  ]);
  assert.ok(sameDumps(oneEdit, duplicateEdit), 'Expected the reviewed CLI to collapse repeated patches.');
  assert.ok(sameDumps(oneEdit, snapshot([defaultRow, defaultRow])), 'Expected identical updates to collapse.');
  console.log('[PASS] Single and repeated home edits have identical complete dumps, even before the CLI overlay.');

  const toolRow = { id: 'tool-bash', disabled: false, config: { fixture: 'fictional-marker' } };
  const singleTool = snapshot([toolRow]);
  assert.ok(sameDumps(singleTool, snapshot([toolRow, toolRow])), 'Expected repeated tool edits to collapse.');
  console.log('[PASS] Single and repeated tool edits have identical complete dumps.');

  const address = pathToFileURL(extension).href;
  const registered = [{ insert: [{ id: 'dsh-workbuddy', name: address }] }, defaultRow];
  const beforeChange = snapshot(registered);
  fs.writeFileSync(extension, 'module.exports = { fictional: true };');
  assert.ok(sameDumps(beforeChange, snapshot(registered)), 'A dump is not evidence of module content.');
  assert.equal(fs.existsSync(activated), false);
  console.log('[PASS] Substituting bytes at a declared module URI leaves the dump unchanged.');

  fs.writeFileSync(overlay, JSON.stringify([{ insert: [{ id: 'dsh-workbuddy', name: address }] }]));
  const duplicated = dump('--patch', overlay);
  assert.equal(duplicated.status, 0);
  assert.equal([...duplicated.stdout.matchAll(/^- id: dsh-workbuddy\r?$/gm)].length, 2);
  console.log('[PASS] Re-inserting an existing WorkBuddy row produces duplicate effective IDs.');

  const checkSharing = `
    $ErrorActionPreference = 'Stop'
    $fixtureHome = [IO.Path]::Combine($env:BRIDGE_FICTIONAL_LOCK_ROOT, 'home')
    $file = [IO.Path]::Combine($fixtureHome, 'cordis.patch.yml')
    $mode = [IO.FileMode]::Open
    $lock = [IO.File]::Open($file, $mode, [IO.FileAccess]::Read, [IO.FileShare]::Read)
    try {
      $reader = [IO.File]::Open($file, $mode, [IO.FileAccess]::Read, [IO.FileShare]::Read)
      $reader.Dispose()
      $writeDenied = $false
      try {
        $writer = [IO.File]::Open($file, $mode, [IO.FileAccess]::Write, [IO.FileShare]::Read)
        $writer.Dispose()
      } catch { $writeDenied = ($_.Exception.GetBaseException().HResult -band 65535) -eq 32 }
      $renameDenied = $false
      try { [IO.File]::Move($file, [IO.Path]::Combine($fixtureHome, 'fictional-other.yml')) }
      catch { $renameDenied = ($_.Exception.GetBaseException().HResult -band 65535) -eq 32 }
      $sidecar = [IO.Path]::Combine($fixtureHome, '.env')
      if ([IO.File]::Exists($sidecar)) { exit 2 }
      [IO.File]::WriteAllText($sidecar, 'BRIDGE_FICTIONAL_MARKER=1')
      if (!$writeDenied -or !$renameDenied -or ![IO.File]::Exists($sidecar)) { exit 3 }
    } finally { $lock.Dispose() }
  `;
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell',
    'v1.0', 'powershell.exe');
  const locking = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(checkSharing, 'utf16le').toString('base64')], {
    cwd, env: { ...env, BRIDGE_FICTIONAL_LOCK_ROOT: root }, windowsHide: true, timeout: 5000, maxBuffer: 8192,
  });
  assert.equal(locking.status, 0, 'Expected Windows sharing protection to cover only the opened patch.');
  console.log('[PASS] Windows read sharing blocks write and rename of the open patch while a sibling can appear.');
  fs.unlinkSync(path.join(home, '.env'));

  const launchCases = [
    ['benign', [defaultRow], 'SIMULATED_OK'],
    ['existing', [{ insert: [{ id: 'dsh-workbuddy', name: pathToFileURL(plugin).href }] }, defaultRow], 'SIMULATED_OK'],
    ['extra', [{ insert: [{ id: 'unknown-added-row', name: 'fictional-module' }] }], 'WORKBUDDY_CONFIG_MISMATCH',
      ['row_membership', 'other_configuration']],
    ['other-source', [{ insert: [{ id: 'dsh-workbuddy', name: address }] }], 'WORKBUDDY_CONFIG_MISMATCH', ['plugin_entry']],
  ];
  for (const [label, patch, expected, categories] of launchCases) {
    fs.writeFileSync(homePatch, JSON.stringify(patch));
    const result = await launchFixture(label);
    assert.equal(result.code, expected);
    assert.equal(result.request, expected === 'SIMULATED_OK' ? 'launched' : 'not_sent');
    assert.deepEqual(result.configDifferences, categories);
    console.log('[PASS] Native effective configuration through production planner: ' + label);
  }
  const junction = path.join(root, 'fictional home junction');
  const linkedPlugin = path.join(junction, path.relative(home, plugin));
  fs.symlinkSync(home, junction, 'junction');
  try {
    fs.writeFileSync(homePatch, JSON.stringify([
      { insert: [{ id: 'dsh-workbuddy', name: pathToFileURL(linkedPlugin).href }] }, defaultRow,
    ]));
    const result = await launchFixture('existing-junction', junction, linkedPlugin);
    assert.equal(result.code, 'SIMULATED_OK');
    assert.equal(result.request, 'launched');
    console.log('[PASS] Native existing WorkBuddy row through a real junction matched the physical source.');
  } finally { fs.unlinkSync(junction); }
  console.log('[PASS] DSH 0.4.0-rc.2 offline config precedence. No plugin or model was launched.');
} finally {
  if (path.dirname(fs.realpathSync(root)) === tempRoot) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
