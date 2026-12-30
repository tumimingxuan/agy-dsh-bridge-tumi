import path from 'node:path';
import { spawn } from 'node:child_process';
import { cleanupEvidence } from './cleanup-evidence.mjs';

function hasExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child, timeoutMs) {
  if (hasExited(child)) return Promise.resolve({ code: child.exitCode });
  return new Promise((resolve) => {
    const finish = (result) => {
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
      resolve(result);
    };
    const onExit = (code) => finish({ code });
    const onError = (error) => finish({ errorCode: error.code });
    const timer = setTimeout(() => finish({ timedOut: true }), timeoutMs);
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

function killDirect(child, signal) {
  if (hasExited(child)) return;
  try { child.kill(signal); } catch {}
}

async function stopWindowsTree(pid) {
  // Use an absolute executable path and keep utility output out of logs and state.
  const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
  let utility;
  let result;
  try {
    utility = spawn(taskkill, ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    // A failed attempt to kill the utility after the deadline can also emit an error.
    utility.on('error', () => {});
    result = await waitForExit(utility, 3000);
  } catch (error) {
    result = { errorCode: error.code };
  }
  if (result.timedOut) {
    killDirect(utility, 'SIGKILL');
    return 'tree_stop_timeout';
  }
  if (result.code === 0) return 'windows_tree_stopped';
  if (typeof result.code === 'number') return 'tree_stop_rejected';
  return ['EACCES', 'EPERM'].includes(result.errorCode) ? 'tree_stop_denied' : 'tree_stop_unavailable';
}

export async function stopOwnedChild(child) {
  if (!child) return cleanupEvidence('no_local_child');
  if (!child.pid) return cleanupEvidence('child_not_started');
  if (hasExited(child)) return cleanupEvidence('child_already_exited');

  if (process.platform === 'win32') {
    let reason = await stopWindowsTree(child.pid);
    if (reason === 'windows_tree_stopped') {
      const result = await waitForExit(child, 1000);
      if (Object.hasOwn(result, 'code')) return cleanupEvidence(reason);
      reason = 'direct_exit_unobserved';
    }
    killDirect(child, 'SIGTERM');
    await waitForExit(child, 1000);
    return cleanupEvidence(reason);
  }

  killDirect(child, 'SIGTERM');
  if ((await waitForExit(child, 3000)).timedOut) {
    killDirect(child, 'SIGKILL');
    await waitForExit(child, 1000);
  }
  return cleanupEvidence('direct_only');
}
