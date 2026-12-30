import { collection, addDoc } from 'firebase/firestore';
import { db, auth } from '../config/firebase';

export type AdminAuditAction =
  | 'CLINIC_LICENSE_CREATED'
  | 'LICENSE_STATUS_CHANGED'
  | 'LICENSE_REVOKED_AND_DELETED'
  | 'CLINIC_PLAN_UPDATED'
  | 'DEVELOPER_SETTINGS_UPDATED'
  | 'DIRECTOR_PASSWORD_RESET_REQUESTED'
  | 'REMOTE_BACKUP_REQUESTED'
  | 'BACKUP_RELAY_CONFIG_UPDATED';

export interface AdminAuditEntry {
  action: AdminAuditAction;
  targetLicenseKey?: string;
  clinicName?: string;
  productId?: string;
  adminUid: string;
  adminEmail: string;
  timestamp: string;
  requestId: string;
  details?: Record<string, string | number | boolean | null>;
}

const AUDIT_COLLECTION = 'admin_audit_logs';

export const auditService = {
  logAdminAction: async (params: {
    action: AdminAuditAction;
    targetLicenseKey?: string;
    clinicName?: string;
    productId?: string;
    requestId?: string;
    details?: Record<string, string | number | boolean | null>;
  }): Promise<void> => {
    try {
      const user = auth.currentUser;
      const entry: AdminAuditEntry = {
        action: params.action,
        ...(params.targetLicenseKey ? { targetLicenseKey: params.targetLicenseKey } : {}),
        ...(params.clinicName ? { clinicName: params.clinicName } : {}),
        ...(params.productId ? { productId: params.productId } : {}),
        adminUid: user?.uid || 'unknown',
        adminEmail: user?.email || 'unknown',
        timestamp: new Date().toISOString(),
        requestId: params.requestId || `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        ...(params.details ? { details: params.details } : {}),
      };
      await addDoc(collection(db, AUDIT_COLLECTION), entry);
    } catch (err) {
      // Non-blocking: never break primary admin workflow if Firestore rules restrict audit write
      console.warn('[Audit] Failed to record admin_audit_logs entry:', err);
    }
  },
};
