import { writeAuditLog } from '../../_lib/audit';
import { getClientIp, jsonOk } from '../../_lib/http';
import { authenticateAgentHeader, recordActivationEvent } from '../../_lib/license-service';
import type { AppPagesContext } from '../../_lib/types';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { device } = await authenticateAgentHeader(ctx.request, ctx.env);
  const ip = getClientIp(ctx.request);
  const nowIso = new Date().toISOString();

  await ctx.env.DB.prepare(
    'UPDATE devices SET status = ?, deactivated_at = ?, updated_at = ? WHERE id = ?',
  )
    .bind('deactivated', nowIso, nowIso, device.id)
    .run();

  await recordActivationEvent(ctx.env, {
    licenseId: device.license_id,
    deviceId: device.id,
    userId: device.user_id,
    eventType: 'deactivate',
    fingerprintHash: device.device_fingerprint_hash,
    agentVersion: device.agent_version,
    ipAddress: ip,
    outcome: 'success',
    reason: 'Deactivated by Windows Agent',
  });

  await writeAuditLog(ctx.env, {
    actorUserId: device.user_id,
    actorType: 'agent',
    actorDeviceId: device.id,
    action: 'agent.deactivate',
    targetType: 'device',
    targetId: device.id,
    ipAddress: ip,
  });

  return jsonOk({ deactivated: true, deviceId: device.id }, ctx.data.requestId);
};
