import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
} from 'firebase/firestore';
import { ref, set, update, remove, onValue } from 'firebase/database';
import { db, rtdb, auth } from '../config/firebase';
import { ClinicLicense, LicenseStatus, DeveloperSettings, AmcDetails, AmcRenewalRecord, PaymentStatus, SavedInvoice } from '../types/license';
import { generateUniqueCode10, deriveProductId, issueSignedV2License } from './cryptoService';
import { auditService } from './auditService';

export function encodeRtdbKey(key: string): string {
  return key.trim().replace(/\./g, '~');
}

const COLLECTION_NAME = 'licenses';
const LOCAL_STORAGE_KEY = 'dental_hms_admin_clinics_cache';
const SETTINGS_COLLECTION = 'system_settings';
const CATEGORIES_DOC_ID = 'categories';
const CATEGORIES_STORAGE_KEY = 'dental_hms_admin_categories_cache';

export const DEFAULT_CATEGORIES = ['DENTAL HMS'];

function normalizeAndDedupeCategories(list: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const upper = item.trim().toUpperCase();
    if (upper && !seen.has(upper)) {
      seen.add(upper);
      result.push(upper);
    }
  }
  if (!seen.has('DENTAL HMS')) {
    result.unshift('DENTAL HMS');
  }
  return result;
}

function getCachedCategories(): string[] {
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (raw) return normalizeAndDedupeCategories(JSON.parse(raw));
  } catch {
    // fallback
  }
  return DEFAULT_CATEGORIES;
}

function saveCachedCategories(categories: string[]): void {
  try {
    localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(categories));
  } catch {
    // ignore
  }
}

function getCachedClinics(): ClinicLicense[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback
  }
  return [];
}

function saveCachedClinics(clinics: ClinicLicense[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(clinics));
  } catch {
    // ignore
  }
}

function sortClinicsNewestFirst(list: ClinicLicense[]): ClinicLicense[] {
  return [...list].sort((a, b) => {
    const timeA = a.createdAt ? Date.parse(a.createdAt) : Date.parse(a.issuedAt || a.setupDate || '1970-01-01');
    const timeB = b.createdAt ? Date.parse(b.createdAt) : Date.parse(b.issuedAt || b.setupDate || '1970-01-01');
    const validA = Number.isNaN(timeA) ? 0 : timeA;
    const validB = Number.isNaN(timeB) ? 0 : timeB;
    return validB - validA;
  });
}

// Shared lean per-session clinics cache & single Firestore listener (avoids re-reading all 1,000 docs on every tab switch)
type ClinicsListener = (clinics: ClinicLicense[]) => void;
const sharedClinicListeners = new Set<ClinicsListener>();
let sharedClinicsMemoryCache: ClinicLicense[] | null = null;
let sharedFirestoreUnsub: (() => void) | null = null;

function broadcastClinics(list: ClinicLicense[]): void {
  sharedClinicsMemoryCache = list;
  saveCachedClinics(list);
  sharedClinicListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {
      // ignore
    }
  });
}

