/**
 * Stage 3 Auth, OAuth, MFA, Session, and Security Event persistence.
 * Provides both Cloudflare D1 (strictly parameterized SQL) and an in-memory
 * equivalent for local preview and deterministic unit tests.
 */

import { generateId } from '../crypto';
import { conflict } from '../errors';
import type { AccountStatus, D1DatabaseLike, EncryptedCodePayload, RoleName } from '../types';
import type {
  AuthEventInput,
  AuthEventRecord,
  AuthTokenRecord,
  MfaCredentialRecord,
  OAuthIdentityRecord,
  OAuthProvider,
  OAuthStateRecord,
  SessionRecord,
  UserRecord,
  WebAuthnChallengeRecord,
} from './types';

export interface CreateUserInput {
  username: string;
  email: string;
  passwordHash: string | null;
  emailVerifiedAt?: string | null;
  role: RoleName;
}

export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  audience: 'STORE' | 'ADMIN' | 'SECURITY';
  deviceLabel: string | null;
  ipHash: string | null;
  approxLocation: string | null;
  mfaVerified: boolean;
  stepUpUntil: string | null;
  expiresAt: string;
}

export interface AuthRepository {
  createUser(input: CreateUserInput): Promise<UserRecord>;
  getUserById(id: string): Promise<UserRecord | null>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserRoles(userId: string): Promise<RoleName[]>;
  updateUserLoginFailure(userId: string, attempts: number, lockedUntil: string | null): Promise<void>;
  updateUserLoginSuccess(
    userId: string,
    info: { ipMasked: string | null; deviceLabel: string; browser: string; os: string },
  ): Promise<void>;
  setUserEmailVerified(userId: string, verifiedAt: string): Promise<void>;
  setUserPasswordHash(userId: string, passwordHash: string): Promise<void>;
  setUserMfaEnabled(userId: string, enabled: boolean): Promise<void>;
  setUserStatus(userId: string, status: AccountStatus): Promise<void>;

  createOAuthIdentity(input: {
    userId: string;
    provider: OAuthProvider;
    providerSubject: string;
    providerEmail: string | null;
  }): Promise<OAuthIdentityRecord>;
  getOAuthIdentity(provider: OAuthProvider, providerSubject: string): Promise<OAuthIdentityRecord | null>;
  listOAuthIdentities(userId: string): Promise<OAuthIdentityRecord[]>;
  deleteOAuthIdentity(userId: string, provider: OAuthProvider): Promise<boolean>;

  saveOAuthState(record: OAuthStateRecord): Promise<void>;
  consumeOAuthState(state: string): Promise<OAuthStateRecord | null>;

  createSession(input: CreateSessionInput): Promise<SessionRecord>;
  getSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  listActiveSessions(userId: string): Promise<SessionRecord[]>;
  revokeSession(sessionId: string, revokedBy: string): Promise<boolean>;
  revokeAllUserSessions(userId: string, revokedBy: string, exceptSessionId?: string): Promise<number>;
  updateSessionMfa(sessionId: string, mfaVerified: boolean, stepUpUntil: string | null): Promise<void>;

  createMfaCredential(input: {
    userId: string;
    type: 'TOTP' | 'WEBAUTHN';
    label: string;
    encrypted: EncryptedCodePayload;
  }): Promise<MfaCredentialRecord>;
  getTotpCredential(userId: string): Promise<MfaCredentialRecord | null>;
  listMfaCredentials(userId: string): Promise<MfaCredentialRecord[]>;
  touchMfaCredential(id: string): Promise<void>;

  createEmailVerificationToken(userId: string, tokenHash: string, expiresAt: string): Promise<AuthTokenRecord>;
  consumeEmailVerificationToken(tokenHash: string): Promise<AuthTokenRecord | null>;
  createPasswordResetToken(userId: string, tokenHash: string, expiresAt: string): Promise<AuthTokenRecord>;
  consumePasswordResetToken(tokenHash: string): Promise<AuthTokenRecord | null>;

  createWebAuthnChallenge(
    userId: string,
    challenge: string,
    purpose: 'REGISTER' | 'AUTHENTICATE',
    expiresAt: string,
  ): Promise<WebAuthnChallengeRecord>;
  consumeWebAuthnChallenge(userId: string, challenge: string): Promise<WebAuthnChallengeRecord | null>;

  appendAuthEvent(event: AuthEventInput): Promise<AuthEventRecord>;
  listAuthEvents(userId: string, limit: number): Promise<AuthEventRecord[]>;
  listUsers(options?: { query?: string; status?: AccountStatus; limit?: number }): Promise<UserRecord[]>;
  setUserRoles(userId: string, roles: RoleName[]): Promise<void>;
  listRecentAuthEvents(limit: number): Promise<AuthEventRecord[]>;
  pruneAuthEventsOlderThan(cutoffIso: string): Promise<number>;
}

