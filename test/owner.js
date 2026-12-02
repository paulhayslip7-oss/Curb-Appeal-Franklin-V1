// Test helper: an owner who already finished the one-time password setup,
// so tests can sign in with ADMIN_PASSWORD's value as their own password.
import { hashPassword } from '../src/auth.js';

export async function ownerAlreadySetUp(store, email = 'owner@example.com', password = 'owner-password-1') {
  await store.set('security/admin', {
    sessionVersion: 1, passwordHash: await hashPassword(password), passwordEmail: email, passwordChangedAt: null,
    totp: { enabled: false, secret: null, pending: null, lastStep: 0 }, resets: [],
  });
  return store;
}
