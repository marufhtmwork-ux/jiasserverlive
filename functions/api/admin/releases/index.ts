import type { AgentReleaseDto } from '../../../../packages/contracts/src/cloud';
import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { adminReleaseSchema, validateWith } from '../../../_lib/validation';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const res = await ctx.env.DB.prepare(
    `SELECT id, version, channel, file_name, file_size_mb, sha256_checksum,
            min_os_version, release_notes, is_mandatory, is_published, published_at
     FROM agent_releases
     ORDER BY semver_major DESC, semver_minor DESC, semver_patch DESC, created_at DESC`,
  ).all<Record<string, unknown>>();

  const releases: AgentReleaseDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    version: String(r.version),
    channel: r.channel as 'stable' | 'beta',
    fileName: String(r.file_name),
    fileSizeMb: Number(r.file_size_mb ?? 0),
    sha256Checksum: String(r.sha256_checksum),
    minOsVersion: String(r.min_os_version),
    releaseNotes: r.release_notes ? String(r.release_notes) : '',
    isMandatory: Number(r.is_mandatory) === 1,
    isPublished: Number(r.is_published) === 1,
    publishedAt: r.published_at ? String(r.published_at) : null,
  }));

  return jsonOk({ releases }, ctx.data.requestId);
};

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const body = validateWith(adminReleaseSchema, await parseJsonBody(ctx.request));

  const parts = body.version.split('-')[0]?.split('.').map((n) => Number.parseInt(n, 10)) ?? [];
  const major = Number.isFinite(parts[0]) ? (parts[0] ?? 0) : 0;
  const minor = Number.isFinite(parts[1]) ? (parts[1] ?? 0) : 0;
  const patch = Number.isFinite(parts[2]) ? (parts[2] ?? 0) : 0;

  const existing = await ctx.env.DB.prepare('SELECT id FROM agent_releases WHERE version = ? LIMIT 1')
    .bind(body.version)
    .first<{ id: string }>();
  if (existing) {
    throw new ApiException(409, 'VALIDATION_ERROR', 'Release version already exists.');
  }

  const releaseId = `rel_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await ctx.env.DB.prepare(
    `INSERT INTO agent_releases (
       id, version, semver_major, semver_minor, semver_patch, channel, file_name,
       file_size_mb, storage_key, download_url, sha256_checksum, signature_base64,
       signature_algorithm, min_os_version, release_notes, is_mandatory, is_published,
       published_at, created_by, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'Ed25519', ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      releaseId,
      body.version,
      major,
      minor,
      patch,
      body.channel,
      body.fileName,
      body.fileSizeMb,
      body.downloadUrl,
      body.sha256Checksum,
      body.signatureBase64,
      body.minOsVersion,
      body.releaseNotes,
      body.isMandatory ? 1 : 0,
      body.isPublished ? 1 : 0,
      body.isPublished ? nowIso : null,
      auth.user.id,
      nowIso,
    )
    .run();

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.release_create',
    targetType: 'agent_release',
    targetId: releaseId,
    metadata: { version: body.version, channel: body.channel },
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ id: releaseId }, ctx.data.requestId, 201);
};
