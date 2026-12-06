import type {
  AccountStatus,
  BillingInterval,
  DeviceStatus,
  LicenseStatus,
  SubscriptionStatus,
  UserRole,
} from './common';

export interface CloudUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  createdAt: string;
}

export interface AuthSessionState {
  user: CloudUser;
  csrfToken: string;
  expiresAt: string;
}

export interface UserSessionRecord {
  id: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

export interface PlanDto {
  id: string;
  slug: 'basic' | 'pro' | 'premium' | string;
  name: string;
  description: string;
  priceMonthlyCents: number;
  priceYearlyCents: number;
  currency: string;
  billingInterval: BillingInterval;
  defaultMaxDevices: number;
  highlighted?: boolean;
  features: string[];
  isActive: boolean;
}

export interface LicenseDto {
  id: string;
  licenseKeyMasked: string;
  userId: string | null;
  customerEmail?: string;
  planId: string;
  planName: string;
  status: LicenseStatus;
  maxDevices: number;
  activeDevicesCount: number;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt?: string | null;
  revokeReason?: string | null;
}

export interface SubscriptionDto {
  id: string;
  userId: string;
  planId: string;
  planName: string;
  paymentProvider: string;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface CloudDeviceDto {
  id: string;
  userId: string;
  customerEmail?: string;
  licenseId: string;
  licenseKeyMasked?: string;
  machineName: string;
  osVersion: string;
  agentVersion: string;
  cpuModel: string;
  ramTotalMb: number;
  gpuModel: string;
  lastLocalIp: string;
  status: DeviceStatus;
  firstActivatedAt: string;
  lastSeenAt: string;
}

export interface AgentReleaseDto {
  id: string;
  version: string;
  channel: 'stable' | 'beta';
  fileName: string;
  fileSizeMb: number;
  downloadUrl?: string;
  sha256Checksum: string;
  minOsVersion: string;
  releaseNotes: string;
  isMandatory: boolean;
  isPublished: boolean;
  publishedAt: string | null;
}

export interface PaymentRecordDto {
  id: string;
  userId: string;
  customerEmail: string;
  planName: string;
  provider: string;
  externalEventId: string;
  amountCents: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  actorEmail: string;
  actorType: 'customer' | 'admin' | 'agent' | 'system';
  action: string;
  targetType: string;
  targetId: string;
  ipAddress: string;
  metadataSummary: string;
  createdAt: string;
}

export interface SupportTicketDto {
  id: string;
  userId: string;
  customerEmail: string;
  subject: string;
  category: 'licensing' | 'agent' | 'emulator' | 'billing' | 'other';
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
  createdAt: string;
  updatedAt: string;
  messages: Array<{
    id: string;
    senderRole: 'customer' | 'admin';
    senderName: string;
    body: string;
    createdAt: string;
  }>;
}
