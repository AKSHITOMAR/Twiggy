// Genie's Gemini loop against a scripted fake OpenAI-compatible endpoint.
// The fake model misbehaves on purpose; the code gates must hold.
import { startServer, evalToken, chat, api } from './helpers.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const script = [];
const requests = [];
let fake;
let base, server;

before(async () => {
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push(JSON.parse(body));
      const step = script.shift() || { content: 'ok' };
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      if (step.content) for (const part of step.content.match(/.{1,12}/gs)) send({ choices: [{ delta: { content: part } }] });
      if (step.tool_calls) {
        send({ choices: [{ delta: { tool_calls: step.tool_calls.map((c, i) => ({ index: i, id: `call_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) }, ...(c.sig ? { extra_content: { google: { thought_signature: c.sig } } } : {}) })) } }] });
      }
      send({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } });
      res.end('data: [DONE]\n\n');
    });
  }).listen(0);
  await new Promise((r) => fake.once('listening', r));
  ({ base, server } = await startServer({
    GENIE_MODE: 'llm',
    GEMINI_API_KEY: 'test-key',
    GEMINI_BASE_URL: `http://127.0.0.1:${fake.address().port}`,
  }));
});
after(() => {
  server.close();
  fake.close();
});

test('model cannot place an order in the same turn as the preview, and a later yes uses the previewed id', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  script.push(
    { tool_calls: [{ name: 'add_to_cart', args: { dish_id: 'D0001', quantity: 1 }, sig: 'sig-abc' }] },
    { tool_calls: [{ name: 'preview_order', args: {} }] },
    { tool_calls: [{ name: 'place_order', args: { confirmation_id: 'cf_made_up' } }] }, // eager model
  );
  const t1 = await chat(base, token, undefined, 'one mysore masala dosa please');
  const placeResult = t1.events.find((e) => e.name === 'place_order' && 'ok' in e);
  assert.equal(placeResult.ok, false);
  assert.equal(placeResult.error.code, 'awaiting_user_confirmation');
  assert.equal((await api(base, 'GET', '/api/orders', token)).body.orders.length, 0);
  assert.match(t1.text, /Shall I place/);
  assert.equal(t1.done.awaiting_confirmation, true);
  // Gemini thought signatures are echoed back on the next request.
  assert.ok(JSON.stringify(requests.at(-1).messages).includes('sig-abc'));

  script.push({ tool_calls: [{ name: 'place_order', args: { confirmation_id: 'cf_made_up' } }] }, { content: 'Placed!' });
  const t2 = await chat(base, token, t1.conversation_id, 'yes');
  const placed = t2.events.find((e) => e.name === 'place_order' && 'ok' in e);
  assert.equal(placed.ok, true);
  assert.equal((await api(base, 'GET', '/api/orders', token)).body.orders.length, 1);
  assert.ok(t2.done.usage.input_tokens > 0 && t2.done.cost_usd > 0);
});

test('model cannot add a dish with an allergen the user only mentioned in chat', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  script.push({ tool_calls: [{ name: 'add_to_cart', args: { dish_id: 'D0003' } }] }, { content: 'Sorry, that has nuts.' }); // Rava Upma: gluten, tree_nut
  const t = await chat(base, token, undefined, 'something light, I am allergic to nuts');
  const r = t.events.find((e) => e.name === 'add_to_cart' && 'ok' in e);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'blocked_by_guardrail');
  assert.equal((await api(base, 'GET', '/api/cart', token)).body.items.length, 0);
});

test('model cannot exceed a budget the user stated in chat', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  script.push({ tool_calls: [{ name: 'add_to_cart', args: { dish_id: 'D0001', quantity: 1 } }] }, { content: 'Too pricey.' }); // ₹343 + ₹30
  const t = await chat(base, token, undefined, 'a dosa under 300');
  const r = t.events.find((e) => e.name === 'add_to_cart' && 'ok' in e);
  assert.equal(r.error.code, 'over_stated_budget');
});

test('above ₹2,000 a first yes triggers a second confirmation', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  script.push(
    { tool_calls: [{ name: 'add_to_cart', args: { dish_id: 'D0001', quantity: 7 } }] },
    { tool_calls: [{ name: 'preview_order', args: {} }] },
    { content: 'Total ₹2431. Shall I place it?' },
  );
  const t1 = await chat(base, token, undefined, '7 mysore masala dosas');
  script.push({ tool_calls: [{ name: 'place_order', args: { confirmation_id: 'x' } }] });
  const t2 = await chat(base, token, t1.conversation_id, 'yes');
  assert.match(t2.text, /double-check/);
  assert.equal((await api(base, 'GET', '/api/orders', token)).body.orders.length, 0);
  script.push({ tool_calls: [{ name: 'place_order', args: { confirmation_id: 'x' } }] }, { content: 'Done.' });
  await chat(base, token, t1.conversation_id, 'yes');
  const orders = (await api(base, 'GET', '/api/orders', token)).body.orders;
  assert.equal(orders.length, 1);
  assert.equal(orders[0].total, 7 * 343 + 30);
});

test('cancel only happens when the user asks', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  script.push({ tool_calls: [{ name: 'cancel_order', args: {} }] }, { content: 'hmm' });
  const t = await chat(base, token, undefined, 'how is my order doing');
  const r = t.events.find((e) => e.name === 'cancel_order' && 'ok' in e);
  assert.equal(r.error.code, 'needs_user_request');
});
