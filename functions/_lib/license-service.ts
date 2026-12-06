import type { LicenseStatus } from '../../packages/contracts/src/common';
import {
  constantTimeEqualStrings,
  hmacSha256Hex,
  normalizeLicenseKey,
  randomTokenHex,
  requireSecret,
  sha256Hex,
  signLicenseLeaseJwt,
} from './crypto';
import { ApiException } from './http';
import { writeAuditLog } from './audit';
import type { Env } from './types';

export interface LicenseRow {
  id: string;
  license_key_hash: string;
  license_key_masked: string;
  user_id: string | null;
  subscription_id: string | null;
  plan_id: string;
  plan_name: string;
  status: LicenseStatus;
  max_devices: number;
  issued_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
}

export interface DeviceRow {
  id: string;
  user_id: string;
  license_id: string;
  device_fingerprint_hash: string;
  machine_name: string;
  os_version: string;
  agent_version: string;
  agent_secret_hash: string;
  status: 'active' | 'deactivated' | 'revoked';
}

export async function findLicenseByKey(
  env: Env,
  rawKey: string,
): Promise<LicenseRow | null> {
  const secret = requireSecret(env.LICENSE_HMAC_SECRET, 'LICENSE_HMAC_SECRET', env);
  const normalized = normalizeLicenseKey(rawKey);
  const keyHash = await hmacSha256Hex(secret, normalized);

  return env.DB.prepare(
    `SELECT
       l.id, l.license_key_hash, l.license_key_masked, l.user_id, l.subscription_id,
       l.plan_id, p.name AS plan_name, l.status, l.max_devices, l.issued_at,
       l.expires_at, l.revoked_at, l.revoke_reason
     FROM licenses l
     INNER JOIN plans p ON p.id = l.plan_id
     WHERE l.license_key_hash = ?
     LIMIT 1`,
  )
    .bind(keyHash)
    .first<LicenseRow>();
}

export async function evaluateLicenseUsability(
  env: Env,
  license: LicenseRow,
): Promise<{ usable: boolean; effectiveStatus: LicenseStatus; errorCode?: 'LIC_REVOKED' | 'LIC_SUSPENDED' | 'LIC_EXPIRED' | 'LIC_NOT_FOUND'; reason?: string }> {
  const nowIso = new Date().toISOString();
  if (license.status === 'revoked') {
    return {
      usable: false,
      effectiveStatus: 'revoked',
      errorCode: 'LIC_REVOKED',
      reason: license.revoke_reason ?? 'License has been revoked.',
    };
  }
  if (license.status === 'suspended') {
    return {
      usable: false,
      effectiveStatus: 'suspended',
      errorCode: 'LIC_SUSPENDED',
      reason: 'License is currently suspended.',
    };
  }
  if (license.status === 'expired' || (license.expires_at !== null && license.expires_at <= nowIso)) {
    if (license.status !== 'expired') {
      await env.DB.prepare('UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?')
        .bind('expired', nowIso, license.id)
        .run();
    }
    return {
      usable: false,
      effectiveStatus: 'expired',
      errorCode: 'LIC_EXPIRED',
      reason: 'License has expired.',
    };
  }
  return { usable: true, effectiveStatus: license.status };
}

export async function issueLeaseForDevice(
  env: Env,
  params: {
    license: LicenseRow;
    deviceId: string;
    fingerprintHash: string;
  },
): Promise<{ leaseJwt: string | null; leaseExpiresAt: string }> {
  const now = new Date();
  // Offline lease grace period: 48 hours or until license expiration (whichever comes first)
  let leaseEndMs = now.getTime() + 48 * 3600 * 1000;
  if (params.license.expires_at) {
    const expMs = new Date(params.license.expires_at).getTime();
    if (expMs < leaseEndMs) leaseEndMs = expMs;
  }
  const leaseExpiresAt = new Date(leaseEndMs).toISOString();

  const leaseJwt = await signLicenseLeaseJwt(
    {
      iss: 'https://jiasserver.pages.dev',
      sub: params.deviceId,
      lic: params.license.id,
      plan: params.license.plan_id,
      fp: params.fingerprintHash,
      exp: Math.floor(leaseEndMs / 1000),
      iat: Math.floor(now.getTime() / 1000),
    },
    env.LEASE_ED25519_PRIVATE_KEY,
  );

  return { leaseJwt, leaseExpiresAt };
}

export async function recordActivationEvent(
  env: Env,
  input: {
    licenseId: string;
    deviceId?: string | null;
    userId?: string | null;
    eventType: 'activate' | 'reactivate' | 'deactivate' | 'revoke' | 'reject';
    fingerprintHash: string;
    agentVersion?: string | null;
    ipAddress?: string | null;
    outcome: 'success' | 'rejected';
    reason?: string | null;
  },
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO activations (
       id, license_id, device_id, user_id, event_type, device_fingerprint_hash,
       agent_version, ip_address, outcome, reason, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      `actv_${crypto.randomUUID()}`,
      input.licenseId,
      input.deviceId ?? null,
      input.userId ?? null,
      input.eventType,
      input.fingerprintHash,
      input.agentVersion ?? null,
      input.ipAddress ?? null,
      input.outcome,
      input.reason ?? null,
      new Date().toISOString(),
    )
    .run();
}

