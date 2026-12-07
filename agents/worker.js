// Worker-Agent. Nimmt die naechste Aufgabe einer Phase und fuehrt sie ueber den
// Tool-Runner aus. Der Runner prueft zuerst Scope-Guard und Phase. Gate heisst:
// nicht ausfuehren, auf Freigabe setzen. Die Rohausgabe geht durch das
// Parsing-Modul, Findings und Knotenstatus landen im Pool.

const { run } = require('../tools/toolrunner.js');
const parser = require('./parser.js');

async function nodeForTask(pool, eid, taskId) {
  const nodes = await pool.getNodes(eid);
  return nodes.find((n) => n.kind === 'task' && n.ref === taskId) || null;
}

async function step(pool, eng, methodology, phase) {
  const task = await pool.nextTask(eng.id, phase);
  if (!task) return { status: 'phase_empty', phase };

  const node = await nodeForTask(pool, eng.id, task.id);

  // Gate-Phasen (z.B. Exploitation) werden nie automatisch ausgefuehrt.
  const ph = methodology.phases.find((p) => p.id === phase);
  if (ph && ph.gate) {
    await pool.setTaskStatus(task.id, 'needs_approval');
    if (node) await pool.setNodeStatus(node.id, 'needs_approval');
    await pool.log(eng.id, 'worker', 'gate', { task: task.id });
    return { status: 'needs_approval', task, reason: `Phase ${phase} ist ein Gate` };
  }

  await pool.setTaskStatus(task.id, 'running');
  if (node) await pool.setNodeStatus(node.id, 'active');
  const completed = await pool.completedPhases(eng.id);

  const result = await run(
    { tool: task.tool, host: task.host, port: task.port, phase: task.phase },
    { completedPhases: completed }
  );
  await pool.log(eng.id, 'worker', 'tool_run', { task: task.id, status: result.status, command: result.command });

  if (result.status === 'gate') {
    await pool.setTaskStatus(task.id, 'needs_approval');
    if (node) await pool.setNodeStatus(node.id, 'needs_approval');
    return { status: 'needs_approval', task, reason: result.reason };
  }
  if (result.status !== 'done') {
    await pool.setTaskStatus(task.id, 'error');
    if (node) await pool.setNodeStatus(node.id, 'error');
    return { status: 'error', task, reason: result.reason || result.status };
  }

  // Rohausgabe verdichten, dann Findings an den Aufgabenknoten haengen
  const { digest, findings } = parser.parse(task, result.stdout);
  for (const f of findings) await pool.addFinding({ ...f, node_id: node ? node.id : null });
  await pool.setTaskStatus(task.id, 'done');
  if (node) await pool.setNodeStatus(node.id, 'done');
  await pool.log(eng.id, 'parser', 'digest', { task: task.id, digest });

  return { status: 'done', task, findings: findings.length, digest };
}

module.exports = { step };
