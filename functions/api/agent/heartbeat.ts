import { ApiException, jsonOk, parseJsonBody } from '../../_lib/http';
import {
  authenticateAgentHeader,
  evaluateLicenseUsability,
  issueLeaseForDevice,
} from '../../_lib/license-service';
import type { AppPagesContext } from '../../_lib/types';
import { heartbeatSchema, validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { device, license } = await authenticateAgentHeader(ctx.request, ctx.env);

  if (device.status !== 'active') {
    throw new ApiException(403, 'LIC_REVOKED', `Device status is ${device.status}.`);
  }

  const body = validateWith(heartbeatSchema, await parseJsonBody(ctx.request).catch(() => ({})));
  const nowIso = new Date().toISOString();

  await ctx.env.DB.prepare(
    `UPDATE devices
     SET agent_version = COALESCE(?, agent_version),
         last_local_ip = COALESCE(?, last_local_ip),
         last_seen_at = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(body.agentVersion ?? null, body.localIp ?? null, nowIso, nowIso, device.id)
    .run();

  const usability = await evaluateLicenseUsability(ctx.env, license);
  const lease = usability.usable
    ? await issueLeaseForDevice(ctx.env, {
        license,
        deviceId: device.id,
        fingerprintHash: device.device_fingerprint_hash,
      })
    : { leaseJwt: null, leaseExpiresAt: null };

  const channel = body.channel ?? 'stable';
  const release = await ctx.env.DB.prepare(
    `SELECT version, channel, download_url, sha256_checksum, signature_base64,
            min_os_version, is_mandatory
     FROM agent_releases
     WHERE is_published = 1 AND channel = ?
     ORDER BY semver_major DESC, semver_minor DESC, semver_patch DESC
     LIMIT 1`,
  )
    .bind(channel)
    .first<Record<string, unknown>>();

  return jsonOk(
    {
      licenseValid: usability.usable,
      licenseStatus: usability.effectiveStatus,
      revokedReason: usability.reason ?? null,
      licenseExpiresAt: license.expires_at,
      licenseLeaseJwt: lease.leaseJwt,
      leaseExpiresAt: lease.leaseExpiresAt,
      latestRelease: release
        ? {
            version: String(release.version),
            channel: String(release.channel),
            downloadUrl: String(release.download_url),
            sha256Checksum: String(release.sha256_checksum),
            signatureBase64: String(release.signature_base64),
            minOsVersion: String(release.min_os_version),
            isMandatory: Number(release.is_mandatory) === 1,
          }
        : null,
    },
    ctx.data.requestId,
  );
};