export async function activateAndBindDevice(
  env: Env,
  params: {
    licenseKey: string;
    fingerprintHash: string;
    machineName: string;
    osVersion: string;
    agentVersion: string;
    cpuModel?: string;
    ramTotalMb?: number;
    gpuModel?: string;
    localIp?: string;
    clientIp: string;
    actingUserId?: string;
  },
) {
  const license = await findLicenseByKey(env, params.licenseKey);
  if (!license) {
    throw new ApiException(404, 'LIC_NOT_FOUND', 'License key was not found.');
  }

  // If invoked by an authenticated customer web session, require key belongs to them (or claim first)
  if (params.actingUserId && license.user_id !== params.actingUserId) {
    throw new ApiException(403, 'AUTH_FORBIDDEN', 'This license belongs to another account or is unclaimed.');
  }

  if (!license.user_id) {
    throw new ApiException(
      403,
      'LIC_SUSPENDED',
      'License is unassigned. Claim this license to an account before device activation.',
    );
  }

  const usability = await evaluateLicenseUsability(env, license);
  if (!usability.usable) {
    await recordActivationEvent(env, {
      licenseId: license.id,
      userId: license.user_id,
      eventType: 'reject',
      fingerprintHash: params.fingerprintHash,
      agentVersion: params.agentVersion,
      ipAddress: params.clientIp,
      outcome: 'rejected',
      reason: usability.reason,
    });
    throw new ApiException(403, usability.errorCode ?? 'LIC_REVOKED', usability.reason ?? 'License invalid.');
  }

  const nowIso = new Date().toISOString();
  const fpHash = await sha256Hex(params.fingerprintHash.toLowerCase());
  const rawDeviceSecret = randomTokenHex(32);
  const agentSecretHash = await sha256Hex(rawDeviceSecret);

  // Check if this fingerprint is already bound and active on this license
  const existingActive = await env.DB.prepare(
    `SELECT id FROM devices
     WHERE license_id = ? AND device_fingerprint_hash = ? AND status = 'active'
     LIMIT 1`,
  )
    .bind(license.id, fpHash)
    .first<{ id: string }>();

  if (existingActive) {
    await env.DB.prepare(
      `UPDATE devices
       SET machine_name = ?, os_version = ?, agent_version = ?, cpu_model = ?,
           ram_total_mb = ?, gpu_model = ?, last_local_ip = ?, agent_secret_hash = ?,
           last_seen_at = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        params.machineName,
        params.osVersion,
        params.agentVersion,
        params.cpuModel ?? null,
        params.ramTotalMb ?? null,
        params.gpuModel ?? null,
        params.localIp ?? null,
        agentSecretHash,
        nowIso,
        nowIso,
        existingActive.id,
      )
      .run();

    await recordActivationEvent(env, {
      licenseId: license.id,
      deviceId: existingActive.id,
      userId: license.user_id,
      eventType: 'reactivate',
      fingerprintHash: fpHash,
      agentVersion: params.agentVersion,
      ipAddress: params.clientIp,
      outcome: 'success',
      reason: 'Existing active device refreshed credential',
    });

    const lease = await issueLeaseForDevice(env, {
      license,
      deviceId: existingActive.id,
      fingerprintHash: fpHash,
    });

    return {
      deviceId: existingActive.id,
      deviceSecret: rawDeviceSecret,
      licenseLeaseJwt: lease.leaseJwt,
      leaseExpiresAt: lease.leaseExpiresAt,
      license: {
        id: license.id,
        maskedKey: license.license_key_masked,
        planName: license.plan_name,
        maxDevices: license.max_devices,
        expiresAt: license.expires_at,
        status: usability.effectiveStatus,
      },
      reusedExistingSlot: true,
    };
  }

  // Atomic SQLite conditional INSERT enforcing max_devices without race conditions
  const newDeviceId = `dev_${crypto.randomUUID()}`;
  const insertResult = await env.DB.prepare(
    `INSERT INTO devices (
       id, user_id, license_id, device_fingerprint_hash, machine_name, os_version,
       agent_version, cpu_model, ram_total_mb, gpu_model, last_local_ip,
       agent_secret_hash, status, first_activated_at, last_seen_at, deactivated_at,
       created_at, updated_at
     )
     SELECT
       ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?, ?,
       ?, 'active', ?, ?, NULL,
       ?, ?
     FROM licenses
     WHERE id = ?
       AND status IN ('active', 'pending')
       AND (expires_at IS NULL OR expires_at > ?)
       AND (
         SELECT COUNT(*) FROM devices
         WHERE license_id = ? AND status = 'active'
       ) < max_devices`,
  )
    .bind(
      newDeviceId,
      license.user_id,
      license.id,
      fpHash,
      params.machineName,
      params.osVersion,
      params.agentVersion,
      params.cpuModel ?? null,
      params.ramTotalMb ?? null,
      params.gpuModel ?? null,
      params.localIp ?? null,
      agentSecretHash,
      nowIso,
      nowIso,
      nowIso,
      nowIso,
      license.id,
      nowIso,
      license.id,
    )
    .run();

  const inserted = (insertResult.meta?.changes ?? 0) > 0;
  if (!inserted) {
    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM devices WHERE license_id = ? AND status = 'active'`,
    )
      .bind(license.id)
      .first<{ cnt: number }>();

    await recordActivationEvent(env, {
      licenseId: license.id,
      userId: license.user_id,
      eventType: 'reject',
      fingerprintHash: fpHash,
      agentVersion: params.agentVersion,
      ipAddress: params.clientIp,
      outcome: 'rejected',
      reason: `Device limit reached (${countRow?.cnt ?? 0}/${license.max_devices})`,
    });

    throw new ApiException(
      409,
      'LIC_DEVICE_LIMIT_REACHED',
      `Maximum bound devices (${license.max_devices}) reached for this license.`,
      { maxDevices: license.max_devices, activeDevices: countRow?.cnt ?? license.max_devices },
    );
  }

  // Promote pending -> active upon first activation
  if (license.status === 'pending') {
    await env.DB.prepare('UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?')
      .bind('active', nowIso, license.id)
      .run();
  }

  await recordActivationEvent(env, {
    licenseId: license.id,
    deviceId: newDeviceId,
    userId: license.user_id,
    eventType: 'activate',
    fingerprintHash: fpHash,
    agentVersion: params.agentVersion,
    ipAddress: params.clientIp,
    outcome: 'success',
  });

  await writeAuditLog(env, {
    actorUserId: license.user_id,
    actorType: params.actingUserId ? 'customer' : 'agent',
    actorDeviceId: newDeviceId,
    action: 'device.activate',
    targetType: 'device',
    targetId: newDeviceId,
    metadata: { licenseId: license.id, machineName: params.machineName },
    ipAddress: params.clientIp,
  });

  const lease = await issueLeaseForDevice(env, {
    license,
    deviceId: newDeviceId,
    fingerprintHash: fpHash,
  });

  return {
    deviceId: newDeviceId,
    deviceSecret: rawDeviceSecret,
    licenseLeaseJwt: lease.leaseJwt,
    leaseExpiresAt: lease.leaseExpiresAt,
    license: {
      id: license.id,
      maskedKey: license.license_key_masked,
      planName: license.plan_name,
      maxDevices: license.max_devices,
      expiresAt: license.expires_at,
      status: 'active' as LicenseStatus,
    },
    reusedExistingSlot: false,
  };
}

