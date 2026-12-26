/**
 * Stage 3 Authentication, OAuth, MFA, Session, and Security Event domain types.
 * SafeUserDTO strictly omits passwordHash and encrypted MFA secrets.
 */

import type { AccountStatus, RoleName } from '../types';

export type OAuthProvider = 'google' | 'discord' | 'tiktok' | 'microsoft';

export type AuthEventType =
  | 'LOGIN_OK'
  | 'LOGIN_FAIL'
  | 'PASSWORD_RESET'
  | 'PASSWORD_CHANGE'
  | 'EMAIL_CHANGE'
  | 'OAUTH_LINK'
  | 'OAUTH_UNLINK'
  | 'NEW_DEVICE'
  | 'SESSION_CREATE'
  | 'SESSION_EXPIRE'
  | 'SESSION_REVOKE'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_BANNED'
  | 'ACCOUNT_UNLOCKED';

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  passwordHash: string | null;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  mfaEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  approxLocation: string | null;
  lastLoginDevice: string | null;
  lastBrowser: string | null;
  lastOs: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafeUserDTO {
  id: string;
  username: string;
  email: string;
  status: AccountStatus;
  emailVerified: boolean;
  mfaEnabled: boolean;
  hasPassword: boolean;
  roles: RoleName[];
  linkedProviders: OAuthProvider[];
  lastLoginAt: string | null;
  lastLoginDevice: string | null;
  createdAt: string;
}

export interface OAuthIdentityRecord {
  id: string;
  userId: string;
  provider: OAuthProvider;
  providerSubject: string;
  providerEmail: string | null;
  linkedAt: string;
}

export interface MfaCredentialRecord {
  id: string;
  userId: string;
  type: 'TOTP' | 'WEBAUTHN';
  label: string;
  secretCiphertext: string;
  secretIv: string;
  secretTag: string;
  keyVersion: number;
  webauthnCounter: number;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  audience: 'STORE' | 'ADMIN' | 'SECURITY';
  deviceLabel: string | null;
  ipHash: string | null;
  approxLocation: string | null;
  mfaVerified: boolean;
  stepUpUntil: string | null;
  expiresAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  createdAt: string;
}

export interface OAuthStateRecord {
  state: string;
  provider: OAuthProvider;
  mode: 'login' | 'link';
  nonceHash: string;
  codeVerifier: string;
  linkUserId: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface AuthTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface WebAuthnChallengeRecord {
  id: string;
  userId: string;
  challenge: string;
  purpose: 'REGISTER' | 'AUTHENTICATE';
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface AuthEventInput {
  userId: string | null;
  eventType: AuthEventType;
  ipMasked: string | null;
  approxLocation?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuthEventRecord {
  id: string;
  userId: string | null;
  eventType: AuthEventType;
  ipMasked: string | null;
  approxLocation: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export function toSafeUserDTO(
  user: UserRecord,
  roles: RoleName[],
  identities: OAuthIdentityRecord[],
): SafeUserDTO {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    status: user.status,
    emailVerified: Boolean(user.emailVerifiedAt),
    mfaEnabled: user.mfaEnabled,
    hasPassword: Boolean(user.passwordHash),
    roles,
    linkedProviders: identities.map((id) => id.provider),
    lastLoginAt: user.lastLoginAt,
    lastLoginDevice: user.lastLoginDevice,
    createdAt: user.createdAt,
  };
}
