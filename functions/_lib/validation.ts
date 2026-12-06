import { z } from 'zod';
import { ApiException } from './http';

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(100),
  email: z.string().trim().email('Valid email address is required.').max(180),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters.')
    .max(128, 'Password exceeds maximum length.'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  password: z.string().min(1, 'Password is required.').max(128),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, 'Invalid verification token.').max(256),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset token.').max(256),
  newPassword: z
    .string()
    .min(10, 'New password must be at least 10 characters.')
    .max(128),
});

export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
});

export const passwordUpdateSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(10).max(128),
});

export const licenseKeySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^JIASS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/, 'License key must match JIASS-XXXX-XXXX-XXXX.');

export const claimLicenseSchema = z.object({
  licenseKey: licenseKeySchema,
});

export const activateLicenseSchema = z.object({
  licenseKey: licenseKeySchema,
  fingerprintHash: z
    .string()
    .trim()
    .regex(/^[A-Fa-f0-9]{32,128}$/, 'Device fingerprint hash must be 32-128 hex characters.'),
  machineName: z.string().trim().min(1).max(80),
  osVersion: z.string().trim().min(1).max(100),
  agentVersion: z.string().trim().min(1).max(40),
  cpuModel: z.string().trim().max(120).optional(),
  ramTotalMb: z.number().int().positive().max(4194304).optional(),
  gpuModel: z.string().trim().max(120).optional(),
  localIp: z.string().trim().max(64).optional(),
});

export const validateLicenseSchema = z.object({
  licenseKey: licenseKeySchema,
  fingerprintHash: z
    .string()
    .trim()
    .regex(/^[A-Fa-f0-9]{32,128}$/)
    .optional(),
});

export const heartbeatSchema = z.object({
  agentVersion: z.string().trim().min(1).max(40).optional(),
  localIp: z.string().trim().max(64).optional(),
  channel: z.enum(['stable', 'beta']).optional(),
});

export const adminGenerateLicensesSchema = z.object({
  planId: z.string().trim().min(1).max(64),
  count: z.number().int().min(1).max(50).default(1),
  maxDevices: z.number().int().min(1).max(100).optional(),
  durationDays: z.number().int().min(1).max(3650).nullable().optional(),
  customerEmail: z.string().trim().email().optional(),
  notes: z.string().trim().max(500).optional(),
});

export const adminUpdateLicenseSchema = z.object({
  status: z.enum(['pending', 'active', 'suspended', 'revoked', 'expired']).optional(),
  maxDevices: z.number().int().min(1).max(100).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  revokeReason: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const adminUpsertPlanSchema = z.object({
  slug: z.string().trim().min(2).max(40).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(''),
  priceCents: z.number().int().min(0).max(10_000_000),
  priceYearlyCents: z.number().int().min(0).max(100_000_000).default(0),
  currency: z.string().trim().length(3).default('USD'),
  billingInterval: z.enum(['monthly', 'yearly', 'lifetime']).default('monthly'),
  durationDays: z.number().int().min(1).max(3650).nullable().optional(),
  defaultMaxDevices: z.number().int().min(1).max(100),
  features: z.array(z.string().trim().min(1).max(160)).default([]),
  isActive: z.boolean().default(true),
});

export const adminReleaseSchema = z.object({
  version: z.string().trim().min(3).max(40),
  channel: z.enum(['stable', 'beta']),
  fileName: z.string().trim().min(3).max(160),
  fileSizeMb: z.number().min(0.1).max(4096),
  downloadUrl: z.string().trim().url().max(500),
  sha256Checksum: z.string().trim().min(16).max(128),
  signatureBase64: z.string().trim().min(8).max(512),
  minOsVersion: z.string().trim().min(3).max(100),
  releaseNotes: z.string().trim().max(2000).default(''),
  isMandatory: z.boolean().default(false),
  isPublished: z.boolean().default(true),
});

export const supportCreateTicketSchema = z.object({
  subject: z.string().trim().min(4).max(160),
  category: z.enum(['licensing', 'agent', 'emulator', 'billing', 'other']),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  body: z.string().trim().min(10).max(4000),
});

export const supportReplySchema = z.object({
  body: z.string().trim().min(2).max(4000),
  status: z.enum(['open', 'in_progress', 'waiting_customer', 'resolved', 'closed']).optional(),
});

export function validateWith<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    throw new ApiException(
      400,
      'VALIDATION_ERROR',
      firstIssue?.message ?? 'Invalid request parameters.',
      { issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
    );
  }
  return result.data;
}
