import { writeAuditLog } from '../../../../_lib/audit';
import { requireAuth } from '../../../../_lib/auth';
import { ApiException, getClientIp, jsonOk } from '../../../../_lib/http';
import { recordActivationEvent } from '../../../../_lib/license-service';
import type { AppPagesContext } from '../../../../_lib/types';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: true });
  const deviceId = String(ctx.params.id ?? '');
  const ip = getClientIp(ctx.request);

  if (!deviceId) {
    throw new ApiException(400, 'VALIDATION_ERROR', 'Device ID required.');
  }

  const device = await ctx.env.DB.prepare(
    `SELECT id, user_id, license_id, device_fingerprint_hash, agent_version, status
     FROM devices WHERE id = ? AND user_id = ? LIMIT 1`,
  )
    .bind(deviceId, auth.user.id)
    .first<{
      id: string;
      user_id: string;
      license_id: string;
      device_fingerprint_hash: string;
      agent_version: string;
      status: string;
    }>();

  if (!device) {
    throw new ApiException(404, 'DEV_NOT_FOUND', 'Device not found for this account.');
  }

  if (device.status !== 'active') {
    return jsonOk({ revoked: true, deviceId }, ctx.data.requestId);
  }

  const nowIso = new Date().toISOString();
  await ctx.env.DB.prepare(
    'UPDATE devices SET status = ?, deactivated_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
  )
    .bind('revoked', nowIso, nowIso, deviceId, auth.user.id)
    .run();

  await recordActivationEvent(ctx.env, {
    licenseId: device.license_id,
    deviceId: device.id,
    userId: auth.user.id,
    eventType: 'revoke',
    fingerprintHash: device.device_fingerprint_hash,
    agentVersion: device.agent_version,
    ipAddress: ip,
    outcome: 'success',
    reason: 'Revoked by account owner',
  });

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'customer.device_revoke',
    targetType: 'device',
    targetId: deviceId,
    ipAddress: ip,
  });

  return jsonOk({ revoked: true, deviceId }, ctx.data.requestId);
};
