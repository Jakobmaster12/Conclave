#!/usr/bin/env node
// Conclave Orchestrator. Faehrt den ganzen Loop:
//   Lead plant Phase -> Council beraet -> Worker arbeitet die Phase ab ->
//   Findings in den Pool -> naechste Phase -> am Ende Bericht.
//
// Nicht eingreifende Phasen (recon, scanning, enumeration, vuln_analysis) laufen
// autonom. Die Exploitation-Phase ist ein Gate: Aufgaben werden geplant, aber
// nicht ausgefuehrt, sie landen auf "needs_approval".
//
// Nutzung:
//   CONCLAVE_MOCK=1 node orchestrator.js            # Testlauf ohne Key/Netz
//   ANTHROPIC_API_KEY=... node orchestrator.js      # mit echtem LLM
//   DATABASE_URL=postgres://... node orchestrator.js # mit Postgres statt Memory
//
// Ergebnis: out/report.md  (auslesen: cat out/report.md)

const fs = require('fs');
const path = require('path');
const { makePool, id } = require('./lib/pool.js');
const treeView = require('./lib/tree.js');
const engagement = require('./lib/engagement.js');
const lead = require('./agents/lead.js');
const council = require('./agents/council.js');
const worker = require('./agents/worker.js');
const report = require('./agents/report.js');

const ROOT = __dirname;

// Auftrag waehlen: --engagement <name> oder CONCLAVE_ENGAGEMENT, sonst Standard.
const engArg = (() => { const i = process.argv.indexOf('--engagement'); return i >= 0 ? process.argv[i + 1] : undefined; })();
if (engArg) process.env.CONCLAVE_ENGAGEMENT = engArg;

const scope = engagement.loadScope();
const methodology = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'methodology.json'), 'utf8'));

async function main() {
  const pool = makePool(process.env.DATABASE_URL);
  await pool.initSchema();

  const eng = { id: id('eng'), name: scope.engagement.name, scope_json: scope };
  await pool.createEngagement(eng);
  await pool.log(eng.id, 'orchestrator', 'start', { name: eng.name });

  const pending = [];

  for (const ph of methodology.phases) {
    // Reihenfolge pruefen
    const done = await pool.completedPhases(eng.id);
    const missing = (ph.requires || []).filter((r) => !done.includes(r));
    if (missing.length) { console.log(`Phase ${ph.id} uebersprungen, fehlt: ${missing.join(', ')}`); continue; }

    if (ph.id === 'reporting') continue; // am Ende separat

    // Lead plant, Council beraet
    const tasks = await lead.planPhase(pool, eng, methodology, ph.id);
    if (tasks.length) {
      const notes = await council.review(pool, eng, methodology, ph.id, tasks);
      console.log(`\n== ${ph.name} == (${tasks.length} Aufgaben)`);
      for (const [role, note] of Object.entries(notes)) console.log(`  [${role}] ${note}`);
    }

    // Worker arbeitet die Phase ab
    let guard = 0;
    while (guard++ < 500) {
      const r = await worker.step(pool, eng, methodology, ph.id);
      if (r.status === 'phase_empty') break;
      if (r.status === 'needs_approval') {
        pending.push({ phase: ph.id, task: `${r.task.tool} ${r.task.host}:${r.task.port || ''}`, reason: r.reason });
        console.log(`  GATE: ${r.task.tool} ${r.task.host} braucht Freigabe (${r.reason})`);
      } else if (r.status === 'done') {
        console.log(`  ok: ${r.task.tool} ${r.task.host}${r.task.port ? ':' + r.task.port : ''} -> ${r.digest}`);
      } else {
        console.log(`  skip: ${r.task.tool} ${r.task.host} (${r.reason})`);
      }
    }

    // Nicht-Gate-Phasen gelten als abgeschlossen, wenn nichts mehr offen ist
    if (!ph.gate) await pool.setPhase(eng.id, ph.id, 'done');
  }

  // Bericht
  const md = await report.build(pool, eng);
  fs.mkdirSync(path.join(ROOT, 'out'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'out', 'report.md'), md);

  const nodes = await pool.getNodes(eng.id);
  console.log('\n== Task Tree ==');
  console.log(treeView.render(nodes));

  console.log(`\nBericht: out/report.md`);
  if (pending.length) {
    console.log(`\nWartet auf Freigabe (${pending.length}):`);
    for (const p of pending) console.log(`  - [${p.phase}] ${p.task}  (${p.reason})`);
  }

  // Audit bei In-Memory in Datei sichern, damit es nachvollziehbar bleibt
  if (pool.kind === 'memory') {
    fs.writeFileSync(path.join(ROOT, 'out', 'audit.json'), JSON.stringify(pool._dump().audit, null, 2));
    console.log('Audit: out/audit.json');
  }
  await pool.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
