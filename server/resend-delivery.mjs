export async function sendLoginEmail(email, link, env) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.RADAR_MAIL_FROM, to: [email], subject: 'Seu link de acesso ao Radar',
      text: 'Abra o link para entrar no Radar. Ele expira em 15 minutos e pode ser usado uma vez.\n\n' + link
    })
  });
  if (!response.ok) throw new Error('O provedor recusou o envio.');
}
sendLoginEmail.isConfigured = env => Boolean(env.RESEND_API_KEY && env.RADAR_MAIL_FROM);
