// Lead-Agent. Baut und pflegt den Pentesting Task Tree und plant jede Phase.
// Der Baum: Ziel -> Host -> Dienst(Port) -> Aufgabe(Tool). So bleibt der
// Kontext ueber die Phasen erhalten, der Lead plant strukturiert statt flach.
//
// Der Handlungsraum ist deterministisch: nur Hosts, Ports und Tools aus dem
// Scope. Die Reihenfolge und Begruendung kommt vom Council.

async function getOrCreateNode(pool, eid, nodes, { parent, kind, label }) {
  const hit = nodes.find((n) => n.kind === kind && n.label === label && (n.parent || null) === (parent || null));
  if (hit) return hit.id;
  const nid = await pool.addNode({ engagement_id: eid, parent: parent || null, kind, label, status: 'pending' });
  nodes.push({ id: nid, engagement_id: eid, parent: parent || null, kind, label, status: 'pending' });
  return nid;
}

function candidateTasks(eng, methodology, phase) {
  const ph = methodology.phases.find((p) => p.id === phase);
  if (!ph) return [];
  const scope = eng.scope_json;
  const hosts = scope.allow.hosts || [];
  const ports = scope.allow.ports || [];
  const tools = (ph.tools || []).filter((t) => (scope.allow.tools || []).includes(t));
  const perPort = ['nmap', 'httpx', 'ffuf', 'nuclei', 'curl', 'whatweb'];

  const tasks = [];
  for (const tool of tools) {
    for (const host of hosts) {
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
  if (existing.length) return existing;

  const nodes = await pool.getNodes(eng.id);
  const goal = await getOrCreateNode(pool, eng.id, nodes, { kind: 'goal', label: `Pentest ${eng.name}` });

  const tasks = candidateTasks(eng, methodology, phase);
  for (const t of tasks) {
    const tid = await pool.addTask(t);
    const hostNode = await getOrCreateNode(pool, eng.id, nodes, { parent: goal, kind: 'host', label: t.host });
    const parent = t.port
      ? await getOrCreateNode(pool, eng.id, nodes, { parent: hostNode, kind: 'service', label: `${t.host}:${t.port}` })
      : hostNode;
    await pool.addNode({
      engagement_id: eng.id, parent, kind: 'task',
      label: `[${phase}] ${t.tool}`, status: 'pending', ref: tid,
    });
  }

  await pool.setPhase(eng.id, phase, 'active');
  await pool.log(eng.id, 'lead', 'plan_phase', { phase, count: tasks.length });
  return pool.tasksByPhase(eng.id, phase);
}

module.exports = { planPhase, candidateTasks };
