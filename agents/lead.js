// Lead-Agent. Plant eine Phase: erzeugt die konkreten Aufgaben aus dem Scope
// und der Methodik. Der Handlungsraum ist bewusst deterministisch, nur erlaubte
// Hosts, Ports und Tools. Die Intelligenz (Reihenfolge, Begruendung) kommt vom
// Council. So kann kein Agent sich ein Ziel ausserhalb des Scopes "ausdenken".

function candidateTasks(eng, methodology, phase) {
  const ph = methodology.phases.find((p) => p.id === phase);
  if (!ph) return [];
  const scope = eng.scope_json;
  const hosts = scope.allow.hosts || [];
  const ports = scope.allow.ports || [];
  const tools = (ph.tools || []).filter((t) => (scope.allow.tools || []).includes(t));

  const tasks = [];
  for (const tool of tools) {
    for (const host of hosts) {
      // Portbezogene Tools pro Port, host-bezogene einmal pro Host
      const perPort = ['nmap', 'httpx', 'ffuf', 'nuclei', 'curl', 'whatweb'];
      const list = perPort.includes(tool) ? ports : [null];
      for (const port of list) {
        tasks.push({
          engagement_id: eng.id, phase, tool, host, port,
          action: ph.gate ? 'exploit' : 'recon',
          rationale: `${ph.name}: ${tool} gegen ${host}${port ? ':' + port : ''}`,
        });
      }
    }
  }
  return tasks;
}

async function planPhase(pool, eng, methodology, phase) {
  const existing = await pool.tasksByPhase(eng.id, phase);
  if (existing.length) return existing; // schon geplant

  const tasks = candidateTasks(eng, methodology, phase);
  for (const t of tasks) await pool.addTask(t);
  await pool.setPhase(eng.id, phase, 'active');
  await pool.log(eng.id, 'lead', 'plan_phase', { phase, count: tasks.length });
  return pool.tasksByPhase(eng.id, phase);
}

module.exports = { planPhase, candidateTasks };
