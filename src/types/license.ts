export type LicenseStatus = 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
export type PaymentStatus = 'PAID' | 'PENDING';

export interface AmcRenewalRecord {
  id: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  amount: number; // e.g. 1999
  paymentStatus: PaymentStatus;
  paymentMode?: string;
  paymentReceiptLink?: string;
  paidAt: string; // YYYY-MM-DD
  notes?: string;
}

export interface AmcDetails {
  enabled: boolean;
  discontinued?: boolean;
  discontinuedReason?: string;
  discontinuedAt?: string;
  amount: number;
  startDate: string;
  endDate: string;
  paymentStatus: PaymentStatus;
  paymentMode?: string;
  paymentReceiptLink?: string;
  renewalHistory?: AmcRenewalRecord[];
}

export interface DeveloperSettings {
  staffManagementEnabled: boolean;
  visitLimitEnabled: boolean;
  visitLimit: number;
  directorEmail: string;
  lifetimeAccess: boolean;
  planStartDate?: string;
  planEndDate?: string;
  directorPasswordReset?: {
    version?: number;
    resetId?: string;
    status: 'PENDING' | 'COMPLETED';
    authHash?: string;
    newPassword?: string;
    requestedAt?: string;
    expiresAt?: string;
    requestedBy?: string;
  };
}

export interface ClinicLicense {
  id: string; // Document ID (usually the licenseKey)
  version?: number;
  productId?: string;
  licenseId?: string;
  uniqueCode?: string; // 10-character unique alphanumeric code
  installId?: string;
  expiresAt?: string | null;
  licenseKey: string;
  clinicName: string;
  doctorName: string;
  phone: string;
  state?: string;
  street?: string;
  city: string;
  pinCode?: string;
  clinicEmail?: string; // Optional clinic email address
  customMessage?: string; // Optional client message / activation note
  paymentReceiptLink?: string; // Private Google Drive link for payment receipt
  paymentMode?: string; // e.g. 'UPI', 'BANK TRANSFER', 'CASH', 'CARD', 'FREE TRIAL'
  invoiceDetails?: string; // Internal note & invoice reference
  softwareCost?: number | string; // Internal sale price / software cost for vendor records
  paymentStatus?: PaymentStatus; // 'PAID' or 'PENDING'
  category?: string; // e.g. 'Dental HMS', 'General OPD HMS', 'Ayurved HMS', etc.
  setupDate?: string; // Software installation / setup date (YYYY-MM-DD)
  status: LicenseStatus;
  planType: 'LIFETIME' | 'TRIAL';
  machineId: string;
  computerName?: string;
  issuedAt: string;
  createdAt?: string;
  lastSeenAt?: string;
  amcStatus: '1st_Year_Free' | 'Renewed' | 'Not_Active' | 'NOT_OPTED' | 'ACTIVE' | 'EXPIRED' | 'DISCONTINUED';
  amcDetails?: AmcDetails;
  lastBackupAt?: string;
  lastBackupFileName?: string;
  lastBackupSizeKb?: number;
  lastBackupDriveLink?: string;
  developerSettings: DeveloperSettings;
  tamperDetected?: boolean;
  tamperReason?: string;
  tamperedAt?: string;
  notes?: string;
}

export interface ExpenseRecord {
  id: string;
  expenseName: string;
  category: string;
  expenseDate: string; // ISO datetime YYYY-MM-DD or YYYY-MM-DDTHH:mm
  particulars: string;
  amount: number;
  amountInWords?: string;
  notes?: string;
  createdAt: string;
}

export interface SavedInvoiceItem {
  id: string;
  description: string;
  qty: number;
  rate: number;
}

export interface SavedInvoice {
  id: string; // usually invoiceNo
  invoiceNo: string;
  invoiceDate: string;
  clinicLicenseKey?: string;
  clientClinicName: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  clientState: string;
  clientCity: string;
  clientPinCode: string;
  paymentStatus: PaymentStatus;
  paymentMode: string;
  notes: string;
  items: SavedInvoiceItem[];
  discount: number;
  gstApplicable: boolean;
  taxPercent: number;
  subtotal: number;
  taxAmt: number;
  grandTotal: number;
  sellerCompany: string;
  sellerLegal: string;
  sellerPhone: string;
  sellerEmail: string;
  sellerAddress: string;
  sellerState: string;
  sellerCity: string;
  sellerPinCode: string;
  sellerGstin: string;
  sellerUpi: string;
  sellerBank: string;
  sellerTerms: string;
  createdAt: string;
  updatedAt?: string;
}

