// Loest den aktiven Scope auf. Ein Auftrag = eine Scope-Datei.
//   CONCLAVE_ENGAGEMENT=<name>  ->  engagements/<name>.json
//   sonst                        ->  config/scope.json (Standard, localhost)
// So laufen mehrere Auftraege nebeneinander, ohne dass sich Scopes mischen.

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

function scopePath() {
  const name = process.env.CONCLAVE_ENGAGEMENT;
  if (name) {
    if (!/^[a-z0-9_-]+$/i.test(name)) throw new Error(`Ungueltiger Engagement-Name: ${name}`);
    return path.join(ROOT, 'engagements', `${name}.json`);
  }
  return process.env.CONCLAVE_SCOPE || path.join(ROOT, 'config', 'scope.json');
}

function loadScope() {
  const p = scopePath();
  if (!fs.existsSync(p)) throw new Error(`Scope-Datei nicht gefunden: ${p}`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

module.exports = { scopePath, loadScope };
