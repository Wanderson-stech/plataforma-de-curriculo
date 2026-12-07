import { createHash, randomBytes } from 'node:crypto';
import { authPage } from './email-auth.mjs';

const cookie = '__Host-radar_oauth';
const cookieFlags = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const token = () => randomBytes(32).toString('base64url');
const valid = /^[A-Za-z0-9_-]{43}$/;

export function createGoogleAuth({ env, startSession, network = fetch }) {
  function fail(message, status) {
    return authPage('Acesso com Google', `<p class="auth-note" role="status">${message}</p>
      <div class="auth-options"><a class="button primary" href="/entrar">Voltar para o login</a></div>`, status, {
      'referrer-policy': 'no-referrer', 'set-cookie': cookie + '=; Max-Age=0; ' + cookieFlags
    });
  }
  return async function handle(request) {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== env.RADAR_ORIGIN) return fail('Origem inválida.', 403);
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return fail('O acesso com Google está em configuração.', 503);
    const callback = env.RADAR_ORIGIN + '/entrar/google/callback';
    if (url.pathname === '/entrar/google') {
      const state = token(), verifier = token();
      const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callback, response_type: 'code',
        scope: 'openid email', prompt: 'select_account', state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
      });
      return new Response(null, { status: 303, headers: {
        location: 'https://accounts.google.com/o/oauth2/v2/auth?' + params,
        'cache-control': 'no-store', 'set-cookie': cookie + '=' + state + '.' + verifier + '; Max-Age=600; ' + cookieFlags
      } });
    }

    const transaction = request.headers.get('cookie')?.split(';').map(value => value.trim())
      .find(value => value.startsWith(cookie + '='))?.slice(cookie.length + 1);
    const [state, verifier] = transaction?.split('.') ?? [];
    const code = url.searchParams.get('code');
    if (!valid.test(state ?? '') || !valid.test(verifier ?? '') || state !== url.searchParams.get('state') || !code) {
      return fail('Sessão de login inválida ou expirada. Volte à tela de login e tente novamente.', 400);
    }
    const exchange = await network('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(10_000), body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code,
        redirect_uri: callback, code_verifier: verifier, grant_type: 'authorization_code'
      })
    });
    if (!exchange.ok) return fail('O Google não confirmou o acesso. Tente novamente.', 400);
    const { access_token } = await exchange.json();
    if (typeof access_token !== 'string' || !access_token) return fail('O Google não confirmou o acesso.', 400);
    const profile = await network('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { authorization: 'Bearer ' + access_token }, signal: AbortSignal.timeout(10_000)
    });
    if (!profile.ok) return fail('O Google não confirmou a conta.', 403);
    const { email, email_verified } = await profile.json();
    if (email_verified !== true || typeof email !== 'string' || email.toLowerCase() !== env.RADAR_OWNER_EMAIL?.trim().toLowerCase()) {
      return fail('Esta conta do Google não está autorizada no Radar.', 403);
    }
    const response = startSession(email.toLowerCase());
    response.headers.append('set-cookie', cookie + '=; Max-Age=0; ' + cookieFlags);
    response.headers.set('referrer-policy', 'no-referrer');
    return response;
  };
}
