import type {
  AgentReleaseDto,
  CloudDeviceDto,
  LicenseDto,
  SubscriptionDto,
} from '../../../packages/contracts/src/cloud';
import { requireAuth } from '../../_lib/auth';
import { jsonOk } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: false });
  const userId = auth.user.id;

  const [subsRes, licRes, devRes, relRow] = await Promise.all([
    ctx.env.DB.prepare(
      `SELECT s.id, s.user_id, s.plan_id, p.name AS plan_name, s.payment_provider,
              s.status, s.current_period_start, s.current_period_end, s.cancel_at_period_end
       FROM subscriptions s
       INNER JOIN plans p ON p.id = s.plan_id
       WHERE s.user_id = ?
       ORDER BY s.created_at DESC`,
    )
      .bind(userId)
      .all<Record<string, unknown>>(),
    ctx.env.DB.prepare(
      `SELECT l.id, l.license_key_masked, l.user_id, l.plan_id, p.name AS plan_name,
              l.status, l.max_devices, l.issued_at, l.expires_at, l.revoked_at, l.revoke_reason,
              (SELECT COUNT(*) FROM devices d WHERE d.license_id = l.id AND d.status = 'active') AS active_devices_count
       FROM licenses l
       INNER JOIN plans p ON p.id = l.plan_id
       WHERE l.user_id = ?
       ORDER BY l.issued_at DESC`,
    )
      .bind(userId)
      .all<Record<string, unknown>>(),
    ctx.env.DB.prepare(
      `SELECT d.id, d.user_id, d.license_id, l.license_key_masked, d.machine_name,
              d.os_version, d.agent_version, d.cpu_model, d.ram_total_mb, d.gpu_model,
              d.last_local_ip, d.status, d.first_activated_at, d.last_seen_at
       FROM devices d
       INNER JOIN licenses l ON l.id = d.license_id
       WHERE d.user_id = ?
       ORDER BY d.last_seen_at DESC`,
    )
      .bind(userId)
      .all<Record<string, unknown>>(),
    ctx.env.DB.prepare(
      `SELECT id, version, channel, file_name, file_size_mb, sha256_checksum,
              min_os_version, release_notes, is_mandatory, is_published, published_at
       FROM agent_releases
       WHERE is_published = 1 AND channel = 'stable'
       ORDER BY semver_major DESC, semver_minor DESC, semver_patch DESC
       LIMIT 1`,
    ).first<Record<string, unknown>>(),
  ]);

  const subscriptions: SubscriptionDto[] = (subsRes.results ?? []).map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    planId: String(r.plan_id),
    planName: String(r.plan_name),
    paymentProvider: String(r.payment_provider),
    status: r.status as SubscriptionDto['status'],
    currentPeriodStart: String(r.current_period_start),
    currentPeriodEnd: r.current_period_end ? String(r.current_period_end) : null,
    cancelAtPeriodEnd: Number(r.cancel_at_period_end) === 1,
  }));

  const licenses: LicenseDto[] = (licRes.results ?? []).map((r) => ({
    id: String(r.id),
    licenseKeyMasked: String(r.license_key_masked),
    userId: r.user_id ? String(r.user_id) : null,
    planId: String(r.plan_id),
    planName: String(r.plan_name),
    status: r.status as LicenseDto['status'],
    maxDevices: Number(r.max_devices),
    activeDevicesCount: Number(r.active_devices_count ?? 0),
    issuedAt: String(r.issued_at),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    revokedAt: r.revoked_at ? String(r.revoked_at) : null,
    revokeReason: r.revoke_reason ? String(r.revoke_reason) : null,
  }));

  const devices: CloudDeviceDto[] = (devRes.results ?? []).map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    licenseId: String(r.license_id),
    licenseKeyMasked: String(r.license_key_masked),
    machineName: String(r.machine_name),
    osVersion: String(r.os_version),
    agentVersion: String(r.agent_version),
    cpuModel: r.cpu_model ? String(r.cpu_model) : 'Unknown CPU',
    ramTotalMb: Number(r.ram_total_mb ?? 0),
    gpuModel: r.gpu_model ? String(r.gpu_model) : 'Unknown GPU',
    lastLocalIp: r.last_local_ip ? String(r.last_local_ip) : '—',
    status: r.status as CloudDeviceDto['status'],
    firstActivatedAt: String(r.first_activated_at),
    lastSeenAt: String(r.last_seen_at),
  }));

  const latestRelease: AgentReleaseDto | null = relRow
    ? {
        id: String(relRow.id),
        version: String(relRow.version),
        channel: relRow.channel as 'stable' | 'beta',
        fileName: String(relRow.file_name),
        fileSizeMb: Number(relRow.file_size_mb ?? 0),
        sha256Checksum: String(relRow.sha256_checksum),
        minOsVersion: String(relRow.min_os_version),
        releaseNotes: relRow.release_notes ? String(relRow.release_notes) : '',
        isMandatory: Number(relRow.is_mandatory) === 1,
        isPublished: Number(relRow.is_published) === 1,
        publishedAt: relRow.published_at ? String(relRow.published_at) : null,
      }
    : null;

  return jsonOk(
    {
      user: auth.user,
      subscriptions,
      licenses,
      devices,
      latestRelease,
    },
    ctx.data.requestId,
  );
};
