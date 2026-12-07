// Worker-Agent. Nimmt die naechste Aufgabe einer Phase und fuehrt sie ueber den
// Tool-Runner aus. Der Runner prueft zuerst den Scope-Guard und die Phase. Gate
// bedeutet: nicht ausfuehren, sondern auf Freigabe setzen. Ergebnisse und
// abgeleitete Findings gehen zurueck in den Pool.

const { run } = require('../tools/toolrunner.js');

// Minimales Parsen der Tool-Ausgabe zu Findings. Bewusst konservativ.
function parseFindings(task, stdout) {
  const out = (stdout || '').trim();
  const base = { engagement_id: task.engagement_id, phase: task.phase, source_task: task.id };
  if (!out) return [];

  if (task.tool === 'nuclei') {
    return out.split('\n').filter(Boolean).slice(0, 100).map((line) => ({
      ...base, title: line.slice(0, 200), detail: line, severity: 'medium',
    }));
  }
  if (task.tool === 'nmap') {
    return out.split('\n').filter((l) => /open/.test(l)).map((l) => ({
      ...base, title: `offener Port: ${l.trim().slice(0, 120)}`, detail: l.trim(), severity: 'info',
    }));
  }
  // httpx, whatweb, curl: eine Zusammenfassung
  return [{ ...base, title: `${task.tool} ${task.host}${task.port ? ':' + task.port : ''}`, detail: out.slice(0, 2000), severity: 'info' }];
}

async function step(pool, eng, methodology, phase) {
  const task = await pool.nextTask(eng.id, phase);
  if (!task) return { status: 'phase_empty', phase };

  // Gate-Phasen (z.B. Exploitation) werden nie automatisch ausgefuehrt,
  // egal welche Tools ihnen zugewiesen sind. Sie brauchen Freigabe.
  const ph = methodology.phases.find((p) => p.id === phase);
  if (ph && ph.gate) {
    await pool.setTaskStatus(task.id, 'needs_approval');
    await pool.log(eng.id, 'worker', 'gate', { task: task.id });
    return { status: 'needs_approval', task, reason: `Phase ${phase} ist ein Gate` };
  }

  await pool.setTaskStatus(task.id, 'running');
  const completed = await pool.completedPhases(eng.id);

  const result = await run(
    { tool: task.tool, host: task.host, port: task.port, phase: task.phase },
    { completedPhases: completed }
  );
  await pool.log(eng.id, 'worker', 'tool_run', { task: task.id, status: result.status, command: result.command });

  if (result.status === 'gate') {
    await pool.setTaskStatus(task.id, 'needs_approval');
    return { status: 'needs_approval', task, reason: result.reason };
  }
  if (result.status !== 'done') {
    await pool.setTaskStatus(task.id, 'error');
    return { status: 'error', task, reason: result.reason || result.status };
  }

  const findings = parseFindings(task, result.stdout);
  for (const f of findings) await pool.addFinding(f);
  await pool.setTaskStatus(task.id, 'done');
  return { status: 'done', task, findings: findings.length };
}

module.exports = { step, parseFindings };
