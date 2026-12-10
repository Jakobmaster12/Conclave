// Wissenspool. Eine Schnittstelle, zwei Treiber:
//  - memory: In-Memory, fuer lokale Laeufe und Tests (ein Prozess).
//  - pg:     Postgres, fuer den Betrieb mit n8n (geteilt ueber mehrere Ausfuehrungen).
//
// Wahl ueber DATABASE_URL. Leer oder "memory" -> In-Memory, sonst Postgres.

const crypto = require('crypto');
const id = (p) => `${p}_${crypto.randomBytes(5).toString('hex')}`;

// ---------- In-Memory ----------
function memoryPool() {
  const db = { engagements: {}, phases: [], tasks: [], findings: [], audit: [], nodes: [], gates: [], exploits: [] };

  return {
    kind: 'memory',
    async initSchema() {},
    async createEngagement(eng) {
      db.engagements[eng.id] = { ...eng };
      return eng.id;
    },
    async getEngagement(eid) { return db.engagements[eid] || null; },
    async setPhase(eid, phase, status) {
      let p = db.phases.find((x) => x.engagement_id === eid && x.phase === phase);
      if (!p) { p = { engagement_id: eid, phase, status }; db.phases.push(p); }
      else p.status = status;
    },
    async completedPhases(eid) {
      return db.phases.filter((x) => x.engagement_id === eid && x.status === 'done').map((x) => x.phase);
    },
    async addTask(t) {
      const task = { id: id('task'), status: 'pending', action: 'recon', ...t };
      db.tasks.push(task);
      return task.id;
    },
    async nextTask(eid, phase) {
      return db.tasks.find((t) => t.engagement_id === eid && t.phase === phase && t.status === 'pending') || null;
    },
    async setTaskStatus(tid, status) {
      const t = db.tasks.find((x) => x.id === tid); if (t) t.status = status;
    },
    async tasksByPhase(eid, phase) {
      return db.tasks.filter((t) => t.engagement_id === eid && t.phase === phase);
    },
    async addFinding(f) {
      const finding = { id: id('find'), severity: 'info', ...f };
      db.findings.push(finding);
      return finding.id;
    },
    async getFindings(eid) { return db.findings.filter((f) => f.engagement_id === eid); },
    async addNode(n) {
      const node = { id: id('node'), status: 'pending', parent: null, ref: null, ...n };
      db.nodes.push(node);
      return node.id;
    },
    async getNodes(eid) { return db.nodes.filter((n) => n.engagement_id === eid); },
    async setNodeStatus(nid, status) {
      const n = db.nodes.find((x) => x.id === nid); if (n) n.status = status;
    },
    async log(eid, actor, kind, payload) {
      db.audit.push({ ts: new Date().toISOString(), engagement_id: eid, actor, kind, payload });
    },

    // --- GATES ---
    async addGate(engId, entry) {
      const gateId = id('gate');
      db.gates.push({ id: gateId, eng_id: engId, ...entry, created_at: new Date().toISOString(), approved_at: null });
      return gateId;
    },
    async listOpenGates(engId) {
      return db.gates.filter(g => g.eng_id === engId && !g.approved_at);
    },
    async listApprovedGates(engId) {
      return db.gates.filter(g => g.eng_id === engId && g.approved_at && !g.executed_at);
    },
    async approveGate(gateId, by, reason) {
      const g = db.gates.find(x => x.id === gateId);
      if (!g) return null;
      g.approved_at = new Date().toISOString(); g.approved_by = by; g.approve_reason = reason;
      return g;
    },
    async markGateExecuted(gateId, result) {
      const g = db.gates.find(x => x.id === gateId);
      if (g) { g.executed_at = new Date().toISOString(); g.execution_status = result.status; }
    },

    // --- EXPLOITS ---
    async addExploitProposal(engId, proposal) {
      const expId = id('exp');
      db.exploits.push({ id: expId, eng_id: engId, ...proposal, status: 'proposed', created_at: new Date().toISOString() });
      return expId;
    },
    async listExploitProposals(engId, status) {
      return db.exploits.filter(e => e.eng_id === engId && (!status || e.status === status));
    },
    async updateExploitProposal(id, updates) {
      const e = db.exploits.find(x => x.id === id);
      if (e) Object.assign(e, updates);
    },

    async close() {},
    _dump: () => db,
  };
}

