import cors from 'cors';
import express from 'express';
import { pool } from './config/db.js';
import adminRoutes from './routes/adminRoutes.js';
import assistantRoutes from './routes/assistantRoutes.js';
import authRoutes from './routes/authRoutes.js';
import complaintRoutes from './routes/complaintRoutes.js';
import diagnosisRoutes from './routes/diagnosisRoutes.js';
import technicianRoutes from './routes/technicianRoutes.js';
import { aiServiceClient } from './services/aiServiceClient.js';

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    if (req.originalUrl.startsWith('/api/')) {
      console.log(
        `[HTTP] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - startedAt}ms) from ${req.ip}`
      );
    }
  });
  next();
});

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    let aiService = { status: 'unreachable' };
    try {
      aiService = await aiServiceClient.checkHealth();
    } catch {
      aiService = { status: 'unreachable' };
    }
    return res.status(200).json({ status: 'ok', database: 'connected', aiService });
  } catch (error) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
      message: error instanceof Error ? error.message : 'Database check failed.',
    });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/assistant', assistantRoutes);
app.use('/api/diagnosis', diagnosisRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/technicians', technicianRoutes);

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
