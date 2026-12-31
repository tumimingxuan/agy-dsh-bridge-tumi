export const workBuddyConfigDifferences = Object.freeze([
  'baseline_entry', 'plugin_entry', 'row_membership', 'row_order', 'plugin_configuration',
  'route_configuration', 'tool_configuration', 'auth_configuration', 'runtime_configuration',
  'other_configuration',
]);

function rowCategory(id) {
  if (id === 'dsh-workbuddy') return 'plugin_configuration';
  if (/^(?:agent-default-model|llm-|auxiliary-model)/.test(id)) return 'route_configuration';
  if (/^(?:tool-|web(?:-|$)|subagent-|mcp-|skill(?:-|$))/.test(id)) return 'tool_configuration';
  if (/^(?:authorization|credentials|cli-account|deepseek-account)$/.test(id)) return 'auth_configuration';
  if (/^(?:session(?:-|$)|storage-|working-directory-context|agent-instructions|hmr|plugin-manager|otel)/.test(id)) {
    return 'runtime_configuration';
  }
  return 'other_configuration';
}

// Called only after the reviewed renderer's row format has been validated.
// Report categories from fixed literals and never include input IDs or values.
export function classifyWorkBuddyConfig(expected, observed) {
  const rows = (body) => new Map(body.split(/(?=^- id: )/m).map((row) => [
    /^- id: ([\w-]+)$/m.exec(row)?.[1] || '', row,
  ]));
  const baseline = rows(expected);
  const actual = rows(observed);
  const differences = new Set();
  const commonBaseline = [...baseline.keys()].filter((id) => actual.has(id));
  const commonActual = [...actual.keys()].filter((id) => baseline.has(id));
  if (commonBaseline.some((id, index) => id !== commonActual[index])) differences.add('row_order');
  for (const id of new Set([...baseline.keys(), ...actual.keys()])) {
    if (!baseline.has(id) || !actual.has(id)) differences.add('row_membership');
    if (baseline.get(id) !== actual.get(id)) differences.add(rowCategory(id));
  }
  return workBuddyConfigDifferences.filter((category) => differences.has(category));
}
