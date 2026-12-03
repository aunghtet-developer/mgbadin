import './config'; // validates required secrets before anything else loads
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import authRoutes from './routes/auth';
import phasesRoutes from './routes/phases';
import betsRoutes from './routes/bets';
import riskRoutes from './routes/risk';
import ledgerRoutes from './routes/ledger';
import usersRoutes from './routes/users';
import scanRoutes from './routes/scan';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Running behind Nginx: trust the first proxy so req.ip is the real client IP
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers
app.use(helmet());

// General API rate limit (per IP). Generous because the UI polls every 5s
// and several collectors may share one office IP.
app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
}));

// Middleware
app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? [process.env.CORS_ORIGIN || '']          // production: only this site's own domain
    : [
      process.env.CORS_ORIGIN || 'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost:5175',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174',
      'http://127.0.0.1:5175'
    ],
  credentials: true,
}));
// Large bodies only for image scanning; everything else is small JSON
app.use('/api/scan', express.json({ limit: '10mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ limit: '1mb', extended: true }));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/phases', phasesRoutes);
app.use('/api/bets', betsRoutes);
app.use('/api/risk', riskRoutes);
app.use('/api/ledger', ledgerRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/scan', scanRoutes);

// Error handler
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Bind to localhost by default so the API is only reachable through Nginx
const HOST = process.env.HOST || '127.0.0.1';

app.listen(Number(PORT), HOST, () => {
  console.log(`🚀 Server running on http://${HOST}:${PORT}`);
  console.log(`📊 Health check: http://${HOST}:${PORT}/health`);
});

export default app;
