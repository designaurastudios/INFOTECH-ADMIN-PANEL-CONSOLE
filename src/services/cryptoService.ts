import { auth } from '../config/firebase';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface SignedV2LicensePayload {
  version: number;
  productId: string;
  licenseId: string;
  uniqueCode: string;
  clinicName: string;
  machineId: string;
  installId?: string;
  planType: 'LIFETIME' | 'TRIAL';
  issuedAt: string;
  expiresAt: string | null;
}

/**
 * Generates a cryptographically random 10-character uppercase alphanumeric code
 * (omitting ambiguous characters 0/O and 1/I).
 */
export function generateUniqueCode10(): string {
  const bytes = new Uint8Array(10);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 10; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

/**
 * Derive productId (e.g. DHMS, AYUR, HOME, MFMS) from software category or Machine ID.
 */
export function deriveProductId(category?: string, machineId?: string): string {
  const cat = (category || '').trim().toUpperCase();
  const mid = (machineId || '').trim().toUpperCase();

  if (cat.includes('DENTAL') || mid.startsWith('DHMS-')) return 'DHMS';
  if (cat.includes('MEDFLOW') || mid.startsWith('MFMS-')) return 'MFMS';
  if (cat.includes('AYUR') || mid.startsWith('AYUR-')) return 'AYUR';
  if (cat.includes('HOMEOPATH') || mid.startsWith('HOME-')) return 'HOME';

  const midPrefixMatch = mid.match(/^([A-Z0-9]{2,10})-/);
  if (midPrefixMatch) return midPrefixMatch[1];

  const catPrefix = cat.replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return catPrefix || 'DHMS';
}

/**
 * Legacy prefix helper kept for backward compatibility with existing UI/decoders.
 */
export function getLicensePrefix(category?: string, machineId?: string): string {
  const productId = deriveProductId(category, machineId);
  if (productId === 'MFMS') return 'MEDFLOW-LIC';
  return `${productId}-LIC`;
}

/**
 * Request an Ed25519-signed V2 license key from the trusted backend signing endpoint (/api/licenses/issue).
 * Private signing keys NEVER exist in this React frontend bundle.
 */
export async function issueSignedV2License(params: {
  productId: string;
  clinicName: string;
  machineId: string;
  installId?: string;
  uniqueCode: string;
  planType: 'LIFETIME' | 'TRIAL';
  issuedAt: string;
  expiresAt: string | null;
}): Promise<{ licenseKey: string; payload: SignedV2LicensePayload }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Administrator authentication is required to issue a signed license.');
  }
  const idToken = await user.getIdToken();
  const signerUrl = import.meta.env.VITE_LICENSE_SIGNER_URL || '/api/licenses/issue';

  let response: Response;
  try {
    response = await fetch(signerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error(
      `Unable to reach the trusted Ed25519 signing endpoint (${signerUrl}). Deploy /api/licenses/issue with LICENSE_ED25519_PRIVATE_KEY or issue the key via scripts/generate_license.js.`
    );
  }

  const raw = await response.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      `Trusted signing endpoint (${signerUrl}) returned HTTP ${response.status} (non-JSON). Ensure the serverless signing API is deployed.`
    );
  }

  if (!response.ok || !parsed?.licenseKey) {
    throw new Error(parsed?.error || `Failed to sign license (HTTP ${response.status}).`);
  }

  return {
    licenseKey: parsed.licenseKey,
    payload: parsed.payload,
  };
}

/**
 * Decode a signed V2 or legacy V1 license key's payload without verifying signature.
 */
export function decodeLicensePayload(licenseKey: string): {
  clinicName: string;
  machineId: string;
  planType: 'LIFETIME' | 'TRIAL';
  issuedAt: string;
  uniqueCode?: string;
  productId?: string;
  version?: number;
} | null {
  try {
    const parts = licenseKey.trim().split('.');
    if (parts.length !== 3 || (!parts[0].endsWith('-V2') && !parts[0].endsWith('-LIC'))) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}
