#!/usr/bin/env node
// Prueft, ob der Anthropic-Key funktioniert. Macht genau einen minimalen Aufruf.
// Nutzung:
//   ANTHROPIC_API_KEY=sk-... node scripts/check-llm.js
//   ANTHROPIC_API_KEY=sk-... CONCLAVE_MODEL=claude-opus-4-8 node scripts/check-llm.js

const model = process.env.CONCLAVE_MODEL || 'claude-sonnet-5-5';

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('Kein ANTHROPIC_API_KEY gesetzt.');
    process.exit(1);
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 16,
      messages: [{ role: 'user', content: 'Antworte nur mit: ok' }],
    }),
  });

  if (!res.ok) {
    console.error(`Fehler ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  const data = await res.json();
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  console.log(`OK, Modell ${model} antwortet: ${text.trim()}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
