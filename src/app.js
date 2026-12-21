import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { getDb } from './db.js';
import { apiRouter } from './routes/api.js';
import { genieRouter } from './genie/routes.js';
import { mountMcp } from './mcp/server.js';

export function createApp() {
  getDb();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // CORS so browser-based clients (MCP Inspector, other frontends) can connect.
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.set('Access-Control-Expose-Headers', 'Mcp-Session-Id, WWW-Authenticate');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '200kb' }));

  mountMcp(app);
  app.use('/api/genie', genieRouter());
  app.use('/api', apiRouter());
  app.use(express.static(path.join(config.root, 'public'), { extensions: ['html'] }));
  return app;
}