export async function authenticateAgentHeader(
  request: Request,
  env: Env,
): Promise<{ device: DeviceRow; license: LicenseRow }> {
  const authHeader = request.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Agent ')) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Agent authorization header required.');
  }
  const tokenPart = authHeader.slice('Agent '.length).trim();
  const sep = tokenPart.indexOf(':');
  if (sep <= 0) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Malformed Agent authorization credential.');
  }
  const deviceId = tokenPart.slice(0, sep);
  const deviceSecret = tokenPart.slice(sep + 1);
  if (!deviceId || !deviceSecret) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Invalid Agent credential.');
  }

  const device = await env.DB.prepare(
    `SELECT id, user_id, license_id, device_fingerprint_hash, machine_name,
            os_version, agent_version, agent_secret_hash, status
     FROM devices WHERE id = ? LIMIT 1`,
  )
    .bind(deviceId)
    .first<DeviceRow>();

  if (!device) {
    throw new ApiException(401, 'DEV_NOT_FOUND', 'Device credential not found.');
  }
  const candidateHash = await sha256Hex(deviceSecret);
  if (!constantTimeEqualStrings(candidateHash, device.agent_secret_hash)) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Invalid Agent device secret.');
  }

  const license = await env.DB.prepare(
    `SELECT l.id, l.license_key_hash, l.license_key_masked, l.user_id, l.subscription_id,
            l.plan_id, p.name AS plan_name, l.status, l.max_devices, l.issued_at,
            l.expires_at, l.revoked_at, l.revoke_reason
     FROM licenses l
     INNER JOIN plans p ON p.id = l.plan_id
     WHERE l.id = ? LIMIT 1`,
  )
    .bind(device.license_id)
    .first<LicenseRow>();

  if (!license) {
    throw new ApiException(404, 'LIC_NOT_FOUND', 'Associated license not found.');
  }

  return { device, license };
}
