import { z } from 'zod';
import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { validateWith } from '../../../_lib/validation';

const patchUserSchema = z.object({
  accountStatus: z.enum(['active', 'suspended']),
});

export const onRequestPatch: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const userId = String(ctx.params.id ?? '');
  const body = validateWith(patchUserSchema, await parseJsonBody(ctx.request));

  if (userId === auth.user.id && body.accountStatus === 'suspended') {
    throw new ApiException(400, 'VALIDATION_ERROR', 'Admins cannot suspend their own active account.');
  }

  const target = await ctx.env.DB.prepare('SELECT id, role FROM users WHERE id = ? LIMIT 1')
    .bind(userId)
    .first<{ id: string; role: string }>();
  if (!target) {
    throw new ApiException(404, 'AUTH_UNAUTHORIZED', 'User not found.');
  }

  const nowIso = new Date().toISOString();
  const statements = [
    ctx.env.DB.prepare('UPDATE users SET account_status = ?, updated_at = ? WHERE id = ?').bind(
      body.accountStatus,
      nowIso,
      userId,
    ),
  ];

  if (body.accountStatus === 'suspended') {
    statements.push(
      ctx.env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(
        nowIso,
        userId,
      ),
    );
  }

  await ctx.env.DB.batch(statements);

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: `admin.user_${body.accountStatus}`,
    targetType: 'user',
    targetId: userId,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ id: userId, accountStatus: body.accountStatus }, ctx.data.requestId);
};
