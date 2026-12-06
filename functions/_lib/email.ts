import type { Env } from './types';

export interface EmailDispatchResult {
  delivered: boolean;
  mode: 'resend' | 'dev-outbox' | 'unconfigured';
  reason?: string;
}

export interface DevOutboxMessage {
  to: string;
  subject: string;
  actionUrl: string;
  kind: 'email_verify' | 'password_reset';
  createdAt: string;
}

type OutboxSink = (msg: DevOutboxMessage) => void;
let testOutboxSink: OutboxSink | null = null;

/**
 * Registers a test-only capture hook during Vitest integration tests.
 */
export function setTestEmailSink(sink: OutboxSink | null): void {
  testOutboxSink = sink;
}

async function dispatchEmail(
  env: Env,
  params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    actionUrl: string;
    kind: 'email_verify' | 'password_reset';
  },
): Promise<EmailDispatchResult> {
  if (env.EMAIL_PROVIDER === 'resend' && env.EMAIL_API_KEY) {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.EMAIL_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM || 'JIASS Optimizer <noreply@jiasserver.pages.dev>',
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
    if (!resp.ok) {
      return {
        delivered: false,
        mode: 'resend',
        reason: `Email provider returned HTTP ${resp.status}`,
      };
    }
    return { delivered: true, mode: 'resend' };
  }

  // Strictly local/test development adapter only; never active in preview/production.
  if (
    env.EMAIL_PROVIDER === 'dev-outbox' &&
    (env.ENVIRONMENT === 'local' || env.ENVIRONMENT === 'test')
  ) {
    const entry: DevOutboxMessage = {
      to: params.to,
      subject: params.subject,
      actionUrl: params.actionUrl,
      kind: params.kind,
      createdAt: new Date().toISOString(),
    };
    if (testOutboxSink) {
      testOutboxSink(entry);
    } else {
      console.info(
        `[DEV-EMAIL-OUTBOX] kind=${entry.kind} to=${entry.to} subject="${entry.subject}" url=${entry.actionUrl}`,
      );
    }
    return { delivered: true, mode: 'dev-outbox' };
  }

  return {
    delivered: false,
    mode: 'unconfigured',
    reason: 'Production outbound email provider is pending configuration (EMAIL_PROVIDER / EMAIL_API_KEY).',
  };
}

export async function sendVerificationEmail(
  env: Env,
  to: string,
  verifyUrl: string,
): Promise<EmailDispatchResult> {
  return dispatchEmail(env, {
    to,
    subject: 'Verify your JIASS Emulator Optimizer email',
    html: `<p>Verify your email address by visiting <a href="${verifyUrl}">Verify Email</a>.</p>`,
    text: `Verify your JIASS Emulator Optimizer account: ${verifyUrl}`,
    actionUrl: verifyUrl,
    kind: 'email_verify',
  });
}

export async function sendPasswordResetEmail(
  env: Env,
  to: string,
  resetUrl: string,
): Promise<EmailDispatchResult> {
  return dispatchEmail(env, {
    to,
    subject: 'Reset your JIASS Emulator Optimizer password',
    html: `<p>Reset your password using this single-use link: <a href="${resetUrl}">Reset Password</a>.</p>`,
    text: `Reset your JIASS Emulator Optimizer password (expires in 30 minutes): ${resetUrl}`,
    actionUrl: resetUrl,
    kind: 'password_reset',
  });
}
