// Calls Claude directly from the browser. The user supplies their own API key
// via the input on the page; the key is stored in localStorage and sent only
// to api.anthropic.com. Anthropic require an explicit opt-in header for
// browser-origin requests.

const MODEL = 'claude-sonnet-4-6';
const ENDPOINT = 'https://api.anthropic.com/v1/messages';

const SYSTEM_PROMPT_TEMPLATE = (schema) => `You translate plain-English questions into a single DuckDB SQL query against a table called \`starlink\`.

Schema (column — type — meaning):
${schema}

Notes about the data:
- One row per Starlink satellite ever launched (~12,000 rows).
- \`status\` is McDowell's GCAT status code. Common values: 'O' (on-orbit / operational), 'R' (re-entered), 'D' (decayed), 'AR' (attached to another object), 'DK' (docked), 'A' (attached). Treat O / DK / A as "still in orbit"; R / D as "no longer in orbit".
- \`launch_date\` and \`decay_date\` are TIMESTAMP. Either may be NULL (decay_date is NULL while a satellite is still on orbit).
- \`mass_kg\`, \`perigee_km\`, \`apogee_km\`, \`inclination_deg\` are DOUBLE; some rows are NULL.
- \`name\` looks like 'Starlink-1234'. \`payload_name\` is sometimes the same, sometimes more descriptive.
- Operational lifetime = decay_date - launch_date, only meaningful where both are set.

Rules:
- Output ONLY the SQL. No prose, no markdown fences, no semicolon-separated multi-statements.
- Use DuckDB syntax. Prefer date_diff, date_trunc, EXTRACT.
- LIMIT results to 50 rows unless an aggregate is requested.
- For aggregations, ORDER BY the most relevant metric DESC.
- If the question is ambiguous, pick the most useful interpretation; do not ask for clarification.

Examples:

Q: how many Starlinks are still in orbit?
SELECT COUNT(*) AS still_in_orbit FROM starlink WHERE status IN ('O','DK','A');

Q: decay rate by year since 2020
SELECT EXTRACT(year FROM decay_date) AS year, COUNT(*) AS decayed
FROM starlink
WHERE decay_date IS NOT NULL AND EXTRACT(year FROM decay_date) >= 2020
GROUP BY 1 ORDER BY 1;

Q: average operational lifetime in days
SELECT ROUND(AVG(date_diff('day', launch_date, decay_date)), 1) AS avg_lifetime_days
FROM starlink
WHERE launch_date IS NOT NULL AND decay_date IS NOT NULL;

Q: top 10 launches by satellite count
SELECT launch_tag, COUNT(*) AS satellites
FROM starlink
WHERE launch_tag IS NOT NULL
GROUP BY 1 ORDER BY satellites DESC LIMIT 10;`;

export async function questionToSQL({ apiKey, question, schema }) {
  if (!apiKey) throw new Error('No API key set.');
  const schemaLines = schema.map((s) => `- ${s.column} — ${s.type}`).join('\n');

  const body = {
    model: MODEL,
    max_tokens: 512,
    system: [
      {
        type: 'text',
        text: SYSTEM_PROMPT_TEMPLATE(schemaLines),
        cache_control: { type: 'ephemeral' }
      }
    ],
    messages: [{ role: 'user', content: `Q: ${question}\nSQL:` }]
  };

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${err}`);
  }

  const data = await res.json();
  const text = data.content?.[0]?.text ?? '';
  return text.replace(/^```sql\s*/i, '').replace(/```\s*$/i, '').trim();
}
