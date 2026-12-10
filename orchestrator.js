#!/usr/bin/env node
// Conclave Orchestrator. Faehrt den ganzen Loop:
//   Lead plant Phase -> Council beraet -> Worker arbeitet die Phase ab ->
//   Findings in den Pool -> naechste Phase -> am Ende Bericht.
//
// Nicht eingreifende Phasen laufen autonom. Die Exploitation-Phase ist ein Gate:
// Aufgaben werden geplant, aber nicht ausgefuehrt, sie landen auf "needs_approval".

const fs = require('fs');
const path = require('path');
const { makePool, id } = require('./lib/pool.js');
const treeView = require('./lib/tree.js');
const engagement = require('./lib/engagement.js');
const lead = require('./agents/lead.js');
const council = require('./agents/council.js');
const worker = require('./agents/worker.js');
const report = require('./agents/report.js');
const exploitWorker = require('./agents/exploit-worker.js'); // NEU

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

  // NEU: RESUME BLOCK
  const approvedGates = await pool.listApprovedGates(eng.id);
  if (approvedGates && approvedGates.length > 0) {
    console.log(`\n[RESUME] ${approvedGates.length} freigegebene Aktion(en) gefunden. Führe aus...`);
    for (const g of approvedGates) {
      const r = await worker.executeApproved(pool, eng, methodology, g.intent);
      await pool.markGateExecuted(g.id, r);
      console.log(`  -> Resume ${g.intent.tool} ${g.intent.host}: ${r.status}`);
    }
  }

  for (const ph of methodology.phases) {
    // Reihenfolge pruefen
    const done = await pool.completedPhases(eng.id);
    const missing = (ph.requires || []).filter((r) => !done.includes(r));
    if (missing.length) { console.log(`Phase ${ph.id} uebersprungen, fehlt: ${missing.join(', ')}`); continue; }

    if (ph.id === 'reporting') continue; // am Ende separat

    // NEU: EXPLOITATION PHASE
    if (ph.id === 'exploitation') {
      const findings = await pool.getNodes(eng.id);
      const realFindings = findings.filter(n => n.status === 'done' && n.result);
      
      console.log(`\n== ${ph.name} == (Suche nach Exploit-Möglichkeiten für ${realFindings.length} Findings)`);
      
      for (const f of realFindings) {
        const finding = { 
          host: f.host || '127.0.0.1', 
          port: f.port || 80, 
          tech: f.result?.tech || [] 
        };
        const plan = await exploitWorker.planExploit(pool, eng, methodology, finding);
        if (plan.status === 'proposed') {
          console.log(`  EXPLOIT-VORSCHLAG: ${plan.proposal.exploit_id} gegen ${finding.host}:${finding.port} (${plan.proposal.risk})`);
        }
      }

      const approvedExploits = await pool.listExploitProposals(eng.id, 'approved');
      for (const a of approvedExploits) {
        const result = await exploitWorker.executeExploit(pool, eng, a);
        console.log(`  EXPLOIT ${a.exploit_id} gegen ${a.host}: ${result.status}`);
      }
      continue; // Überspringe die normale Worker-Logik für diese Phase
    }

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
      
      // NEU: GATE IN POOL SCHREIBEN
      if (r.status === 'needs_approval') {
        const gateId = await pool.addGate(eng.id, {
          phase: ph.id,
          intent: { tool: r.task.tool, host: r.task.host, port: r.task.port, phase: ph.id },
          reason: r.reason
        });
        console.log(`  GATE: ${r.task.tool} ${r.task.host} braucht Freigabe (id=${gateId})`);
      } else if (r.status === 'done') {
        console.log(`  ok: ${r.task.tool} ${r.task.host}${r.task.port ? ':' + r.task.port : ''} -> ${r.digest}`);
      } else {
        console.log(`  skip: ${r.task.tool} ${r.task.host} (${r.reason})`);
      }
    }

    // Nicht-Gate-Phasen gelten als abgeschlossen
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

  // NEU: OFFENE GATES UND EXPLOITS AUS DEM POOL LISTEN
  const openGates = await pool.listOpenGates(eng.id);
  if (openGates && openGates.length) {
    console.log(`\nWartet auf Freigabe (${openGates.length}):`);
    for (const g of openGates) {
      console.log(`  - id=${g.id} [${g.phase}] ${g.intent.tool} ${g.intent.host}:${g.intent.port || ''} (${g.reason})`);
    }
    console.log(`\nFreigeben mit: node scripts/approve.js ${openGates[0].id} --by "Dein Name" --reason "Kunde bestaetigt"`);
  }

  const openExploits = await pool.listExploitProposals(eng.id, 'proposed');
  if (openExploits && openExploits.length) {
    console.log(`\nWartet auf Exploit-Freigabe (${openExploits.length}):`);
    for (const e of openExploits) {
      console.log(`  - id=${e.id} ${e.exploit_id} auf ${e.host}:${e.port} (${e.risk})`);
    }
    console.log(`\nFreigeben mit: node scripts/approve.js ${openExploits[0].id} --by "Dein Name" --reason "Exploit-Test erlaubt"`);
  }

  // Audit bei In-Memory in Datei sichern
  if (pool.kind === 'memory') {
    fs.writeFileSync(path.join(ROOT, 'out', 'audit.json'), JSON.stringify(pool._dump().audit, null, 2));
    console.log('Audit: out/audit.json');
  }
  await pool.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
