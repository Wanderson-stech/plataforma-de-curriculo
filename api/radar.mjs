import worker, { validWorkspace } from '../dist/server/index.js';
import { createSnapshotDatabase } from '../server/snapshot-db.mjs';
import { createVercelBlobStore } from '../server/vercel-blob-store.mjs';
import { createVercelApp } from '../server/vercel-app.mjs';
import { createEmailAuth, loginSchema } from '../server/email-auth.mjs';
import { sendLoginEmail } from '../server/email-delivery.mjs';
import { createGoogleAuth } from '../server/google-auth.mjs';
import { createPasskeyAuth, passkeySchema } from '../server/passkey-auth.mjs';
import { createBackupImport } from '../server/backup-import.mjs';

const env = process.env;
const ownerStore = createVercelBlobStore();
const auth = createEmailAuth({
  database: createSnapshotDatabase(createVercelBlobStore('radar/login.sqlite'), loginSchema),
  send: sendLoginEmail, env
});
const google = createGoogleAuth({ env, startSession: auth.startSession });
const passkey = createPasskeyAuth({ env, database: createSnapshotDatabase(createVercelBlobStore('radar/passkey.sqlite'), passkeySchema), startSession: auth.startSession });
const radar = createVercelApp({
  worker, database: createSnapshotDatabase(ownerStore),
  identity: auth.identity, env
});
const importBackup = createBackupImport({ identity: auth.identity, store: ownerStore, origin: env.RADAR_ORIGIN, validateWorkspace: validWorkspace });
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
      if (url.pathname === '/entrar/google' || url.pathname === '/entrar/google/callback') return await google(request);
      if (url.pathname === '/entrar/chave' || url.pathname.startsWith('/entrar/chave/')) return await passkey(request);
      if (authPaths.has(url.pathname)) return await auth.fetch(request);
      if (url.pathname === '/importar') return await importBackup(request);
      if (appPaths.has(url.pathname)) return await radar(request);
      return new Response(null, { status: 404 });
    } catch {
      return Response.json({ error: 'O Radar está temporariamente indisponível.' }, {
        status: 503, headers: { 'cache-control': 'no-store' }
      });
    }
  }
};
