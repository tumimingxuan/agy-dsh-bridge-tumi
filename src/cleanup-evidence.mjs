const statusByReason = Object.freeze({
  windows_tree_stopped: 'confirmed',
  tree_stop_rejected: 'failed',
  tree_stop_denied: 'failed',
  tree_stop_timeout: 'unknown',
  tree_stop_unavailable: 'unknown',
  direct_exit_unobserved: 'unknown',
  direct_only: 'unknown',
  child_already_exited: 'unknown',
  child_not_started: 'unknown',
  no_local_child: 'unknown',
  legacy_no_evidence: 'unknown',
  invalid_evidence: 'unknown',
});

export function cleanupEvidence(reason) {
  const knownReason = typeof reason === 'string' && Object.prototype.hasOwnProperty.call(statusByReason, reason);
  const safeReason = knownReason ? reason : 'invalid_evidence';
  return { status: statusByReason[safeReason], reason: safeReason };
}

export function readCleanupEvidence(value) {
  if (value == null) return cleanupEvidence('legacy_no_evidence');
  const evidence = cleanupEvidence(value.reason);
  return value.status === evidence.status ? evidence : cleanupEvidence('invalid_evidence');
}
