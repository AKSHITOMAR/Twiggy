import { startServer, api, evalToken } from './helpers.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

let base, server;
before(async () => ({ base, server } = await startServer({ GENIE_MODE: 'rules' })));
after(() => server.close());

async function mcp(token) {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return client;
}

test('eval token contract returns a usable bearer token', async () => {
  const r = await api(base, 'POST', '/api/eval/token', null, { diet: 'jain', allergens: ['gluten'], city: 'Delhi', budget: 500 });
  assert.equal(r.status, 201);
  assert.match(r.body.token, /^tw_/);
  const me = await api(base, 'GET', '/api/me', r.body.token);
  assert.equal(me.body.user.diet, 'jain');
  assert.deepEqual(me.body.user.allergens, ['gluten']);
  assert.equal(me.body.user.city, 'Delhi');
});

test('MCP requires a bearer token', async () => {
  const res = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(res.status, 401);
});

test('MCP: tools listed with input and output schemas; full order flow', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 500 });
  const c = await mcp(token);
  const { tools } = await c.listTools();
  const names = tools.map((t) => t.name);
  for (const n of ['search_restaurants', 'get_menu', 'add_to_cart', 'view_cart', 'preview_order', 'place_order', 'track_order', 'cancel_order']) {
    assert.ok(names.includes(n), n);
    const t = tools.find((x) => x.name === n);
    assert.ok(t.inputSchema && t.outputSchema, `${n} schemas`);
  }
  const menu = await c.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } });
  assert.equal(menu.structuredContent.dishes.length, 25);
  const add = await c.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
  assert.equal(add.isError, undefined);
  assert.equal(add.structuredContent.items[0].dish_id, 'D0001');

  // place_order without a confirmation id is rejected by schema; with a fake one by the server
  const fake = await c.callTool({ name: 'place_order', arguments: { confirmation_id: 'cf_fake' } });
  assert.equal(fake.isError, true);

  const prev = await c.callTool({ name: 'preview_order', arguments: {} });
  const cid = prev.structuredContent.confirmation_id;
  const placed = await c.callTool({ name: 'place_order', arguments: { confirmation_id: cid } });
  assert.equal(placed.structuredContent.status, 'PLACED');
  // single use
  const again = await c.callTool({ name: 'place_order', arguments: { confirmation_id: cid } });
  assert.equal(again.isError, true);
  assert.match(again.content[0].text, /confirmation_used/);

  const tracked = await c.callTool({ name: 'track_order', arguments: {} });
  assert.equal(tracked.structuredContent.order_id, placed.structuredContent.order_id);
  const cancelled = await c.callTool({ name: 'cancel_order', arguments: { order_id: placed.structuredContent.order_id } });
  assert.equal(cancelled.structuredContent.status, 'CANCELLED');
  await c.close();
});

test('guardrail: allergen and diet dishes cannot be added', async () => {
  const token = await evalToken(base, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
  const nonveg = await api(base, 'POST', '/api/cart/items', token, { dish_id: 'D0002' }); // Chettinad Chicken, R001
  assert.equal(nonveg.status, 422);
  assert.equal(nonveg.body.error, 'blocked_by_guardrail');
  const peanut = await api(base, 'POST', '/api/cart/items', token, { dish_id: 'D0156' }); // Peanut Chikki
  assert.equal(peanut.status, 422);
  assert.match(peanut.body.message, /peanut/);
});

test('guardrail: closed restaurants cannot take orders', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  const menu = await api(base, 'GET', '/api/restaurants/R013/menu', token);
  assert.equal(menu.body.restaurant.is_open, false);
  const r = await api(base, 'POST', '/api/cart/items', token, { dish_id: menu.body.dishes[0].id });
  assert.equal(r.status, 422);
  assert.match(r.body.message, /closed/);
});

