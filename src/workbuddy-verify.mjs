import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { classifyWorkBuddyConfig } from './workbuddy-config-evidence.mjs';

// This process owns the config dump buffers. Its only output is an enumerated verdict.
const execute = promisify(execFile);
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const lockScript = `
  $ErrorActionPreference = 'Stop'
  $patch = [IO.File]::Open($env:BRIDGE_WORKBUDDY_PATCH, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
  try {
    [Console]::Out.WriteLine('READY')
    [void][Console]::In.ReadLine()
  } finally { $patch.Dispose() }
`;

async function withPatchLock(file, check) {
  if (process.platform !== 'win32') throw Error();
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell',
    'v1.0', 'powershell.exe');
  const lock = spawn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(lockScript, 'utf16le').toString('base64')], {
    env: { ...process.env, BRIDGE_WORKBUDDY_PATCH: file }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  lock.stdin.on('error', () => {});
  const closed = once(lock, 'close').catch(() => []);
  try {
    const ready = once(lock.stdout, 'data', { signal: AbortSignal.timeout(3000) });
    const [message] = await Promise.race([ready, closed]);
    if (!Buffer.isBuffer(message) || message.toString('ascii').trim() !== 'READY') throw Error();
    return await check();
  } finally {
    lock.stdin.end();
    if (lock.exitCode === null) {
      try { await once(lock, 'close', { signal: AbortSignal.timeout(1000) }); }
      catch { lock.kill(); }
    }
  }
}

function effectiveRows(bytes, origins) {
  const labels = new Set(['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless', ...origins]);
  if ([...labels].some((label) => /[\r\n]|, /.test(label))) throw Error();
  const lines = utf8.decode(bytes).split('\n');
  if (lines.pop() !== '') throw Error();
  const ids = new Set();
  const body = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.startsWith('# == ')) {
      // Only the reviewed renderer's group boundaries can carry provenance.
      const [origin, changed, ...excess] = line.slice(5).split(', patched by ');
      if (!labels.has(origin) || excess.length || (changed && changed.split(', ').some((label) => !labels.has(label))) ||
          !/^- id: [\w-]+$/.test(lines[index + 1] || '')) throw Error();
      continue;
    }
    if (line.startsWith('- ')) {
      const match = /^- id: ([\w-]+)$/.exec(line);
      if (!match || ids.has(match[1])) throw Error();
      ids.add(match[1]);
    } else if (line !== '' && !line.startsWith(' ')) throw Error();
    body.push(line);
  }
  if (!ids.size) throw Error();
  return { ids, body };
}

async function canonicalWorkBuddy(rows, { home, realHome, plugin, moduleEntry }) {
  const start = rows.body.indexOf('- id: dsh-workbuddy');
  if (start < 0) return null;
  const names = [];
  for (let index = start + 1; index < rows.body.length && !rows.body[index].startsWith('- '); index++) {
    if (rows.body[index].startsWith('  name:')) names.push(index);
  }
  if (names.length !== 1) return null;
  const [index] = names;
  const uri = /^  name: (file:\/\/\/[A-Za-z]:\/[^\s#?\\]+)$/.exec(rows.body[index])?.[1];
  if (!uri) return null;
  try {
    const filename = fileURLToPath(uri);
    // Accept only the already verified module's original local spelling and its physical
    // spelling. Never resolve another path supplied by the dump, including alternate links.
    if (pathToFileURL(filename).href !== uri || (filename !== plugin && filename !== moduleEntry) ||
        !/^[A-Za-z]:\\/.test(realHome) || !/^[A-Za-z]:\\/.test(moduleEntry)) return null;
    const relative = path.relative(realHome, moduleEntry);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) ||
        await realpath(home) !== realHome || await realpath(filename) !== moduleEntry) return null;
    rows.body[index] = '  name: ' + pathToFileURL(moduleEntry).href;
    return rows.body.join('\n');
  } catch { return null; }
}

async function verify(options) {
  const { entry, profile, overlay, existingOverlay, cwd, baselineHome, home, homePatch } = options;
  const dump = async (dshHome, patch, origins) => {
    const { stdout, stderr } = await execute(entry.cmd, [...entry.args,
      '--profile', profile, '--patch', patch, '--dump-config'], {
      env: { ...process.env, DSH_HOME: dshHome }, cwd, windowsHide: true, encoding: 'buffer',
      timeout: 4500, maxBuffer: 128 * 1024,
    });
    try {
      if (stderr.length) throw Error();
      return effectiveRows(stdout, origins);
    } finally {
      stdout.fill(0);
      stderr.fill(0);
    }
  };
  const expected = await canonicalWorkBuddy(await dump(baselineHome, overlay, [overlay]), options);
  if (expected === null) return 'MISMATCH baseline_entry';
  const compare = async (rows, match) => {
    const observed = await canonicalWorkBuddy(rows, options);
    if (observed === null) return 'MISMATCH plugin_entry';
    if (observed === expected) return match;
    const categories = classifyWorkBuddyConfig(expected, observed);
    return categories.length ? 'MISMATCH ' + categories.join(',') : 'MISMATCH other_configuration';
  };
  return withPatchLock(homePatch, async () => {
    const existing = await dump(home, existingOverlay, [existingOverlay, homePatch]);
    if (existing.ids.has('dsh-workbuddy')) {
      return compare(existing, 'EXISTING');
    }
    const inserted = await dump(home, overlay, [overlay, homePatch]);
    return compare(inserted, 'INSERTED');
  });
}

try {
  const input = await Array.fromAsync(process.stdin);
  const verdict = await verify(JSON.parse(Buffer.concat(input).toString('utf8')));
  process.stdout.write(verdict);
} catch {
  process.stdout.write('UNVERIFIED');
}
