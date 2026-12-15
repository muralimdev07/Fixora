import app from './app.js';
import { initDatabase } from './config/db.js';
import { env, validateEnv } from './config/env.js';

async function startServer() {
  validateEnv();
  await initDatabase();

  app.listen(env.port, '0.0.0.0', () => {
    console.log(`[FIXORA AI Backend] Listening on http://0.0.0.0:${env.port}`);
  });
}

startServer().catch((error) => {
  console.error('[FIXORA AI Backend] Failed to start:', error.message || error);
  process.exit(1);
});