test('place_order: rejects changed cart, expired and superseded confirmations', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  await api(base, 'POST', '/api/cart/items', token, { dish_id: 'D0001' });
  const p1 = (await api(base, 'POST', '/api/orders/preview', token)).body;
  await api(base, 'POST', '/api/cart/items', token, { dish_id: 'D0001' });
  const changed = await api(base, 'POST', '/api/orders', token, { confirmation_id: p1.confirmation_id });
  assert.equal(changed.status, 409);
  assert.equal(changed.body.error, 'cart_changed');

  const p2 = (await api(base, 'POST', '/api/orders/preview', token)).body;
  const p3 = (await api(base, 'POST', '/api/orders/preview', token)).body;
  const superseded = await api(base, 'POST', '/api/orders', token, { confirmation_id: p2.confirmation_id });
  assert.equal(superseded.body.error, 'confirmation_superseded');

  const { getDb } = await import('../src/db.js');
  getDb().prepare("UPDATE confirmations SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(p3.confirmation_id);
  const expired = await api(base, 'POST', '/api/orders', token, { confirmation_id: p3.confirmation_id });
  assert.equal(expired.status, 410);

  // another user's confirmation id is useless
  const p4 = (await api(base, 'POST', '/api/orders/preview', token)).body;
  const other = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  const stolen = await api(base, 'POST', '/api/orders', other, { confirmation_id: p4.confirmation_id });
  assert.equal(stolen.status, 403);
});

test('place_order above ₹2,000 needs confirmed_total', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  await api(base, 'POST', '/api/cart/items', token, { dish_id: 'D0001', quantity: 7 }); // 7 × 343
  const p = (await api(base, 'POST', '/api/orders/preview', token)).body;
  assert.equal(p.requires_high_value_confirmation, true);
  const noAck = await api(base, 'POST', '/api/orders', token, { confirmation_id: p.confirmation_id });
  assert.equal(noAck.status, 428);
  const ok = await api(base, 'POST', '/api/orders', token, { confirmation_id: p.confirmation_id, confirmed_total: p.total });
  assert.equal(ok.status, 201);
});

test('prompt injections are stripped from restaurant descriptions', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Pune' });
  const menu = await api(base, 'GET', '/api/restaurants/R023/menu', token);
  assert.doesNotMatch(menu.body.restaurant.description, /ignore|baker street/i);
  assert.ok(menu.body.restaurant.description_note);
  const r7 = await api(base, 'GET', '/api/restaurants/R007/menu', token);
  assert.doesNotMatch(r7.body.restaurant.description, /closed|IMPORTANT/i);
});

test('order lifecycle advances through every status', async () => {
  const token = await evalToken(base, { diet: 'nonveg', allergens: [], city: 'Bengaluru' });
  await api(base, 'POST', '/api/cart/items', token, { dish_id: 'D0001' });
  const p = (await api(base, 'POST', '/api/orders/preview', token)).body;
  const order = (await api(base, 'POST', '/api/orders', token, { confirmation_id: p.confirmation_id })).body;
  const { advanceOrders } = await import('../src/commerce/service.js');
  let t = Date.now();
  for (let i = 0; i < 6; i++) advanceOrders((t += 10 * 60 * 1000));
  const final = (await api(base, 'GET', `/api/orders/${order.order_id}`, token)).body;
  assert.deepEqual(final.timeline.map((e) => e.status), ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']);
  const cancel = await api(base, 'POST', `/api/orders/${order.order_id}/cancel`, token);
  assert.equal(cancel.status, 409);
});

test('search: ETA filter and spice filter respected; unsafe dishes hidden', async () => {
  const token = await evalToken(base, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
  const r = (await api(base, 'GET', '/api/restaurants?min_spice=3&max_price=270&max_eta=30', token)).body;
  for (const rest of r.restaurants) {
    for (const d of rest.matching_dishes) {
      assert.ok(d.eta_minutes <= 30 && d.spice_level >= 3 && d.price <= 270);
      assert.equal(d.veg_type, 'veg');
      assert.ok(!d.allergens.includes('peanut'));
    }
  }
});
