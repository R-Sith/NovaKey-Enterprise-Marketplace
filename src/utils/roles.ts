/**
 * Shared client-side role helpers mirroring the API's RBAC staff roles.
 * Backend endpoints still enforce authoritative RBAC & MFA checks.
 */

export const STAFF_ROLES = [
  'SUPER_ADMIN',
  'SECURITY_ADMIN',
  'PRODUCT_ADMIN',
  'ORDER_ADMIN',
  'FINANCE_ADMIN',
  'CUSTOMER_SUPPORT',
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export interface SignedInUser {
  username: string;
  email: string;
  roles?: string[];
}

export function hasStaffAccess(roles?: readonly string[] | null): boolean {
  if (!roles || roles.length === 0) return false;
  return roles.some((role) => (STAFF_ROLES as readonly string[]).includes(role));
}

export function isSuperAdmin(roles?: readonly string[] | null): boolean {
  return Boolean(roles && roles.includes('SUPER_ADMIN'));
}
