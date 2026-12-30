/**
 * One-time CLI helper to grant, check, or revoke Firebase Custom Claims
 * for authorized Cloud Admin Console administrators.
 *
 * Usage:
 *   npm install --no-save firebase-admin
 *   node scripts/set-admin-claim.mjs grant  <email> [role] --key <serviceAccountKey.json>
 *   node scripts/set-admin-claim.mjs check  <email>        --key <serviceAccountKey.json>
 *   node scripts/set-admin-claim.mjs revoke <email>        --key <serviceAccountKey.json>
 *
 * You can also set GOOGLE_APPLICATION_CREDENTIALS instead of passing --key.
 * Valid roles: master_admin (default), super_admin, admin, license_manager, support_admin
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const VALID_ROLES = new Set([
  'master_admin',
  'super_admin',
  'admin',
  'license_manager',
  'support_admin',
]);

function parseArgs(argv) {
  const positional = [];
  let keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || '';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--key' || arg === '-k') {
      keyPath = argv[i + 1] || '';
      i++;
    } else if (arg.startsWith('--key=')) {
      keyPath = arg.slice('--key='.length);
    } else {
      positional.push(arg);
    }
  }

  return {
    action: (positional[0] || '').toLowerCase(),
    email: (positional[1] || '').trim(),
    role: (positional[2] || 'master_admin').trim(),
    keyPath: keyPath.trim(),
  };
}

function printUsage() {
  console.log(`
Usage:
  node scripts/set-admin-claim.mjs grant  <email> [role] --key <serviceAccountKey.json>
  node scripts/set-admin-claim.mjs check  <email>        --key <serviceAccountKey.json>
  node scripts/set-admin-claim.mjs revoke <email>        --key <serviceAccountKey.json>

Roles: master_admin (default), super_admin, admin, license_manager, support_admin
`);
}

async function main() {
  const { action, email, role, keyPath } = parseArgs(process.argv.slice(2));

  if (!['grant', 'check', 'revoke'].includes(action) || !email) {
    printUsage();
    process.exit(1);
  }

  if (action === 'grant' && !VALID_ROLES.has(role)) {
    console.error(`Invalid role "${role}". Allowed: ${Array.from(VALID_ROLES).join(', ')}`);
    process.exit(1);
  }

  let initializeApp;
  let cert;
  let getAuth;
  try {
    ({ initializeApp, cert } = require('firebase-admin/app'));
    ({ getAuth } = require('firebase-admin/auth'));
  } catch {
    console.error('firebase-admin is not installed. Run:\n  npm install --no-save firebase-admin');
    process.exit(1);
  }

  if (!keyPath) {
    console.error('Missing service account key. Pass --key <path/to/serviceAccountKey.json> or set GOOGLE_APPLICATION_CREDENTIALS.');
    process.exit(1);
  }

  const resolvedKeyPath = path.resolve(keyPath);
  if (!fs.existsSync(resolvedKeyPath)) {
    console.error(`Service account key file not found: ${resolvedKeyPath}`);
    process.exit(1);
  }

  const serviceAccount = JSON.parse(fs.readFileSync(resolvedKeyPath, 'utf8'));
  initializeApp({
    credential: cert(serviceAccount),
  });

  const auth = getAuth();
  const user = await auth.getUserByEmail(email);

  if (action === 'check') {
    console.log(`User: ${user.email} (uid: ${user.uid})`);
    console.log('Custom claims:', user.customClaims || {});
    process.exit(0);
  }

  if (action === 'grant') {
    const existing = user.customClaims || {};
    const nextClaims = {
      ...existing,
      admin: true,
      role,
    };
    await auth.setCustomUserClaims(user.uid, nextClaims);
    console.log(`Granted Cloud Admin Console access to ${user.email} (uid: ${user.uid}) with role="${role}".`);
    console.log('Next step: Sign out and sign back in to the Cloud Admin Console so your JWT refreshes.');
    process.exit(0);
  }

  if (action === 'revoke') {
    const existing = { ...(user.customClaims || {}) };
    delete existing.admin;
    delete existing.role;
    await auth.setCustomUserClaims(user.uid, Object.keys(existing).length ? existing : null);
    await auth.revokeRefreshTokens(user.uid);
    console.log(`Revoked Cloud Admin Console access for ${user.email} (uid: ${user.uid}).`);
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('Error:', err?.message || err);
  process.exit(1);
});
