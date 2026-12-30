import crypto from 'crypto';

interface IssueLicenseRequest {
  productId?: string;
  clinicName?: string;
  machineId?: string;
  installId?: string;
  uniqueCode?: string;
  planType?: 'TRIAL' | 'LIFETIME';
  issuedAt?: string;
  expiresAt?: string | null;
}

const CODE_REGEX = /^[A-Z0-9]{10}$/;

function getPrivateKeyPem(): string {
  let raw = (process.env.LICENSE_ED25519_PRIVATE_KEY || '').trim();
  if (!raw) {
    throw new Error('LICENSE_ED25519_PRIVATE_KEY is not configured on the signing server.');
  }
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim();
  }
  raw = raw.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');

  const match = raw.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/);
  if (match) {
    const label = match[1];
    const body = match[2].replace(/\s+/g, '');
    const lines = body.match(/.{1,64}/g) || [body];
    return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
  }

  return raw;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; email?: string }> {
  const apiKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '';
  if (!apiKey) {
    throw new Error('FIREBASE_API_KEY is not configured on the signing server.');
  }

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );

  if (!res.ok) {
    throw new Error('Invalid or expired Firebase ID token.');
  }

  const data = (await res.json()) as {
    users?: Array<{ localId?: string; email?: string; providerUserInfo?: Array<{ providerId?: string }> }>;
  };
  const user = data?.users?.[0];
  if (!user?.localId) {
    throw new Error('Firebase user not found.');
  }
  // Reject anonymous accounts
  if (!user.email && (!user.providerUserInfo || user.providerUserInfo.length === 0)) {
    throw new Error('Anonymous accounts are not authorized to issue licenses.');
  }

  const allowedEmails = (process.env.ADMIN_ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allowedEmails.length > 0 && (!user.email || !allowedEmails.includes(user.email.toLowerCase()))) {
    throw new Error('Administrator email is not in ADMIN_ALLOWED_EMAILS.');
  }

  return { uid: user.localId, email: user.email };
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const authHeader = String(req.headers?.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer authentication token.' });
      return;
    }
    const idToken = authHeader.slice(7).trim();
    await verifyFirebaseIdToken(idToken);

    const body: IssueLicenseRequest = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const productId = String(body.productId || 'DHMS').trim().toUpperCase();
    const clinicName = String(body.clinicName || '').trim();
    const machineId = String(body.machineId || '').trim().toUpperCase();
    const installId = body.installId ? String(body.installId).trim() : undefined;
    const uniqueCode = String(body.uniqueCode || '').trim().toUpperCase();
    const planType: 'TRIAL' | 'LIFETIME' = body.planType === 'TRIAL' ? 'TRIAL' : 'LIFETIME';

    if (!clinicName || !machineId) {
      res.status(400).json({ error: 'clinicName and machineId are required.' });
      return;
    }
    if (!CODE_REGEX.test(uniqueCode)) {
      res.status(400).json({ error: 'uniqueCode must be a 10-character uppercase alphanumeric string.' });
      return;
    }

    const issuedAt = body.issuedAt ? String(body.issuedAt) : new Date().toISOString();
    let expiresAt: string | null = null;
    if (planType === 'TRIAL') {
      expiresAt = body.expiresAt
        ? String(body.expiresAt)
        : new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
    }

    const licenseId = `LIC-${crypto.randomUUID().toUpperCase()}`;
    const payload = {
      version: 2,
      productId,
      licenseId,
      uniqueCode,
      clinicName,
      machineId,
      ...(installId ? { installId } : {}),
      planType,
      issuedAt,
      expiresAt,
    };

    const base64Payload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const privateKeyPem = getPrivateKeyPem();
    const signature = crypto.sign(null, Buffer.from(base64Payload, 'utf8'), privateKeyPem).toString('base64url');
    const licenseKey = `${productId}-V2.${base64Payload}.${signature}`;

    res.status(200).json({
      licenseKey,
      payload,
    });
  } catch (err: any) {
    res.status(403).json({
      error: err?.message || 'Failed to issue Ed25519 license key.',
    });
  }
}
