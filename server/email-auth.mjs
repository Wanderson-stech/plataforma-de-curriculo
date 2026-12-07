import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const ownerIdentity = 'radar-owner';
export const loginSchema = `CREATE TABLE login_link (
  owner TEXT PRIMARY KEY, digest TEXT NOT NULL, expires INTEGER NOT NULL, requested INTEGER NOT NULL
)`;
const sessionSeconds = 7 * 24 * 60 * 60;
const cookieName = '__Host-radar_session';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const generic = 'Se este é o e-mail cadastrado, você receberá um link para entrar.';

function html(text, body, status = 200, extraHeaders = {}) {
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>${text} · Radar</title><link rel="stylesheet" href="/styles.css">
  <main class="content"><div class="panel settings-panel"><h1>${text}</h1>${body}</div></main></html>`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'strict-origin',
      'content-security-policy': "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'",
      ...extraHeaders
    }
  });
}

function emailForm(note = '', status = 200) {
  return html('Entrar no Radar', `<form method="post" action="/entrar" class="fields">
    <label class="field">E-mail <input type="email" name="email" autocomplete="email" maxlength="254" required></label>
    <div class="action-row"><button class="button primary" type="submit">Enviar link de acesso</button></div>
    <a class="button secondary" href="/entrar/google">Entrar com Google</a>
    ${note ? '<p role="status">' + note + '</p>' : ''}
  </form>`, status);
}

export function createEmailAuth({ database, env, send, now = Date.now }) {
  const config = () => {
    const email = env.RADAR_OWNER_EMAIL?.trim().toLowerCase();
    const secret = env.RADAR_SESSION_SECRET;
    let origin;
    try { origin = new URL(env.RADAR_ORIGIN); } catch { return null; }
    return email && secret?.length >= 43 && origin.protocol === 'https:' ?
      { email, secret, origin: origin.origin } : null;
  };
  const sign = (secret, message) => createHmac('sha256', secret).update(message).digest('base64url');
  const digest = (secret, token) => sign(secret, 'login:' + token);

  function identity(request) {
    const settings = config();
    if (!settings || new URL(request.url).origin !== settings.origin) return null;
    const cookie = request.headers.get('cookie')?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    const [expires, signature, extra] = cookie?.split('.') ?? [];
    if (extra !== undefined || !/^\d{10,12}$/.test(expires ?? '') || !tokenPattern.test(signature ?? '') ||
        Number(expires) <= Math.floor(now() / 1000)) return null;
    const expected = sign(settings.secret, 'session:' + expires + ':' + settings.email);
    return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? ownerIdentity : null;
  }

  function startSession(verifiedEmail) {
    const settings = config();
    if (!settings || verifiedEmail !== settings.email) return new Response(null, { status: 403 });
    const expires = Math.floor(now() / 1000) + sessionSeconds;
    const signature = sign(settings.secret, 'session:' + expires + ':' + settings.email);
    return new Response(null, { status: 303, headers: {
      location: '/', 'cache-control': 'no-store',
      'set-cookie': `${cookieName}=${expires}.${signature}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${sessionSeconds}`
    } });
  }

  async function fetch(request) {
    const url = new URL(request.url);
    const settings = config();
    if (!settings || url.origin !== settings.origin) {
      return html('Acesso em configuração', '<p>O acesso por e-mail ainda está sendo preparado.</p>', 503);
    }
    if (request.method === 'GET' && url.pathname === '/entrar') return emailForm();
    if (request.method === 'GET' && url.pathname === '/acesso') {
      const token = url.searchParams.get('t');
      if (!tokenPattern.test(token ?? '')) return emailForm('Link inválido. Solicite um novo.', 400);
      return html('Confirmar acesso', `<form method="post" action="/acesso">
        <input type="hidden" name="token" value="${token}">
        <div class="action-row"><button class="button primary" type="submit">Abrir meu Radar</button></div>
      </form>`);
    }
    if (request.method !== 'POST' || request.headers.get('origin') !== settings.origin ||
        !request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) {
      return new Response(null, { status: 403 });
    }

    const raw = await request.text();
    if (raw.length > 4096) return new Response(null, { status: 413 });
    const fields = new URLSearchParams(raw);
    const current = now();
    if (url.pathname === '/entrar') {
      if (fields.get('email')?.trim().toLowerCase() !== settings.email) return emailForm(generic);
      if (!send.isConfigured(env)) return emailForm('O envio de e-mail ainda está em configuração.', 503);
      const token = randomBytes(32).toString('base64url');
      const hash = digest(settings.secret, token);
      const result = await database.prepare(`INSERT INTO login_link (owner, digest, expires, requested) VALUES (?, ?, ?, ?)
        ON CONFLICT(owner) DO UPDATE SET digest = excluded.digest, expires = excluded.expires, requested = excluded.requested
        WHERE login_link.requested <= ?`)
        .bind(ownerIdentity, hash, current + 15 * 60_000, current, current - 120_000).run();
      if (result.meta.changes) {
        try {
          await send(settings.email, settings.origin + '/acesso?t=' + token, env);
        } catch {
          return emailForm('Não foi possível enviar o link agora. Tente novamente em alguns minutos.', 503);
        }
      }
      return emailForm(generic);
    }
    if (url.pathname === '/acesso') {
      const token = fields.get('token');
      if (!tokenPattern.test(token ?? '')) return emailForm('Link inválido. Solicite um novo.', 400);
      const result = await database.prepare('UPDATE login_link SET expires = 0 WHERE owner = ? AND digest = ? AND expires > ?')
        .bind(ownerIdentity, digest(settings.secret, token), current).run();
      if (!result.meta.changes) return emailForm('Link expirado ou já utilizado. Solicite um novo.', 400);
      return startSession(settings.email);
    }
    if (url.pathname === '/sair') {
      return new Response(null, { status: 303, headers: {
        location: '/entrar', 'cache-control': 'no-store',
        'set-cookie': `${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
      } });
    }
    return new Response(null, { status: 404 });
  }
  return { fetch, identity, startSession };
}
