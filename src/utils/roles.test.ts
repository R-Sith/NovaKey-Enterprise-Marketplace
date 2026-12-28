import assert from 'node:assert/strict';
import test from 'node:test';
import { STAFF_ROLES, hasStaffAccess, isSuperAdmin } from './roles.ts';

test('guests and regular customers do not have staff access', () => {
  assert.equal(hasStaffAccess(undefined), false);
  assert.equal(hasStaffAccess(null), false);
  assert.equal(hasStaffAccess([]), false);
  assert.equal(hasStaffAccess(['CUSTOMER']), false);
  assert.equal(hasStaffAccess(['RESELLER']), false);
  assert.equal(hasStaffAccess(['CUSTOMER', 'RESELLER']), false);
});

test('every staff role grants staff access', () => {
  for (const role of STAFF_ROLES) {
    assert.equal(hasStaffAccess([role]), true, `Expected ${role} to have staff access`);
  }
  assert.equal(hasStaffAccess(['CUSTOMER', 'ORDER_ADMIN']), true);
});

test('isSuperAdmin strictly matches SUPER_ADMIN', () => {
  assert.equal(isSuperAdmin(['SUPER_ADMIN']), true);
  assert.equal(isSuperAdmin(['CUSTOMER', 'SUPER_ADMIN']), true);
  assert.equal(isSuperAdmin(['SECURITY_ADMIN']), false);
  assert.equal(isSuperAdmin(['CUSTOMER']), false);
  assert.equal(isSuperAdmin(null), false);
});
