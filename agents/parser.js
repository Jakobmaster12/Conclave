// Parsing-Modul. Verdichtet rohe Tool-Ausgabe, bevor sie in den Pool und zum
// Lead geht. Gegen das Kontextverlust-Problem: der Lead sieht eine kurze
// Zusammenfassung plus strukturierte Findings, nicht die Rohausgabe.
//
// Rein regelbasiert, damit es ohne Tokens und ohne Netz funktioniert und
// vorhersehbar bleibt. Gibt { digest, findings } zurueck.

function clamp(s, n) { return (s || '').length > n ? s.slice(0, n) + ' …' : (s || ''); }

function parse(task, stdout) {
  const out = (stdout || '').trim();
  const base = { engagement_id: task.engagement_id, phase: task.phase, source_task: task.id };
  if (!out) return { digest: 'keine Ausgabe', findings: [] };

  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);

  if (task.tool === 'nuclei') {
    const findings = lines.slice(0, 100).map((l) => {
      // nuclei-Zeilen sehen aus wie: [template-id] [protocol] [severity] url
      const sev = (l.match(/\[(critical|high|medium|low|info)\]/i) || [])[1] || 'medium';
      return { ...base, title: clamp(l, 200), detail: l, severity: sev.toLowerCase() };
    });
    return { digest: `${findings.length} nuclei-Treffer`, findings };
  }

  if (task.tool === 'nmap') {
    const open = lines.filter((l) => /\bopen\b/.test(l));
    const findings = open.map((l) => ({ ...base, title: `offener Port: ${clamp(l, 120)}`, detail: l, severity: 'info' }));
    return { digest: `${open.length} offene Ports`, findings };
  }

  if (task.tool === 'ffuf') {
    const hits = lines.filter((l) => /\b(200|204|301|302|307|401|403)\b/.test(l));
    const findings = hits.slice(0, 100).map((l) => ({ ...base, title: `Pfad: ${clamp(l, 160)}`, detail: l, severity: 'info' }));
    return { digest: `${hits.length} Pfade gefunden`, findings };
  }

  // httpx, whatweb, curl: eine verdichtete Zusammenfassung
  const digest = clamp(lines.slice(0, 5).join(' | '), 300);
  return {
    digest,
    findings: [{ ...base, title: `${task.tool} ${task.host}${task.port ? ':' + task.port : ''}`, detail: clamp(out, 2000), severity: 'info' }],
  };
}

module.exports = { parse };
