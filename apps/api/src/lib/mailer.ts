import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from './logger';

/**
 * Outgoing email. Two providers:
 *  - RESEND_API_KEY → resend.com HTTPS API (works on hosts that block SMTP ports, e.g. Railway)
 *  - SMTP_HOST (+ SMTP_USER/SMTP_PASS) → any SMTP server (Gmail app password, Yandex, Mail.ru …)
 */
/** What the e-mails are signed with: the centre's name (APP_NAME), else a plain "CRM". */
function appName(): string {
  return env.APP_NAME || 'CRM';
}

export function mailConfigured(): boolean {
  return Boolean(env.RESEND_API_KEY || env.SMTP_HOST);
}

/** Should sign-up require an emailed code? */
export function emailVerificationEnabled(): boolean {
  const mode = env.EMAIL_VERIFICATION ?? 'auto';
  if (mode === 'off') return false;
  if (mode === 'on') return true;
  return mailConfigured();
}

let transport: nodemailer.Transporter | null = null;
let transportSig = '';
function smtp(): nodemailer.Transporter {
  // Settings can change in the CRM while the server runs — rebuild the transport when they do.
  const sig = [env.SMTP_HOST, env.SMTP_PORT, env.SMTP_SECURE, env.SMTP_USER, env.SMTP_PASS].join('|');
  if (transport && sig !== transportSig) transport = null;
  if (!transport) {
    transportSig = sig;
    const port = env.SMTP_PORT ?? 465;
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return transport;
}

function fromAddress(): string {
  return env.MAIL_FROM || (env.SMTP_USER ? `${appName()} <${env.SMTP_USER}>` : `${appName()} <onboarding@resend.dev>`);
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendMail(mail: Mail): Promise<void> {
  if (env.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromAddress(), to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Resend error ${res.status}: ${body.slice(0, 300)}`);
    }
    return;
  }
  if (env.SMTP_HOST) {
    await smtp().sendMail({ from: fromAddress(), to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
    return;
  }
  // No provider (local development): the code is only written to the server log.
  logger.warn({ to: mail.to, subject: mail.subject, text: mail.text }, 'Email not sent: no mail provider configured');
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function passwordResetMail(to: string, code: string, name: string, minutes: number): Mail {
  const text =
    `Assalomu alaykum, ${name}!\n\n` +
    `${appName()} parolini tiklash kodi: ${code}\n\n` +
    `Kod ${minutes} daqiqa amal qiladi. Agar siz so'ramagan bo'lsangiz, bu xatni e'tiborsiz qoldiring va kodni hech kimga aytmang.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#1f2937">
  <h2 style="color:#35b37a;margin:0 0 16px">${appName()}</h2>
  <p>Assalomu alaykum, ${esc(name)}!</p>
  <p>Parolni tiklash kodi:</p>
  <p style="font-size:32px;font-weight:bold;letter-spacing:8px;background:#f0fdf4;border-radius:12px;padding:16px;text-align:center;margin:16px 0">${esc(code)}</p>
  <p style="color:#6b7280;font-size:13px">Kod ${minutes} daqiqa amal qiladi. Agar siz so'ramagan bo'lsangiz, bu xatni e'tiborsiz qoldiring va kodni hech kimga aytmang.</p>
</div>`;
  return { to, subject: `Parolni tiklash kodi: ${code} — ${appName()}`, text, html };
}

export function signupCodeMail(to: string, code: string, name: string, minutes: number): Mail {
  const text =
    `Assalomu alaykum, ${name}!\n\n` +
    `${appName()}'da ro'yxatdan o'tish uchun tasdiqlash kodi: ${code}\n\n` +
    `Kod ${minutes} daqiqa amal qiladi. Agar siz ro'yxatdan o'tmagan bo'lsangiz, bu xatni e'tiborsiz qoldiring.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#1f2937">
  <h2 style="color:#35b37a;margin:0 0 16px">${appName()}</h2>
  <p>Assalomu alaykum, ${esc(name)}!</p>
  <p>Ro'yxatdan o'tish uchun tasdiqlash kodi:</p>
  <p style="font-size:32px;font-weight:bold;letter-spacing:8px;background:#f0fdf4;border-radius:12px;padding:16px;text-align:center;margin:16px 0">${esc(code)}</p>
  <p style="color:#6b7280;font-size:13px">Kod ${minutes} daqiqa amal qiladi. Agar siz ro'yxatdan o'tmagan bo'lsangiz, bu xatni e'tiborsiz qoldiring.</p>
</div>`;
  return { to, subject: `Tasdiqlash kodi: ${code} — ${appName()}`, text, html };
}
