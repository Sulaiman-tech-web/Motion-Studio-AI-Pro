import express from 'express';
// @ts-expect-error: this module only exists in the Workers runtime
import { httpServerHandler } from 'cloudflare:node';
import { createAiRouter } from './ai';

// Cloudflare Workers entry point. The files in dist are served without running this code (see wrangler.jsonc).
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  // Cloudflare always sets this header itself, so unlike X-Forwarded-For a visitor cannot fake it
  req.headers['x-forwarded-for'] = req.headers['cf-connecting-ip'];
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use('/api/ai', createAiRouter());
app.listen(8080);

export default httpServerHandler({ port: 8080 });
