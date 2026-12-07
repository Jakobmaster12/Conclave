# n8n Security Automation

Lokales n8n (Docker) für Security-Prozesse, mit Claude als KI-Baustein.

## Start

Voraussetzung: Docker Desktop läuft.

```bash
# 1. Encryption Key erzeugen (verschlüsselt gespeicherte Credentials, gut sichern!)
echo "N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)" > .env
cat .env

# 2. Starten
docker compose up -d
docker compose logs -f n8n
```

Dann http://localhost:5678 öffnen und Owner-Account anlegen.

PowerShell ohne openssl:
```powershell
"N8N_ENCRYPTION_KEY=$(-join ((1..64) | % { '{0:x}' -f (Get-Random -Max 16) }))" | Out-File -Encoding ascii .env
Get-Content .env
```

## Workflow importieren

```bash
docker compose exec n8n n8n import:workflow --input=/workflows/cisa-kev-monitor.json
```

Alternativ in der UI: Workflow anlegen, oben rechts `...` > Import from File.

## Workflow 1: CISA KEV Monitor

```
Täglich 08:00 → CISA KEV laden → Neue KEVs filtern + Prompt → Claude bewerten → Nachricht bauen → An Discord senden
```

Holt täglich den CISA Known Exploited Vulnerabilities Katalog, filtert neue Einträge der letzten 2 Tage, lässt Claude Priorität und Relevanz für deinen Stack bewerten und schickt eine Zusammenfassung nach Discord. Gibt es nichts Neues, endet der Workflow still.

Einrichten:
1. **Credential für Claude:** Node "Claude bewerten" öffnen > Credential "Header Auth" neu anlegen. Name: `x-api-key`, Value: dein Anthropic API Key.
2. **Stack anpassen:** Im Node "Neue KEVs filtern + Prompt" die Liste `MEIN_STACK` ändern.
3. **Ziel:** Im letzten Node die Discord Webhook URL eintragen, oder den Node durch Slack, Telegram oder E-Mail ersetzen.
4. Mit "Execute Workflow" testen (zum Testen `TAGE_ZURUECK` kurz auf 30 setzen), danach aktivieren.

## Nächste Workflow-Ideen

- **IOC-Anreicherung:** Webhook nimmt IP/Hash/Domain an, fragt VirusTotal, AbuseIPDB, Shodan ab, Claude fasst das Verdict zusammen.
- **Phishing-Triage:** IMAP-Postfach für gemeldete Mails, Header und Links extrahieren, URLs prüfen, Claude bewertet.
- **NVD Watch:** NVD API nach neuen CVEs zu bestimmten Produkten (CPE/Keyword) mit CVSS-Schwelle.
- **Security News Digest:** RSS (BleepingComputer, CERT.at, heise Security) sammeln, Claude macht einen Wochenrückblick.
- **GitHub Alerts:** Dependabot- und Secret-Scanning-Alerts der Repos sammeln und priorisieren.

## Betrieb

```bash
docker compose pull && docker compose up -d   # Update
docker compose down                           # Stoppen (Daten bleiben im Volume)
```

Nach Änderungen an `.env` immer `docker compose up -d` statt `restart`, sonst bleibt die alte Umgebung aktiv.

## Scope-Guard (Pflicht vor jeder Aktion)

`config/scope.json` ist die einzige Quelle für autorisierte Ziele. `guard/scope-guard.js` liest sie vor jeder Aktion und entscheidet. Kein Agent und kein Prompt kann das umgehen, weil die Entscheidung in Code fällt, nicht im Modell.

```bash
# Prüfung aufrufen (exit 0 = allow, 2 = human-gate, 1 = deny)
node guard/scope-guard.js --host 127.0.0.1 --port 8080 --tool nmap --action recon

# Audit-Log auslesen
cat guard/audit.log
```

Regeln: nur Hosts, Ports und Tools aus `allow`. Loopback ist erlaubt, private und öffentliche Ziele werden hart geblockt. Aktionen aus `limits.require_human_gate_for` (exploit, write, bruteforce, dos) geben `gate` zurück und brauchen deine Freigabe.

In n8n: den Inhalt von `scope-guard.js` in einen Code-Node legen, `evaluate(req, scope)` aufrufen, danach per IF-Node auf `decision` verzweigen. Bei `allow` weiter zum Tool, bei `gate` zum Freigabe-Schritt, bei `deny` stoppen.

## Tool-Runner und Pentest-Ablauf

`config/methodology.json` legt die Phasen fest: recon, scanning, enumeration, vuln_analysis, exploitation (Gate), reporting. Jede Phase sagt, welche Tools erlaubt sind und welche Vorphase fertig sein muss.

`tools/toolrunner.js` ist die Schicht, mit der die Agenten die Tools wirklich ausführen. Sicher gebaut:
- Ausführung über `execFile` mit festem Argument-Array, nie über eine Shell. Keine Command-Injection.
- Pro Tool ein Builder, der nur geprüfte Optionen in feste Flags übersetzt. Kein Freitext-Argument geht durch.
- Jeder Aufruf läuft zuerst durch den Scope-Guard. Dann wird die Phase geprüft (passt das Tool, ist die Vorphase fertig). Erst dann läuft das Tool.

```bash
# Dry-Run, zeigt nur das Kommando
node tools/toolrunner.js --tool nmap --host 127.0.0.1 --port 8080 --phase scanning --completed recon --dry

# Echt ausführen (Tool muss installiert sein)
node tools/toolrunner.js --tool whatweb --host 127.0.0.1 --port 8080 --phase recon
```

