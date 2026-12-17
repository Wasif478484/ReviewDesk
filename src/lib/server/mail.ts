/**
 * mail.ts, outbound mail for verification and password reset.
 *
 * If SMTP env vars are configured (SMTP_HOST/SMTP_USER/SMTP_PASS) mail is
 * sent for real via nodemailer. Otherwise the message is logged to the
 * server console and the caller may surface the link in non-production so
 * the flow stays testable. Links are never returned to the client when the
 * deployment runs with SMTP configured.
 */

import {
  isProduction,
  mailFrom,
  smtpHost,
  smtpPass,
  smtpPort,
  smtpUser,
} from "@/lib/server/env";

const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 15_000;

export interface MailResult {
  delivered: boolean;
  transport: "smtp" | "console";
  error?: string;
}

export function mailConfigured(): boolean {
  return Boolean(smtpHost() && smtpUser() && smtpPass());
}

export async function sendMail(opts: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<MailResult> {
  if (mailConfigured()) {
    try {
      const nodemailer = await import("nodemailer");
      const transport = nodemailer.createTransport({
        host: smtpHost(),
        port: smtpPort(),
        secure: smtpPort() === 465,
        auth: { user: smtpUser(), pass: smtpPass() },
        connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
        greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
        socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
      });
      await transport.sendMail({
        from: mailFrom() || smtpUser(),
        to: opts.to,
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
      });
      return { delivered: true, transport: "smtp" };
    } catch (err) {
      console.error("[mail] SMTP send failed:", err);
      return {
        delivered: false,
        transport: "smtp",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  if (!isProduction()) {
    // No SMTP in dev: log so the operator can hand the link over manually.
    console.log(`[mail:console] To: ${opts.to}\nSubject: ${opts.subject}\n${opts.text}`);
  } else {
    console.warn(`[mail:console] SMTP is not configured; "${opts.subject}" was not sent.`);
  }
  return { delivered: false, transport: "console" };
}
