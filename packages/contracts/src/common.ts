export type ApiErrorCode =
  | 'AUTH_UNAUTHORIZED'
  | 'AUTH_FORBIDDEN'
  | 'AUTH_EMAIL_UNVERIFIED'
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_CSRF_BLOCKED'
  | 'AUTH_INVALID_HOST'
  | 'AUTH_TOKEN_EXPIRED'
  | 'NET_LAN_DISABLED'
  | 'NET_NO_VALID_INTERFACE'
  | 'LIC_NOT_FOUND'
  | 'LIC_EXPIRED'
  | 'LIC_REVOKED'
  | 'LIC_SUSPENDED'
  | 'LIC_DEVICE_LIMIT_REACHED'
  | 'LIC_LEASE_EXPIRED'
  | 'LIC_CLOUD_UNAVAILABLE'
  | 'UPD_INVALID_SIGNATURE'
  | 'UPD_HASH_MISMATCH'
  | 'UPD_DOWNGRADE_BLOCKED'
  | 'UPD_INCOMPATIBLE_OS'
  | 'DEV_NOT_FOUND'
  | 'DEV_MISMATCH'
  | 'PAIR_CODE_INVALID'
  | 'PAIR_CODE_EXPIRED'
  | 'PAIR_LOCKED_OUT'
  | 'EMU_NOT_FOUND'
  | 'EMU_INSTANCE_NOT_FOUND'
  | 'EMU_ALREADY_RUNNING'
  | 'EMU_STOP_REQUIRED'
  | 'EMU_OPERATION_FAILED'
  | 'EMU_UNSUPPORTED_OPERATION'
  | 'EMU_ACCESS_DENIED'
  | 'OPT_UNSUPPORTED_SETTING'
  | 'OPT_OUT_OF_RANGE'
  | 'OPT_BACKUP_FAILED'
  | 'OPT_BACKUP_CORRUPT'
  | 'OPT_ROLLBACK_TRIGGERED'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface ApiErrorDetail {
  code: ApiErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiEnvelope<TData> {
  ok: boolean;
  data: TData | null;
  error: ApiErrorDetail | null;
  requestId: string;
  timestamp: string;
}

export type UserRole = 'customer' | 'admin';
export type AccountStatus = 'active' | 'suspended';
export type LicenseStatus = 'pending' | 'active' | 'suspended' | 'revoked' | 'expired';
export type DeviceStatus = 'active' | 'deactivated' | 'revoked';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
export type BillingInterval = 'monthly' | 'yearly' | 'lifetime';
export type EmulatorType = 'bluestacks' | 'msi';
export type EmulatorRunStatus = 'running' | 'stopped' | 'starting' | 'stopping' | 'not_installed';
