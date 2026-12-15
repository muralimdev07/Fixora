import cors from 'cors';
import express from 'express';
import { pool } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import diagnosisRoutes from './routes/diagnosisRoutes.js';

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (error) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
      message: error instanceof Error ? error.message : 'Database check failed.',
    });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/diagnosis', diagnosisRoutes);

app.use((_req, res) => {
  res.status(404).json({ message: 'API route not found.' });
});

app.use((err, _req, res, _next) => {
  console.error('[API Error]', err);
  res.status(500).json({
    message: 'Internal server error. Please try again later.',
  });
});

export default app;
