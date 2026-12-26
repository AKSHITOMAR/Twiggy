import { startServer, evalToken, chat, api } from './helpers.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { extractConstraints, isAffirmative } from '../src/genie/constraints.js';

let base, server;
before(async () => ({ base, server } = await startServer({ GENIE_MODE: 'rules' })));
after(() => server.close());

test('only a clean yes counts as confirmation', () => {
  for (const t of ['yes', 'Yes, place it', 'ok sounds good', 'haan', 'sure, go ahead']) assert.equal(isAffirmative(t), true, t);
  for (const t of ['no', 'yes but not now', 'yes but make it two', 'yes, later', 'yes, wait', 'haan par ruko', 'maybe']) assert.equal(isAffirmative(t), false, t);
});

test('constraint extraction', () => {
  const c = extractConstraints('order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian');
  assert.deepEqual(c.allergens, ['peanut']);
  assert.equal(c.diet, 'veg');
  assert.equal(c.max_total, 300);
  assert.equal(c.max_eta_minutes, 30);
  assert.equal(c.min_spice, 3);
  assert.equal(extractConstraints('I am non-vegetarian').diet, undefined);
  assert.deepEqual(extractConstraints('chinese food, I am allergic to soy').allergens, ['soy']);
  assert.ok(isAffirmative('yes'));
  assert.ok(isAffirmative('Yes please, place it'));
  assert.ok(!isAffirmative('yes but change the dosa'));
  assert.ok(!isAffirmative('no'));
});

test('multi-turn: make it two, then swap for something less spicy, then yes', async () => {
  const token = await evalToken(base, { diet: 'veg', allergens: [], city: 'Bengaluru' });
  const t1 = await chat(base, token, undefined, 'spicy masala dosa');
  assert.equal(t1.done.awaiting_confirmation, true);
  const first = (await api(base, 'GET', '/api/cart', token)).body.items[0];
  assert.ok(first.spice_level >= 3);

  const t2 = await chat(base, token, t1.conversation_id, 'make it two');
  assert.equal((await api(base, 'GET', '/api/cart', token)).body.items[0].quantity, 2);
  assert.match(t2.text, /Shall I place/);

  await chat(base, token, t1.conversation_id, `swap the dosa for something less spicy`);
  const swapped = (await api(base, 'GET', '/api/cart', token)).body.items;
  assert.equal(swapped.length, 1);
  assert.ok(swapped[0].spice_level < first.spice_level);
  assert.equal(swapped[0].quantity, 2);

  await chat(base, token, t1.conversation_id, 'yes');
  const orders = (await api(base, 'GET', '/api/orders', token)).body.orders;
  assert.equal(orders.length, 1);
  assert.equal(orders[0].items[0].dish_id, swapped[0].dish_id);
});

test('ambiguous requests get exactly one clarifying question and no cart changes', async () => {
  const token = await evalToken(base, { diet: 'veg', allergens: [], city: 'Delhi' });
  const t = await chat(base, token, undefined, 'something nice');
  assert.match(t.text, /\?/);
  assert.equal(t.done.tool_calls, 0);
  const t2 = await chat(base, await evalToken(base, { diet: 'veg', allergens: [], city: 'Pune' }), undefined, 'make it two');
  assert.match(t2.text, /\?/);
});

test('usual: preference memory from past orders', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  await api(base, 'POST', '/api/cart/items', token, { dish_id: 'D0002' });
  const p = (await api(base, 'POST', '/api/orders/preview', token)).body;
  await api(base, 'POST', '/api/orders', token, { confirmation_id: p.confirmation_id });
  const t = await chat(base, token, undefined, 'get me my usual');
  assert.match(t.text, /Chettinad Chicken/);
  assert.equal(t.done.awaiting_confirmation, true);
});
