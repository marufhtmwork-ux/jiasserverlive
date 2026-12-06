import type { AgentReleaseDto } from '../../../packages/contracts/src/cloud';
import { requireAuth } from '../../_lib/auth';
import { jsonOk } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAuth(ctx.request, ctx.env, { requireCsrf: false });

  const res = await ctx.env.DB.prepare(
    `SELECT id, version, channel, file_name, file_size_mb, download_url, sha256_checksum,
            min_os_version, release_notes, is_mandatory, is_published, published_at
     FROM agent_releases
     WHERE is_published = 1
     ORDER BY semver_major DESC, semver_minor DESC, semver_patch DESC`,
  ).all<Record<string, unknown>>();

  const releases: AgentReleaseDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    version: String(r.version),
    channel: r.channel as 'stable' | 'beta',
    fileName: String(r.file_name),
    fileSizeMb: Number(r.file_size_mb ?? 0),
    downloadUrl: r.download_url ? String(r.download_url) : undefined,
    sha256Checksum: String(r.sha256_checksum),
    minOsVersion: String(r.min_os_version),
    releaseNotes: r.release_notes ? String(r.release_notes) : '',
    isMandatory: Number(r.is_mandatory) === 1,
    isPublished: Number(r.is_published) === 1,
    publishedAt: r.published_at ? String(r.published_at) : null,
  }));

  return jsonOk({ releases }, ctx.data.requestId);
};
