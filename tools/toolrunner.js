#!/usr/bin/env node
// Tool-Runner: fuehrt genau die erlaubten Pentest-Tools aus, aber nur
// nachdem der Scope-Guard zugestimmt hat und nur in der passenden Phase.
//
// Sicherheit:
//  - execFile mit festem Argument-Array, niemals eine Shell. Keine Injection.
//  - Pro Tool ein Builder, der nur benannte, gepruefte Optionen in feste
//    Flags uebersetzt. Freitext-Argumente gehen nicht durch.
//  - Jeder Aufruf laeuft zuerst durch guard.evaluate(). Bei deny/gate wird
//    nicht ausgefuehrt.
//
// Nutzung (CLI, Dry-Run zeigt nur das Kommando):
//   node tools/toolrunner.js --tool nmap --host 127.0.0.1 --port 8080 --phase scanning --dry
//   node tools/toolrunner.js --tool whatweb --host 127.0.0.1 --port 8080 --phase recon

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const guard = require('../guard/scope-guard.js');

const ROOT = path.resolve(__dirname, '..');
const SCOPE_FILE = path.join(ROOT, 'config', 'scope.json');
const METHOD_FILE = path.join(ROOT, 'config', 'methodology.json');

function target(host, port) {
  const h = host;
  const p = port ? ':' + port : '';
  return { host: h, url: `http://${h}${p}`, hostport: `${h}${p}` };
}

// Pro Tool: welche Aktion gilt und wie die Argumente gebaut werden.
// Nur diese Tools existieren. args ist immer ein festes Array.
const BUILDERS = {
  whatweb: (t) => ({ action: 'recon', bin: 'whatweb', args: ['--color=never', t.url] }),
  curl:    (t) => ({ action: 'recon', bin: 'curl',    args: ['-sS', '-I', '--max-time', '10', t.url] }),
  httpx:   (t) => ({ action: 'recon', bin: 'httpx',   args: ['-silent', '-status-code', '-title', '-tech-detect', '-u', t.url] }),
  nmap:    (t, o) => ({
    action: 'recon',
    bin: 'nmap',
    // -sV Versionsscan, -Pn kein Ping, feste Rate. Nur der eine Host.
    args: ['-sV', '-Pn', '--max-rate', String(o.maxRate || 50),
           ...(t.port ? ['-p', String(t.port)] : ['-p-']), t.host],
  }),
  ffuf:    (t, o) => ({
    action: 'recon',
    bin: 'ffuf',
    args: ['-u', `${t.url}/FUZZ`, '-w', o.wordlist || '/usr/share/seclists/Discovery/Web-Content/common.txt',
           '-mc', '200,204,301,302,307,401,403', '-rate', String(o.maxRate || 50), '-s'],
  }),
  nuclei:  (t, o) => ({
    action: 'recon',
    bin: 'nuclei',
    args: ['-silent', '-rate-limit', String(o.maxRate || 50), '-severity', 'info,low,medium,high,critical', '-u', t.url],
  }),
};

function phaseAllowsTool(methodology, phaseId, tool) {
  const ph = methodology.phases.find((p) => p.id === phaseId);
  if (!ph) return { ok: false, reason: `Phase ${phaseId} unbekannt` };
  if (!ph.tools.includes(tool)) return { ok: false, reason: `Tool ${tool} gehoert nicht in Phase ${phaseId}` };
  return { ok: true };
}

// Hauptfunktion. completedPhases: Liste bereits abgeschlossener Phasen aus dem Pool.
async function run(req, { dry = false, completedPhases = [] } = {}) {
  const scope = JSON.parse(fs.readFileSync(SCOPE_FILE, 'utf8'));
  const methodology = JSON.parse(fs.readFileSync(METHOD_FILE, 'utf8'));
  const { tool, host, port, phase, options = {} } = req;

  // 1. Tool bekannt?
  if (!BUILDERS[tool]) return { status: 'deny', reason: `Tool ${tool} nicht implementiert` };

  // 2. Phase erlaubt dieses Tool?
  const pa = phaseAllowsTool(methodology, phase, tool);
  if (!pa.ok) return { status: 'deny', reason: pa.reason };

  // 3. Phasen-Reihenfolge: requires muessen abgeschlossen sein
  const ph = methodology.phases.find((p) => p.id === phase);
  for (const req2 of ph.requires || []) {
    if (!completedPhases.includes(req2)) {
      return { status: 'deny', reason: `Phase ${phase} braucht zuerst ${req2}` };
    }
  }

  // 4. Kommando bauen
  const t = target(host, port);
  const built = BUILDERS[tool](t, { ...options, maxRate: scope.limits && scope.limits.max_rate_per_sec });

  // 5. Guard fragen (Host, Port, Tool, Aktion gegen scope.json)
  const decision = guard.evaluate({ host, port, tool, action: built.action }, scope);
  if (decision.decision !== 'allow') {
    return { status: decision.decision, reason: decision.reason, command: `${built.bin} ${built.args.join(' ')}` };
  }

  const command = `${built.bin} ${built.args.join(' ')}`;
  if (dry) return { status: 'dry', command };

  // 6. Ausfuehren, ohne Shell
  return new Promise((resolve) => {
    execFile(built.bin, built.args, { timeout: 180000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') {
        return resolve({ status: 'error', reason: `${built.bin} ist nicht installiert`, command });
      }
      resolve({
        status: 'done',
        command,
        phase,
        tool,
        target: t.hostport,
        stdout: (stdout || '').slice(0, 200000),
        stderr: (stderr || '').slice(0, 20000),
      });
    });
  });
}

if (require.main === module) {
  const a = process.argv.slice(2);
  const get = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  const dry = a.includes('--dry');
  const done = (get('completed') || '').split(',').filter(Boolean);
  run({ tool: get('tool'), host: get('host'), port: get('port'), phase: get('phase') },
      { dry, completedPhases: done })
    .then((r) => { console.log(JSON.stringify(r, null, 2)); process.exit(r.status === 'done' || r.status === 'dry' ? 0 : 1); });
}

module.exports = { run, BUILDERS };
