import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailerService {
  readonly configured: boolean;
  send(msg: MailMessage): Promise<{ sent: boolean; reason?: string }>;
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export function createMailer(): MailerService {
  const configured = isSmtpConfigured();
  let transporter: Transporter | null = null;

  if (configured) {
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
    async send(msg: MailMessage) {
      if (!configured || !transporter) {
        return { sent: false, reason: 'SMTP is not configured on this server.' };
      }
      await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      });
      return { sent: true };
    },
  };
}
