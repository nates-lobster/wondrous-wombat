import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createOsmosisServer } from './server/app';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function start(): Promise<void> {
  const { app, close, dataDir } = createOsmosisServer({
    dataDir: process.env.DATA_DIR || './data',
    startWorker: true,
  });

  const wombyteSiteDir = path.resolve(process.cwd(), 'wombyte-site');
  if (fs.existsSync(wombyteSiteDir)) {
    app.use('/wombyte', express.static(wombyteSiteDir));
    app.use('/osmosis', express.static(path.join(wombyteSiteDir, 'osmosis')));
  }

  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Vite 8's /@vite/client still runs transport.connect() toward port 24678 in
    // middlewareMode even when hmr/ws are false, which fails behind the HTTPS proxy.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled */'
        );
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Osmosis server listening on http://localhost:${PORT} (DATA_DIR: ${dataDir})`);
  });

  const shutdown = () => {
    server.close(() => {
      close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  console.error('Failed to start Osmosis server:', err);
  process.exit(1);
});
