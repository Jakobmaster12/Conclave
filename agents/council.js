// Council. Drei Berater pruefen den Plan einer Phase, bevor der Worker startet.
// Kritiker sucht Schwaechen, Security-Experte prueft die Methodik, Priorisierer
// ordnet nach Wirkung. Die Notizen landen im Pool und begleiten die Phase.

const { callClaude } = require('../lib/llm.js');

const ADVISORS = [
  { role: 'critic',       system: 'Du bist der Kritiker im Pentest-Council. Suche Schwaechen und Risiken im Plan. Antworte in einem Satz.' },
  { role: 'security',     system: 'Du bist der Security-Experte im Council. Pruefe, ob die Methodik und Reihenfolge stimmen. Ein Satz.' },
  { role: 'prioritizer',  system: 'Du bist der Priorisierer im Council. Sage, was zuerst drankommt, Wirkung vor Vollstaendigkeit. Ein Satz.' },
];

async function review(pool, eng, methodology, phase, tasks) {
  const summary = `Phase ${phase}. Geplante Aufgaben:\n` +
    tasks.map((t) => `- ${t.tool} ${t.host}${t.port ? ':' + t.port : ''}`).join('\n');

  const notes = {};
  for (const a of ADVISORS) {
    const text = await callClaude(a.system, summary, { maxTokens: 300 });
    notes[a.role] = text.trim();
    await pool.log(eng.id, `council:${a.role}`, 'review', { phase, note: notes[a.role] });
  }
  return notes;
}

module.exports = { review };