interface UserRow {
  id: string;
  username: string;
  email: string;
  password_hash: string | null;
  status: AccountStatus;
  email_verified_at: string | null;
  mfa_enabled: number;
  failed_login_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  last_login_ip: string | null;
  approx_location: string | null;
  last_login_device: string | null;
  last_browser: string | null;
  last_os: string | null;
  created_at: string;
  updated_at: string;
}

function mapUserRow(row: UserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    status: row.status,
    emailVerifiedAt: row.email_verified_at,
    mfaEnabled: row.mfa_enabled === 1,
    failedLoginAttempts: row.failed_login_attempts,
    lockedUntil: row.locked_until,
    lastLoginAt: row.last_login_at,
    lastLoginIp: row.last_login_ip,
    approxLocation: row.approx_location,
    lastLoginDevice: row.last_login_device,
    lastBrowser: row.last_browser,
    lastOs: row.last_os,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSessionRow(row: Record<string, unknown>): SessionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    tokenHash: String(row.token_hash),
    audience: row.audience as SessionRecord['audience'],
    deviceLabel: row.device_label ? String(row.device_label) : null,
    ipHash: row.ip_hash ? String(row.ip_hash) : null,
    approxLocation: row.approx_location ? String(row.approx_location) : null,
    mfaVerified: Number(row.mfa_verified) === 1,
    stepUpUntil: row.step_up_until ? String(row.step_up_until) : null,
    expiresAt: String(row.expires_at),
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    revokedBy: row.revoked_by ? String(row.revoked_by) : null,
    createdAt: String(row.created_at),
  };
}

export class D1AuthRepository implements AuthRepository {
  constructor(private readonly db: D1DatabaseLike) {}

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const id = generateId('usr');
    const now = new Date().toISOString();
    const roleId =
      input.role === 'CUSTOMER_SUPPORT'
        ? 'role_support'
        : `role_${input.role.toLowerCase()}`;

