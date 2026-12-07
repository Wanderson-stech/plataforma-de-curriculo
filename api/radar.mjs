import worker from '../dist/server/index.js';
import { createSnapshotDatabase } from '../server/snapshot-db.mjs';
import { createVercelBlobStore } from '../server/vercel-blob-store.mjs';
import { createVercelApp } from '../server/vercel-app.mjs';
import { createEmailAuth, loginSchema } from '../server/email-auth.mjs';
import { sendLoginEmail } from '../server/resend-delivery.mjs';

const env = process.env;
const auth = createEmailAuth({
  database: createSnapshotDatabase(createVercelBlobStore('radar/login.sqlite'), loginSchema),
  send: sendLoginEmail, env
});
const radar = createVercelApp({
  worker, database: createSnapshotDatabase(createVercelBlobStore()),
  identity: auth.identity, env
});
const authPaths = new Set(['/entrar', '/acesso', '/sair']);
const appPaths = new Set(['/api/workspace', '/api/resume', '/api/discovery', '/api/discovery/scheduled']);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/api/radar') {
      url.pathname = url.searchParams.get('__route') ?? '/404';
      url.searchParams.delete('__route');
      request = new Request(url, request);
    }
    try {
      if (authPaths.has(url.pathname)) return await auth.fetch(request);
      if (appPaths.has(url.pathname)) return await radar(request);
      return new Response(null, { status: 404 });
    } catch {
      return Response.json({ error: 'O Radar está temporariamente indisponível.' }, {
        status: 503, headers: { 'cache-control': 'no-store' }
      });
    }
  }
};