// ---------- Postgres ----------
function pgPool(url) {
  let Pool;
  try { ({ Pool } = require('pg')); }
  catch { throw new Error('Postgres gewaehlt, aber das Paket "pg" fehlt. npm install pg'); }
  const pool = new Pool({ connectionString: url });
  const q = (text, params) => pool.query(text, params);

  return {
    kind: 'pg',
    async initSchema() {
      const fs = require('fs'), path = require('path');
      await q(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    },
    async createEngagement(eng) {
      await q('INSERT INTO engagements(id,name,scope_json) VALUES($1,$2,$3) ON CONFLICT (id) DO UPDATE SET scope_json=$3',
        [eng.id, eng.name, eng.scope_json]);
      return eng.id;
    },
    async getEngagement(eid) {
      const r = await q('SELECT id,name,scope_json FROM engagements WHERE id=$1', [eid]);
      return r.rows[0] || null;
    },
    async setPhase(eid, phase, status) {
      await q('INSERT INTO phases(engagement_id,phase,status) VALUES($1,$2,$3) ON CONFLICT (engagement_id,phase) DO UPDATE SET status=$3',
        [eid, phase, status]);
    },
    async completedPhases(eid) {
      const r = await q("SELECT phase FROM phases WHERE engagement_id=$1 AND status='done'", [eid]);
      return r.rows.map((x) => x.phase);
    },
    async addTask(t) {
      const tid = id('task');
      await q('INSERT INTO tasks(id,engagement_id,phase,tool,host,port,action,rationale,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [tid, t.engagement_id, t.phase, t.tool, t.host, t.port || null, t.action || 'recon', t.rationale || null, 'pending']);
      return tid;
    },
    async nextTask(eid, phase) {
      const r = await q("SELECT * FROM tasks WHERE engagement_id=$1 AND phase=$2 AND status='pending' ORDER BY created_at LIMIT 1", [eid, phase]);
      return r.rows[0] || null;
    },
    async setTaskStatus(tid, status) { await q('UPDATE tasks SET status=$2 WHERE id=$1', [tid, status]); },
    async tasksByPhase(eid, phase) {
      const r = await q('SELECT * FROM tasks WHERE engagement_id=$1 AND phase=$2', [eid, phase]);
      return r.rows;
    },
    async addFinding(f) {
      const fid = id('find');
      await q('INSERT INTO findings(id,engagement_id,phase,source_task,node_id,title,detail,severity) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [fid, f.engagement_id, f.phase, f.source_task || null, f.node_id || null, f.title, f.detail || null, f.severity || 'info']);
      return fid;
    },
    async getFindings(eid) {
      const r = await q('SELECT * FROM findings WHERE engagement_id=$1 ORDER BY created_at', [eid]);
      return r.rows;
    },
    async addNode(n) {
      const nid = id('node');
      await q('INSERT INTO tree_nodes(id,engagement_id,parent,kind,label,status,ref) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [nid, n.engagement_id, n.parent || null, n.kind, n.label, n.status || 'pending', n.ref || null]);
      return nid;
    },
    async getNodes(eid) {
      const r = await q('SELECT * FROM tree_nodes WHERE engagement_id=$1 ORDER BY created_at', [eid]);
      return r.rows;
    },
    async setNodeStatus(nid, status) { await q('UPDATE tree_nodes SET status=$2 WHERE id=$1', [nid, status]); },
    async log(eid, actor, kind, payload) {
      await q('INSERT INTO audit(engagement_id,actor,kind,payload) VALUES($1,$2,$3,$4)', [eid, actor, kind, payload]);
    },

    // --- GATES ---
    async addGate(engId, entry) {
      const gateId = id('gate');
      await q('INSERT INTO gates(id,eng_id,phase,intent,reason) VALUES($1,$2,$3,$4,$5)',
        [gateId, engId, entry.phase, JSON.stringify(entry.intent), entry.reason]);
      return gateId;
    },
    async listOpenGates(engId) {
      const r = await q('SELECT * FROM gates WHERE eng_id=$1 AND approved_at IS NULL ORDER BY created_at', [engId]);
      return r.rows;
    },
    async listApprovedGates(engId) {
      const r = await q('SELECT * FROM gates WHERE eng_id=$1 AND approved_at IS NOT NULL AND executed_at IS NULL ORDER BY created_at', [engId]);
      return r.rows;
    },
    async approveGate(gateId, by, reason) {
      const r = await q('UPDATE gates SET approved_at=now(), approved_by=$2, approve_reason=$3 WHERE id=$1 AND approved_at IS NULL RETURNING *',
        [gateId, by, reason]);
      return r.rows[0] || null;
    },
    async markGateExecuted(gateId, result) {
      await q('UPDATE gates SET executed_at=now(), execution_status=$2 WHERE id=$1', [gateId, result.status]);
    },

    // --- EXPLOITS ---
    async addExploitProposal(engId, proposal) {
      const expId = id('exp');
      await q('INSERT INTO exploit_proposals(id,eng_id,data,status) VALUES($1,$2,$3,$4)',
        [expId, engId, JSON.stringify(proposal), 'proposed']);
      return expId;
    },
    async listExploitProposals(engId, status) {
      const r = await q('SELECT * FROM exploit_proposals WHERE eng_id=$1 AND ($2::text IS NULL OR status=$2)', [engId, status || null]);
      return r.rows;
    },
    async updateExploitProposal(id, updates) {
      const sets = Object.keys(updates).map((k, i) => `${k}=$${i+2}`).join(', ');
      await q(`UPDATE exploit_proposals SET ${sets} WHERE id=$1`, [id, ...Object.values(updates)]);
    },

    async close() { await pool.end(); },
    _pg: () => pool,
  };
}

function makePool(url) {
  if (!url || url === 'memory') return memoryPool();
  return pgPool(url);
}

module.exports = { makePool, id };