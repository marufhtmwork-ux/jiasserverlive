import type { Env } from './types';

export interface AuditInput {
  actorUserId?: string | null;
  actorType: 'customer' | 'admin' | 'agent' | 'system';
  actorDeviceId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function writeAuditLog(env: Env, input: AuditInput): Promise<void> {
  const id = `aud_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO audit_logs (
       id, actor_user_id, actor_type, actor_device_id,
       action, target_type, target_id, metadata_json,
       ip_address, user_agent, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.actorUserId ?? null,
      input.actorType,
      input.actorDeviceId ?? null,
      input.action,
      input.targetType,
      input.targetId,
      JSON.stringify(input.metadata ?? {}),
      input.ipAddress ?? null,
      input.userAgent ?? null,
      nowIso,
    )
    .run();
}
