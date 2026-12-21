// Vercel's Express adapter imports this file; local development still uses backend/server.js.
const express = require('express');
const mongoose = require('mongoose');
const backend = require('./backend/server');
const app = express();
if(process.env.VERCEL==='1')app.set('trust proxy',1);

// Reuse a single connection promise across concurrent requests on a warm function.
let connection;
async function connectDatabase() {
  const uri = process.env.MONGO_URI;
  if (!uri || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('Required server environment variables are missing');
  }
  if (mongoose.connection.readyState === 1) return;
  if (!connection) {
    connection = mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000,
      maxPoolSize: 5
    }).finally(() => { connection = undefined; });
  }
  await connection;
}

app.get('/healthz', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok', service: 'ShopSphere' });
});

app.use('/api', async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ message: 'Cross-site request denied' });
  }
  // This endpoint only reads cookie presence and environment flags.
  // It does not need a database connection on a guest's first page load.
  if(req.method==='GET'&&req.path==='/auth/config')return next();
  try {
    await connectDatabase();
    next();
  } catch {
    // Never expose connection strings, credentials, or internal errors to clients.
    res.status(503).json({ message: 'Database unavailable. Check the server configuration.' });
  }
});

app.get('/api/health', async (_req, res) => {
  try {
    await mongoose.connection.db.admin().ping();
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'unavailable', database: 'disconnected' });
  }
});

app.use(backend);
module.exports = app;
