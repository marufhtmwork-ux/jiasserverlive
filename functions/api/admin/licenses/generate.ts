import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { generateFormattedLicenseKey, hmacSha256Hex, requireSecret } from '../../../_lib/crypto';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { adminGenerateLicensesSchema, validateWith } from '../../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const body = validateWith(adminGenerateLicensesSchema, await parseJsonBody(ctx.request));
  const secret = requireSecret(ctx.env.LICENSE_HMAC_SECRET, 'LICENSE_HMAC_SECRET', ctx.env);

  const plan = await ctx.env.DB.prepare(
    'SELECT id, name, default_max_devices, duration_days FROM plans WHERE id = ? LIMIT 1',
  )
    .bind(body.planId)
    .first<{ id: string; name: string; default_max_devices: number; duration_days: number | null }>();

  if (!plan) {
    throw new ApiException(404, 'VALIDATION_ERROR', 'Selected plan does not exist.');
  }

  let assignedUserId: string | null = null;
  if (body.customerEmail) {
    const userRow = await ctx.env.DB.prepare('SELECT id FROM users WHERE email = ? LIMIT 1')
      .bind(body.customerEmail.toLowerCase())
      .first<{ id: string }>();
    if (!userRow) {
      throw new ApiException(404, 'VALIDATION_ERROR', 'Assigned customer email not found.');
    }
    assignedUserId = userRow.id;
  }

  const maxDevices = body.maxDevices ?? plan.default_max_devices;
  const durationDays = body.durationDays === undefined ? plan.duration_days : body.durationDays;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt =
    durationDays !== null ? new Date(now.getTime() + durationDays * 86400 * 1000).toISOString() : null;

  const generated: Array<{
    id: string;
    plaintextKey: string;
    maskedKey: string;
    expiresAt: string | null;
    maxDevices: number;
  }> = [];

  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < body.count; i += 1) {
    const { plaintextKey, maskedKey } = generateFormattedLicenseKey();
    const keyHash = await hmacSha256Hex(secret, plaintextKey);
    const id = `lic_${crypto.randomUUID()}`;
    const initialStatus = assignedUserId ? 'active' : 'pending';

    statements.push(
      ctx.env.DB.prepare(
        `INSERT INTO licenses (
           id, license_key_hash, license_key_masked, user_id, subscription_id, plan_id,
           status, max_devices, issued_by, issued_at, expires_at, revoked_at,
           revoke_reason, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
      ).bind(
        id,
        keyHash,
        maskedKey,
        assignedUserId,
        plan.id,
        initialStatus,
        maxDevices,
        auth.user.id,
        nowIso,
        expiresAt,
        body.notes ?? null,
        nowIso,
        nowIso,
      ),
    );
    generated.push({ id, plaintextKey, maskedKey, expiresAt, maxDevices });
  }

  await ctx.env.DB.batch(statements);

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.license_generate',
    targetType: 'license',
    targetId: generated[0]?.id ?? 'batch',
    metadata: { count: body.count, planId: plan.id, maxDevices, assignedUserId },
    ipAddress: getClientIp(ctx.request),
  });

  // Plaintext keys are returned ONCE here and never stored plaintext in Cloudflare D1
  return jsonOk({ generated }, ctx.data.requestId, 201);
};
