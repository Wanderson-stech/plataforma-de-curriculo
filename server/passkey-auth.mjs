import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { generateRegistrationOptions, generateAuthenticationOptions, verifyRegistrationResponse, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { authPage } from './email-auth.mjs';

const base = '/entrar/chave';
const random = () => randomBytes(32).toString('base64url');
const token = /^[A-Za-z0-9_-]{43}$/;
const source = 'https://radar-vagas.alikepaper32.chatgpt.site';
export const passkeySchema = 'CREATE TABLE passkeys (owner TEXT PRIMARY KEY, credential TEXT NOT NULL); ' +
  'CREATE TABLE challenges (kind TEXT PRIMARY KEY, digest TEXT NOT NULL)';
const owner = 'radar-owner';

export function createPasskeyAuth({ env, database, startSession }) {
  const json = (value, status = 200, initialHeaders = {}) => {
    const headers = new Headers(initialHeaders);
    headers.set('cache-control', 'no-store');
    return Response.json(value, { status, headers });
  };
  const cookie = (name, value, age = 300) => '__Host-radar-' + name + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + age;
  const readCookie = (request, name) => request.headers.get('cookie')?.split(';').map(s=>s.trim())
    .find(s=>s.startsWith('__Host-radar-' + name + '='))?.split('=')[1];
  const mac = (key, value) => createHmac('sha256', key).update(value).digest('base64url');
  function eq(a, b) {
    return typeof a === 'string' && token.test(a) && typeof b === 'string' && token.test(b) &&
      timingSafeEqual(Buffer.from(a), Buffer.from(b));
  }
  const issue = (kind, value) => {
    const body = value + '.' + (Date.now() + 300000);
    return body + '.' + mac(env.RADAR_SESSION_SECRET, kind + ':' + body);
  };
  function opened(kind, value) {
    const [content, expires, signature, extra] = value?.split('.') ?? [];
    if (extra !== undefined || !token.test(content ?? '') || !/^\d{13}$/.test(expires ?? '') || Number(expires) <= Date.now()) return null;
    return eq(signature, mac(env.RADAR_SESSION_SECRET, kind + ':' + content + '.' + expires)) ? content : null;
  }
  async function saved() {
    const row = await database.prepare('SELECT credential FROM passkeys WHERE owner = ?').bind(owner).first();
    return row ? JSON.parse(row.credential) : null;
  }
  function view(message, button, action) {
    const panel = '<p class="auth-note" role="status" id="passkey-status">' + message + '</p>' +
      '<div class="auth-options">' + (button ? '<button class="button primary" type="button" id="passkey-action" data-mode="' + action + '">' + button + '</button>' : '') +
      '<a class="button secondary" href="/entrar">Voltar ao login</a></div>';
    return authPage('Chave de acesso', panel +
      (button ? '<script src="/passkey-browser.js" defer></script><script src="/passkey-ui.js" defer></script>' : ''), 200, {
      'referrer-policy':'no-referrer',
      'content-security-policy':"default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    });
  }
  const redirect = (location, cookies = []) => {
    const headers = new Headers({location,'cache-control':'no-store','referrer-policy':'no-referrer'});
    for (const value of cookies) headers.append('set-cookie',value);
    return new Response(null,{status:303,headers});
  };
  return async function handle(request) {
    const url = new URL(request.url);
    if (env.RADAR_SESSION_SECRET?.length < 43 || !env.RADAR_SESSION_SECRET || !env.RADAR_BRIDGE_SECRET || url.origin !== env.RADAR_ORIGIN) {
      return view('A chave de acesso ainda está sendo preparada.');
    }
    const path = url.pathname.slice(base.length);
    if (request.method === 'GET' && path === '') {
      if (await saved()) return view('Confirme sua identidade no dispositivo para entrar.', 'Entrar com minha chave', 'login');
      return view('Confirme sua conta no Radar antigo para ativar sua chave neste dispositivo.', 'Confirmar minha conta', 'start');
    }
    if (request.method === 'GET' && path === '/iniciar') {
      if (await saved()) return redirect(base);
      const state = random();
      return redirect(source + '/api/workspace/ativar-vercel?state=' + state, [cookie('pair', issue('pair',state))]);
    }
    if (request.method === 'GET' && path === '/confirmar') {
      const state = opened('pair', readCookie(request,'pair'));
      const expires = url.searchParams.get('exp');
      const proof = url.searchParams.get('proof');
      if (!state || state !== url.searchParams.get('state') || !/^\d{13}$/.test(expires ?? '') ||
          Number(expires) <= Date.now() || Number(expires) > Date.now()+180000 ||
          !eq(proof,mac(env.RADAR_BRIDGE_SECRET,'radar-activate-v1:' + state + ':' + expires))) {
        return view('A confirmação expirou. Volte ao login e comece novamente.');
      }
      return redirect(base + '/cadastrar', [cookie('grant', issue('grant',state)),cookie('pair','',0)]);
    }
    const canRegister = () => !!opened('grant', readCookie(request,'grant'));
    if (request.method === 'GET' && path === '/cadastrar') {
      if (await saved()) return redirect(base);
      return canRegister() ? view('Use a digital, o rosto ou o PIN do dispositivo para criar sua chave.', 'Criar chave de acesso', 'register') :
        view('Confirme sua conta antes de criar uma chave.');
    }
    if (request.method !== 'POST' || request.headers.get('origin') !== env.RADAR_ORIGIN) return json({error:'Origem inválida.'},403);
    const credential = await saved();
    const enrolling = path.startsWith('/cadastrar/');
    if (enrolling ? !canRegister() || credential : !credential) return json({error:'Volte ao login e reinicie o acesso.'},403);
    const kind = enrolling ? 'register' : 'login';
    const rpID = url.hostname;
    if (path === '/cadastrar/opcoes' || path === '/login/opcoes') {
      const options = enrolling ? await generateRegistrationOptions({
        rpName:'Radar',rpID,userName:env.RADAR_OWNER_EMAIL,userID:new TextEncoder().encode(owner),
        attestationType:'none',authenticatorSelection:{residentKey:'preferred',userVerification:'required'}
      }) : await generateAuthenticationOptions({rpID,userVerification:'required',allowCredentials:[{id:credential.id}]});
      const challenge = issue(kind,options.challenge);
      await database.prepare('INSERT INTO challenges (kind, digest) VALUES (?, ?) ON CONFLICT(kind) DO UPDATE SET digest = excluded.digest')
        .bind(kind,mac(env.RADAR_SESSION_SECRET,challenge)).run();
      return json(options,200,{'set-cookie':cookie('challenge',challenge)});
    }
    if (path !== '/cadastrar/verificar' && path !== '/login/verificar') return json({error:'Caminho inválido.'},404);
    const challengeCookie = readCookie(request,'challenge');
    const challenge = opened(kind,challengeCookie);
    if (!challenge) return json({error:'O prazo da operação acabou. Tente novamente.'},400);
    try {
      const consumed = await database.prepare('DELETE FROM challenges WHERE kind = ? AND digest = ?')
        .bind(kind,mac(env.RADAR_SESSION_SECRET,challengeCookie)).run();
      if (!consumed.meta.changes) return json({error:'Solicite uma nova confirmação.'},400);
      const raw = await request.text();
      if (raw.length > 100000) return json({error:'Resposta inválida.'},400);
      const response = JSON.parse(raw);
      const checks = {response,expectedChallenge:challenge,expectedOrigin:env.RADAR_ORIGIN,expectedRPID:rpID,requireUserVerification:true};
      if (enrolling) {
        const verified = await verifyRegistrationResponse(checks);
        if (!verified.verified || !verified.registrationInfo) return json({error:'Chave não confirmada.'},403);
        const key = verified.registrationInfo.credential;
        const result = await database.prepare('INSERT INTO passkeys (owner, credential) VALUES (?, ?) ON CONFLICT(owner) DO NOTHING')
          .bind(owner,JSON.stringify({...key,publicKey:Buffer.from(key.publicKey).toString('base64url')})).run();
        if (!result.meta.changes) return json({error:'Já existe uma chave cadastrada.'},409);
      } else {
        const result = await verifyAuthenticationResponse({...checks,credential:{...credential,publicKey:Buffer.from(credential.publicKey,'base64url')}});
        if (!result.verified) return json({error:'Chave não confirmada.'},403);
        const before = JSON.stringify(credential);
        const after = JSON.stringify({...credential,counter:result.authenticationInfo.newCounter});
        if (after !== before) {
          const updated = await database.prepare('UPDATE passkeys SET credential = ? WHERE owner = ? AND credential = ?').bind(after,owner,before).run();
          if (!updated.meta.changes) return json({error:'Inicie o login novamente.'},409);
        }
      }
      const session = startSession(env.RADAR_OWNER_EMAIL.trim().toLowerCase());
      const headers = new Headers({'cache-control':'no-store'});
      for (const value of session.headers.getSetCookie()) headers.append('set-cookie',value);
      headers.append('set-cookie',cookie('challenge','',0));
      headers.append('set-cookie',cookie('grant','',0));
      return json({ok:true},200,headers);
    } catch {
      return json({error:'O dispositivo não confirmou a chave. Tente novamente.'},400);
    }
  };
}
