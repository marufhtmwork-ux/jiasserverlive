import { writeAuditLog } from '../../_lib/audit';
import { requireAuth } from '../../_lib/auth';
import { getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';
import { profileUpdateSchema, validateWith } from '../../_lib/validation';

export const onRequestPatch: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: true });
  const body = validateWith(profileUpdateSchema, await parseJsonBody(ctx.request));
  const nowIso = new Date().toISOString();

  await ctx.env.DB.prepare('UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?')
    .bind(body.fullName, nowIso, auth.user.id)
    .run();

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'customer.profile_update',
    targetType: 'user',
    targetId: auth.user.id,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk(
    {
      user: {
        ...auth.user,
        fullName: body.fullName,
      },
    },
    ctx.data.requestId,
  );
};
