import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PROFILES_ROOT = path.resolve(
  process.env.DSH_PROFILES_ROOT || path.join(os.homedir(), '.dsh', 'profiles')
);
const argProfile = process.argv[2]; // optional: "web" or "desktop"

function findConnectionModule(profileDir) {
  const candidates = [
    path.join(profileDir, 'node_modules', 'dsh-plugin-chatgpt-siwc', 'lib', 'quota', 'connection.js'),
    path.join(PROFILES_ROOT, 'web', 'node_modules', 'dsh-plugin-chatgpt-siwc', 'lib', 'quota', 'connection.js'),
    path.join(PROFILES_ROOT, 'desktop', 'node_modules', 'dsh-plugin-chatgpt-siwc', 'lib', 'quota', 'connection.js'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function listQuotaHomes(profileDir) {
  const accountsFile = path.join(profileDir, 'chatgpt-siwc-quota-accounts.json');
  const accountsRoot = path.join(profileDir, 'chatgpt-siwc-codex-quota-accounts');
  const legacyRoot = path.join(profileDir, 'chatgpt-siwc-codex-quota');
  const parsed = readJsonSafe(accountsFile);
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.accounts)
      ? parsed.accounts
      : [];

  const results = [];
  for (const item of rawList) {
    const id = typeof item === 'string' ? item : item?.id;
    if (!id) continue;
    const candidateDir = path.join(accountsRoot, id);
    const home = fs.existsSync(candidateDir)
      ? candidateDir
      : id === 'legacy' && fs.existsSync(legacyRoot)
        ? legacyRoot
        : candidateDir;
    results.push({ id, home, sourceKey: item?.sourceKey });
  }

  if (!results.length && fs.existsSync(accountsRoot)) {
    for (const e of fs.readdirSync(accountsRoot, { withFileTypes: true })) {
      if (e.isDirectory()) {
        results.push({ id: e.name, home: path.join(accountsRoot, e.name) });
      }
    }
  }
  return results;
}

function fmtTime(val) {
  if (!val) return '-';
  const ms = typeof val === 'number' ? (val < 1e12 ? val * 1000 : val) : Date.parse(val);
  if (Number.isNaN(ms)) return String(val);
  return new Date(ms).toLocaleString('zh-CN', { hour12: false });
}

async function queryProfile(profileName) {
  const profileDir = path.join(PROFILES_ROOT, profileName);
  const modPath = findConnectionModule(profileDir);
  if (!modPath) {
    throw new Error(`dsh-plugin-chatgpt-siwc quota module not found under ${PROFILES_ROOT}`);
  }
  const { QuotaConnection } = await import(pathToFileURL(modPath).href);
  const homes = listQuotaHomes(profileDir);
  const out = [];
  for (const { id, home, sourceKey } of homes) {
    const conn = new QuotaConnection(
      id,
      home,
      {},
      {
        clear: async () => {},
        remember: async () => {},
        available: () => true,
      },
      sourceKey
    );
    try {
      await conn.refresh();
      const view = conn.status();
      out.push({ id, state: view.state, error: view.error, snapshot: view.snapshot });
    } finally {
      await conn.dispose();
    }
  }
  return out;
}

const targets = argProfile ? [argProfile] : ['web', 'desktop'];
let anySuccess = false;
let lastErr = null;
for (const name of targets) {
  let items;
  try {
    items = await queryProfile(name);
    anySuccess = true;
  } catch (err) {
    lastErr = err;
    continue;
  }
  const ready = items.filter((a) => a.snapshot);
  console.log(`=== Profile: ${name} (accounts=${items.length}, ready=${ready.length}) ===`);
  for (const item of items) {
    const s = item.snapshot;
    if (s?.buckets) {
      for (const b of s.buckets) {
        console.log(
          `  Bucket=${b.id} Plan=${b.planType ?? '?'} Credits=${b.credits?.unlimited ? 'unlimited' : (b.credits?.balance ?? '-')}`
        );
        for (const w of b.windows || []) {
          const label =
            w.windowDurationMins === 300
              ? '5h'
              : w.windowDurationMins === 10080
                ? '7d'
                : `${w.windowDurationMins}m`;
          const used = w.usedPercent;
          const rem = used != null ? 100 - used : '?';
          console.log(`    [${label}] 已用 ${used}% / 剩余 ${rem}% | 刷新时间: ${fmtTime(w.resetsAt)}`);
        }
      }
      if (s.updatedAt) console.log(`  UpdatedAt: ${fmtTime(s.updatedAt)}`);
    }
  }
  if (!argProfile && ready.length > 0) break;
}
if (!anySuccess && lastErr) {
  throw lastErr;
}
