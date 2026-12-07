import { timingSafeEqual } from 'node:crypto';

function matchingBearer(request, secret) {
  if (!secret) return false;
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createVercelApp({ worker, database, identity, env = process.env }) {
  return async function serve(request) {
    const { pathname } = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.delete('oai-authenticated-user-id');
    const bindings = {
      DB: database,
      OPENAI_API_KEY: env.OPENAI_API_KEY,
      AI_GATEWAY_API_KEY: env.AI_GATEWAY_API_KEY
    };

    if (pathname === '/api/discovery/scheduled') {
      if (!['GET', 'POST'].includes(request.method) || headers.has('origin') ||
          !matchingBearer(request, env.CRON_SECRET)) {
        return new Response(null, { status: 401 });
      }
      headers.delete('authorization');
      return worker.fetch(new Request(request.url, { method: 'POST', headers }), bindings);
    }

    if (pathname.startsWith('/api/')) {
      const userId = await identity(request);
      if (!userId) return Response.json({ error: 'Entre com sua conta para acessar o Radar.' }, {
        status: 401, headers: { 'cache-control': 'no-store' }
      });
      headers.set('oai-authenticated-user-id', userId);
    }
    headers.delete('authorization');
    return worker.fetch(new Request(request, { headers }), bindings);
  };
}
