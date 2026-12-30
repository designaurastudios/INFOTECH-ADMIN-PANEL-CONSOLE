import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserSessionPersistence,
  User as FirebaseUser,
  IdTokenResult,
} from 'firebase/auth';
import { auth } from '../config/firebase';

export type AdminRole = 'master_admin' | 'super_admin' | 'admin' | 'license_manager' | 'support_admin';

export interface AdminUser {
  uid: string;
  email: string;
  role: AdminRole;
  isAuthorizedAdmin: boolean;
  jwtToken: string;
  tokenExpiresAt: number;
  authTime: number;
  isFirebaseUser: boolean;
}

const SENSITIVE_LOCAL_STORAGE_KEYS = [
  'dental_hms_admin_clinics_cache',
  'dental_hms_admin_categories_cache',
  'dental_hms_invoices_cache',
  'dental_hms_invoice_seller_cache',
  'dental_hms_admin_expenses_cache',
];

function clearSensitiveLocalCaches(): void {
  try {
    for (const key of SENSITIVE_LOCAL_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

function verifyAdminAuthorization(
  tokenResult: IdTokenResult,
  user: FirebaseUser
): { ok: boolean; role: AdminRole } {
  // Reject anonymous clinic auth sessions unconditionally
  if (user.isAnonymous || tokenResult.signInProvider === 'anonymous') {
    return { ok: false, role: 'master_admin' };
  }

  const claims = tokenResult.claims || {};
  const hasAdminClaim =
    claims.admin === true ||
    claims.role === 'super_admin' ||
    claims.role === 'master_admin' ||
    claims.role === 'admin';

  if (!hasAdminClaim) {
    return { ok: false, role: 'master_admin' };
  }

  // Optional secondary email allowlist
  const allowedRaw = String(import.meta.env.VITE_ADMIN_ALLOWED_EMAILS || '').trim();
  if (allowedRaw) {
    const allowedSet = new Set(
      allowedRaw.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
    );
    if (!user.email || !allowedSet.has(user.email.toLowerCase())) {
      return { ok: false, role: 'master_admin' };
    }
  }

  const role = (typeof claims.role === 'string' && claims.role ? claims.role : 'master_admin') as AdminRole;
  return { ok: true, role };
}

// In-memory cache for the validated JWT session
let currentJwtToken: string | null = null;
let currentClaims: IdTokenResult | null = null;
let inactivityTimer: ReturnType<typeof setTimeout> | null = null;

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes session idle limit
const MAX_SESSION_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours absolute max session
const LAST_ACTIVITY_KEY = 'medimax_admin_last_activity';
const SESSION_MARKER_KEY = 'medimax_admin_session_active';

// Enforce tab-scoped session persistence immediately so closing the tab/browser logs out
setPersistence(auth, browserSessionPersistence).catch(() => {});

function touchActivity(): void {
  try {
    sessionStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

function isSessionTimedOut(): boolean {
  try {
    const raw = sessionStorage.getItem(LAST_ACTIVITY_KEY);
    if (!raw) return false;
    const last = Number(raw);
    return Number.isFinite(last) && Date.now() - last > INACTIVITY_TIMEOUT_MS;
  } catch {
    return false;
  }
}

export const authService = {
  /**
   * Login as Administrator via Google Firebase Auth with tab-scoped session persistence & JWT verification
   */
  login: async (email: string, pass: string): Promise<AdminUser> => {
    try {
      await setPersistence(auth, browserSessionPersistence);
      // Set tab-scoped session markers BEFORE signInWithEmailAndPassword so
      // onAuthStateChanged does not race and immediately sign the user back out.
      try {
        sessionStorage.setItem(SESSION_MARKER_KEY, '1');
      } catch {
        // ignore
      }
      touchActivity();

      const cred = await signInWithEmailAndPassword(auth, email.trim(), pass);

      // 1. Acquire cryptographically signed JWT ID Token & verify explicit admin claim
      const jwtToken = await cred.user.getIdToken(true);
      const tokenResult = await cred.user.getIdTokenResult();
      const authz = verifyAdminAuthorization(tokenResult, cred.user);

      if (!authz.ok) {
        await authService.logout();
        throw new Error('Access denied: this account is not authorized as a Cloud Console administrator.');
      }

      currentJwtToken = jwtToken;
      currentClaims = tokenResult;

      const expMs = Date.parse(tokenResult.expirationTime) || (Date.now() + 3600 * 1000);
      const authTimeMs = Date.parse(tokenResult.authTime) || Date.now();

      touchActivity();
      authService.resetInactivityTimer();

      return {
        uid: cred.user.uid,
        email: cred.user.email || email,
        role: authz.role,
        isAuthorizedAdmin: true,
        jwtToken,
        tokenExpiresAt: expMs,
        authTime: authTimeMs,
        isFirebaseUser: true,
      };
    } catch (err: any) {
      try {
        sessionStorage.removeItem(SESSION_MARKER_KEY);
        sessionStorage.removeItem(LAST_ACTIVITY_KEY);
      } catch {
        // ignore
      }
      const code = err.code || '';
      if (
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential'
      ) {
        throw new Error('Invalid administrator email or password.');
      } else if (code === 'auth/too-many-requests') {
        throw new Error('Access temporarily blocked due to multiple failed login attempts. Please try again later.');
      } else if (code === 'auth/network-request-failed') {
        throw new Error('Network error. Please check your internet connection.');
      }
      throw new Error(err.message || 'Firebase authentication failed.');
    }
  },

  /**
   * Listen to Firebase auth state changes with cryptographic JWT token verification
   */
  checkAuth: (callback: (user: AdminUser | null) => void): (() => void) => {
    return onAuthStateChanged(auth, async (user: FirebaseUser | null) => {
      if (user) {
        try {
          // Verify and refresh JWT ID Token + explicit admin claim
          const jwtToken = await user.getIdToken();
          const tokenResult = await user.getIdTokenResult();
          const authz = verifyAdminAuthorization(tokenResult, user);

          if (!authz.ok) {
            await authService.logout();
            callback(null);
            return;
          }

          currentJwtToken = jwtToken;
          currentClaims = tokenResult;

          const expMs = Date.parse(tokenResult.expirationTime) || (Date.now() + 3600 * 1000);
          const authTimeMs = Date.parse(tokenResult.authTime) || Date.now();

          // Enforce tab-scoped session: if sessionStorage marker is missing (new tab/reopened browser)
          // or session exceeded idle/max age, force immediate sign out
          let hasTabSession = false;
          try {
            hasTabSession = sessionStorage.getItem(SESSION_MARKER_KEY) === '1';
          } catch {
            hasTabSession = false;
          }

          if (
            !hasTabSession ||
            expMs < Date.now() ||
            Date.now() - authTimeMs > MAX_SESSION_AGE_MS ||
            isSessionTimedOut()
          ) {
            await authService.logout();
            callback(null);
            return;
          }

          touchActivity();
          authService.resetInactivityTimer();

          callback({
            uid: user.uid,
            email: user.email || 'Admin',
            role: authz.role,
            isAuthorizedAdmin: true,
            jwtToken,
            tokenExpiresAt: expMs,
            authTime: authTimeMs,
            isFirebaseUser: true,
          });
        } catch {
          callback(null);
        }
      } else {
        currentJwtToken = null;
        currentClaims = null;
        authService.clearInactivityTimer();
        callback(null);
      }
    });
  },

  /**
   * Get the current valid JWT ID Token for authorized requests
   */
  getJwtToken: async (): Promise<string | null> => {
    if (auth.currentUser) {
      currentJwtToken = await auth.currentUser.getIdToken();
      return currentJwtToken;
    }
    return currentJwtToken;
  },

  /**
   * Reset session idle timeout on admin activity
   */
  resetInactivityTimer: () => {
    touchActivity();
    authService.clearInactivityTimer();
    inactivityTimer = setTimeout(() => {
      authService.logout().catch(() => {});
    }, INACTIVITY_TIMEOUT_MS);
  },

  /**
   * Verify if idle timeout elapsed (used when tab regains focus/visibility)
   */
  checkIdleTimeout: async (): Promise<boolean> => {
    if (isSessionTimedOut()) {
      await authService.logout();
      return true;
    }
    return false;
  },

  /**
   * Clear active idle timer
   */
  clearInactivityTimer: () => {
    if (inactivityTimer) {
      clearTimeout(inactivityTimer);
      inactivityTimer = null;
    }
  },

  clearSensitiveCaches: () => {
    clearSensitiveLocalCaches();
  },

  /**
   * Secure Sign Out and session + sensitive cache purge
   */
  logout: async (): Promise<void> => {
    authService.clearInactivityTimer();
    currentJwtToken = null;
    currentClaims = null;
    try {
      sessionStorage.removeItem(SESSION_MARKER_KEY);
      sessionStorage.removeItem(LAST_ACTIVITY_KEY);
      clearSensitiveLocalCaches();
    } catch {
      // ignore
    }
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
  },
};