In n8n ruft der Worker-Agent `run(req, { completedPhases })` auf. `completedPhases` kommt aus dem Wissenspool, damit die Reihenfolge erzwungen wird. Das Ergebnis (`stdout`) schreibt der Agent zurück in den Pool.

### Wichtig: Wo laufen die Tools?

Der Node-Code läuft, aber `nmap`, `httpx`, `nuclei`, `ffuf`, `whatweb` müssen dort installiert sein, wo das Kommando ausgeführt wird. Das Standard-n8n-Image hat sie nicht. Zwei Wege:
1. Eigenes n8n-Image auf Basis von `n8nio/n8n` mit den Tools (sauber, reproduzierbar).
2. Einen eigenen Runner-Container (zum Beispiel Kali-Basis) danebenstellen, n8n ruft ihn über HTTP oder SSH. Trennt Tools von n8n.

ffuf braucht zusätzlich eine Wordlist (Pfad in den Optionen, Standard zeigt auf SecLists).

## Die Engine (Agenten-Loop)

Das Herzstück ist ein Node-Orchestrator, der den ganzen Ablauf fährt. Er läuft als ein Prozess (lokal, in einem Runner-Container oder von n8n per Execute Command angestoßen) und teilt den Zustand über den Wissenspool.

```bash
# Testlauf gegen localhost, ohne API-Key und ohne Netz (Mock-LLM)
npm run demo
cat out/report.md
cat out/audit.json

# Echter Lauf mit LLM
ANTHROPIC_API_KEY=sk-... node orchestrator.js

# Mit Postgres als Pool statt In-Memory (für Betrieb mit n8n)
DATABASE_URL=postgres://conclave:PASSWORT@127.0.0.1:5432/conclave ANTHROPIC_API_KEY=sk-... node orchestrator.js
```

Ablauf pro Lauf: Der Lead plant jede Phase aus Scope und Methodik, das Council (Kritiker, Security-Experte, Priorisierer) prüft den Plan, die Worker arbeiten die Aufgaben über den Tool-Runner ab und schreiben Findings in den Pool, am Ende baut der Reporting-Agent `out/report.md`. Die Exploitation-Phase ist ein Gate und wird nie automatisch ausgeführt.

### Komponenten

- `lib/pool.js` Wissenspool. Ohne `DATABASE_URL` In-Memory (ein Prozess), mit `DATABASE_URL` Postgres (geteilt, für n8n).
- `db/schema.sql` Tabellen des Pools. Wird bei Postgres automatisch angelegt.
- `lib/llm.js` Anthropic-Aufruf. Mock an, wenn `CONCLAVE_MOCK=1` oder kein `ANTHROPIC_API_KEY`. Modell über `CONCLAVE_MODEL`.
- `agents/` Lead, Council, Worker, Report.
- `orchestrator.js` die Schleife.

### Tools bereitstellen

Die Tools (nmap, httpx, nuclei, ffuf, whatweb) müssen dort installiert sein, wo der Orchestrator läuft. Für n8n entweder ein eigenes Image oder ein Runner-Container auf Kali-Basis, siehe oben. Ohne installiertes Tool meldet der Runner sauber "nicht installiert" und überspringt die Aufgabe, der Lauf bricht nicht ab.

## Mehrere Aufträge (Engagement-Modell)

Ein Auftrag ist eine Scope-Datei. Standard ist `config/scope.json` (localhost). Weitere Aufträge liegen in `engagements/<name>.json` und werden per Name gewählt.

```bash
# Standard (localhost)
npm run demo

# benannter Auftrag
CONCLAVE_ENGAGEMENT=lab-api node orchestrator.js --engagement lab-api
```

`engagements/_template.json` ist die Vorlage für einen echten Kundenauftrag. Darin:
- `engagement.active` steht auf `false`, bis die Freigabe vorliegt. Der Guard lehnt sonst alles ab.
- `engagement.authorization_ref` verweist auf das unterschriebene Dokument.
- `allow.exclude_hosts` sperrt einzelne Systeme hart aus, auch wenn sie sonst im Scope wären.
- `rules.window.not_before` und `not_after` begrenzen das Testfenster. Außerhalb lehnt der Guard ab.
- `limits.max_rate_per_sec` setzt das Rate-Limit laut Programmregeln.

Kopieren, ausfüllen, erst dann `active` auf `true`.

## Runner-Image mit Tools

Der Orchestrator ruft die Tools auf, also müssen sie dort vorhanden sein, wo er läuft. `Dockerfile.runner` baut ein Kali-basiertes Image mit nmap, nuclei, ffuf, httpx, whatweb und SecLists plus Node und dem Code.

```bash
# Image bauen
docker compose --profile runner build runner

# Auftrag im Runner fahren (Pool und Key per Umgebung)
docker compose --profile runner run --rm \
  -e ANTHROPIC_API_KEY=sk-... \
  runner node orchestrator.js --engagement lab-api

# Bericht aus dem Container holen
docker compose --profile runner run --rm runner cat out/report.md
```

Der Runner startet nicht bei `docker compose up`, nur über das Profil `runner`. So bleibt n8n plus Pool leichtgewichtig.

## Echten LLM-Key prüfen

```bash
ANTHROPIC_API_KEY=sk-... npm run check-llm
```

Macht einen minimalen Aufruf und meldet, ob Key und Modell funktionieren. Danach läuft der Orchestrator ohne `CONCLAVE_MOCK` mit echtem Reasoning.
