import os from 'node:os';
import app from './app.js';
import { initDatabase } from './config/db.js';
import { env, validateEnv } from './config/env.js';

function getLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry && entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

async function startServer() {
  validateEnv();
  await initDatabase();

  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log(`[FIXORA AI Backend] Listening on http://0.0.0.0:${env.port}`);
    const lanIps = getLanIpv4Addresses();
    if (lanIps.length > 0) {
      console.log(
        `[FIXORA AI Backend] Reachable LAN URL(s): ${lanIps
          .map((ip) => `http://${ip}:${env.port}`)
          .join(', ')}`
      );
    }
  });

  server.on('error', (error) => {
    if (error && error.code === 'EADDRINUSE') {
      console.error(
        `[FIXORA AI Backend] Port ${env.port} is already in use by another process. Stop the existing process running on port ${env.port} and try again.`
      );
      process.exit(1);
    }
    console.error('[FIXORA AI Backend] Server error:', error.message || error);
    process.exit(1);
  });
}

startServer().catch((error) => {
  console.error('[FIXORA AI Backend] Failed to start:', error.message || error);
  process.exit(1);
});
