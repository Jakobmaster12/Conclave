# Handover: Agentengestütztes Pentest-Orchestrierungs-Framework

Autor: Jakob Weilhartner
Stand: Dezember 2026

## Was das ist

Ein n8n-basiertes Framework, das KI-Agenten für autorisierte Pentests koordiniert. Ein Lead-Agent plant, ein Council aus Kritiker, Security-Experte und Priorisierer berät, ein geteilter Wissenspool hält alle Agenten auf demselben Stand, und Worker-Agenten führen Standard-Tools entlang der Pentest-Phasen aus.

Das Framework orchestriert etablierte Tools (nmap, httpx, nuclei, ffuf, whatweb). Es enthält keine eigenen Exploits und keinen Angriffscode.

## Fest eingebaute Schutzmechanismen

Diese sind in Code umgesetzt, nicht als Prompt, und lassen sich nicht durch ein Modell umreden.

1. **Scope-Guard** (`guard/scope-guard.js`). Liest vor jeder Aktion die Engagement-Scope-Datei und entscheidet allow, gate oder deny gegen Host, Port, Tool und Aktion. Alles, was nicht ausdrücklich im Scope steht, wird abgelehnt.

2. **Human-Gate** vor eingreifenden Aktionen (exploit, write, bruteforce, dos). Diese laufen nie automatisch, sondern erst nach dokumentierter Freigabe.

3. **Phasenzwang** (`config/methodology.json`). Eine Phase startet erst, wenn ihre Vorphasen abgeschlossen sind. Ein Tool läuft nur in der Phase, zu der es gehört.

4. **Sichere Ausführung** (`tools/toolrunner.js`). Tools laufen über `execFile` mit festem Argument-Array, nie über eine Shell. Keine Command-Injection, keine Freitext-Argumente.

5. **Audit-Log** (`guard/audit.log`). Jede Entscheidung mit Zeitstempel, Ziel, Tool, Aktion und Begründung.

## Betriebsregeln (verbindlich)

- **Nur mit schriftlicher Freigabe.** Jeder Auftrag braucht eine unterschriebene Authorization des Kunden mit definiertem Scope und Zeitfenster. Ohne gültige Freigabe läuft nichts.
- **Scope pro Auftrag.** Für jeden Kunden eine eigene Scope-Datei mit den freigegebenen Systemen, der Engagement-ID und dem Verweis auf das Authorization-Dokument. `valid_until` begrenzt das Zeitfenster.
- **Gate bleibt.** Exploitation gegen Kundensysteme nur mit dokumentierter Einzelfreigabe. Keine unbeaufsichtigte Auto-Exploitation gegen Produktion.
- **Audit-Trail aufbewahren.** Das Log ist Nachweis gegenüber Kunde und für die Haftung.

## Neuen Auftrag einrichten

1. `config/scope.json` als Vorlage kopieren, Engagement-Daten, freigegebene Hosts, Ports, Tools und Zeitfenster eintragen.
2. Rules of Engagement ergänzen (Testzeiten, ausgeschlossene Systeme, Rate-Limits, Notfallkontakt).
3. Tools im Runner-Container bereitstellen (eigenes n8n-Image oder getrennter Runner, siehe README).
4. Dry-Run gegen ein freigegebenes Ziel, Log prüfen, dann scharf schalten.

Technische Details, Setup und Tool-Runner stehen in `README.md`.
