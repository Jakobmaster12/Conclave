// LLM-Wrapper. Ruft die Anthropic Messages API, oder liefert im Mock-Modus
// deterministische Antworten, damit der ganze Loop ohne API-Key und ohne Netz
// testbar ist. Mock an, wenn CONCLAVE_MOCK=1 oder kein ANTHROPIC_API_KEY gesetzt.

const MOCK = process.env.CONCLAVE_MOCK === '1' || !process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.CONCLAVE_MODEL || 'claude-sonnet-5-5';

async function callClaude(system, user, { maxTokens = 1200 } = {}) {
  if (MOCK) return mockReply(system, user);

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
}

// Deterministischer Mock: erkennt die Rolle am System-Prompt und antwortet knapp.
function mockReply(system, user) {
  if (/Kritiker/i.test(system)) return 'Kritik: Scope vor jedem Schritt prüfen, keine Phase überspringen, Rate-Limit beachten.';
  if (/Priorisierer/i.test(system)) return 'Priorität: zuerst Webdienste auf 80/443, dann weitere Ports. Impact vor Vollständigkeit.';
  if (/Security-Experte/i.test(system)) return 'Methodik: Recon vor Scanning, Enumeration erst nach offenen Ports, Vuln-Analyse zuletzt.';
  if (/Bericht|fasst/i.test(system)) return 'Der Lauf hat den Scope planmäßig abgearbeitet. Die Findings sind unten nach Schwere sortiert. Eingreifende Schritte warten auf Freigabe.';
  return '[mock] verstanden';
}

module.exports = { callClaude, MOCK, MODEL };
