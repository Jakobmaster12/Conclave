// Reporting-Agent. Baut aus den Findings im Pool einen Bericht. Struktur ist
// deterministisch, die Zusammenfassung oben kommt vom LLM (oder Mock).

const { callClaude } = require('../lib/llm.js');
const tree = require('../lib/tree.js');

const ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

async function build(pool, eng) {
  const findings = await pool.getFindings(eng.id);
  findings.sort((a, b) => (ORDER[a.severity] ?? 9) - (ORDER[b.severity] ?? 9));
  const nodes = await pool.getNodes(eng.id);

  const counts = findings.reduce((m, f) => ((m[f.severity] = (m[f.severity] || 0) + 1), m), {});
  const countLine = Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ') || 'keine';

  const summary = await callClaude(
    'Du fasst einen Pentest-Bericht in drei Saetzen zusammen, sachlich und auf Deutsch.',
    `Engagement ${eng.name}. Findings nach Schwere: ${countLine}.\n` +
    findings.slice(0, 20).map((f) => `- [${f.severity}] ${f.title}`).join('\n'),
    { maxTokens: 400 }
  );

  let md = `# Pentest-Bericht: ${eng.name}\n\n`;
  md += `Scope: ${(eng.scope_json.allow.hosts || []).join(', ')}\n\n`;
  md += `## Zusammenfassung\n\n${summary.trim()}\n\n`;
  if (nodes.length) md += `## Task Tree\n\n\`\`\`\n${tree.render(nodes)}\n\`\`\`\n\n`;
  md += `## Findings (${findings.length}, nach Schwere)\n\n`;
  for (const f of findings) {
    md += `### [${f.severity}] ${f.title}\n`;
    md += `Phase: ${f.phase}\n\n`;
    if (f.detail) md += '```\n' + String(f.detail).slice(0, 1500) + '\n```\n\n';
  }
  if (!findings.length) md += '_Keine Findings erfasst._\n';
  return md;
}

module.exports = { build };
