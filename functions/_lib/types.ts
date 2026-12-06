export interface Env {
  DB: D1Database;
  ENVIRONMENT?: string;
  APP_ORIGIN?: string;
  PASSWORD_PEPPER?: string;
  LICENSE_HMAC_SECRET?: string;
  LEASE_ED25519_PRIVATE_KEY?: string;
  EMAIL_PROVIDER?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  ADMIN_BOOTSTRAP_SECRET?: string;
  FREE_ACCESS_MODE?: string;
}

export interface RequestContextData extends Record<string, unknown> {
  requestId: string;
}

export type AppPagesContext = EventContext<Env, string, RequestContextData>;
