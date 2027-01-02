import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type MailerProvider = 'brevo_api' | 'smtp' | 'none';

export interface MailerService {
  readonly configured: boolean;
  readonly provider?: MailerProvider;
  send(msg: MailMessage): Promise<{ sent: boolean; reason?: string }>;
}

function parseFromAddress(raw: string): { name?: string; email: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.+?)\s*<([^<>@\s]+@[^<>@\s]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, '');
    return { name: name || undefined, email: match[2].trim() };
  }
  return { email: trimmed };
}

export function getSenderEmail(): string {
  return (
    (process.env.SMTP_FROM || '').trim() ||
    (process.env.BREVO_SENDER_EMAIL || '').trim() ||
    (process.env.SMTP_USER || '').trim()
  );
}

export function isBrevoApiConfigured(): boolean {
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const from = getSenderEmail();
  return Boolean(apiKey && from);
}

export function isSmtpConfigured(): boolean {
  return Boolean((process.env.SMTP_HOST || '').trim() && getSenderEmail());
}

export function createMailer(): MailerService {
  const brevoReady = isBrevoApiConfigured();
  const smtpReady = isSmtpConfigured();
  const provider: MailerProvider = brevoReady ? 'brevo_api' : smtpReady ? 'smtp' : 'none';
  const configured = provider !== 'none';
  let transporter: Transporter | null = null;

  if (!brevoReady && smtpReady) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS || '',
          }
        : undefined,
    });
  }

  return {
    configured,
    provider,
    async send(msg: MailMessage) {
      if (provider === 'brevo_api') {
        const apiKey = (process.env.BREVO_API_KEY || '').trim();
        const rawFrom = getSenderEmail();
        const sender = parseFromAddress(rawFrom);
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'api-key': apiKey,
          },
          body: JSON.stringify({
            sender,
            to: [{ email: msg.to }],
            subject: msg.subject,
            textContent: msg.text,
            htmlContent: msg.html,
          }),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => '');
          throw new Error(`Brevo delivery failed (${res.status}): ${detail.slice(0, 180) || 'check BREVO_API_KEY and verified sender'}`);
        }
        return { sent: true };
      }

      if (!configured || !transporter) {
        return { sent: false, reason: 'Email delivery is not configured on this server.' };
      }
      const sender = getSenderEmail();
      try {
        await transporter.sendMail({
          from: sender,
          to: msg.to,
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
        });
        return { sent: true };
      } catch (err) {
        console.error(`[Mailer] SMTP delivery failed to ${msg.to}:`, (err as Error)?.message || err);
        throw err;
      }
    },
  };
}
