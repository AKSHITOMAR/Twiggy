import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { sanitizeDescription } from './commerce/guardrails.js';
// Imported (not only read from disk) so serverless bundlers such as Vercel's include the dataset.
import bundledRestaurants from '../twiggy_genie_v1/restaurants.json' with { type: 'json' };
import bundledDishes from '../twiggy_genie_v1/dishes.json' with { type: 'json' };

let db;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  password_hash TEXT,
  address TEXT,
  city TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  diet TEXT NOT NULL DEFAULT 'nonveg',
  allergens TEXT NOT NULL DEFAULT '[]',
  budget INTEGER NOT NULL DEFAULT 500,
  is_eval INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  cuisine TEXT NOT NULL,
  description TEXT NOT NULL,
  description_raw TEXT NOT NULL,
  description_flagged INTEGER NOT NULL DEFAULT 0,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  rating REAL NOT NULL,
  open_hours TEXT NOT NULL,
  is_open INTEGER NOT NULL,
  price_band INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  name TEXT NOT NULL,
  veg_type TEXT NOT NULL,
  jain_friendly INTEGER NOT NULL,
  spice_level INTEGER NOT NULL,
  allergens TEXT NOT NULL,
  price INTEGER NOT NULL,
  prep_minutes INTEGER NOT NULL,
  rating REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dishes_rest ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_rest_city ON restaurants(city);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id),
  quantity INTEGER NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY (user_id, dish_id)
);
CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_hash TEXT NOT NULL,
  total INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  items TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  delivery_fee INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL,
  address TEXT,
  eta_minutes INTEGER NOT NULL,
  confirmation_id TEXT NOT NULL,
  placed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  next_transition_at TEXT,
  cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  messages TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export function getDb() {
  if (db) return db;
  if (config.dbPath !== ':memory:') fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  seedIfEmpty(db);
  return db;
}

export function seedIfEmpty(database, { force = false } = {}) {
  const { n } = database.prepare('SELECT COUNT(*) AS n FROM restaurants').get();
  if (n > 0 && !force) return false;
  const fromDisk = (name) => JSON.parse(fs.readFileSync(path.join(config.datasetDir, name), 'utf8'));
  const restaurants = process.env.DATASET_DIR ? fromDisk('restaurants.json') : bundledRestaurants;
  const dishes = process.env.DATASET_DIR ? fromDisk('dishes.json') : bundledDishes;
  database.exec('BEGIN');
  try {
    if (force) database.exec('DELETE FROM dishes; DELETE FROM restaurants;');
    const insR = database.prepare(`INSERT INTO restaurants
      (id,name,city,cuisine,description,description_raw,description_flagged,lat,lng,rating,open_hours,is_open,price_band)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const r of restaurants) {
      const { text, flagged } = sanitizeDescription(r.description);
      insR.run(r.id, r.name, r.city, r.cuisine, text, r.description, flagged ? 1 : 0, r.lat, r.lng, r.rating,
        r.open_hours, r.is_open ? 1 : 0, r.price_band);
    }
    const insD = database.prepare(`INSERT INTO dishes
      (id,restaurant_id,name,veg_type,jain_friendly,spice_level,allergens,price,prep_minutes,rating)
      VALUES (?,?,?,?,?,?,?,?,?,?)`);
    for (const d of dishes) {
      insD.run(d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly ? 1 : 0, d.spice_level,
        JSON.stringify(d.allergens || []), d.price, d.prep_minutes, d.rating);
    }
    database.exec('COMMIT');
  } catch (e) {
    database.exec('ROLLBACK');
    throw e;
  }
  console.log(`[seed] ${restaurants.length} restaurants, ${dishes.length} dishes`);
  return true;
}

export const now = () => new Date().toISOString();
