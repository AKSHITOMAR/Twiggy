// Provider fallback: Gemini rate-limited -> Groq takes over, with each
// provider receiving history in its own dialect. Uses two fake servers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const seen = { gemini: [], groq: [] };
let geminiMode = '429';

function fakeProvider(name) {
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = JSON.parse(body);
      seen[name].push(json);
      if (name === 'gemini' && geminiMode === '429') {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded', details: [{ retryDelay: '30s' }] } }]));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      send({ choices: [{ delta: { content: `hello from ${name}` } }] });
      send({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100 } });
      res.end('data: [DONE]\n\n');
    });
  });
}

const servers = { gemini: fakeProvider('gemini'), groq: fakeProvider('groq') };
let streamChat;

before(async () => {
  for (const s of Object.values(servers)) {
    s.listen(0);
    await new Promise((r) => s.once('listening', r));
  }
  Object.assign(process.env, {
    LLM_PROVIDER: 'gemini',
    LLM_FALLBACK: 'groq',
    GEMINI_API_KEY: 'g-test',
    GEMINI_BASE_URL: `http://127.0.0.1:${servers.gemini.address().port}`,
    GROQ_API_KEY: 'gsk_test',
    GROQ_BASE_URL: `http://127.0.0.1:${servers.groq.address().port}`,
    GROQ_PRICE_IN_PER_M: '1',
    GROQ_PRICE_OUT_PER_M: '2',
  });
  ({ streamChat } = await import('../src/genie/llm.js'));
});
after(() => Object.values(servers).forEach((s) => s.close()));

async function run(messages) {
  let text = '';
  let final;
  for await (const ev of streamChat({ messages, tools: [] })) {
    if (ev.type === 'text') text += ev.delta;
    else final = ev;
  }
  return { text, final };
}

const history = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'hi' },
  {
    role: 'assistant',
    content: null,
    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'view_cart', arguments: '{}' }, extra_content: { google: { thought_signature: 'sig' } } }],
  },
  { role: 'tool', tool_call_id: 'c1', name: 'view_cart', content: '{"ok":true}' },
];

test('a rate-limited Gemini falls back to Groq at once, and Groq gets plain OpenAI messages', async () => {
  const t0 = Date.now();
  const { text, final } = await run(history);
  assert.equal(text, 'hello from groq');
  assert.equal(final.usage.provider, 'groq');
  assert.equal(final.usage.model, 'openai/gpt-oss-120b');
  assert.ok(Math.abs(final.usage.cost_usd - (1000 * 1 + 100 * 2) / 1e6) < 1e-12);
  assert.ok(Date.now() - t0 < 5000, 'did not sit out the 30 s retry delay');
  assert.equal(seen.gemini.length, 1);
  const sent = seen.groq[0].messages;
  assert.equal(sent[2].tool_calls[0].extra_content, undefined, 'Gemini-only fields stripped');
  assert.equal(sent[3].name, undefined);
  assert.equal(seen.groq[0].model, 'openai/gpt-oss-120b');
});

test('while Gemini cools down, later calls go straight to Groq', async () => {
  geminiMode = 'ok';
  const { final } = await run(history);
  assert.equal(final.usage.provider, 'groq');
  assert.equal(seen.gemini.length, 1, 'Gemini not retried during its cooldown');
});

test('Gemini receives a placeholder signature for tool calls made by another provider', async () => {
  // Fresh module state is not available, so check the request shape via a direct Gemini-only chain.
  process.env.LLM_FALLBACK = 'none';
  const { config } = await import('../src/config.js');
  const chain = config.llm.chain;
  config.llm.chain = [chain[0]];
  const groqMade = [{ role: 'user', content: 'x' }, { role: 'assistant', content: null, tool_calls: [{ id: 'c9', type: 'function', function: { name: 'view_cart', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'c9', content: '{}' }];
  const { final } = await run(groqMade); // cooldown is ignored when no other provider is usable
  config.llm.chain = chain;
  assert.equal(final.usage.provider, 'gemini');
  const sent = seen.gemini.at(-1).messages;
  assert.equal(sent[1].tool_calls[0].extra_content.google.thought_signature, 'skip_thought_signature_validator');
});
