// Re-seed the catalogue from the dataset (users, carts and orders are kept).
//   npm run seed
import fs from 'node:fs';
import { config } from './config.js';
import { getDb, seedIfEmpty } from './db.js';

const existed = fs.existsSync(config.dbPath);
const db = getDb(); // creates schema and seeds when empty
if (existed && process.argv.includes('--reset')) {
  const hasOrders = db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  if (hasOrders) {
    console.log(`Database has ${hasOrders} orders referencing dishes; refreshing restaurant/dish fields in place.`);
  }
  db.exec('PRAGMA foreign_keys = OFF');
  seedIfEmpty(db, { force: true });
  db.exec('PRAGMA foreign_keys = ON');
}
console.log(`Catalogue ready at ${config.dbPath}`);
