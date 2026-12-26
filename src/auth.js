import crypto from 'node:crypto';
import { getDb, now } from './db.js';
import { DIETS } from './config.js';
import { cityCenter, normalizeCity } from './geo.js';
import { normalizeAllergens } from './commerce/guardrails.js';

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const id = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [, salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

export function rowToUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    address: row.address,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet,
    allergens: JSON.parse(row.allergens || '[]'),
    budget: row.budget,
    is_eval: !!row.is_eval,
  };
}

/** Validate and normalise a profile patch. Throws HttpError(400) on bad input. */
export function cleanProfile(input = {}, base = {}) {
  const out = { ...base };
  if (input.diet !== undefined) {
    const diet = String(input.diet).toLowerCase().replace(/[^a-z]/g, '');
    const mapped = { vegetarian: 'veg', nonvegetarian: 'nonveg', egg: 'eggetarian' }[diet] || diet;
    if (!DIETS.includes(mapped)) throw new HttpError(400, 'invalid_diet', `diet must be one of ${DIETS.join(', ')}`);
    out.diet = mapped;
  }
  if (input.allergens !== undefined) {
    if (!Array.isArray(input.allergens)) throw new HttpError(400, 'invalid_allergens', 'allergens must be an array');
    out.allergens = normalizeAllergens(input.allergens);
  }
  if (input.city !== undefined) {
    const city = normalizeCity(input.city);
    if (!city) throw new HttpError(400, 'invalid_city', 'city must be one of Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune');
    if (city !== base.city) {
      const c = cityCenter(city);
      out.lat = c.lat;
      out.lng = c.lng;
    }
    out.city = city;
  }
  if (input.budget !== undefined && input.budget !== null) {
    const b = Number(input.budget);
    if (!Number.isFinite(b) || b <= 0 || b > 100000) throw new HttpError(400, 'invalid_budget', 'budget must be a positive number');
    out.budget = Math.round(b);
  }
  if (input.address !== undefined) out.address = String(input.address).slice(0, 300);
  if (input.name !== undefined) out.name = String(input.name).slice(0, 100);
  for (const k of ['lat', 'lng']) {
    if (input[k] !== undefined && input[k] !== null && input[k] !== '') {
      const v = Number(input[k]);
      if (!Number.isFinite(v)) throw new HttpError(400, 'invalid_location', `${k} must be a number`);
      out[k] = v;
    }
  }
  return out;
}

export function createUser({ email, password, name, profile = {}, isEval = false }) {
  const db = getDb();
  const p = cleanProfile(
    { city: 'Bengaluru', diet: 'nonveg', allergens: [], budget: 500, ...profile },
    {},
  );
  const userId = id('u');
  const finalEmail = (email || `${userId}@eval.twiggy.local`).toLowerCase().trim();
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(finalEmail)) {
    throw new HttpError(409, 'email_taken', 'An account with this email already exists');
  }
  db.prepare(`INSERT INTO users (id,email,name,password_hash,address,city,lat,lng,diet,allergens,budget,is_eval,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    userId, finalEmail, name || p.name || null, password ? hashPassword(password) : null,
    p.address || `Home, ${p.city}`, p.city, p.lat, p.lng, p.diet, JSON.stringify(p.allergens), p.budget,
    isEval ? 1 : 0, now(),
  );
  return getUser(userId);
}

export function getUser(userId) {
  return rowToUser(getDb().prepare('SELECT * FROM users WHERE id = ?').get(userId));
}

export function updateProfile(userId, patch) {
  const user = getUser(userId);
  const p = cleanProfile(patch, user);
  getDb().prepare('UPDATE users SET name=?, address=?, city=?, lat=?, lng=?, diet=?, allergens=?, budget=? WHERE id=?')
    .run(p.name ?? null, p.address ?? null, p.city, p.lat, p.lng, p.diet, JSON.stringify(p.allergens), p.budget, userId);
  return getUser(userId);
}

export function issueToken(userId, kind = 'session') {
  const token = `tw_${crypto.randomBytes(24).toString('base64url')}`;
  getDb().prepare('INSERT INTO tokens (token,user_id,kind,created_at) VALUES (?,?,?,?)').run(token, userId, kind, now());
  return token;
}

export function revokeToken(token) {
  getDb().prepare('DELETE FROM tokens WHERE token = ?').run(token);
}

export function userFromToken(token) {
  if (!token) return null;
  const row = getDb().prepare('SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?').get(token);
  return rowToUser(row);
}

export function signup({ email, password, name, ...profile }) {
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'invalid_email', 'A valid email is required');
  if (!password || String(password).length < 6) throw new HttpError(400, 'weak_password', 'Password must be at least 6 characters');
  const user = createUser({ email, password: String(password), name, profile });
  return { user, token: issueToken(user.id) };
}

export function login({ email, password }) {
  const row = getDb().prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').toLowerCase().trim());
  if (!row || !verifyPassword(String(password || ''), row.password_hash)) {
    throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
  }
  return { user: rowToUser(row), token: issueToken(row.id) };
}

export function bearerFrom(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

/** Express middleware: attaches req.user or responds 401. */
export function requireUser(req, res, next) {
  const user = userFromToken(bearerFrom(req));
  if (!user) {
    res.set('WWW-Authenticate', 'Bearer realm="twiggy"');
    return res.status(401).json({ error: 'unauthorized', message: 'Missing or invalid bearer token' });
  }
  req.user = user;
  req.token = bearerFrom(req);
  next();
}

// Demo accounts for reviewers (listed in the README). Created on startup if missing;
// set DEMO_USERS=0 to skip. Passwords are hashed like any other account.
export const DEMO_USERS = [
  { email: 'asha@demo.twiggy.in', name: 'Asha (demo)', profile: { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500, address: '12 MG Road, Indiranagar, Bengaluru' } },
  { email: 'rohan@demo.twiggy.in', name: 'Rohan (demo)', profile: { diet: 'nonveg', allergens: ['shellfish'], city: 'Mumbai', budget: 800, address: '4 Hill Road, Bandra, Mumbai' } },
  { email: 'meera@demo.twiggy.in', name: 'Meera (demo)', profile: { diet: 'jain', allergens: [], city: 'Delhi', budget: 400, address: '21 Lodhi Road, Delhi' } },
];
export const DEMO_PASSWORD = 'twiggy123';

export function ensureDemoUsers() {
  const db = getDb();
  let created = 0;
  for (const d of DEMO_USERS) {
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(d.email)) continue;
    createUser({ email: d.email, password: DEMO_PASSWORD, name: d.name, profile: d.profile });
    created++;
  }
  return created;
}
