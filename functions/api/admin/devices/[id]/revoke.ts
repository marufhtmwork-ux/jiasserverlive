import { writeAuditLog } from '../../../../_lib/audit';
import { requireAdmin } from '../../../../_lib/auth';
import { ApiException, getClientIp, jsonOk } from '../../../../_lib/http';
import { recordActivationEvent } from '../../../../_lib/license-service';
import type { AppPagesContext } from '../../../../_lib/types';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const deviceId = String(ctx.params.id ?? '');
  const ip = getClientIp(ctx.request);

  const device = await ctx.env.DB.prepare(
    'SELECT id, user_id, license_id, device_fingerprint_hash, agent_version, status FROM devices WHERE id = ? LIMIT 1',
  )
    .bind(deviceId)
    .first<{
      id: string;
      user_id: string;
      license_id: string;
      device_fingerprint_hash: string;
      agent_version: string;
      status: string;
    }>();

  if (!device) {
    throw new ApiException(404, 'DEV_NOT_FOUND', 'Device not found.');
  }

  const nowIso = new Date().toISOString();
  await ctx.env.DB.prepare(
    'UPDATE devices SET status = ?, deactivated_at = ?, updated_at = ? WHERE id = ?',
  )
    .bind('revoked', nowIso, nowIso, deviceId)
    .run();

  await recordActivationEvent(ctx.env, {
    licenseId: device.license_id,
    deviceId: device.id,
    userId: device.user_id,
    eventType: 'revoke',
    fingerprintHash: device.device_fingerprint_hash,
    agentVersion: device.agent_version,
    ipAddress: ip,
    outcome: 'success',
    reason: 'Force revoked by admin',
  });

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.device_revoke',
    targetType: 'device',
    targetId: deviceId,
    ipAddress: ip,
  });

  return jsonOk({ revoked: true, deviceId }, ctx.data.requestId);
};
