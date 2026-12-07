#!/usr/bin/env node
// Scope-Guard: liest config/scope.json und entscheidet vor JEDER Aktion,
// ob Ziel + Port + Tool + Aktion erlaubt sind. Schreibt jede Entscheidung
// in guard/audit.log. Wird kein Scope erfuellt, ist die Antwort "deny".
//
// Nutzung (CLI):
//   node guard/scope-guard.js --host 127.0.0.1 --port 8080 --tool nmap --action recon
// Exit-Code 0 = allow, 2 = human-gate noetig, 1 = deny.

const fs = require('fs');
const path = require('path');
const engagement = require('../lib/engagement.js');

const AUDIT_FILE = path.join(__dirname, 'audit.log');

function inPrivateRange(ip) {
  return /^10\./.test(ip)
    || /^192\.168\./.test(ip)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
    || /^169\.254\./.test(ip)
    || /^fc00:/i.test(ip) || /^fe80:/i.test(ip);
}

function isLoopback(host) {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

// Kern: gibt { decision, reason } zurueck. decision: allow | gate | deny
function evaluate(req, scope) {
  const { host, port, tool, action } = req;

  if (!scope.engagement || scope.engagement.active !== true) {
    return { decision: 'deny', reason: 'Engagement nicht aktiv' };
  }
  if (scope.engagement.valid_until && new Date(scope.engagement.valid_until) < new Date()) {
    return { decision: 'deny', reason: 'Engagement abgelaufen' };
  }
  // Zeitfenster der Rules of Engagement
  const now = new Date();
  const win = (scope.rules && scope.rules.window) || {};
  if (win.not_before && now < new Date(win.not_before)) {
    return { decision: 'deny', reason: `Testfenster beginnt erst ${win.not_before}` };
  }
  if (win.not_after && now > new Date(win.not_after)) {
    return { decision: 'deny', reason: `Testfenster endete ${win.not_after}` };
  }
  if (!host || !tool || !action) {
    return { decision: 'deny', reason: 'host, tool oder action fehlt' };
  }

  // Ausdruecklich ausgeschlossene Hosts (Rules of Engagement) zuerst
  if ((scope.allow.exclude_hosts || []).includes(host)) {
    return { decision: 'deny', reason: `Host ${host} ist ausgeschlossen` };
  }
  // Host: nur explizit erlaubte. Loopback ist ok wenn gelistet.
  const allowedHosts = scope.allow.hosts || [];
  if (!allowedHosts.includes(host)) {
    return { decision: 'deny', reason: `Host ${host} nicht im Scope` };
  }
  // Doppelte Sperre: alles was kein Loopback ist, faellt raus,
  // selbst wenn es faelschlich in allow.hosts stuende.
  if (scope.deny.block_private_ranges && inPrivateRange(host) && !isLoopback(host)) {
    return { decision: 'deny', reason: `Privater Bereich ${host} geblockt` };
  }
  if (scope.deny.block_public && !isLoopback(host) && !inPrivateRange(host)) {
    return { decision: 'deny', reason: `Oeffentliches Ziel ${host} geblockt` };
  }

  // Port
  if (port != null && !(scope.allow.ports || []).includes(Number(port))) {
    return { decision: 'deny', reason: `Port ${port} nicht im Scope` };
  }

  // Tool
  if (!(scope.allow.tools || []).includes(tool)) {
    return { decision: 'deny', reason: `Tool ${tool} nicht erlaubt` };
  }

  // Human-Gate fuer eingreifende Aktionen
  const gated = (scope.limits && scope.limits.require_human_gate_for) || [];
  if (gated.includes(action)) {
    return { decision: 'gate', reason: `Aktion ${action} braucht Freigabe` };
  }

  return { decision: 'allow', reason: 'im Scope' };
}

function writeAudit(req, result) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    ...req,
    decision: result.decision,
    reason: result.reason,
  }) + '\n';
  fs.appendFileSync(AUDIT_FILE, line);
}

// Nur ausfuehren wenn direkt gestartet (nicht beim require aus n8n)
if (require.main === module) {
  const a = process.argv.slice(2);
  const get = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  const req = { host: get('host'), port: get('port'), tool: get('tool'), action: get('action') || 'recon' };

  let scope;
  try {
    scope = engagement.loadScope();
  } catch (e) {
    console.error('Scope-Datei nicht lesbar: ' + e.message);
    process.exit(1);
  }

  const result = evaluate(req, scope);
  writeAudit(req, result);
  console.log(JSON.stringify(result));
  process.exit(result.decision === 'allow' ? 0 : result.decision === 'gate' ? 2 : 1);
}

module.exports = { evaluate, inPrivateRange, isLoopback };
