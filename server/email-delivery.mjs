import nodemailer from 'nodemailer';

const gmailReady = env => Boolean(env.RADAR_GMAIL_APP_PASSWORD && env.RADAR_OWNER_EMAIL);
const resendReady = env => Boolean(env.RESEND_API_KEY && env.RADAR_MAIL_FROM);

export async function sendLoginEmail(email, link, env) {
  const subject = 'Seu link de acesso ao Radar';
  const text = 'Abra o link para entrar no Radar. Ele expira em 15 minutos e pode ser usado uma vez.\n\n' + link;
  if (gmailReady(env)) {
    const sender = env.RADAR_OWNER_EMAIL.trim().toLowerCase();
    const smtp = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: sender, pass: env.RADAR_GMAIL_APP_PASSWORD.replace(/\s+/g, '') },
      connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10_000
    });
    await smtp.sendMail({ from: { name: 'Radar', address: sender }, to: email, subject, text });
    return;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.RADAR_MAIL_FROM, to: [email], subject, text })
  });
  if (!response.ok) throw new Error('O provedor recusou o envio.');
}
sendLoginEmail.isConfigured = env => gmailReady(env) || resendReady(env);
