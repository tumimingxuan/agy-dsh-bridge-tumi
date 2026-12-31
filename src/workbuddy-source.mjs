import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ConnectionError } from './connections.mjs';

export class WorkBuddySourceError extends ConnectionError {
  constructor(sourceReason) {
    super('WORKBUDDY_SOURCE_UNVERIFIED');
    this.sourceReason = sourceReason;
  }
}

// Runtime files from the reviewed WorkBuddy 0.8.8 npm archive. The entry imports
// only these relative modules and Node builtins.
export const workBuddyArtifact = {
  digest: '39efc5e3273d9a687117d3465841e660492bdeea135be669c6fa23035b5c681b',
  files: ['package.json', 'src/account/auth.js', 'src/account/credits.js', 'src/account/pool.js',
    'src/catalog/availability.js', 'src/catalog/busy.js', 'src/catalog/catalog-cache.js', 'src/catalog/catalog.js',
    'src/catalog/model-prefs.js', 'src/catalog/official-list.js', 'src/core/http.js', 'src/core/paths.js',
    'src/core/regions.js', 'src/core/topology.js', 'src/index.js', 'src/llm/adapter.js', 'src/llm/endings.js',
    'src/llm/recovery.js', 'src/llm/sse.js', 'src/llm/wire.js', 'src/panel/api.js'],
};

export async function regularFileStamp(file, maxBytes) {
  const stat = await fs.lstat(file, { bigint: true });
  if (!stat.isFile() || (maxBytes !== undefined && stat.size > BigInt(maxBytes))) throw Error();
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

export async function verifyWorkBuddySource(plugin, home, artifact = workBuddyArtifact) {
  let reason = 'WORKBUDDY_PLUGIN_ENTRY_UNVERIFIED';
  let mandatoryFile = true;
  try {
    const root = await fs.realpath(path.dirname(path.dirname(plugin)));
    mandatoryFile = false;
    const relative = path.relative(await fs.realpath(home), root);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw new WorkBuddySourceError('WORKBUDDY_PLUGIN_OUTSIDE_HOME');
    }
    const sourceDirs = new Set(artifact.files.map((file) => path.dirname(file)).filter((dir) => dir !== '.'));
    sourceDirs.add('src');
    for (const dir of sourceDirs) {
      const shadowManifest = path.join(root, dir, 'package.json');
      const absent = await fs.lstat(shadowManifest).then(() => false, (error) => error.code === 'ENOENT');
      if (!absent) throw Error();
    }
    const hash = createHash('sha256');
    for (const name of artifact.files) {
      const file = path.join(root, name);
      reason = 'WORKBUDDY_PLUGIN_ENTRY_UNVERIFIED';
      mandatoryFile = name === 'package.json' || name === 'src/index.js';
      const stamp = await regularFileStamp(file);
      if (await fs.realpath(file) !== file) throw Error();
      reason = 'WORKBUDDY_RELEASE_UNVERIFIED';
      const handle = await fs.open(file, 'r');
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > 128 * 1024) throw Error();
        const bytes = Buffer.alloc(stat.size + 1);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
        if (bytesRead !== stat.size || await regularFileStamp(file) !== stamp) throw Error();
        const contents = bytes.subarray(0, bytesRead);
        if (name === 'package.json') {
          const pkg = JSON.parse(contents.toString('utf8'));
          if (pkg?.name !== '@huai_xin/dsh-workbuddy') throw new WorkBuddySourceError('WORKBUDDY_PLUGIN_ENTRY_UNVERIFIED');
          if (pkg.version !== '0.8.8') throw new WorkBuddySourceError('WORKBUDDY_PLUGIN_VERSION_UNSUPPORTED');
        }
        hash.update(name + '\0' + bytesRead + '\0').update(contents);
      } finally { await handle.close(); }
    }
    reason = 'WORKBUDDY_RELEASE_UNVERIFIED';
    if (hash.digest('hex') !== artifact.digest) throw Error();
    return path.join(root, 'src', 'index.js');
  } catch (error) {
    if (error instanceof WorkBuddySourceError) throw error;
    const missing = error.code === 'ENOENT' || error.code === 'ENOTDIR';
    throw new WorkBuddySourceError(missing
      ? (mandatoryFile ? 'WORKBUDDY_PLUGIN_MISSING' : 'WORKBUDDY_RELEASE_UNVERIFIED')
      : reason);
  }
}

export async function snapshotDshInstallation(entry) {
  let files;
  if (entry.source === 'desktop-app' && entry.electron && entry.args.length === 2 && entry.args[0] === '--expose-internals') {
    const archive = path.join(path.dirname(entry.cmd), 'resources', 'app.asar');
    const script = path.join(archive, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');
    if (entry.args[1] !== script) throw new WorkBuddySourceError('WORKBUDDY_CLI_ENTRY_UNSUPPORTED');
    files = [entry.cmd, archive];
  } else if (entry.source === 'npm' && entry.entry && entry.cmd === process.execPath &&
      entry.args.length === 1 && entry.args[0] === entry.entry && path.isAbsolute(entry.entry)) {
    files = [entry.cmd, entry.entry];
  } else throw new WorkBuddySourceError('WORKBUDDY_CLI_ENTRY_UNSUPPORTED');
  try { return await Promise.all(files.map(async (file) => [await fs.realpath(file), await regularFileStamp(file)])); }
  catch { throw new WorkBuddySourceError('WORKBUDDY_CLI_FILES_UNVERIFIED'); }
}
