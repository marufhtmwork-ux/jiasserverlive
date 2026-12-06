import { z } from 'zod';
import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { validateWith } from '../../../_lib/validation';

const patchReleaseSchema = z.object({
  isPublished: z.boolean().optional(),
  isMandatory: z.boolean().optional(),
  releaseNotes: z.string().trim().max(2000).optional(),
});

export const onRequestPatch: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const releaseId = String(ctx.params.id ?? '');
  const body = validateWith(patchReleaseSchema, await parseJsonBody(ctx.request));

  const existing = await ctx.env.DB.prepare('SELECT id FROM agent_releases WHERE id = ? LIMIT 1')
    .bind(releaseId)
    .first<{ id: string }>();
  if (!existing) {
    throw new ApiException(404, 'VALIDATION_ERROR', 'Agent release not found.');
  }

  const nowIso = new Date().toISOString();
  await ctx.env.DB.prepare(
    `UPDATE agent_releases
     SET is_published = COALESCE(?, is_published),
         is_mandatory = COALESCE(?, is_mandatory),
         release_notes = COALESCE(?, release_notes),
         published_at = CASE WHEN ? = 1 THEN COALESCE(published_at, ?) ELSE published_at END
     WHERE id = ?`,
  )
    .bind(
      body.isPublished === undefined ? null : body.isPublished ? 1 : 0,
      body.isMandatory === undefined ? null : body.isMandatory ? 1 : 0,
      body.releaseNotes ?? null,
      body.isPublished === true ? 1 : 0,
      nowIso,
      releaseId,
    )
    .run();

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.release_update',
    targetType: 'agent_release',
    targetId: releaseId,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ id: releaseId, updated: true }, ctx.data.requestId);
};
