import {
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { ExpenseRecord } from '../types/license';
import { numberToWordsIndian } from '../utils/numberToWords';

// Primary isolated collection for company expenses (never writes into 'licenses')
const EXPENSES_COLLECTION = 'company_expenses';
// Legacy read-only fallback path for one-time migration from licenses/__company_ledger__
const LEGACY_LICENSES_COLLECTION = 'licenses';
const LEGACY_LEDGER_DOC_ID = '__company_ledger__';
const LOCAL_STORAGE_KEY = 'dental_hms_admin_expenses_cache';

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Marketing & Ads',
  'Cloud Infrastructure & Hosting',
  'Software Development & Tools',
  'Salaries & Freelancers',
  'Office Rent & Utilities',
  'Travel & Field Sales',
  'Legal & Accounting',
  'Miscellaneous',
];

function getCachedExpenses(): ExpenseRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback
  }
  return [];
}

function saveCachedExpenses(expenses: ExpenseRecord[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(expenses));
  } catch {
    // ignore
  }
}

type ExpenseListener = (expenses: ExpenseRecord[]) => void;
const activeListeners = new Set<ExpenseListener>();

function notifyAllListeners(expenses: ExpenseRecord[]) {
  activeListeners.forEach((callback) => {
    try {
      callback(expenses);
    } catch (e) {
      console.error('Error notifying expense listener:', e);
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === LOCAL_STORAGE_KEY && e.newValue) {
      try {
        notifyAllListeners(JSON.parse(e.newValue));
      } catch {
        // ignore
      }
    }
  });
}

let legacyMigrationAttempted = false;

async function migrateLegacyLedgerIfNeeded(): Promise<void> {
  if (legacyMigrationAttempted) return;
  legacyMigrationAttempted = true;
  try {
    const snap = await getDoc(doc(db, LEGACY_LICENSES_COLLECTION, LEGACY_LEDGER_DOC_ID));
    if (!snap.exists()) return;
    const data = snap.data();
    if (!Array.isArray(data?.expenses) || data.expenses.length === 0) return;

    await Promise.all(
      (data.expenses as ExpenseRecord[]).map((rec) =>
        rec?.id ? setDoc(doc(db, EXPENSES_COLLECTION, rec.id), rec, { merge: true }) : Promise.resolve()
      )
    );
  } catch {
    // Ignore if legacy doc is inaccessible or already migrated
  }
}

export const expenseService = {
  getCachedExpenses,

  /**
   * Realtime subscription to isolated 'company_expenses' Firestore collection.
   * Performs a one-time read-only migration from legacy licenses/__company_ledger__ if needed.
   */
  subscribeToExpenses: (callback: (expenses: ExpenseRecord[]) => void): (() => void) => {
    activeListeners.add(callback);

    const cached = getCachedExpenses();
    if (cached.length > 0) {
      callback(cached);
    }

    let unsubExpenses: (() => void) | null = null;
    try {
      const colRef = collection(db, EXPENSES_COLLECTION);
      unsubExpenses = onSnapshot(
        colRef,
        (snapshot) => {
          const list: ExpenseRecord[] = [];
          snapshot.forEach((d) => {
            list.push({ ...(d.data() as ExpenseRecord), id: d.id });
          });

          if (list.length === 0) {
            migrateLegacyLedgerIfNeeded().catch(() => {});
          }

          list.sort(
            (a, b) =>
              new Date(b.expenseDate || b.createdAt).getTime() -
              new Date(a.expenseDate || a.createdAt).getTime()
          );
          saveCachedExpenses(list);
          notifyAllListeners(list);
        },
        (error: any) => {
          if (error?.code !== 'permission-denied') {
            console.warn('[Firebase Firestore] company_expenses listener notice:', error?.message);
          }
        }
      );
    } catch (err: any) {
      console.warn('[Firebase Firestore] Error subscribing to company_expenses:', err?.message);
    }

    return () => {
      activeListeners.delete(callback);
      if (unsubExpenses) unsubExpenses();
    };
  },

  addExpense: async (data: {
    expenseName: string;
    category: string;
    expenseDate: string;
    particulars: string;
    amount: number | string;
    notes?: string;
  }): Promise<ExpenseRecord> => {
    const cleanAmount = typeof data.amount === 'string' ? parseFloat(data.amount) || 0 : data.amount;
    const now = new Date().toISOString();
    const id = 'EXP-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6).toUpperCase();

    const record: ExpenseRecord = {
      id,
      expenseName: data.expenseName.trim(),
      category: data.category?.trim() || 'Miscellaneous',
      expenseDate: data.expenseDate || now.split('T')[0],
      particulars: data.particulars.trim(),
      amount: cleanAmount,
      amountInWords: numberToWordsIndian(cleanAmount),
      notes: data.notes?.trim() || '',
      createdAt: now,
    };

    const currentList = getCachedExpenses();
    const updatedList = [record, ...currentList];
    saveCachedExpenses(updatedList);
    notifyAllListeners(updatedList);

    await setDoc(doc(db, EXPENSES_COLLECTION, id), record);
    return record;
  },

  deleteExpense: async (id: string): Promise<void> => {
    const currentList = getCachedExpenses();
    const updatedList = currentList.filter((e) => e.id !== id);
    saveCachedExpenses(updatedList);
    notifyAllListeners(updatedList);

    await deleteDoc(doc(db, EXPENSES_COLLECTION, id));
  },
};