    try {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO users (
              id, username, email, password_hash, status, email_verified_at,
              mfa_enabled, failed_login_attempts, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, 'ACTIVE', ?5, 0, 0, ?6, ?6)`,
          )
          .bind(
            id,
            input.username,
            input.email.toLowerCase(),
            input.passwordHash,
            input.emailVerifiedAt ?? null,
            now,
          ),
        this.db
          .prepare(
            `INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at)
             VALUES (?1, ?2, 'system', ?3)`,
          )
          .bind(id, roleId, now),
      ]);
    } catch (error) {
      if (String(error).includes('UNIQUE constraint')) {
        throw conflict('An account with that email or username already exists');
      }
      throw error;
    }

    const created = await this.getUserById(id);
    if (!created) throw new Error('Failed to load created user');
    return created;
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const row = await this.db.prepare('SELECT * FROM users WHERE id = ?1').bind(id).first<UserRow>();
    return row ? mapUserRow(row) : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM users WHERE email = ?1')
      .bind(email.toLowerCase())
      .first<UserRow>();
    return row ? mapUserRow(row) : null;
  }

  async getUserRoles(userId: string): Promise<RoleName[]> {
    const { results } = await this.db
      .prepare(
        `SELECT r.name
         FROM roles r
         INNER JOIN user_roles ur ON ur.role_id = r.id
         WHERE ur.user_id = ?1`,
      )
      .bind(userId)
      .all<{ name: RoleName }>();
    return results.map((r) => r.name);
  }

  async updateUserLoginFailure(
    userId: string,
    attempts: number,
    lockedUntil: string | null,
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE users
         SET failed_login_attempts = ?1, locked_until = ?2, updated_at = ?3
         WHERE id = ?4`,
      )
      .bind(attempts, lockedUntil, now, userId)
      .run();
  }

  async updateUserLoginSuccess(
    userId: string,
    info: { ipMasked: string | null; deviceLabel: string; browser: string; os: string },
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE users
         SET failed_login_attempts = 0, locked_until = NULL,
             last_login_at = ?1, last_login_ip = ?2, last_login_device = ?3,
             last_browser = ?4, last_os = ?5, updated_at = ?1
         WHERE id = ?6`,
      )
      .bind(now, info.ipMasked, info.deviceLabel, info.browser, info.os, userId)
      .run();
  }

  async setUserEmailVerified(userId: string, verifiedAt: string): Promise<void> {
    await this.db
      .prepare('UPDATE users SET email_verified_at = ?1, updated_at = ?1 WHERE id = ?2')
      .bind(verifiedAt, userId)
      .run();
  }

  async setUserPasswordHash(userId: string, passwordHash: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare('UPDATE users SET password_hash = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(passwordHash, now, userId)
      .run();
  }

  async setUserMfaEnabled(userId: string, enabled: boolean): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare('UPDATE users SET mfa_enabled = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(enabled ? 1 : 0, now, userId)
      .run();
  }

  async setUserStatus(userId: string, status: AccountStatus): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare('UPDATE users SET status = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(status, now, userId)
      .run();
  }

  async createOAuthIdentity(input: {
    userId: string;
    provider: OAuthProvider;
    providerSubject: string;
    providerEmail: string | null;
  }): Promise<OAuthIdentityRecord> {
    const id = generateId('oid');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO oauth_identities (id, user_id, provider, provider_subject, provider_email, linked_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(id, input.userId, input.provider, input.providerSubject, input.providerEmail, now)
      .run();
    return {
      id,
      userId: input.userId,
      provider: input.provider,
      providerSubject: input.providerSubject,
      providerEmail: input.providerEmail,
      linkedAt: now,
    };
  }

  async getOAuthIdentity(
    provider: OAuthProvider,
    providerSubject: string,
  ): Promise<OAuthIdentityRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT * FROM oauth_identities WHERE provider = ?1 AND provider_subject = ?2',
      )
      .bind(provider, providerSubject)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      provider: row.provider as OAuthProvider,
      providerSubject: String(row.provider_subject),
      providerEmail: row.provider_email ? String(row.provider_email) : null,
      linkedAt: String(row.linked_at),
    };
  }

  async listOAuthIdentities(userId: string): Promise<OAuthIdentityRecord[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM oauth_identities WHERE user_id = ?1 ORDER BY linked_at ASC')
      .bind(userId)
      .all<Record<string, unknown>>();
    return results.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      provider: row.provider as OAuthProvider,
      providerSubject: String(row.provider_subject),
      providerEmail: row.provider_email ? String(row.provider_email) : null,
      linkedAt: String(row.linked_at),
    }));
  }

  async deleteOAuthIdentity(userId: string, provider: OAuthProvider): Promise<boolean> {
    const res = await this.db
      .prepare('DELETE FROM oauth_identities WHERE user_id = ?1 AND provider = ?2')
      .bind(userId, provider)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async saveOAuthState(record: OAuthStateRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO oauth_states (
          state, provider, mode, nonce_hash, code_verifier, link_user_id, expires_at, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        record.state,
        record.provider,
        record.mode,
        record.nonceHash,
        record.codeVerifier,
        record.linkUserId,
        record.expiresAt,
        record.createdAt,
      )
      .run();
  }

  async consumeOAuthState(state: string): Promise<OAuthStateRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM oauth_states WHERE state = ?1')
      .bind(state)
      .first<Record<string, unknown>>();
    if (!row) return null;
    await this.db.prepare('DELETE FROM oauth_states WHERE state = ?1').bind(state).run();
    return {
      state: String(row.state),
      provider: row.provider as OAuthProvider,
      mode: row.mode as 'login' | 'link',
      nonceHash: String(row.nonce_hash),
      codeVerifier: String(row.code_verifier),
      linkUserId: row.link_user_id ? String(row.link_user_id) : null,
      expiresAt: String(row.expires_at),
      createdAt: String(row.created_at),
    };
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const id = generateId('ses');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO user_sessions (
          id, user_id, token_hash, audience, device_label, ip_hash, approx_location,
          mfa_verified, step_up_until, expires_at, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
      )
      .bind(
        id,
        input.userId,
        input.tokenHash,
        input.audience,
        input.deviceLabel,
        input.ipHash,
        input.approxLocation,
        input.mfaVerified ? 1 : 0,
        input.stepUpUntil,
        input.expiresAt,
        now,
      )
      .run();
    return {
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      audience: input.audience,
      deviceLabel: input.deviceLabel,
      ipHash: input.ipHash,
      approxLocation: input.approxLocation,
      mfaVerified: input.mfaVerified,
      stepUpUntil: input.stepUpUntil,
      expiresAt: input.expiresAt,
      revokedAt: null,
      revokedBy: null,
      createdAt: now,
    };
  }

  async getSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM user_sessions WHERE token_hash = ?1')
      .bind(tokenHash)
      .first<Record<string, unknown>>();
    return row ? mapSessionRow(row) : null;
  }

  async listActiveSessions(userId: string): Promise<SessionRecord[]> {
    const now = new Date().toISOString();
    const { results } = await this.db
      .prepare(
        `SELECT * FROM user_sessions
         WHERE user_id = ?1 AND revoked_at IS NULL AND expires_at > ?2
         ORDER BY created_at DESC`,
      )
      .bind(userId, now)
      .all<Record<string, unknown>>();
    return results.map(mapSessionRow);
  }

  async revokeSession(sessionId: string, revokedBy: string): Promise<boolean> {
    const now = new Date().toISOString();
    const res = await this.db
      .prepare(
        `UPDATE user_sessions
         SET revoked_at = ?1, revoked_by = ?2
         WHERE id = ?3 AND revoked_at IS NULL`,
      )
      .bind(now, revokedBy, sessionId)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async revokeAllUserSessions(
    userId: string,
    revokedBy: string,
    exceptSessionId?: string,
  ): Promise<number> {
    const now = new Date().toISOString();
    const res = exceptSessionId
      ? await this.db
          .prepare(
            `UPDATE user_sessions
             SET revoked_at = ?1, revoked_by = ?2
             WHERE user_id = ?3 AND revoked_at IS NULL AND id != ?4`,
          )
          .bind(now, revokedBy, userId, exceptSessionId)
          .run()
      : await this.db
          .prepare(
            `UPDATE user_sessions
             SET revoked_at = ?1, revoked_by = ?2
             WHERE user_id = ?3 AND revoked_at IS NULL`,
          )
          .bind(now, revokedBy, userId)
          .run();
    return res.meta.changes ?? 0;
  }

  async updateSessionMfa(
    sessionId: string,
    mfaVerified: boolean,
    stepUpUntil: string | null,
  ): Promise<void> {
    await this.db
      .prepare(
        'UPDATE user_sessions SET mfa_verified = ?1, step_up_until = ?2 WHERE id = ?3',
      )
      .bind(mfaVerified ? 1 : 0, stepUpUntil, sessionId)
      .run();
  }

  async createMfaCredential(input: {
    userId: string;
    type: 'TOTP' | 'WEBAUTHN';
    label: string;
    encrypted: EncryptedCodePayload;
  }): Promise<MfaCredentialRecord> {
    const id = generateId('mfa');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO mfa_credentials (
          id, user_id, type, label, secret_ciphertext, secret_iv, secret_tag,
          key_version, webauthn_counter, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9)`,
      )
      .bind(
        id,
        input.userId,
        input.type,
        input.label,
        input.encrypted.ciphertext,
        input.encrypted.iv,
        input.encrypted.authTag,
        input.encrypted.keyVersion,
        now,
      )
      .run();
    return {
      id,
      userId: input.userId,
      type: input.type,
      label: input.label,
      secretCiphertext: input.encrypted.ciphertext,
      secretIv: input.encrypted.iv,
      secretTag: input.encrypted.authTag,
      keyVersion: input.encrypted.keyVersion,
      webauthnCounter: 0,
      createdAt: now,
      lastUsedAt: null,
    };
  }

  async getTotpCredential(userId: string): Promise<MfaCredentialRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT * FROM mfa_credentials
         WHERE user_id = ?1 AND type = 'TOTP'
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(userId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      type: 'TOTP',
      label: String(row.label),
      secretCiphertext: String(row.secret_ciphertext),
      secretIv: String(row.secret_iv),
      secretTag: String(row.secret_tag),
      keyVersion: Number(row.key_version),
      webauthnCounter: Number(row.webauthn_counter),
      createdAt: String(row.created_at),
      lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
    };
  }

  async listMfaCredentials(userId: string): Promise<MfaCredentialRecord[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM mfa_credentials WHERE user_id = ?1 ORDER BY created_at DESC')
      .bind(userId)
      .all<Record<string, unknown>>();
    return results.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      type: row.type as 'TOTP' | 'WEBAUTHN',
      label: String(row.label),
      secretCiphertext: String(row.secret_ciphertext),
      secretIv: String(row.secret_iv),
      secretTag: String(row.secret_tag),
      keyVersion: Number(row.key_version),
      webauthnCounter: Number(row.webauthn_counter),
      createdAt: String(row.created_at),
      lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
    }));
  }

  async touchMfaCredential(id: string): Promise<void> {
    await this.db
      .prepare('UPDATE mfa_credentials SET last_used_at = ?1 WHERE id = ?2')
      .bind(new Date().toISOString(), id)
      .run();
  }

  async createEmailVerificationToken(
    userId: string,
    tokenHash: string,
    expiresAt: string,
  ): Promise<AuthTokenRecord> {
    const id = generateId('evt');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)`,
      )
      .bind(id, userId, tokenHash, expiresAt, now)
      .run();
    return { id, userId, tokenHash, expiresAt, consumedAt: null, createdAt: now };
  }

  async consumeEmailVerificationToken(tokenHash: string): Promise<AuthTokenRecord | null> {
    const now = new Date().toISOString();
    const row = await this.db
      .prepare(
        `SELECT * FROM email_verification_tokens
         WHERE token_hash = ?1 AND consumed_at IS NULL AND expires_at > ?2`,
      )
      .bind(tokenHash, now)
      .first<Record<string, unknown>>();
    if (!row) return null;
    await this.db
      .prepare('UPDATE email_verification_tokens SET consumed_at = ?1 WHERE id = ?2')
      .bind(now, String(row.id))
      .run();
    return {
      id: String(row.id),
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      expiresAt: String(row.expires_at),
      consumedAt: now,
      createdAt: String(row.created_at),
    };
  }

  async createPasswordResetToken(
    userId: string,
    tokenHash: string,
    expiresAt: string,
  ): Promise<AuthTokenRecord> {
    const id = generateId('prt');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)`,
      )
      .bind(id, userId, tokenHash, expiresAt, now)
      .run();
    return { id, userId, tokenHash, expiresAt, consumedAt: null, createdAt: now };
  }

  async consumePasswordResetToken(tokenHash: string): Promise<AuthTokenRecord | null> {
    const now = new Date().toISOString();
    const row = await this.db
      .prepare(
        `SELECT * FROM password_reset_tokens
         WHERE token_hash = ?1 AND consumed_at IS NULL AND expires_at > ?2`,
      )
      .bind(tokenHash, now)
      .first<Record<string, unknown>>();
    if (!row) return null;
    await this.db
      .prepare('UPDATE password_reset_tokens SET consumed_at = ?1 WHERE id = ?2')
      .bind(now, String(row.id))
      .run();
    return {
      id: String(row.id),
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      expiresAt: String(row.expires_at),
      consumedAt: now,
      createdAt: String(row.created_at),
    };
  }

  async createWebAuthnChallenge(
    userId: string,
    challenge: string,
    purpose: 'REGISTER' | 'AUTHENTICATE',
    expiresAt: string,
  ): Promise<WebAuthnChallengeRecord> {
    const id = generateId('wac');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO webauthn_challenges (id, user_id, challenge, purpose, expires_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(id, userId, challenge, purpose, expiresAt, now)
      .run();
    return { id, userId, challenge, purpose, expiresAt, consumedAt: null, createdAt: now };
  }

  async consumeWebAuthnChallenge(
    userId: string,
    challenge: string,
  ): Promise<WebAuthnChallengeRecord | null> {
    const now = new Date().toISOString();
    const row = await this.db
      .prepare(
        `SELECT * FROM webauthn_challenges
         WHERE user_id = ?1 AND challenge = ?2 AND consumed_at IS NULL AND expires_at > ?3`,
      )
      .bind(userId, challenge, now)
      .first<Record<string, unknown>>();
    if (!row) return null;
    await this.db
      .prepare('UPDATE webauthn_challenges SET consumed_at = ?1 WHERE id = ?2')
      .bind(now, String(row.id))
      .run();
    return {
      id: String(row.id),
      userId: String(row.user_id),
      challenge: String(row.challenge),
      purpose: row.purpose as 'REGISTER' | 'AUTHENTICATE',
      expiresAt: String(row.expires_at),
      consumedAt: now,
      createdAt: String(row.created_at),
    };
  }

  async appendAuthEvent(event: AuthEventInput): Promise<AuthEventRecord> {
    const id = generateId('aev');
    const now = new Date().toISOString();
    const metadata = event.metadata ?? {};
    await this.db
      .prepare(
        `INSERT INTO auth_events (id, user_id, event_type, ip_masked, approx_location, user_agent, metadata_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        id,
        event.userId,
        event.eventType,
        event.ipMasked,
        event.approxLocation ?? null,
        event.userAgent ?? null,
        JSON.stringify(metadata),
        now,
      )
      .run();
    return {
      id,
      userId: event.userId,
      eventType: event.eventType,
      ipMasked: event.ipMasked,
      approxLocation: event.approxLocation ?? null,
      userAgent: event.userAgent ?? null,
      metadata,
      createdAt: now,
    };
  }

  async listAuthEvents(userId: string, limit: number): Promise<AuthEventRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const { results } = await this.db
      .prepare(
        'SELECT * FROM auth_events WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2',
      )
      .bind(userId, safeLimit)
      .all<Record<string, unknown>>();
    return results.map((row) => {
      let metadata: Record<string, unknown> = {};
      if (row.metadata_json) {
        try {
          metadata = JSON.parse(String(row.metadata_json)) as Record<string, unknown>;
        } catch {
          metadata = {};
        }
      }
      return {
        id: String(row.id),
        userId: row.user_id ? String(row.user_id) : null,
        eventType: row.event_type as AuthEventRecord['eventType'],
        ipMasked: row.ip_masked ? String(row.ip_masked) : null,
        approxLocation: row.approx_location ? String(row.approx_location) : null,
        userAgent: row.user_agent ? String(row.user_agent) : null,
        metadata,
        createdAt: String(row.created_at),
      };
    });
  }

  async listUsers(options?: { query?: string; status?: AccountStatus; limit?: number }): Promise<UserRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, options?.limit ?? 100));
    const where: string[] = [];
    const params: unknown[] = [];
    if (options?.status) {
      params.push(options.status);
      where.push(`status = ?${params.length}`);
    }
    if (options?.query && options.query.trim()) {
      const needle = `%${options.query.trim().toLowerCase()}%`;
      params.push(needle, needle);
      where.push(`(LOWER(email) LIKE ?${params.length - 1} OR LOWER(username) LIKE ?${params.length})`);
    }
    params.push(safeLimit);
    const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const { results } = await this.db
      .prepare(`SELECT * FROM users ${clause} ORDER BY created_at DESC LIMIT ?${params.length}`)
      .bind(...params)
      .all<UserRow>();
    return results.map(mapUserRow);
  }

  async setUserRoles(userId: string, roles: RoleName[]): Promise<void> {
    const unique = Array.from(new Set(roles));
    const now = new Date().toISOString();
    const stmts = [this.db.prepare('DELETE FROM user_roles WHERE user_id = ?1').bind(userId)];
    for (const roleName of unique) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at)
             SELECT ?1, id, ?3, ?4 FROM roles WHERE name = ?2`,
          )
          .bind(userId, roleName, userId, now),
      );
    }
    await this.db.batch(stmts);
  }

  async listRecentAuthEvents(limit: number): Promise<AuthEventRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const { results } = await this.db
      .prepare('SELECT * FROM auth_events ORDER BY created_at DESC LIMIT ?1')
      .bind(safeLimit)
      .all<Record<string, unknown>>();
    return results.map((row) => {
      let metadata: Record<string, unknown> = {};
      if (row.metadata_json) {
        try {
          metadata = JSON.parse(String(row.metadata_json)) as Record<string, unknown>;
        } catch {
          metadata = {};
        }
      }
      return {
        id: String(row.id),
        userId: row.user_id ? String(row.user_id) : null,
        eventType: row.event_type as AuthEventRecord['eventType'],
        ipMasked: row.ip_masked ? String(row.ip_masked) : null,
        approxLocation: row.approx_location ? String(row.approx_location) : null,
        userAgent: row.user_agent ? String(row.user_agent) : null,
        metadata,
        createdAt: String(row.created_at),
      };
    });
  }

  async pruneAuthEventsOlderThan(cutoffIso: string): Promise<number> {
    const res = await this.db
      .prepare('DELETE FROM auth_events WHERE created_at < ?1')
      .bind(cutoffIso)
      .run();
    return res.meta.changes ?? 0;
  }
}

