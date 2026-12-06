import { jsonOk } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const channelParam = new URL(ctx.request.url).searchParams.get('channel');
  const channel = channelParam === 'beta' ? 'beta' : 'stable';

  const row = await ctx.env.DB.prepare(
    `SELECT id, version, channel, file_name, file_size_mb, download_url,
            sha256_checksum, signature_base64, signature_algorithm,
            min_os_version, release_notes, is_mandatory, published_at
     FROM agent_releases
     WHERE is_published = 1 AND channel = ?
     ORDER BY semver_major DESC, semver_minor DESC, semver_patch DESC
     LIMIT 1`,
  )
    .bind(channel)
    .first<Record<string, unknown>>();

  return jsonOk(
    {
      release: row
        ? {
            id: String(row.id),
            version: String(row.version),
            channel: String(row.channel),
            fileName: String(row.file_name),
            fileSizeMb: Number(row.file_size_mb ?? 0),
            downloadUrl: String(row.download_url),
            sha256Checksum: String(row.sha256_checksum),
            signatureBase64: String(row.signature_base64),
            signatureAlgorithm: String(row.signature_algorithm),
            minOsVersion: String(row.min_os_version),
            releaseNotes: row.release_notes ? String(row.release_notes) : '',
            isMandatory: Number(row.is_mandatory) === 1,
            publishedAt: row.published_at ? String(row.published_at) : null,
          }
        : null,
    },
    ctx.data.requestId,
  );
};
