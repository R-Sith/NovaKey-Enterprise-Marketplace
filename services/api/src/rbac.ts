/**
 * Role-Based Access Control (RBAC) policy engine.
 * Every protected API route enforces explicit server-side permission checks,
 * mandatory MFA for staff roles, and step-up verification for sensitive operations.
 */

import { AppError, forbidden, unauthorized } from './errors';
import type { AuthContext, Permission, RoleName } from './types';

export const STAFF_ROLES: ReadonlySet<RoleName> = new Set([
  'SUPER_ADMIN',
  'SECURITY_ADMIN',
  'PRODUCT_ADMIN',
  'ORDER_ADMIN',
  'FINANCE_ADMIN',
  'CUSTOMER_SUPPORT',
]);

export const ROLE_PERMISSIONS: Record<RoleName, readonly Permission[]> = {
  SUPER_ADMIN: [
    'store:read',
    'customer:self',
    'orders:create',
    'orders:read_self',
    'orders:read_all',
    'orders:refund',
    'catalog:manage',
    'codes:import',
    'codes:read_metadata',
    'codes:revoke',
    'payments:reconcile',
    'wallet:adjust',
    'reseller:manage',
    'support:manage',
    'security:read_users',
    'security:manage_accounts',
    'security:revoke_sessions',
    'security:retention',
    'builder:draft',
    'builder:publish',
    'builder:publish_custom_js',
    'staff:manage',
    'audit:read',
    'ai:security_audit',
  ],
  SECURITY_ADMIN: [
    'store:read',
    'customer:self',
    'security:read_users',
    'security:manage_accounts',
    'security:revoke_sessions',
    'security:retention',
    'audit:read',
    'ai:security_audit',
  ],
  PRODUCT_ADMIN: [
    'store:read',
    'customer:self',
    'catalog:manage',
    'codes:import',
    'codes:read_metadata',
    'codes:revoke',
    'builder:draft',
    'builder:publish',
    'reseller:manage',
  ],
  ORDER_ADMIN: [
    'store:read',
    'customer:self',
    'orders:read_all',
    'codes:read_metadata',
    'support:manage',
  ],
  FINANCE_ADMIN: [
    'store:read',
    'customer:self',
    'orders:read_all',
    'orders:refund',
    'payments:reconcile',
    'wallet:adjust',
    'audit:read',
  ],
  CUSTOMER_SUPPORT: [
    'store:read',
    'customer:self',
    'orders:read_all',
    'support:manage',
  ],
  RESELLER: [
    'store:read',
    'customer:self',
    'orders:create',
    'orders:read_self',
    'reseller:use_api',
  ],
  CUSTOMER: [
    'store:read',
    'customer:self',
    'orders:create',
    'orders:read_self',
  ],
};

export function resolvePermissions(roles: readonly RoleName[]): Set<Permission> {
  const perms = new Set<Permission>();
  for (const role of roles) {
    const list = ROLE_PERMISSIONS[role];
    if (list) {
      for (const perm of list) {
        perms.add(perm);
      }
    }
  }
  return perms;
}

export function isStaff(roles: readonly RoleName[]): boolean {
  return roles.some((role) => STAFF_ROLES.has(role));
}

export function requireAuth(auth: AuthContext | null): AuthContext {
  if (!auth) {
    throw unauthorized('Authentication required');
  }
  return auth;
}

export function requirePermission(
  auth: AuthContext | null,
  permission: Permission,
  options?: { requireMfa?: boolean; requireStepUp?: boolean },
): AuthContext {
  const verified = requireAuth(auth);

  if (!verified.permissions.has(permission)) {
    throw forbidden(`Missing required permission: ${permission}`);
  }

  const mfaNeeded = options?.requireMfa ?? isStaff(verified.roles);
  if (mfaNeeded && !verified.mfaVerified) {
    throw new AppError(403, 'MFA_REQUIRED', 'Multi-factor authentication is required for this operation');
  }

  if (options?.requireStepUp) {
    const validStepUp =
      verified.stepUpUntil !== null && Date.parse(verified.stepUpUntil) > Date.now();
    if (!validStepUp) {
      throw new AppError(
        403,
        'STEP_UP_REQUIRED',
        'Recent step-up authentication is required for this sensitive action',
      );
    }
  }

  return verified;
}
