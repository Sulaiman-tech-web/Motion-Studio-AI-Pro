import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createAiRouter } from './server/ai';

const app = express();
app.disable('x-powered-by');
// Number of reverse proxies in front of the app. Without it, all visitors behind a proxy share one rate limit.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS) || 0);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use('/api/ai', createAiRouter());

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true } });
  app.use(vite.middlewares);
}

const port = Number(process.env.PORT) || 3000;
app.listen(port, '0.0.0.0', () => console.log(`Motion Studio is running on http://localhost:${port}`));