export const licenseService = {
  /**
   * Subscribe to clinics list using ONE shared per-session Firestore listener + memory cache.
   * Switching between License Tracker, Backup Tracker, AMC Tracker, Finance, and Settings
   * triggers 0 additional collection reads.
   */
  subscribeToClinics: (callback: (clinics: ClinicLicense[]) => void): (() => void) => {
    sharedClinicListeners.add(callback);

    if (sharedClinicsMemoryCache && sharedClinicsMemoryCache.length > 0) {
      callback(sharedClinicsMemoryCache);
    } else {
      const cached = getCachedClinics();
      if (cached.length > 0) {
        const sorted = sortClinicsNewestFirst(cached);
        sharedClinicsMemoryCache = sorted;
        callback(sorted);
      }
    }

    if (!sharedFirestoreUnsub) {
      try {
        const colRef = collection(db, COLLECTION_NAME);
        sharedFirestoreUnsub = onSnapshot(
          colRef,
          (snapshot) => {
            const list: ClinicLicense[] = [];
            snapshot.forEach((d) => {
              if (d.id.startsWith('__')) return;
              list.push({ ...(d.data() as ClinicLicense), id: d.id });
            });
            broadcastClinics(sortClinicsNewestFirst(list));
          },
          (error) => {
            console.error('[Firebase Firestore] Error fetching licenses:', error);
          }
        );
      } catch (err) {
        console.error('[Firebase Firestore] Error subscribing to licenses:', err);
      }
    }

    return () => {
      sharedClinicListeners.delete(callback);
      if (sharedClinicListeners.size === 0 && sharedFirestoreUnsub) {
        sharedFirestoreUnsub();
        sharedFirestoreUnsub = null;
      }
    };
  },

  /**
   * Create a new clinic record and generate a signed Lifetime License Key in Firestore
   */
  createClinic: async (data: {
    clinicName: string;
    doctorName: string;
    phone: string;
    state?: string;
    street?: string;
    city: string;
    pinCode?: string;
    machineId: string;
    clinicEmail?: string;
    customMessage?: string;
    paymentReceiptLink?: string;
    paymentMode?: string;
    invoiceDetails?: string;
    softwareCost?: number | string;
    paymentStatus?: 'PAID' | 'PENDING';
    category?: string;
    setupDate?: string;
    notes?: string;
    planType?: 'LIFETIME' | 'TRIAL';
    planStartDate?: string;
    planEndDate?: string;
    amcDetails?: AmcDetails;
  }): Promise<ClinicLicense> => {
    const selectedPlan: 'LIFETIME' | 'TRIAL' = data.planType === 'TRIAL' ? 'TRIAL' : 'LIFETIME';
    const today = new Date().toISOString().split('T')[0];
    const startDate = data.planStartDate?.trim() || today;
    const defaultEnd = (() => {
      const d = new Date(startDate);
      if (Number.isNaN(d.getTime())) return today;
      d.setDate(d.getDate() + 15);
      return d.toISOString().split('T')[0];
    })();
    const endDate = selectedPlan === 'TRIAL' ? (data.planEndDate?.trim() || defaultEnd) : '';
    const expiresAtIso = selectedPlan === 'TRIAL' ? `${endDate}T23:59:59.999Z` : null;
    const normalizedMid = data.machineId.trim().toUpperCase();
    const productId = deriveProductId(data.category, normalizedMid);

    // Atomically reserve a unique 10-character alphanumeric code in Firestore 'unique_codes/{code}'
    let uniqueCode = '';
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = generateUniqueCode10();
      const codeRef = doc(db, 'unique_codes', candidate);
      const reserved = await runTransaction(db, async (tx) => {
        const snap = await tx.get(codeRef);
        if (snap.exists()) return false;
        tx.set(codeRef, {
          uniqueCode: candidate,
          productId,
          machineId: normalizedMid,
          clinicName: data.clinicName.trim(),
          reservedAt: new Date().toISOString(),
        });
        return true;
      });
      if (reserved) {
        uniqueCode = candidate;
        break;
      }
    }
    if (!uniqueCode) {
      throw new Error('Failed to allocate a unique 10-character license code. Please try again.');
    }

    // Sign DHMS-V2 key via trusted backend (/api/licenses/issue) using Ed25519
    const issuedAtIso = new Date().toISOString();
    const signed = await issueSignedV2License({
      productId,
      clinicName: data.clinicName.trim(),
      machineId: normalizedMid,
      uniqueCode,
      planType: selectedPlan,
      issuedAt: issuedAtIso,
      expiresAt: expiresAtIso,
    });
    const key = signed.licenseKey;

    if (rtdb) {
      try {
        await set(ref(rtdb, `unique_codes/${uniqueCode}`), {
          uniqueCode,
          productId,
          machineId: normalizedMid,
          licenseKey: key,
          reservedAt: issuedAtIso,
        });
      } catch {
        // non-fatal RTDB index mirror
      }
    }

    const newClinic: ClinicLicense = {
      id: key,
      version: 2,
      productId,
      licenseId: signed.payload.licenseId,
      uniqueCode,
      expiresAt: expiresAtIso,
      licenseKey: key,
      clinicName: data.clinicName.trim(),
      doctorName: data.doctorName.trim(),
      phone: data.phone.trim(),
      state: data.state ? data.state.trim() : '',
      street: data.street ? data.street.trim() : '',
      city: data.city.trim(),
      pinCode: data.pinCode ? data.pinCode.trim() : '',
      clinicEmail: data.clinicEmail ? data.clinicEmail.trim() : '',
      customMessage: data.customMessage ? data.customMessage.trim() : '',
      paymentReceiptLink: data.paymentReceiptLink ? data.paymentReceiptLink.trim() : '',
      paymentMode: data.paymentMode ? data.paymentMode.trim() : (selectedPlan === 'TRIAL' ? 'FREE TRIAL' : 'UPI'),
      invoiceDetails: data.invoiceDetails ? data.invoiceDetails.trim() : '',
      softwareCost: data.softwareCost !== undefined && data.softwareCost !== '' ? data.softwareCost : '',
      paymentStatus: data.paymentStatus || (selectedPlan === 'TRIAL' ? 'PENDING' : 'PAID'),
      category: (data.category?.trim() || 'DENTAL HMS').toUpperCase(),
      setupDate: data.setupDate?.trim() || today,
      status: 'ACTIVE',
      planType: selectedPlan,
      machineId: data.machineId.trim().toUpperCase(),
      issuedAt: today,
      createdAt: new Date().toISOString(),
      lastSeenAt: 'Never connected yet',
      amcStatus: data.amcDetails?.enabled ? 'ACTIVE' : 'NOT_OPTED',
      ...(data.amcDetails?.enabled ? { amcDetails: data.amcDetails } : {}),
      developerSettings: {
        staffManagementEnabled: true,
        visitLimitEnabled: false,
        visitLimit: 0,
        directorEmail: '',
        lifetimeAccess: selectedPlan === 'LIFETIME',
        planStartDate: startDate,
        ...(selectedPlan === 'TRIAL' ? { planEndDate: endDate } : {}),
      },
      notes: data.notes || data.invoiceDetails || '',
    };

    const docRef = doc(db, COLLECTION_NAME, key);
    await setDoc(docRef, newClinic);

    // Mirror to Firebase Realtime Database (RTDB - Solution C Mode 1)
    if (rtdb) {
      try {
        const rtdbKey = encodeRtdbKey(key);
        await set(ref(rtdb, `licenses/${rtdbKey}`), newClinic);
      } catch (rtdbErr) {
        console.warn('[RTDB Mirror] Failed to mirror createClinic:', rtdbErr);
      }
    }

    const list = getCachedClinics();
    list.unshift(newClinic);
    saveCachedClinics(list);

    auditService.logAdminAction({
      action: 'CLINIC_LICENSE_CREATED',
      targetLicenseKey: key,
      clinicName: newClinic.clinicName,
      productId,
      details: { planType: selectedPlan, uniqueCode },
    });

    return newClinic;
  },

  /**
   * Update license status (ACTIVE, SUSPENDED, REVOKED) in Firestore
   */
  updateStatus: async (licenseKey: string, status: LicenseStatus): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    await updateDoc(docRef, { status });

    // Mirror to Firebase Realtime Database (RTDB - Solution C Mode 1)
    if (rtdb) {
      try {
        const rtdbKey = encodeRtdbKey(licenseKey);
        await update(ref(rtdb, `licenses/${rtdbKey}`), { status });
      } catch (rtdbErr) {
        console.warn('[RTDB Mirror] Failed to mirror updateStatus:', rtdbErr);
      }
    }

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey ? { ...c, status } : c
    );
    saveCachedClinics(list);

    auditService.logAdminAction({
      action: 'LICENSE_STATUS_CHANGED',
      targetLicenseKey: licenseKey,
      details: { status },
    });
  },

  /**
   * Reset hardware binding (allows clinic to bind a new PC) in Firestore
   */
  resetHardwareBinding: async (licenseKey: string): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    await updateDoc(docRef, {
      machineId: 'PENDING_NEW_DEVICE',
      computerName: '',
      lastSeenAt: 'Reset for new machine transfer',
    });

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey
        ? {
            ...c,
            machineId: 'PENDING_NEW_DEVICE',
            computerName: '',
            lastSeenAt: 'Reset for new machine transfer',
          }
        : c
    );
    saveCachedClinics(list);
  },

  /**
   * Update clinic client profile info (Name, Doctor, Phone, City, Email, Cost, Category, SetupDate, Notes)
   */
  updateClinicInfo: async (
    licenseKey: string,
    updates: {
      clinicName?: string;
      doctorName?: string;
      phone?: string;
      state?: string;
      street?: string;
      city?: string;
      pinCode?: string;
      clinicEmail?: string;
      customMessage?: string;
      paymentReceiptLink?: string;
      paymentMode?: string;
      invoiceDetails?: string;
      softwareCost?: number | string;
      paymentStatus?: 'PAID' | 'PENDING';
      category?: string;
      setupDate?: string;
      notes?: string;
    }
  ): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    const payload: Record<string, any> = {};

    if (updates.clinicName !== undefined) payload.clinicName = updates.clinicName.trim();
    if (updates.doctorName !== undefined) payload.doctorName = updates.doctorName.trim();
    if (updates.phone !== undefined) payload.phone = updates.phone.trim();
    if (updates.state !== undefined) payload.state = updates.state.trim();
    if (updates.street !== undefined) payload.street = updates.street.trim();
    if (updates.city !== undefined) payload.city = updates.city.trim();
    if (updates.pinCode !== undefined) payload.pinCode = updates.pinCode.trim();
    if (updates.clinicEmail !== undefined) payload.clinicEmail = updates.clinicEmail.trim();
    if (updates.customMessage !== undefined) payload.customMessage = updates.customMessage.trim();
    if (updates.paymentReceiptLink !== undefined) payload.paymentReceiptLink = updates.paymentReceiptLink.trim();
    if (updates.paymentMode !== undefined) payload.paymentMode = updates.paymentMode.trim();
    if (updates.invoiceDetails !== undefined) payload.invoiceDetails = updates.invoiceDetails.trim();
    if (updates.softwareCost !== undefined) payload.softwareCost = updates.softwareCost;
    if (updates.paymentStatus !== undefined) payload.paymentStatus = updates.paymentStatus;
    if (updates.category !== undefined) payload.category = (updates.category.trim() || 'DENTAL HMS').toUpperCase();
    if (updates.setupDate !== undefined) payload.setupDate = updates.setupDate.trim();
    if (updates.notes !== undefined) payload.notes = updates.notes;

    if (Object.keys(payload).length > 0) {
      await updateDoc(docRef, payload);
    }

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey ? { ...c, ...payload } : c
    );
    saveCachedClinics(list);
  },

  /**
   * Update clinic subscription plan (15-Day Free Trial or Lifetime) and trial start/end dates
   * Syncs to both Firestore and RTDB without changing the License Key or Machine ID.
   */
  updateClinicPlan: async (
    licenseKey: string,
    planType: 'TRIAL' | 'LIFETIME',
    planStartDate?: string,
    planEndDate?: string
  ): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    const today = new Date().toISOString().split('T')[0];
    const start = planStartDate?.trim() || today;
    const isLifetime = planType === 'LIFETIME';

    let end = '';
    if (!isLifetime) {
      if (planEndDate?.trim()) {
        end = planEndDate.trim();
      } else {
        const d = new Date(start);
        if (!Number.isNaN(d.getTime())) {
          d.setDate(d.getDate() + 15);
          end = d.toISOString().split('T')[0];
        } else {
          end = today;
        }
      }
    }

    const expiresAtIso = !isLifetime && end ? `${end}T23:59:59.999Z` : null;
    const firestorePayload: Record<string, any> = {
      planType,
      expiresAt: expiresAtIso,
      'developerSettings.lifetimeAccess': isLifetime,
      'developerSettings.planStartDate': start,
      'developerSettings.planEndDate': isLifetime ? '' : end,
    };

    await updateDoc(docRef, firestorePayload);

    if (rtdb) {
      try {
        const rtdbKey = encodeRtdbKey(licenseKey);
        await update(ref(rtdb, `licenses/${rtdbKey}`), {
          planType,
          expiresAt: expiresAtIso,
        });
        await update(ref(rtdb, `licenses/${rtdbKey}/developerSettings`), {
          lifetimeAccess: isLifetime,
          planStartDate: start,
          planEndDate: isLifetime ? '' : end,
        });
      } catch (rtdbErr) {
        console.warn('[RTDB Mirror] Failed to mirror updateClinicPlan:', rtdbErr);
      }
    }

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey
        ? {
            ...c,
            planType,
            developerSettings: {
              ...c.developerSettings,
              lifetimeAccess: isLifetime,
              planStartDate: start,
              planEndDate: isLifetime ? '' : end,
            },
          }
        : c
    );
    saveCachedClinics(list);

    auditService.logAdminAction({
      action: 'CLINIC_PLAN_UPDATED',
      targetLicenseKey: licenseKey,
      details: { planType, planStartDate: start, planEndDate: isLifetime ? '' : end },
    });
  },

  /**
   * Enroll a clinic in the paid ₹1,999/year AMC Plan or renew an existing/expired/discontinued AMC for +1 year.
   * Appends to renewalHistory so previous years' receipts and payments are never overwritten.
   */
  enrollOrRenewAmc: async (
    licenseKey: string,
    payload: {
      startDate: string;
      endDate: string;
      amount: number;
      paymentStatus: PaymentStatus;
      paymentMode?: string;
      paymentReceiptLink?: string;
      notes?: string;
    }
  ): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    const cached = getCachedClinics().find((c) => c.licenseKey === licenseKey);
    let existingHistory: AmcRenewalRecord[] = cached?.amcDetails?.renewalHistory
      ? [...cached.amcDetails.renewalHistory]
      : [];

    if (existingHistory.length === 0) {
      try {
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          const data = snap.data() as ClinicLicense;
          if (Array.isArray(data.amcDetails?.renewalHistory)) {
            existingHistory = [...data.amcDetails!.renewalHistory];
          }
        }
      } catch {
        // fallback to empty history
      }
    }

    const today = new Date().toISOString().split('T')[0];
    const cleanAmount = Number.isFinite(payload.amount) && payload.amount >= 0 ? payload.amount : 1999;
    const newRecord: AmcRenewalRecord = {
      id: `amc_${Date.now()}`,
      startDate: payload.startDate.trim(),
      endDate: payload.endDate.trim(),
      amount: cleanAmount,
      paymentStatus: payload.paymentStatus,
      paymentMode: payload.paymentMode?.trim() || 'UPI',
      paymentReceiptLink: payload.paymentReceiptLink?.trim() || '',
      paidAt: today,
      notes: payload.notes?.trim() || '',
    };

    const updatedHistory = [newRecord, ...existingHistory];
    const updatedAmcDetails: AmcDetails = {
      enabled: true,
      discontinued: false,
      discontinuedReason: '',
      discontinuedAt: '',
      amount: cleanAmount,
      startDate: newRecord.startDate,
      endDate: newRecord.endDate,
      paymentStatus: newRecord.paymentStatus,
      paymentMode: newRecord.paymentMode,
      paymentReceiptLink: newRecord.paymentReceiptLink,
      renewalHistory: updatedHistory,
    };

    await updateDoc(docRef, {
      amcStatus: 'ACTIVE',
      amcDetails: updatedAmcDetails,
    });

    if (rtdb) {
      try {
        const rtdbKey = encodeRtdbKey(licenseKey);
        await update(ref(rtdb, `licenses/${rtdbKey}`), {
          amcStatus: 'ACTIVE',
          amcDetails: updatedAmcDetails,
        });
      } catch (rtdbErr) {
        console.warn('[RTDB Mirror] Failed to mirror enrollOrRenewAmc:', rtdbErr);
      }
    }

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey
        ? { ...c, amcStatus: 'ACTIVE' as const, amcDetails: updatedAmcDetails }
        : c
    );
    saveCachedClinics(list);
  },

  /**
   * Toggle payment status (PAID / PENDING) on a specific AMC renewal record
   */
  toggleAmcRecordPayment: async (
    licenseKey: string,
    recordId: string,
    newStatus: PaymentStatus
  ): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    const cached = getCachedClinics().find((c) => c.licenseKey === licenseKey);
    if (!cached?.amcDetails) return;

    const history = (cached.amcDetails.renewalHistory || []).map((rec) =>
      rec.id === recordId ? { ...rec, paymentStatus: newStatus } : rec
    );
    const isLatest = history[0]?.id === recordId;
    const updatedAmcDetails: AmcDetails = {
      ...cached.amcDetails,
      ...(isLatest ? { paymentStatus: newStatus } : {}),
      renewalHistory: history,
    };

    await updateDoc(docRef, { amcDetails: updatedAmcDetails });

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey ? { ...c, amcDetails: updatedAmcDetails } : c
    );
    saveCachedClinics(list);
  },

  /**
   * Mark a clinic's AMC as DISCONTINUED (e.g. no response / declined renewal)
   * Preserves all past paid renewalHistory and Google Drive receipt links.
   */
  discontinueAmc: async (licenseKey: string, reason?: string): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    const cached = getCachedClinics().find((c) => c.licenseKey === licenseKey);
    const today = new Date().toISOString().split('T')[0];

    const updatedAmcDetails: AmcDetails = {
      ...(cached?.amcDetails || {
        enabled: true,
        amount: 1999,
        startDate: today,
        endDate: today,
        paymentStatus: 'PAID',
        renewalHistory: [],
      }),
      enabled: true,
      discontinued: true,
      discontinuedReason: reason?.trim() || 'Client discontinued / no response',
      discontinuedAt: today,
    };

    await updateDoc(docRef, {
      amcStatus: 'DISCONTINUED',
      amcDetails: updatedAmcDetails,
    });

    if (rtdb) {
      try {
        const rtdbKey = encodeRtdbKey(licenseKey);
        await update(ref(rtdb, `licenses/${rtdbKey}`), {
          amcStatus: 'DISCONTINUED',
          amcDetails: updatedAmcDetails,
        });
      } catch (rtdbErr) {
        console.warn('[RTDB Mirror] Failed to mirror discontinueAmc:', rtdbErr);
      }
    }

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey
        ? { ...c, amcStatus: 'DISCONTINUED' as const, amcDetails: updatedAmcDetails }
        : c
    );
    saveCachedClinics(list);
  },

  /**
   * Subscribe to a single clinic's RTDB node for live on-demand statusCheck / backupRequest responses
   */
  subscribeToRtdbClinic: (licenseKey: string, callback: (data: any) => void): (() => void) => {
    if (!rtdb) return () => {};
    const rtdbKey = encodeRtdbKey(licenseKey);
    const nodeRef = ref(rtdb, `licenses/${rtdbKey}`);
    const unsub = onValue(nodeRef, (snapshot) => {
      callback(snapshot.val());
    });
    return () => unsub();
  },

  /**
   * Send an on-demand status check ping to a specific clinic PC (Firestore + RTDB)
   */
  requestStatusCheck: async (licenseKey: string, nonce: string): Promise<void> => {
    const payload = {
      status: 'PINGING',
      nonce,
      requestedAt: new Date().toISOString(),
    };
    // Write to Firestore so event-based DHMS-V2 clients receive it instantly via onSnapshot
    try {
      await setDoc(doc(db, COLLECTION_NAME, licenseKey), { statusCheck: payload }, { merge: true });
    } catch (fsErr) {
      console.warn('[Firestore] Failed to write statusCheck:', fsErr);
    }
    // Also mirror to RTDB for legacy pilot clients & instant ONLINE reply channel
    if (rtdb) {
      const rtdbKey = encodeRtdbKey(licenseKey);
      await set(ref(rtdb, `licenses/${rtdbKey}/statusCheck`), payload);
    }
  },

  /**
   * Request an on-demand silent SQLite backup snapshot from a specific clinic PC (Firestore + RTDB)
   */
  requestRemoteBackup: async (licenseKey: string, requestId?: string): Promise<void> => {
    const reqId = requestId || `${Date.now()}`;
    const payload = {
      status: 'PENDING',
      requestId: reqId,
      requestedAt: new Date().toISOString(),
    };
    // Write to Firestore so event-based DHMS-V2 clients receive it instantly via onSnapshot
    try {
      await setDoc(doc(db, COLLECTION_NAME, licenseKey), { backupRequest: payload }, { merge: true });
    } catch (fsErr) {
      console.warn('[Firestore] Failed to write backupRequest:', fsErr);
    }
    // Also mirror to RTDB for legacy pilot clients & instant COMPLETED reply channel
    if (rtdb) {
      const rtdbKey = encodeRtdbKey(licenseKey);
      await set(ref(rtdb, `licenses/${rtdbKey}/backupRequest`), payload);
    }
    auditService.logAdminAction({
      action: 'REMOTE_BACKUP_REQUESTED',
      targetLicenseKey: licenseKey,
      requestId: reqId,
    });
  },

  /**
   * Persist completed Google Drive backup link & metadata to Firestore + local cache (0 KB file storage)
   */
  saveCompletedBackupMeta: async (
    licenseKey: string,
    meta: {
      lastBackupAt: string;
      lastBackupFileName: string;
      lastBackupSizeKb: number;
      lastBackupDriveLink: string;
    }
  ): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    await updateDoc(docRef, meta);

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey ? { ...c, ...meta } : c
    );
    saveCachedClinics(list);
  },

  /**
   * Get / Save Central Google Drive Backup Relay (Apps Script Web App URL + Secret)
   */
  getBackupRelayConfig: async (): Promise<{ scriptUrl: string; secret: string }> => {
    try {
      const snap = await getDoc(doc(db, SETTINGS_COLLECTION, 'backup_config'));
      if (snap.exists()) {
        const d = snap.data() as { scriptUrl?: string; secret?: string };
        return { scriptUrl: d.scriptUrl || '', secret: d.secret || '' };
      }
    } catch {
      // ignore
    }
    return { scriptUrl: '', secret: '' };
  },

  saveBackupRelayConfig: async (scriptUrl: string, secret: string): Promise<void> => {
    const cleanUrl = scriptUrl.trim();
    const cleanSecret = secret.trim();
    // Store raw secret ONLY in admin-restricted Firestore system_settings/backup_config.
    // Do NOT mirror raw backup relay secret to RTDB system_settings/backupConfig in new writes
    // (existing RTDB node is left untouched so pilot clinics continue operating until upgraded).
    await setDoc(
      doc(db, SETTINGS_COLLECTION, 'backup_config'),
      {
        scriptUrl: cleanUrl,
        secret: cleanSecret,
        updatedAt: new Date().toISOString(),
        updatedBy: auth.currentUser?.email || 'admin',
      },
      { merge: true }
    );
    auditService.logAdminAction({
      action: 'BACKUP_RELAY_CONFIG_UPDATED',
      details: { hasScriptUrl: Boolean(cleanUrl), hasSecret: Boolean(cleanSecret) },
    });
  },

  /**
   * Fast toggle payment status between PAID and PENDING
   */
  togglePaymentStatus: async (licenseKey: string, newStatus: 'PAID' | 'PENDING'): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    await updateDoc(docRef, { paymentStatus: newStatus });

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey ? { ...c, paymentStatus: newStatus } : c
    );
    saveCachedClinics(list);
  },

  /**
   * Fetch all categories (default + dynamically created)
   */
  getCategories: async (): Promise<string[]> => {
    try {
      const docRef = doc(db, SETTINGS_COLLECTION, CATEGORIES_DOC_ID);
      const snapshot = await getDoc(docRef);
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (Array.isArray(data?.list) && data.list.length > 0) {
          const normalized = normalizeAndDedupeCategories(data.list);
          saveCachedCategories(normalized);
          // If Firestore still had lowercase or duplicate entries, clean it in Firestore automatically
          if (JSON.stringify(normalized) !== JSON.stringify(data.list)) {
            setDoc(docRef, { list: normalized, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
          }
          return normalized;
        }
      }
    } catch (err) {
      console.warn('[Categories] Using local fallback:', err);
    }
    return getCachedCategories();
  },

  /**
   * Add a new category dynamically (forced UPPERCASE, deduplicated) and save to Firestore & Local Cache
   */
  addCategory: async (newCategory: string): Promise<string[]> => {
    const clean = newCategory.trim().toUpperCase();
    if (!clean) return getCachedCategories();

    const current = await licenseService.getCategories();
    const exists = current.some((c) => c.trim().toUpperCase() === clean);
    if (exists) return current;

    // Newly added category shows first, normalized & deduplicated
    const updated = normalizeAndDedupeCategories([clean, ...current]);
    saveCachedCategories(updated);

    try {
      const docRef = doc(db, SETTINGS_COLLECTION, CATEGORIES_DOC_ID);
      await setDoc(docRef, { list: updated, updatedAt: new Date().toISOString() }, { merge: true });
    } catch (err) {
      console.warn('[Categories] Failed to sync new category to Firestore:', err);
    }

    return updated;
  },

  /**
   * Rename/Update an existing category (forced UPPERCASE) and sync matching clinic records
   */
  updateCategory: async (oldCategory: string, newCategory: string): Promise<string[]> => {
    const oldClean = oldCategory.trim().toUpperCase();
    const newClean = newCategory.trim().toUpperCase();
    if (!oldClean || !newClean) {
      throw new Error('Category name cannot be empty.');
    }
    if (oldClean === 'DENTAL HMS') {
      throw new Error('DENTAL HMS is the default primary category and cannot be renamed.');
    }
    if (oldClean === newClean) {
      return licenseService.getCategories();
    }

    const current = await licenseService.getCategories();
    if (current.some((c) => c.trim().toUpperCase() === newClean)) {
      throw new Error(`Category "${newClean}" already exists.`);
    }

    const replaced = current.map((c) => (c.trim().toUpperCase() === oldClean ? newClean : c));
    const updated = normalizeAndDedupeCategories(replaced);
    saveCachedCategories(updated);

    try {
      const docRef = doc(db, SETTINGS_COLLECTION, CATEGORIES_DOC_ID);
      await setDoc(docRef, { list: updated, updatedAt: new Date().toISOString() }, { merge: true });
    } catch (err) {
      console.warn('[Categories] Failed to sync updated category to Firestore:', err);
    }

    // Update any existing clinic records using the old category name (purely metadata, never alters licenseKey or machineId)
    try {
      const colRef = collection(db, COLLECTION_NAME);
      const snapshot = await getDocs(colRef);
      const updatePromises: Promise<void>[] = [];
      snapshot.forEach((d) => {
        if (d.id.startsWith('__')) return;
        const data = d.data() as ClinicLicense;
        if ((data.category || '').trim().toUpperCase() === oldClean) {
          updatePromises.push(updateDoc(doc(db, COLLECTION_NAME, d.id), { category: newClean }));
        }
      });
      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }
    } catch (err) {
      console.warn('[Categories] Failed to update clinic records for renamed category:', err);
    }

    const cachedClinics = getCachedClinics().map((c) =>
      (c.category || '').trim().toUpperCase() === oldClean ? { ...c, category: newClean } : c
    );
    saveCachedClinics(cachedClinics);

    return updated;
  },

  /**
   * Delete a custom category (DENTAL HMS is protected and cannot be deleted)
   */
  deleteCategory: async (categoryName: string): Promise<string[]> => {
    const clean = categoryName.trim().toUpperCase();
    if (!clean) return licenseService.getCategories();
    if (clean === 'DENTAL HMS') {
      throw new Error('DENTAL HMS is the default primary category and cannot be deleted.');
    }

    const current = await licenseService.getCategories();
    const filtered = current.filter((c) => c.trim().toUpperCase() !== clean);
    const updated = normalizeAndDedupeCategories(filtered);
    saveCachedCategories(updated);

    try {
      const docRef = doc(db, SETTINGS_COLLECTION, CATEGORIES_DOC_ID);
      await setDoc(docRef, { list: updated, updatedAt: new Date().toISOString() }, { merge: true });
    } catch (err) {
      console.warn('[Categories] Failed to sync deleted category to Firestore:', err);
    }

    return updated;
  },

  /**
   * Update remote developer settings in Firestore
   * Strictly sanitizes all fields to prevent Firestore updateDoc/setDoc undefined rejections
   */
  updateDeveloperSettings: async (
    licenseKey: string,
    settings: Partial<DeveloperSettings>
  ): Promise<void> => {
    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    const sanitizedSettings: Record<string, any> = {};

    if (settings.staffManagementEnabled !== undefined) {
      sanitizedSettings.staffManagementEnabled = Boolean(settings.staffManagementEnabled);
    }
    if (settings.directorEmail !== undefined) {
      sanitizedSettings.directorEmail = (settings.directorEmail || '').trim();
    }
    if (settings.visitLimitEnabled !== undefined) {
      sanitizedSettings.visitLimitEnabled = Boolean(settings.visitLimitEnabled);
    }
    if (settings.visitLimit !== undefined) {
      sanitizedSettings.visitLimit = Number(settings.visitLimit) || 0;
    }
    if (settings.lifetimeAccess !== undefined) {
      sanitizedSettings.lifetimeAccess = Boolean(settings.lifetimeAccess);
    }
    if (settings.planStartDate !== undefined) {
      sanitizedSettings.planStartDate = String(settings.planStartDate || '');
    }
    if (settings.planEndDate !== undefined) {
      sanitizedSettings.planEndDate = String(settings.planEndDate || '');
    }

    if (Object.keys(sanitizedSettings).length > 0) {
      await setDoc(docRef, { developerSettings: sanitizedSettings }, { merge: true });

      // Mirror to Firebase Realtime Database (RTDB - Solution C Mode 1)
      if (rtdb) {
        try {
          const rtdbKey = encodeRtdbKey(licenseKey);
          await update(ref(rtdb, `licenses/${rtdbKey}/developerSettings`), sanitizedSettings);
        } catch (rtdbErr) {
          console.warn('[RTDB Mirror] Failed to mirror devSettings to RTDB:', rtdbErr);
        }
      }
    }

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey
        ? {
            ...c,
            developerSettings: {
              ...(c.developerSettings || {
                staffManagementEnabled: true,
                visitLimitEnabled: false,
                visitLimit: 0,
                directorEmail: '',
                lifetimeAccess: true,
              }),
              ...sanitizedSettings,
            },
          }
        : c
    );
    saveCachedClinics(list);
  },

  /**
   * Trigger a one-time, expiring Remote Primary Director Password Reset command (ZERO plaintext password stored).
   * Stores a SHA-256 authHash + 15-minute expiresAt + unique resetId.
   */
  triggerDirectorPasswordReset: async (
    licenseKey: string,
    newPassword: string
  ): Promise<{ resetId: string; expiresAt: string }> => {
    const cleanPass = newPassword.trim();
    const resetId = `RST-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const requestedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    // Compute SHA-256(resetId:password) — never store or transmit plaintext newPassword in Firebase
    const hashBuf = await window.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${resetId}:${cleanPass}`)
    );
    const authHash = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const resetPayload = {
      version: 2,
      resetId,
      status: 'PENDING' as const,
      authHash,
      requestedAt,
      expiresAt,
      requestedBy: auth.currentUser?.email || 'admin',
    };

    const docRef = doc(db, COLLECTION_NAME, licenseKey);
    try {
      await updateDoc(docRef, {
        'developerSettings.directorPasswordReset': resetPayload,
      });
    } catch {
      await setDoc(
        docRef,
        {
          developerSettings: {
            directorPasswordReset: resetPayload,
          },
        },
        { merge: true }
      );
    }

    if (rtdb) {
      try {
        const rtdbKey = encodeRtdbKey(licenseKey);
        await set(ref(rtdb, `licenses/${rtdbKey}/developerSettings/directorPasswordReset`), resetPayload);
      } catch (rtdbErr) {
        console.warn('[RTDB Mirror] Failed to mirror reset command to RTDB:', rtdbErr);
      }
    }

    const list = getCachedClinics().map((c) =>
      c.licenseKey === licenseKey
        ? {
            ...c,
            developerSettings: {
              ...c.developerSettings,
              directorPasswordReset: resetPayload,
            },
          }
        : c
    );
    saveCachedClinics(list);

    auditService.logAdminAction({
      action: 'DIRECTOR_PASSWORD_RESET_REQUESTED',
      targetLicenseKey: licenseKey,
      requestId: resetId,
      details: { expiresAt, version: 2 },
    });

    return { resetId, expiresAt };
  },

  /**
   * Permanently delete and blacklist a license key in Firestore
   */
  deleteLicense: async (licenseKey: string): Promise<void> => {
    const cleanKey = licenseKey.trim();
    const rtdbKey = encodeRtdbKey(cleanKey);

    // 1. Record in 'revoked_licenses' collection in Firestore & RTDB
    try {
      const revokedDocRef = doc(db, 'revoked_licenses', cleanKey);
      await setDoc(revokedDocRef, {
        licenseKey: cleanKey,
        status: 'REVOKED',
        revokedAt: new Date().toISOString(),
        reason: 'Permanently deleted by software vendor',
      });
      if (rtdb) {
        await set(ref(rtdb, `revoked_licenses/${rtdbKey}`), {
          licenseKey: cleanKey,
          status: 'REVOKED',
          revokedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      console.error('Error recording to revoked_licenses:', err);
    }

    // 2. Remove document from active 'licenses' collection in Firestore & RTDB
    try {
      const docRef = doc(db, COLLECTION_NAME, cleanKey);
      await deleteDoc(docRef);
      if (rtdb) {
        await remove(ref(rtdb, `licenses/${rtdbKey}`));
      }
    } catch (err) {
      console.error('Error removing document from licenses:', err);
    }

    // 3. Remove from local cache
    const list = getCachedClinics().filter((c) => c.licenseKey !== cleanKey);
    saveCachedClinics(list);

    auditService.logAdminAction({
      action: 'LICENSE_REVOKED_AND_DELETED',
      targetLicenseKey: cleanKey,
    });
  },

  /**
   * Get / Save Supplier / Seller profile for Invoice Tracker (stored in Firestore + localStorage)
   */
  getInvoiceSellerProfile: async (): Promise<{
    companyName: string;
    legalName: string;
    phone: string;
    email: string;
    address: string;
    state?: string;
    city?: string;
    pinCode?: string;
    gstin: string;
    upiId: string;
    bankDetails: string;
    terms: string;
  } | null> => {
    try {
      const cached = localStorage.getItem('dental_hms_invoice_seller_cache');
      const snap = await getDoc(doc(db, SETTINGS_COLLECTION, 'invoice_seller'));
      if (snap.exists()) {
        const data = snap.data() as any;
        localStorage.setItem('dental_hms_invoice_seller_cache', JSON.stringify(data));
        return data;
      }
      if (cached) return JSON.parse(cached);
    } catch {
      try {
        const cached = localStorage.getItem('dental_hms_invoice_seller_cache');
        if (cached) return JSON.parse(cached);
      } catch {
        // ignore
      }
    }
    return null;
  },

  saveInvoiceSellerProfile: async (profile: {
    companyName: string;
    legalName: string;
    phone: string;
    email: string;
    address: string;
    state?: string;
    city?: string;
    pinCode?: string;
    gstin: string;
    upiId: string;
    bankDetails: string;
    terms: string;
  }): Promise<void> => {
    localStorage.setItem('dental_hms_invoice_seller_cache', JSON.stringify(profile));
    await setDoc(
      doc(db, SETTINGS_COLLECTION, 'invoice_seller'),
      { ...profile, updatedAt: new Date().toISOString() },
      { merge: true }
    );
  },

  /**
   * Subscribe to saved invoices list from Firestore ('invoices' collection)
   */
  subscribeToInvoices: (callback: (invoices: SavedInvoice[]) => void): (() => void) => {
    const cacheKey = 'dental_hms_invoices_cache';
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) callback(JSON.parse(raw));
    } catch {
      // ignore
    }

    const colRef = collection(db, 'invoices');
    const unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const list: SavedInvoice[] = [];
        snapshot.forEach((d) => {
          list.push({ ...(d.data() as SavedInvoice), id: d.id });
        });
        list.sort((a, b) => {
          const ta = Date.parse(a.createdAt || a.invoiceDate || '1970-01-01');
          const tb = Date.parse(b.createdAt || b.invoiceDate || '1970-01-01');
          return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
        });
        callback(list);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(list));
        } catch {
          // ignore
        }
      },
      (err) => {
        console.warn('[Invoices] Error subscribing to invoices:', err);
      }
    );
    return unsubscribe;
  },

  /**
   * Compute next sequential invoice number in INV-MMYY-0001 format
   */
  getNextInvoiceNumber: async (): Promise<string> => {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    const prefix = `INV-${mm}${yy}-`;

    let nextSeq = 1;
    try {
      const counterSnap = await getDoc(doc(db, SETTINGS_COLLECTION, 'invoice_counter'));
      if (counterSnap.exists()) {
        const data = counterSnap.data() as { lastSeq?: number };
        if (typeof data.lastSeq === 'number' && data.lastSeq >= 0) {
          nextSeq = data.lastSeq + 1;
        }
      }
    } catch {
      // fallback to local cache count
      try {
        const raw = localStorage.getItem('dental_hms_invoices_cache');
        if (raw) {
          const parsed = JSON.parse(raw) as SavedInvoice[];
          nextSeq = parsed.length + 1;
        }
      } catch {
        // ignore
      }
    }
    return `${prefix}${String(nextSeq).padStart(4, '0')}`;
  },

  /**
   * Check if an invoice number already exists in Firestore ('invoices' collection)
   */
  checkInvoiceNumberExists: async (invoiceNo: string, excludeId?: string): Promise<boolean> => {
    const cleanNo = invoiceNo.trim();
    if (!cleanNo) return false;
    const docId = cleanNo.replace(/[\\/]/g, '_');
    if (excludeId && docId === excludeId) return false;
    try {
      const snap = await getDoc(doc(db, 'invoices', docId));
      return snap.exists();
    } catch {
      return false;
    }
  },

  /**
   * Save a new invoice text record to Firestore and increment sequential counter
   */
  saveInvoice: async (invoice: Omit<SavedInvoice, 'id' | 'createdAt' | 'updatedAt'>): Promise<SavedInvoice> => {
    const nowIso = new Date().toISOString();
    const cleanNo = invoice.invoiceNo.trim();
    const docId = cleanNo.replace(/[\\/]/g, '_') || `INV_${Date.now()}`;

    const existingSnap = await getDoc(doc(db, 'invoices', docId));
    if (existingSnap.exists()) {
      throw new Error(`Invoice number "${cleanNo}" already exists in database.`);
    }

    const record: SavedInvoice = {
      ...invoice,
      id: docId,
      invoiceNo: cleanNo,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await setDoc(doc(db, 'invoices', docId), record);

    // Extract trailing serial number (e.g., 0001 -> 1) and update counter
    const match = cleanNo.match(/(\d+)$/);
    const seqNum = match ? parseInt(match[1], 10) : 1;
    try {
      const counterRef = doc(db, SETTINGS_COLLECTION, 'invoice_counter');
      const counterSnap = await getDoc(counterRef);
      const prevSeq = counterSnap.exists() ? Number((counterSnap.data() as any).lastSeq || 0) : 0;
      const newSeq = Math.max(prevSeq, Number.isFinite(seqNum) ? seqNum : prevSeq + 1);
      await setDoc(counterRef, { lastSeq: newSeq, updatedAt: nowIso }, { merge: true });
    } catch (err) {
      console.warn('[Invoices] Failed to update invoice_counter:', err);
    }

    return record;
  },

  /**
   * Update an existing saved invoice record in Firestore
   */
  updateInvoice: async (
    id: string,
    updates: Omit<SavedInvoice, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<void> => {
    await updateDoc(doc(db, 'invoices', id), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  },

  /**
   * Delete a saved invoice record from Firestore
   */
  deleteInvoice: async (id: string): Promise<void> => {
    await deleteDoc(doc(db, 'invoices', id));
  },
};
