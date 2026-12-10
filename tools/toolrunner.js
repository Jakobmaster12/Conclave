#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const guard = require('../guard/scope-guard.js');
const engagement = require('../lib/engagement.js');

const ROOT = path.resolve(__dirname, '..');
const METHOD_FILE = path.join(ROOT, 'config', 'methodology.json');

function target(host, port) {
  const h = host;
  const p = port ? ':' + port : '';
  return { host: h, url: `http://${h}${p}`, hostport: `${h}${p}` };
}

const BUILDERS = {
  whatweb: (t) => ({ action: 'recon', bin: 'whatweb', args: ['--color=never', t.url] }),
  curl:    (t) => ({ action: 'recon', bin: 'curl',    args: ['-sS', '-I', '--max-time', '10', t.url] }),
  httpx:   (t) => ({ action: 'recon', bin: 'httpx',   args: ['-silent', '-status-code', '-title', '-tech-detect', '-u', t.url] }),
  nmap:    (t, o) => ({
    action: 'recon',
    bin: 'nmap',
    args: ['-sV', '-Pn', '--max-rate', String(o.maxRate || 50),
           ...(t.port ? ['-p', String(t.port)] : ['-p-']), t.host],
  }),
  ffuf:    (t, o) => ({
    action: 'intrusive', // WICHTIG: Löst das Gate aus!
    bin: 'ffuf',
    args: ['-u', `${t.url}/FUZZ`, '-w', o.wordlist || '/usr/share/seclists/Discovery/Web-Content/common.txt',
           '-mc', '200,204,301,302,307,401,403', '-rate', String(o.maxRate || 50), '-s'],
  }),
  nuclei:  (t, o) => ({
    action: 'intrusive', // WICHTIG: Löst das Gate aus!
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

async function run(req, { dry = false, completedPhases = [] } = {}) {
  const scope = engagement.loadScope();
  const methodology = JSON.parse(fs.readFileSync(METHOD_FILE, 'utf8'));
  const { tool, host, port, phase, options = {} } = req;

  if (!BUILDERS[tool]) return { status: 'deny', reason: `Tool ${tool} nicht implementiert` };

  const pa = phaseAllowsTool(methodology, phase, tool);
  if (!pa.ok) return { status: 'deny', reason: pa.reason };

  const ph = methodology.phases.find((p) => p.id === phase);
  for (const req2 of ph.requires || []) {
    if (!completedPhases.includes(req2)) {
      return { status: 'deny', reason: `Phase ${phase} braucht zuerst ${req2}` };
    }
  }

  const t = target(host, port);
  const built = BUILDERS[tool](t, { ...options, maxRate: scope.limits && scope.limits.max_rate_per_sec });

  const decision = guard.evaluate({ host, port, tool, action: built.action }, scope);
  if (decision.decision !== 'allow') {
    return { status: decision.decision, reason: decision.reason, command: `${built.bin} ${built.args.join(' ')}` };
  }

  const command = `${built.bin} ${built.args.join(' ')}`;
  if (dry) return { status: 'dry', command };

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