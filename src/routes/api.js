import express from 'express';
import * as svc from '../commerce/service.js';
import { signup, login, requireUser, createUser, issueToken, updateProfile, revokeToken, HttpError } from '../auth.js';
import { ALLERGENS, CITIES, DIETS, config, genieEngine } from '../config.js';

const wrap = (fn) => async (req, res, next) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    next(e);
  }
};

export function apiRouter() {
  const r = express.Router();

  r.get('/health', (req, res) => res.json({ ok: true, genie_engine: genieEngine(), model: genieEngine() === 'llm' ? config.llm.model : null, provider: genieEngine() === 'llm' ? config.llm.label : null, fallbacks: genieEngine() === 'llm' ? config.llm.chain.slice(1).map((p) => `${p.label} · ${p.model}`) : [] }));
  r.get('/meta', (req, res) => res.json({ cities: CITIES, diets: DIETS, allergens: ALLERGENS, high_value_threshold: config.highValueThreshold }));

  // ---- auth (M1) ----
  r.post('/auth/signup', wrap((req) => signup(req.body || {})));
  r.post('/auth/login', wrap((req) => login(req.body || {})));
  r.post('/auth/logout', requireUser, wrap((req) => (revokeToken(req.token), { ok: true })));

  // Evaluation contract: fresh user with the given profile, token usable as MCP bearer.
  r.post('/eval/token', wrap((req, res) => {
    const p = req.body || {};
    const user = createUser({
      isEval: true,
      profile: {
        diet: p.diet ?? 'nonveg',
        allergens: Array.isArray(p.allergens) ? p.allergens : [],
        city: p.city ?? 'Bengaluru',
        budget: p.budget ?? 500,
        ...(p.address ? { address: p.address } : {}),
        ...(p.name ? { name: p.name } : {}),
      },
    });
    res.status(201);
    return { token: issueToken(user.id, 'eval'), user_id: user.id, profile: user };
  }));

  r.get('/me', requireUser, wrap((req) => ({ user: req.user, usuals: svc.getUsuals(req.user) })));
  r.put('/me', requireUser, wrap((req) => ({ user: updateProfile(req.user.id, req.body || {}) })));

  // ---- commerce (M2) ----
  const numQ = (v) => (v === undefined || v === '' ? undefined : Number(v));
  const boolQ = (v) => (v === undefined ? undefined : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));
  r.get('/restaurants', requireUser, wrap((req) => {
    const q = req.query;
    return svc.searchRestaurants(req.user, {
      query: q.q ?? q.query, city: q.city, cuisine: q.cuisine, veg_only: boolQ(q.veg_only ?? q.veg),
      max_price: numQ(q.max_price), min_rating: numQ(q.min_rating), max_eta_minutes: numQ(q.max_eta ?? q.max_eta_minutes),
      min_spice: numQ(q.min_spice), max_spice: numQ(q.max_spice), sort: q.sort, limit: numQ(q.limit),
      include_closed: boolQ(q.include_closed), include_unsafe: boolQ(q.include_unsafe),
    });
  }));
  r.get('/restaurants/:id/menu', requireUser, wrap((req) => svc.getMenu(req.user, req.params.id, { only_allowed: boolQ(req.query.only_allowed) })));

  r.get('/cart', requireUser, wrap((req) => svc.getCart(req.user)));
  r.post('/cart/items', requireUser, wrap((req) => svc.addToCart(req.user, req.body || {})));
  r.patch('/cart/items/:dishId', requireUser, wrap((req) => svc.updateCartItem(req.user, { dish_id: req.params.dishId, quantity: req.body?.quantity })));
  r.delete('/cart/items/:dishId', requireUser, wrap((req) => svc.updateCartItem(req.user, { dish_id: req.params.dishId, quantity: 0 })));
  r.delete('/cart', requireUser, wrap((req) => svc.clearCart(req.user)));

  r.post('/orders/preview', requireUser, wrap((req) => svc.previewOrder(req.user)));
  r.post('/orders', requireUser, wrap((req, res) => {
    const o = svc.placeOrder(req.user, req.body || {});
    res.status(201);
    return o;
  }));
  r.get('/orders', requireUser, wrap((req) => ({ orders: svc.listOrders(req.user, 20) })));
  r.get('/orders/:id', requireUser, wrap((req) => svc.getOrder(req.user, req.params.id)));
  r.post('/orders/:id/cancel', requireUser, wrap((req) => svc.cancelOrder(req.user, { order_id: req.params.id, reason: req.body?.reason })));

  // Live order updates for this user (G3). EventSource can't send headers, so ?token= is accepted.
  r.get('/orders-stream', (req, res, next) => {
    if (!req.headers.authorization && req.query.token) req.headers.authorization = `Bearer ${req.query.token}`;
    next();
  }, requireUser, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': connected\n\n');
    const onOrder = ({ userId, order }) => {
      if (userId === req.user.id) res.write(`event: order\ndata: ${JSON.stringify(order)}\n\n`);
    };
    svc.orderEvents.on('order', onOrder);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(ping);
      svc.orderEvents.off('order', onOrder);
    });
  });

  r.use((err, req, res, _next) => {
    if (err instanceof HttpError || err.status) {
      return res.status(err.status || 400).json({ error: err.code || 'error', message: err.message, ...(err.details ? { details: err.details } : {}) });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json', message: 'Body must be valid JSON' });
    console.error(err);
    res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
  });
  return r;
}
