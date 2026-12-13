import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectMongo } from './config/db.js';
import { attachSocket } from './sockets/index.js';
import { initJobs } from './jobs/index.js';
import { logger } from './utils/logger.js';

async function main() {
  await connectMongo();
  logger.info('Connected to MongoDB');
  const app = createApp();
  const server = http.createServer(app);
  await attachSocket(server);
  initJobs();
  server.listen(env.PORT, () => logger.info(`TeamFlow API listening on :${env.PORT}`));
  const shutdown = async () => { server.close(); await mongoose.disconnect(); process.exit(0); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
main().catch((err) => { logger.error({ err }, 'Failed to start'); process.exit(1); });