export class MemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();
  private readonly userRoles = new Map<string, RoleName[]>();
  private readonly identities = new Map<string, OAuthIdentityRecord>();
  private readonly oauthStates = new Map<string, OAuthStateRecord>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly mfaCredentials = new Map<string, MfaCredentialRecord>();
  private readonly emailTokens = new Map<string, AuthTokenRecord>();
  private readonly resetTokens = new Map<string, AuthTokenRecord>();
  private readonly webauthnChallenges = new Map<string, WebAuthnChallengeRecord>();
  private readonly authEvents: AuthEventRecord[] = [];

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const emailLower = input.email.toLowerCase();
    for (const existing of this.users.values()) {
      if (existing.email === emailLower || existing.username === input.username) {
        throw conflict('An account with that email or username already exists');
      }
    }
    const now = new Date().toISOString();
    const record: UserRecord = {
      id: generateId('usr'),
      username: input.username,
      email: emailLower,
      passwordHash: input.passwordHash,
      status: 'ACTIVE',
      emailVerifiedAt: input.emailVerifiedAt ?? null,
      mfaEnabled: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      lastLoginIp: null,
      approxLocation: null,
      lastLoginDevice: null,
      lastBrowser: null,
      lastOs: null,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(record.id, record);
    this.userRoles.set(record.id, [input.role]);
    return { ...record };
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const user = this.users.get(id);
    return user ? { ...user } : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const lower = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === lower) return { ...user };
    }
    return null;
  }

  async getUserRoles(userId: string): Promise<RoleName[]> {
    return [...(this.userRoles.get(userId) ?? [])];
  }

  async updateUserLoginFailure(
    userId: string,
    attempts: number,
    lockedUntil: string | null,
  ): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    user.failedLoginAttempts = attempts;
    user.lockedUntil = lockedUntil;
    user.updatedAt = new Date().toISOString();
  }

  async updateUserLoginSuccess(
    userId: string,
    info: { ipMasked: string | null; deviceLabel: string; browser: string; os: string },
  ): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    const now = new Date().toISOString();
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.lastLoginAt = now;
    user.lastLoginIp = info.ipMasked;
    user.lastLoginDevice = info.deviceLabel;
    user.lastBrowser = info.browser;
    user.lastOs = info.os;
    user.updatedAt = now;
  }

  async setUserEmailVerified(userId: string, verifiedAt: string): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    user.emailVerifiedAt = verifiedAt;
    user.updatedAt = verifiedAt;
  }

  async setUserPasswordHash(userId: string, passwordHash: string): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    user.passwordHash = passwordHash;
    user.updatedAt = new Date().toISOString();
  }

  async setUserMfaEnabled(userId: string, enabled: boolean): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    user.mfaEnabled = enabled;
    user.updatedAt = new Date().toISOString();
  }

  async setUserStatus(userId: string, status: AccountStatus): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    user.status = status;
    user.updatedAt = new Date().toISOString();
  }

  async createOAuthIdentity(input: {
    userId: string;
    provider: OAuthProvider;
    providerSubject: string;
    providerEmail: string | null;
  }): Promise<OAuthIdentityRecord> {
    const record: OAuthIdentityRecord = {
      id: generateId('oid'),
      userId: input.userId,
      provider: input.provider,
      providerSubject: input.providerSubject,
      providerEmail: input.providerEmail,
      linkedAt: new Date().toISOString(),
    };
    this.identities.set(record.id, record);
    return { ...record };
  }

  async getOAuthIdentity(
    provider: OAuthProvider,
    providerSubject: string,
  ): Promise<OAuthIdentityRecord | null> {
    for (const identity of this.identities.values()) {
      if (identity.provider === provider && identity.providerSubject === providerSubject) {
        return { ...identity };
      }
    }
    return null;
  }

  async listOAuthIdentities(userId: string): Promise<OAuthIdentityRecord[]> {
    return Array.from(this.identities.values())
      .filter((i) => i.userId === userId)
      .map((i) => ({ ...i }));
  }

  async deleteOAuthIdentity(userId: string, provider: OAuthProvider): Promise<boolean> {
    for (const [id, identity] of this.identities) {
      if (identity.userId === userId && identity.provider === provider) {
        this.identities.delete(id);
        return true;
      }
    }
    return false;
  }

  async saveOAuthState(record: OAuthStateRecord): Promise<void> {
    if (this.oauthStates.size > 1000) {
      const nowIso = new Date().toISOString();
      for (const [k, v] of this.oauthStates) {
        if (v.expiresAt <= nowIso) this.oauthStates.delete(k);
      }
    }
    this.oauthStates.set(record.state, { ...record });
  }

  async consumeOAuthState(state: string): Promise<OAuthStateRecord | null> {
    const record = this.oauthStates.get(state);
    if (!record) return null;
    this.oauthStates.delete(state);
    return { ...record };
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const record: SessionRecord = {
      id: generateId('ses'),
      userId: input.userId,
      tokenHash: input.tokenHash,
      audience: input.audience,
      deviceLabel: input.deviceLabel,
      ipHash: input.ipHash,
      approxLocation: input.approxLocation,
      mfaVerified: input.mfaVerified,
      stepUpUntil: input.stepUpUntil,
      expiresAt: input.expiresAt,
      revokedAt: null,
      revokedBy: null,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(record.id, record);
    return { ...record };
  }

  async getSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    for (const session of this.sessions.values()) {
      if (session.tokenHash === tokenHash) return { ...session };
    }
    return null;
  }

  async listActiveSessions(userId: string): Promise<SessionRecord[]> {
    const now = new Date().toISOString();
    return Array.from(this.sessions.values())
      .filter((s) => s.userId === userId && s.revokedAt === null && s.expiresAt > now)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...s }));
  }

  async revokeSession(sessionId: string, revokedBy: string): Promise<boolean> {
    const session = this.sessions.get(sessionId);
    if (!session || session.revokedAt !== null) return false;
    session.revokedAt = new Date().toISOString();
    session.revokedBy = revokedBy;
    return true;
  }

  async revokeAllUserSessions(
    userId: string,
    revokedBy: string,
    exceptSessionId?: string,
  ): Promise<number> {
    const now = new Date().toISOString();
    let count = 0;
    for (const session of this.sessions.values()) {
      if (
        session.userId === userId &&
        session.revokedAt === null &&
        session.id !== exceptSessionId
      ) {
        session.revokedAt = now;
        session.revokedBy = revokedBy;
        count += 1;
      }
    }
    return count;
  }

  async updateSessionMfa(
    sessionId: string,
    mfaVerified: boolean,
    stepUpUntil: string | null,
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.mfaVerified = mfaVerified;
    session.stepUpUntil = stepUpUntil;
  }

  async createMfaCredential(input: {
    userId: string;
    type: 'TOTP' | 'WEBAUTHN';
    label: string;
    encrypted: EncryptedCodePayload;
  }): Promise<MfaCredentialRecord> {
    const record: MfaCredentialRecord = {
      id: generateId('mfa'),
      userId: input.userId,
      type: input.type,
      label: input.label,
      secretCiphertext: input.encrypted.ciphertext,
      secretIv: input.encrypted.iv,
      secretTag: input.encrypted.authTag,
      keyVersion: input.encrypted.keyVersion,
      webauthnCounter: 0,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    this.mfaCredentials.set(record.id, record);
    return { ...record };
  }

  async getTotpCredential(userId: string): Promise<MfaCredentialRecord | null> {
    const list = Array.from(this.mfaCredentials.values())
      .filter((c) => c.userId === userId && c.type === 'TOTP')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list[0] ? { ...list[0] } : null;
  }

  async listMfaCredentials(userId: string): Promise<MfaCredentialRecord[]> {
    return Array.from(this.mfaCredentials.values())
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((c) => ({ ...c }));
  }

  async touchMfaCredential(id: string): Promise<void> {
    const cred = this.mfaCredentials.get(id);
    if (cred) cred.lastUsedAt = new Date().toISOString();
  }

  async createEmailVerificationToken(
    userId: string,
    tokenHash: string,
    expiresAt: string,
  ): Promise<AuthTokenRecord> {
    const record: AuthTokenRecord = {
      id: generateId('evt'),
      userId,
      tokenHash,
      expiresAt,
      consumedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.emailTokens.set(tokenHash, record);
    return { ...record };
  }

  async consumeEmailVerificationToken(tokenHash: string): Promise<AuthTokenRecord | null> {
    const record = this.emailTokens.get(tokenHash);
    if (!record || record.consumedAt || record.expiresAt <= new Date().toISOString()) {
      return null;
    }
    record.consumedAt = new Date().toISOString();
    return { ...record };
  }

  async createPasswordResetToken(
    userId: string,
    tokenHash: string,
    expiresAt: string,
  ): Promise<AuthTokenRecord> {
    const record: AuthTokenRecord = {
      id: generateId('prt'),
      userId,
      tokenHash,
      expiresAt,
      consumedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.resetTokens.set(tokenHash, record);
    return { ...record };
  }

  async consumePasswordResetToken(tokenHash: string): Promise<AuthTokenRecord | null> {
    const record = this.resetTokens.get(tokenHash);
    if (!record || record.consumedAt || record.expiresAt <= new Date().toISOString()) {
      return null;
    }
    record.consumedAt = new Date().toISOString();
    return { ...record };
  }

  async createWebAuthnChallenge(
    userId: string,
    challenge: string,
    purpose: 'REGISTER' | 'AUTHENTICATE',
    expiresAt: string,
  ): Promise<WebAuthnChallengeRecord> {
    const record: WebAuthnChallengeRecord = {
      id: generateId('wac'),
      userId,
      challenge,
      purpose,
      expiresAt,
      consumedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.webauthnChallenges.set(`${userId}:${challenge}`, record);
    return { ...record };
  }

  async consumeWebAuthnChallenge(
    userId: string,
    challenge: string,
  ): Promise<WebAuthnChallengeRecord | null> {
    const record = this.webauthnChallenges.get(`${userId}:${challenge}`);
    if (!record || record.consumedAt || record.expiresAt <= new Date().toISOString()) {
      return null;
    }
    record.consumedAt = new Date().toISOString();
    return { ...record };
  }

  async appendAuthEvent(event: AuthEventInput): Promise<AuthEventRecord> {
    const record: AuthEventRecord = {
      id: generateId('aev'),
      userId: event.userId,
      eventType: event.eventType,
      ipMasked: event.ipMasked,
      approxLocation: event.approxLocation ?? null,
      userAgent: event.userAgent ?? null,
      metadata: { ...(event.metadata ?? {}) },
      createdAt: new Date().toISOString(),
    };
    this.authEvents.unshift(record);
    if (this.authEvents.length > 2000) this.authEvents.length = 2000;
    return record;
  }

  async listAuthEvents(userId: string, limit: number): Promise<AuthEventRecord[]> {
    return this.authEvents
      .filter((e) => e.userId === userId)
      .slice(0, Math.max(1, Math.min(200, limit)))
      .map((e) => ({ ...e }));
  }

  async listUsers(options?: { query?: string; status?: AccountStatus; limit?: number }): Promise<UserRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, options?.limit ?? 100));
    const q = options?.query?.trim().toLowerCase() ?? '';
    return Array.from(this.users.values())
      .filter((u) => {
        if (options?.status && u.status !== options.status) return false;
        if (q && !u.email.toLowerCase().includes(q) && !u.username.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, safeLimit)
      .map((u) => ({ ...u }));
  }

  async setUserRoles(userId: string, roles: RoleName[]): Promise<void> {
    if (!this.users.has(userId)) return;
    this.userRoles.set(userId, Array.from(new Set(roles)));
  }

  async listRecentAuthEvents(limit: number): Promise<AuthEventRecord[]> {
    return this.authEvents
      .slice(0, Math.max(1, Math.min(200, limit)))
      .map((e) => ({ ...e }));
  }

  async pruneAuthEventsOlderThan(cutoffIso: string): Promise<number> {
    const before = this.authEvents.length;
    for (let i = this.authEvents.length - 1; i >= 0; i -= 1) {
      if (this.authEvents[i].createdAt < cutoffIso) {
        this.authEvents.splice(i, 1);
      }
    }
    return before - this.authEvents.length;
  }
}
