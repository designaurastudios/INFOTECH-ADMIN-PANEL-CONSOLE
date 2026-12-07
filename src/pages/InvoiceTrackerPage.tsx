import React, { useState, useEffect, useMemo } from 'react';
import {
  Printer,
  Download,
  MessageSquare,
  Plus,
  Trash2,
  Building2,
  ChevronDown,
  ChevronUp,
  Save,
  History,
  ArrowLeft,
  Search,
  FileText,
  IndianRupee,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  Pencil,
  Check,
  AlertCircle,
} from 'lucide-react';
import { ClinicLicense, PaymentStatus, SavedInvoice } from '../types/license';
import { licenseService } from '../services/licenseService';
import { DEFAULT_SELLER_PROFILE } from '../config/branding';
import { formatDateOnly } from '../utils/dateFormat';

interface InvoiceLineItem {
  id: string;
  description: string;
  qty: number;
  rate: number;
}

function parseCostNum(val: string | number | undefined): number {
  if (val === undefined || val === null || val === '') return 0;
  const cleaned = String(val).replace(/[^0-9.]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function numberToIndianWords(num: number): string {
  const n = Math.round(num);
  if (n <= 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (x: number): string => {
    if (x < 20) return ones[x];
    return tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : '');
  };

  const threeDigits = (x: number): string => {
    const h = Math.floor(x / 100);
    const rem = x % 100;
    return (h ? ones[h] + ' Hundred' + (rem ? ' ' : '') : '') + (rem ? twoDigits(rem) : '');
  };

  let rem = n;
  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;

  const parts: string[] = [];
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rem) parts.push(threeDigits(rem));

  return `${parts.join(' ')} Rupees Only`;
}

interface InvoiceTrackerPageProps {
  initialLicenseKey?: string;
}

export const InvoiceTrackerPage: React.FC<InvoiceTrackerPageProps> = ({ initialLicenseKey }) => {
  const todayIso = new Date().toISOString().split('T')[0];

  const [clinics, setClinics] = useState<ClinicLicense[]>([]);
  const [selectedLicenseKey, setSelectedLicenseKey] = useState<string>('');

  // Saved Invoices & History View State
  const [viewMode, setViewMode] = useState<'BUILDER' | 'HISTORY'>('BUILDER');
  const [savedInvoices, setSavedInvoices] = useState<SavedInvoice[]>([]);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [savingInvoice, setSavingInvoice] = useState<boolean>(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState<string>('');
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'PAID' | 'PENDING'>('ALL');

  // Invoice Metadata (default format: INV-MMYY-0001)
  const [invoiceNo, setInvoiceNo] = useState<string>(() => {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `INV-${mm}${yy}-0001`;
  });
  const [invoiceNoEditable, setInvoiceNoEditable] = useState<boolean>(false);
  const [invoiceNoError, setInvoiceNoError] = useState<string | null>(null);
  const [invoiceDate, setInvoiceDate] = useState<string>(todayIso);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('PAID');
  const [paymentMode, setPaymentMode] = useState<string>('UPI');
  const [notes, setNotes] = useState<string>('Thank you for your business!');

  // Client (Bill To) Details
  const [clientClinicName, setClientClinicName] = useState<string>('');
  const [clientName, setClientName] = useState<string>('');
  const [clientPhone, setClientPhone] = useState<string>('');
  const [clientEmail, setClientEmail] = useState<string>('');
  const [clientState, setClientState] = useState<string>('');
  const [clientCity, setClientCity] = useState<string>('');
  const [clientPinCode, setClientPinCode] = useState<string>('');

  // Supplier (From) Details (loaded from Settings; local edits do NOT overwrite Settings)
  const [supplierOpen, setSupplierOpen] = useState<boolean>(false);
  const [sellerCompany, setSellerCompany] = useState<string>(DEFAULT_SELLER_PROFILE.companyName);
  const [sellerLegal, setSellerLegal] = useState<string>(DEFAULT_SELLER_PROFILE.legalName);
  const [sellerPhone, setSellerPhone] = useState<string>(DEFAULT_SELLER_PROFILE.phone);
  const [sellerEmail, setSellerEmail] = useState<string>(DEFAULT_SELLER_PROFILE.email);
  const [sellerAddress, setSellerAddress] = useState<string>(DEFAULT_SELLER_PROFILE.address);
  const [sellerState, setSellerState] = useState<string>(DEFAULT_SELLER_PROFILE.state);
  const [sellerCity, setSellerCity] = useState<string>(DEFAULT_SELLER_PROFILE.city);
  const [sellerPinCode, setSellerPinCode] = useState<string>(DEFAULT_SELLER_PROFILE.pinCode);
  const [sellerGstin, setSellerGstin] = useState<string>(DEFAULT_SELLER_PROFILE.gstin);
  const [sellerUpi, setSellerUpi] = useState<string>(DEFAULT_SELLER_PROFILE.upiId);
  const [sellerBank, setSellerBank] = useState<string>(DEFAULT_SELLER_PROFILE.bankDetails);
  const [sellerTerms, setSellerTerms] = useState<string>(DEFAULT_SELLER_PROFILE.terms);

  // Line Items & Totals (Default: Lifetime Plan 24,999 + AMC Plan 1,999)
  const [items, setItems] = useState<InvoiceLineItem[]>([
    { id: 'item_1', description: 'Lifetime Plan', qty: 1, rate: 24999 },
    { id: 'item_2', description: 'AMC Plan', qty: 1, rate: 1999 },
  ]);
  const [discount, setDiscount] = useState<number>(0);
  const [gstApplicable, setGstApplicable] = useState<boolean>(false);
  const [taxPercent, setTaxPercent] = useState<number>(18);

  const applyClinicToInvoice = (clinic: ClinicLicense) => {
    setSelectedLicenseKey(clinic.licenseKey);
    setClientClinicName(clinic.clinicName || '');
    setClientName(clinic.doctorName || '');
    setClientPhone(clinic.phone || '');
    setClientEmail(clinic.clinicEmail || '');
    setClientState(clinic.state || '');
    setClientCity(clinic.city || '');
    setClientPinCode(clinic.pinCode || '');
    setPaymentStatus(clinic.paymentStatus || 'PAID');
    setPaymentMode(clinic.paymentMode || 'UPI');
    setInvoiceDate(clinic.setupDate || clinic.issuedAt || todayIso);
    if (clinic.invoiceDetails || clinic.notes) {
      setNotes(clinic.invoiceDetails || clinic.notes || 'Thank you for your business!');
    }

    const cat = (clinic.category || 'DENTAL HMS').toUpperCase();
    const planLabel = clinic.planType === 'TRIAL' ? '15-Day Free Trial' : 'Lifetime Plan';
    const costNum = parseCostNum(clinic.softwareCost);

    const nextItems: InvoiceLineItem[] = [
      {
        id: 'item_sw',
        description: `${cat} — ${planLabel}`,
        qty: 1,
        rate: costNum > 0 ? costNum : (clinic.planType === 'TRIAL' ? 0 : 24999),
      },
      {
        id: 'item_amc',
        description: clinic.amcDetails?.enabled
          ? `AMC Plan (${clinic.amcDetails.startDate} to ${clinic.amcDetails.endDate})`
          : 'AMC Plan',
        qty: 1,
        rate: clinic.amcDetails?.enabled ? (Number(clinic.amcDetails.amount) || 1999) : 1999,
      },
    ];

    setItems(nextItems);
  };

  useEffect(() => {
    const unsubscribe = licenseService.subscribeToClinics((list) => {
      setClinics(list);
      if (list.length > 0) {
        if (initialLicenseKey) {
          const target = list.find((c) => c.licenseKey === initialLicenseKey);
          if (target) {
            applyClinicToInvoice(target);
            return;
          }
        }
        if (!selectedLicenseKey && !editingInvoiceId) {
          applyClinicToInvoice(list[0]);
        }
      }
    });

    const unsubInvoices = licenseService.subscribeToInvoices((list) => {
      setSavedInvoices(list);
    });

    licenseService.getNextInvoiceNumber().then((nextNo) => {
      setInvoiceNo((prev) => (editingInvoiceId ? prev : nextNo));
    });

    licenseService.getInvoiceSellerProfile().then((prof) => {
      if (prof) {
        if (prof.companyName) setSellerCompany(prof.companyName);
        if (prof.legalName) setSellerLegal(prof.legalName);
        if (prof.phone !== undefined) setSellerPhone(prof.phone);
        if (prof.email) setSellerEmail(prof.email);
        if (prof.address !== undefined) setSellerAddress(prof.address);
        if (prof.state !== undefined) setSellerState(prof.state);
        if (prof.city !== undefined) setSellerCity(prof.city);
        if (prof.pinCode !== undefined) setSellerPinCode(prof.pinCode);
        if (prof.gstin !== undefined) setSellerGstin(prof.gstin);
        if (prof.upiId !== undefined) setSellerUpi(prof.upiId);
        if (prof.bankDetails !== undefined) setSellerBank(prof.bankDetails);
        if (prof.terms) setSellerTerms(prof.terms);
      }
    });

    return () => {
      unsubscribe();
      unsubInvoices();
    };
  }, [initialLicenseKey]);

  useEffect(() => {
    if (initialLicenseKey && clinics.length > 0) {
      const target = clinics.find((c) => c.licenseKey === initialLicenseKey);
      if (target) {
        setEditingInvoiceId(null);
        setViewMode('BUILDER');
        applyClinicToInvoice(target);
        licenseService.getNextInvoiceNumber().then(setInvoiceNo);
      }
    }
  }, [initialLicenseKey]);

  const totals = useMemo(() => {
    const subtotal = items.reduce((acc, it) => acc + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0);
    const disc = Math.max(0, Number(discount) || 0);
    const taxable = Math.max(0, subtotal - disc);
    const effectiveGst = gstApplicable ? Math.max(0, Number(taxPercent) || 0) : 0;
    const taxAmt = Math.round((taxable * effectiveGst) / 100);
    const grandTotal = taxable + taxAmt;
    return { subtotal, disc, taxable, effectiveGst, taxAmt, grandTotal };
  }, [items, discount, gstApplicable, taxPercent]);

  const validateInvoiceNoDuplicate = (val: string): boolean => {
    const clean = val.trim().toUpperCase();
    if (!clean) {
      setInvoiceNoError('Invoice number cannot be empty.');
      return true;
    }
    const duplicate = savedInvoices.some(
      (inv) => inv.invoiceNo.trim().toUpperCase() === clean && inv.id !== editingInvoiceId
    );
    if (duplicate) {
      setInvoiceNoError(`Invoice number "${val.trim()}" already exists in database.`);
      return true;
    }
    setInvoiceNoError(null);
    return false;
  };

  const handleSaveOrUpdateInvoice = async () => {
    const cleanNo = invoiceNo.trim();
    if (!cleanNo) {
      setInvoiceNoError('Invoice number cannot be empty.');
      return;
    }
    if (validateInvoiceNoDuplicate(cleanNo)) {
      return;
    }

    const existsInDb = await licenseService.checkInvoiceNumberExists(
      cleanNo,
      editingInvoiceId || undefined
    );
    if (existsInDb) {
      setInvoiceNoError(`Invoice number "${cleanNo}" already exists in database.`);
      return;
    }

    setSavingInvoice(true);
    setSaveToast(null);
    setInvoiceNoError(null);
    const payload = {
      invoiceNo: invoiceNo.trim(),
      invoiceDate,
      clinicLicenseKey: selectedLicenseKey,
      clientClinicName: clientClinicName.trim(),
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      clientEmail: clientEmail.trim(),
      clientState: clientState.trim(),
      clientCity: clientCity.trim(),
      clientPinCode: clientPinCode.trim(),
      paymentStatus,
      paymentMode,
      notes,
      items,
      discount: Number(discount) || 0,
      gstApplicable,
      taxPercent: Number(taxPercent) || 0,
      subtotal: totals.subtotal,
      taxAmt: totals.taxAmt,
      grandTotal: totals.grandTotal,
      sellerCompany,
      sellerLegal,
      sellerPhone,
      sellerEmail,
      sellerAddress,
      sellerState,
      sellerCity,
      sellerPinCode,
      sellerGstin,
      sellerUpi,
      sellerBank,
      sellerTerms,
    };

    try {
      if (editingInvoiceId) {
        await licenseService.updateInvoice(editingInvoiceId, payload);
        setInvoiceNoEditable(false);
        setSaveToast(`Invoice ${payload.invoiceNo} updated!`);
      } else {
        const saved = await licenseService.saveInvoice(payload);
        setEditingInvoiceId(saved.id);
        setInvoiceNoEditable(false);
        setSaveToast(`Invoice ${saved.invoiceNo} saved! Button switched to Update Invoice.`);
      }
      setTimeout(() => setSaveToast(null), 3200);
    } catch (err: any) {
      alert(err?.message || 'Failed to save invoice.');
    } finally {
      setSavingInvoice(false);
    }
  };

  const handleStartNewInvoice = async () => {
    setEditingInvoiceId(null);
    setInvoiceNoEditable(false);
    setInvoiceNoError(null);
    setViewMode('BUILDER');
    const nextNo = await licenseService.getNextInvoiceNumber();
    setInvoiceNo(nextNo);
    setInvoiceDate(todayIso);
    setItems([
      { id: 'item_1', description: 'Lifetime Plan', qty: 1, rate: 24999 },
      { id: 'item_2', description: 'AMC Plan', qty: 1, rate: 1999 },
    ]);
  };

  const handleLoadSavedInvoice = (inv: SavedInvoice) => {
    setEditingInvoiceId(inv.id);
    setInvoiceNoEditable(false);
    setInvoiceNoError(null);
    setInvoiceNo(inv.invoiceNo);
    setInvoiceDate(inv.invoiceDate);
    setSelectedLicenseKey(inv.clinicLicenseKey || '');
    setClientClinicName(inv.clientClinicName || '');
    setClientName(inv.clientName || '');
    setClientPhone(inv.clientPhone || '');
    setClientEmail(inv.clientEmail || '');
    setClientState(inv.clientState || '');
    setClientCity(inv.clientCity || '');
    setClientPinCode(inv.clientPinCode || '');
    setPaymentStatus(inv.paymentStatus || 'PAID');
    setPaymentMode(inv.paymentMode || 'UPI');
    setNotes(inv.notes || '');
    setItems(inv.items && inv.items.length > 0 ? inv.items : [{ id: 'item_1', description: 'Software License', qty: 1, rate: 0 }]);
    setDiscount(inv.discount || 0);
    setGstApplicable(Boolean(inv.gstApplicable));
    setTaxPercent(inv.taxPercent ?? 18);
    if (inv.sellerCompany) setSellerCompany(inv.sellerCompany);
    if (inv.sellerLegal) setSellerLegal(inv.sellerLegal);
    if (inv.sellerPhone !== undefined) setSellerPhone(inv.sellerPhone);
    if (inv.sellerEmail) setSellerEmail(inv.sellerEmail);
    if (inv.sellerAddress !== undefined) setSellerAddress(inv.sellerAddress);
    if (inv.sellerState !== undefined) setSellerState(inv.sellerState);
    if (inv.sellerCity !== undefined) setSellerCity(inv.sellerCity);
    if (inv.sellerPinCode !== undefined) setSellerPinCode(inv.sellerPinCode);
    if (inv.sellerGstin !== undefined) setSellerGstin(inv.sellerGstin);
    if (inv.sellerUpi !== undefined) setSellerUpi(inv.sellerUpi);
    if (inv.sellerBank !== undefined) setSellerBank(inv.sellerBank);
    if (inv.sellerTerms) setSellerTerms(inv.sellerTerms);
    setViewMode('BUILDER');
  };

  const handleDeleteSavedInvoice = async (inv: SavedInvoice) => {
    if (!window.confirm(`Delete saved invoice ${inv.invoiceNo} (${inv.clientClinicName})?`)) return;
    await licenseService.deleteInvoice(inv.id);
    if (editingInvoiceId === inv.id) {
      await handleStartNewInvoice();
    }
  };

  const historyAnalytics = useMemo(() => {
    const totalCount = savedInvoices.length;
    const totalBilled = savedInvoices.reduce((acc, x) => acc + (Number(x.grandTotal) || 0), 0);
    const paidList = savedInvoices.filter((x) => x.paymentStatus === 'PAID');
    const pendingList = savedInvoices.filter((x) => x.paymentStatus === 'PENDING');
    const paidAmount = paidList.reduce((acc, x) => acc + (Number(x.grandTotal) || 0), 0);
    const pendingAmount = pendingList.reduce((acc, x) => acc + (Number(x.grandTotal) || 0), 0);
    return {
      totalCount,
      totalBilled,
      paidCount: paidList.length,
      paidAmount,
      pendingCount: pendingList.length,
      pendingAmount,
    };
  }, [savedInvoices]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.toLowerCase().trim();
    return savedInvoices.filter((inv) => {
      const matchesSearch =
        !q ||
        inv.invoiceNo.toLowerCase().includes(q) ||
        inv.clientClinicName.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        inv.clientPhone.toLowerCase().includes(q);
      const matchesFilter = historyFilter === 'ALL' || inv.paymentStatus === historyFilter;
      return matchesSearch && matchesFilter;
    });
  }, [savedInvoices, historySearch, historyFilter]);

  // 1. Print Button (Chrome native live print preview in same tab — zero new windows)
  const handlePrint = () => {
    const prevTitle = document.title;
    const safeClinic = (clientClinicName || 'Client').replace(/[^a-zA-Z0-9]+/g, '_');
    document.title = `Invoice_${safeClinic}_${invoiceNo}`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  };

  // 2. Download Button (Downloads standalone A4 HTML invoice directly to Admin PC)
  const handleDownload = () => {
    const sheetEl = document.getElementById('invoice-a4-sheet');
    if (!sheetEl) return;

    const safeClinic = (clientClinicName || 'Client').replace(/[^a-zA-Z0-9]+/g, '_');
    const filename = `Invoice_${safeClinic}_${invoiceNo}.html`;

    const standaloneHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Invoice ${invoiceNo} - ${clientClinicName || 'Client'}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { margin: 0; padding: 24px; background: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; }
  .a4-wrap { max-width: 210mm; min-height: 280mm; margin: 0 auto; background: #ffffff; padding: 16mm 14mm; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box; }
  @media print { body { background: #ffffff; padding: 0; } .a4-wrap { border: none; padding: 0; max-width: 100%; } }
  ${INVOICE_SHEET_PRINT_CSS}
</style>
</head>
<body>
  <div class="a4-wrap">${sheetEl.innerHTML}</div>
</body>
</html>`;

    const blob = new Blob([standaloneHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // 3. WhatsApp Button
  const handleWhatsApp = () => {
    const itemsText = items
      .map((it, idx) => `${idx + 1}. ${it.description} (x${it.qty}) - ₹${((it.qty || 0) * (it.rate || 0)).toLocaleString('en-IN')}`)
      .join('\n');

    const msg =
      `Hello ${clientName || clientClinicName || 'Doctor'},\n\n` +
      `Here are your invoice details from *${sellerCompany}*:\n\n` +
      `*Invoice No:* ${invoiceNo}\n` +
      `*Date:* ${formatDateOnly(invoiceDate)}\n` +
      `*Clinic:* ${clientClinicName}\n\n` +
      `*Items:*\n${itemsText}\n\n` +
      `*Total Amount:* ₹${totals.grandTotal.toLocaleString('en-IN')}\n` +
      `*Payment Status:* ${paymentStatus} (${paymentMode})\n\n` +
      `Thank you for choosing ${sellerCompany}!`;

    navigator.clipboard?.writeText(msg).catch(() => { });
    const digits = clientPhone.replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    const url = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const clientLocationLine = [clientCity, clientState, clientPinCode]
    .filter(Boolean)
    .join(', ');

  const sellerLocationLine = [sellerCity, sellerState, sellerPinCode]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="inv-page-layout">
      {/* Page Header (Hidden on Print) */}
      <div className="inv-page-header no-print">
        <div>
          <h2 className="inv-page-title">
            {viewMode === 'HISTORY' ? 'Invoice History' : 'Invoice Tracker'}
          </h2>
          <p className="inv-page-sub">
            {viewMode === 'HISTORY'
              ? 'View all saved invoices, check billed totals, and reload any invoice to edit or print.'
              : 'Pick a clinic to auto-fill details, edit if needed, and save, print, or share an A4 invoice.'}
          </p>
        </div>

        <div className="inv-actions-bar">
          {viewMode === 'BUILDER' ? (
            <>
              {editingInvoiceId && (
                <button type="button" onClick={handleStartNewInvoice} className="inv-btn inv-btn-download">
                  <Plus size={15} />
                  <span>New Invoice</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveOrUpdateInvoice}
                disabled={savingInvoice}
                className={`inv-btn ${editingInvoiceId ? 'inv-btn-update' : 'inv-btn-save'}`}
              >
                {savingInvoice ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                <span>{savingInvoice ? 'Saving...' : editingInvoiceId ? 'Update Invoice' : 'Save Invoice'}</span>
              </button>
              <button type="button" onClick={handlePrint} className="inv-btn inv-btn-print">
                <Printer size={15} />
                <span>Print</span>
              </button>
              <button type="button" onClick={handleDownload} className="inv-btn inv-btn-download">
                <Download size={15} />
                <span>Download</span>
              </button>
              <button type="button" onClick={handleWhatsApp} className="inv-btn inv-btn-whatsapp">
                <MessageSquare size={15} />
                <span>WhatsApp</span>
              </button>
              <button type="button" onClick={() => setViewMode('HISTORY')} className="inv-btn inv-btn-history">
                <History size={15} />
                <span>Invoice History ({savedInvoices.length})</span>
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setViewMode('BUILDER')} className="inv-btn inv-btn-download">
                <ArrowLeft size={15} />
                <span>Back to Builder</span>
              </button>
              <button type="button" onClick={handleStartNewInvoice} className="inv-btn inv-btn-print">
                <Plus size={15} />
                <span>Create New Invoice</span>
              </button>
            </>
          )}
        </div>
      </div>

      {saveToast && (
        <div className="inv-toast no-print">
          <CheckCircle2 size={15} />
          <span>{saveToast}</span>
        </div>
      )}

      {viewMode === 'HISTORY' ? (
        <div className="inv-history-wrap no-print">
          {/* Analytics Cards */}
          <div className="inv-hist-cards">
            <div className="inv-h-card">
              <div className="inv-h-top">
                <span>TOTAL SAVED INVOICES</span>
                <FileText size={15} color="var(--color-primary)" />
              </div>
              <div className="inv-h-val font-mono">{historyAnalytics.totalCount}</div>
              <div className="inv-h-sub">Stored in Firebase</div>
            </div>

            <div className="inv-h-card">
              <div className="inv-h-top">
                <span>TOTAL BILLED AMOUNT</span>
                <IndianRupee size={15} color="#8b5cf6" />
              </div>
              <div className="inv-h-val font-mono" style={{ color: '#8b5cf6' }}>
                ₹{historyAnalytics.totalBilled.toLocaleString('en-IN')}
              </div>
              <div className="inv-h-sub">Across all saved invoices</div>
            </div>

            <div className="inv-h-card">
              <div className="inv-h-top">
                <span>PAID INVOICES</span>
                <CheckCircle2 size={15} color="#10b981" />
              </div>
              <div className="inv-h-val font-mono" style={{ color: '#10b981' }}>
                ₹{historyAnalytics.paidAmount.toLocaleString('en-IN')}
              </div>
              <div className="inv-h-sub">{historyAnalytics.paidCount} invoice(s) paid</div>
            </div>

            <div className="inv-h-card">
              <div className="inv-h-top">
                <span>PENDING INVOICES</span>
                <Clock size={15} color="#f59e0b" />
              </div>
              <div className="inv-h-val font-mono" style={{ color: '#f59e0b' }}>
                ₹{historyAnalytics.pendingAmount.toLocaleString('en-IN')}
              </div>
              <div className="inv-h-sub">{historyAnalytics.pendingCount} invoice(s) pending</div>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="inv-hist-toolbar">
            <div className="inv-hist-search">
              <Search size={15} color="var(--color-text-muted)" />
              <input
                type="text"
                placeholder="Search by Invoice #, clinic name, client name, phone..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>

            <div className="inv-hist-pills">
              <button type="button" onClick={() => setHistoryFilter('ALL')} className={`inv-hpill ${historyFilter === 'ALL' ? 'active' : ''}`}>
                All ({savedInvoices.length})
              </button>
              <button type="button" onClick={() => setHistoryFilter('PAID')} className={`inv-hpill ${historyFilter === 'PAID' ? 'active' : ''}`}>
                Paid ({historyAnalytics.paidCount})
              </button>
              <button type="button" onClick={() => setHistoryFilter('PENDING')} className={`inv-hpill ${historyFilter === 'PENDING' ? 'active' : ''}`}>
                Pending ({historyAnalytics.pendingCount})
              </button>
            </div>
          </div>

          {/* Saved Invoices Table */}
          <div className="inv-hist-table-wrap">
            {filteredHistory.length === 0 ? (
              <div className="inv-hist-empty">
                <FileText size={36} color="var(--color-text-muted)" />
                <h4>No Saved Invoices Found</h4>
                <p>Click &quot;Save Invoice&quot; in the Invoice Builder to store an invoice record here.</p>
              </div>
            ) : (
              <table className="inv-hist-table">
                <thead>
                  <tr>
                    <th style={{ width: '55px', textAlign: 'center' }}>SR NO</th>
                    <th style={{ width: '145px' }}>INVOICE #</th>
                    <th style={{ width: '115px' }}>DATE</th>
                    <th style={{ minWidth: '210px' }}>CLINIC / CLIENT</th>
                    <th style={{ minWidth: '200px' }}>ITEMS</th>
                    <th style={{ width: '130px', textAlign: 'right' }}>AMOUNT (₹)</th>
                    <th style={{ width: '110px', textAlign: 'center' }}>STATUS</th>
                    <th style={{ width: '170px', textAlign: 'right' }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((inv, idx) => (
                    <tr key={inv.id}>
                      <td style={{ textAlign: 'center', color: 'var(--color-text-muted)', fontWeight: 700 }}>
                        #{idx + 1}
                      </td>
                      <td>
                        <strong className="font-mono" style={{ color: 'var(--color-primary)' }}>
                          {inv.invoiceNo}
                        </strong>
                      </td>
                      <td>{formatDateOnly(inv.invoiceDate)}</td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--color-heading)' }}>{inv.clientClinicName || '—'}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>
                          {inv.clientName} {inv.clientPhone ? `• ${inv.clientPhone}` : ''}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                          {inv.items?.[0]?.description || 'Software License'}
                          {(inv.items?.length || 0) > 1 ? ` (+${inv.items.length - 1} more)` : ''}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 800, color: 'var(--color-heading)' }}>
                        ₹{Number(inv.grandTotal || 0).toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={`inv-st-pill ${inv.paymentStatus === 'PENDING' ? 'st-pend' : 'st-paid'}`}>
                          {inv.paymentStatus}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => handleLoadSavedInvoice(inv)}
                            className="inv-tbl-btn btn-edit"
                            title="Load into Builder to Edit / Print / Download"
                          >
                            <Edit3 size={12} />
                            <span>Edit / Print</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSavedInvoice(inv)}
                            className="inv-tbl-btn btn-del"
                            title="Delete Saved Invoice"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
      /* Main 2-Column Builder + Live A4 Preview */
      <div className="inv-workspace">
        {/* LEFT PANE: Editable Form (Hidden on Print) */}
        <div className="inv-left-pane no-print">
          {/* 1. Select Clinic */}
          <div className="inv-card">
            <div className="inv-card-title">
              <Building2 size={14} color="var(--color-primary)" />
              <span>Select Registered Clinic</span>
            </div>
            <select
              className="inv-input"
              value={selectedLicenseKey}
              onChange={(e) => {
                const key = e.target.value;
                setSelectedLicenseKey(key);
                const found = clinics.find((c) => c.licenseKey === key);
                if (found) applyClinicToInvoice(found);
              }}
            >
              <option value="">-- Custom / Manual Client --</option>
              {clinics.map((c) => (
                <option key={c.licenseKey} value={c.licenseKey}>
                  {c.clinicName} ({c.doctorName}) — {(c.category || 'DENTAL HMS').toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Invoice & Payment Details */}
          <div className="inv-card">
            <div className="inv-card-title">Invoice &amp; Payment Details</div>
            <div className="inv-grid-2">
              <div>
                <label className="inv-lbl">Invoice No</label>
                <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                  <input
                    type="text"
                    readOnly={!invoiceNoEditable}
                    className={`inv-input ${!invoiceNoEditable ? 'inv-input-locked' : ''} ${invoiceNoError ? 'inv-input-err' : ''}`}
                    value={invoiceNo}
                    onChange={(e) => {
                      const val = e.target.value;
                      setInvoiceNo(val);
                      validateInvoiceNoDuplicate(val);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setInvoiceNoEditable(!invoiceNoEditable)}
                    className="inv-mini-edit-btn"
                    title={invoiceNoEditable ? 'Done editing invoice number' : 'Edit invoice number'}
                  >
                    {invoiceNoEditable ? <Check size={13} color="#10b981" /> : <Pencil size={13} />}
                  </button>
                </div>
                {invoiceNoError && (
                  <div className="inv-err-msg">
                    <AlertCircle size={12} style={{ flexShrink: 0 }} />
                    <span>{invoiceNoError}</span>
                  </div>
                )}
              </div>
              <div>
                <label className="inv-lbl">Invoice Date</label>
                <input type="date" className="inv-input" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
              </div>
            </div>
            <div className="inv-grid-2">
              <div>
                <label className="inv-lbl">Payment Status</label>
                <select
                  className="inv-input"
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                >
                  <option value="PAID">PAID</option>
                  <option value="PENDING">PENDING</option>
                </select>
              </div>
              <div>
                <label className="inv-lbl">Payment Mode</label>
                <select
                  className="inv-input"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                >
                  <option value="UPI">UPI / QR</option>
                  <option value="BANK TRANSFER">Bank Transfer</option>
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="FREE TRIAL">Free Trial</option>
                </select>
              </div>
            </div>
          </div>

          {/* 3. Client (Bill To) Details */}
          <div className="inv-card">
            <div className="inv-card-title">Client Details (Bill To)</div>
            <div className="inv-grid-2">
              <div>
                <label className="inv-lbl">Clinic / Hospital Name</label>
                <input type="text" className="inv-input" value={clientClinicName} onChange={(e) => setClientClinicName(e.target.value)} />
              </div>
              <div>
                <label className="inv-lbl">Client Name</label>
                <input type="text" className="inv-input" value={clientName} onChange={(e) => setClientName(e.target.value)} />
              </div>
            </div>
            <div className="inv-grid-2">
              <div>
                <label className="inv-lbl">Mobile Number</label>
                <input type="text" className="inv-input" value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} />
              </div>
              <div>
                <label className="inv-lbl">Email Address</label>
                <input type="email" className="inv-input" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} />
              </div>
            </div>
            <div className="inv-grid-3">
              <div>
                <label className="inv-lbl">State</label>
                <input type="text" className="inv-input" value={clientState} onChange={(e) => setClientState(e.target.value)} />
              </div>
              <div>
                <label className="inv-lbl">City</label>
                <input type="text" className="inv-input" value={clientCity} onChange={(e) => setClientCity(e.target.value)} />
              </div>
              <div>
                <label className="inv-lbl">PIN Code</label>
                <input type="text" className="inv-input" value={clientPinCode} onChange={(e) => setClientPinCode(e.target.value)} />
              </div>
            </div>
          </div>

          {/* 4. Line Items & Totals */}
          <div className="inv-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="inv-card-title" style={{ margin: 0 }}>Invoice Line Items</div>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { id: `item_${Date.now()}`, description: 'Additional Service / Module', qty: 1, rate: 0 },
                  ])
                }
                className="inv-mini-add"
              >
                <Plus size={12} />
                <span>Add Item</span>
              </button>
            </div>

            <div className="inv-items-edit-list">
              {items.map((item) => (
                <div key={item.id} className="inv-item-edit-row">
                  <input
                    type="text"
                    placeholder="Description"
                    className="inv-input"
                    value={item.description}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) => (x.id === item.id ? { ...x, description: e.target.value } : x))
                      )
                    }
                  />
                  <input
                    type="number"
                    min={1}
                    title="Qty"
                    className="inv-input inv-qty-in"
                    value={item.qty}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) => (x.id === item.id ? { ...x, qty: Number(e.target.value) || 1 } : x))
                      )
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    title="Rate (₹)"
                    className="inv-input inv-rate-in"
                    value={item.rate}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) => (x.id === item.id ? { ...x, rate: Number(e.target.value) || 0 } : x))
                      )
                    }
                  />
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                      className="inv-del-item"
                      title="Remove item"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="inv-grid-2">
              <div>
                <label className="inv-lbl">Discount (₹)</label>
                <input type="number" min={0} className="inv-input" value={discount} onChange={(e) => setDiscount(Number(e.target.value) || 0)} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                <label className="inv-gst-check">
                  <input
                    type="checkbox"
                    checked={gstApplicable}
                    onChange={(e) => setGstApplicable(e.target.checked)}
                    style={{ width: '15px', height: '15px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                  <span>GST Applicable? (Yes / No)</span>
                </label>
              </div>
            </div>

            {gstApplicable && (
              <div>
                <label className="inv-lbl">GST Percentage (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  placeholder="e.g. 18"
                  className="inv-input"
                  value={taxPercent}
                  onChange={(e) => setTaxPercent(Number(e.target.value) || 0)}
                />
              </div>
            )}

            <div>
              <label className="inv-lbl">Invoice Note</label>
              <input type="text" className="inv-input" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>

          {/* 5. Supplier Details (Collapsible) */}
          <div className="inv-card">
            <button
              type="button"
              onClick={() => setSupplierOpen(!supplierOpen)}
              className="inv-collapse-btn"
            >
              <span>Supplier / Seller Details ({sellerCompany})</span>
              {supplierOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>

            {supplierOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                <div className="inv-grid-2">
                  <div>
                    <label className="inv-lbl">Company Name</label>
                    <input type="text" className="inv-input" value={sellerCompany} onChange={(e) => setSellerCompany(e.target.value)} />
                  </div>
                  <div>
                    <label className="inv-lbl">Legal Name</label>
                    <input type="text" className="inv-input" value={sellerLegal} onChange={(e) => setSellerLegal(e.target.value)} />
                  </div>
                </div>
                <div className="inv-grid-2">
                  <div>
                    <label className="inv-lbl">Phone</label>
                    <input type="text" className="inv-input" value={sellerPhone} onChange={(e) => setSellerPhone(e.target.value)} />
                  </div>
                  <div>
                    <label className="inv-lbl">Email</label>
                    <input type="email" className="inv-input" value={sellerEmail} onChange={(e) => setSellerEmail(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label className="inv-lbl">Street Address</label>
                  <input
                    type="text"
                    placeholder="Office / Shop No, Building, Street"
                    className="inv-input"
                    value={sellerAddress}
                    onChange={(e) => setSellerAddress(e.target.value)}
                  />
                </div>
                <div className="inv-grid-3">
                  <div>
                    <label className="inv-lbl">State</label>
                    <input type="text" placeholder="e.g. Maharashtra" className="inv-input" value={sellerState} onChange={(e) => setSellerState(e.target.value)} />
                  </div>
                  <div>
                    <label className="inv-lbl">City</label>
                    <input type="text" placeholder="e.g. Mumbai" className="inv-input" value={sellerCity} onChange={(e) => setSellerCity(e.target.value)} />
                  </div>
                  <div>
                    <label className="inv-lbl">PIN Code</label>
                    <input type="text" placeholder="400001" className="inv-input" value={sellerPinCode} onChange={(e) => setSellerPinCode(e.target.value)} />
                  </div>
                </div>
                <div className="inv-grid-2">
                  <div>
                    <label className="inv-lbl">GSTIN (Optional)</label>
                    <input type="text" className="inv-input" value={sellerGstin} onChange={(e) => setSellerGstin(e.target.value)} />
                  </div>
                  <div>
                    <label className="inv-lbl">UPI ID (Optional)</label>
                    <input type="text" className="inv-input" value={sellerUpi} onChange={(e) => setSellerUpi(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label className="inv-lbl">Bank Details (Optional)</label>
                  <input type="text" className="inv-input" value={sellerBank} onChange={(e) => setSellerBank(e.target.value)} />
                </div>
                <div>
                  <label className="inv-lbl">Terms &amp; Conditions</label>
                  <textarea rows={2} className="inv-textarea" value={sellerTerms} onChange={(e) => setSellerTerms(e.target.value)} />
                </div>
                <span style={{ fontSize: '0.69rem', color: 'var(--color-text-muted)' }}>
                  Changes here only apply to this invoice. To update defaults permanently, edit Company Info in Settings.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT PANE: Live A4 Print Preview */}
        <div className="inv-right-pane">
          <div id="invoice-a4-sheet" className="a4-sheet">
            {/* Top Brand Header (No Logo — Company Details Only) */}
            <div className="a4-top-header">
              <div className="a4-seller-block">
                <div className="a4-company">{sellerCompany}</div>
                {sellerLegal && (
                  <div className="a4-legal-name">{sellerLegal}</div>
                )}
                {sellerAddress && <div className="a4-meta-sm">{sellerAddress}</div>}
                {sellerLocationLine && <div className="a4-meta-sm">{sellerLocationLine}</div>}
                {sellerPhone && (
                  <div className="a4-meta-sm">
                    <strong>Phone Number :</strong> {sellerPhone}
                  </div>
                )}
                {sellerEmail && (
                  <div className="a4-meta-sm">
                    <strong>Gmail :</strong> {sellerEmail}
                  </div>
                )}
                {sellerGstin && <div className="a4-meta-sm"><strong>GSTIN :</strong> {sellerGstin}</div>}
              </div>
            </div>

            {/* Centered Title with Horizontal Lines */}
            <div className="a4-title-rule-row">
              <span className="a4-rule-line" />
              <span className="a4-main-title">
                {totals.effectiveGst > 0 ? 'TAX INVOICE' : 'INVOICE'}
              </span>
              <span className="a4-rule-line" />
            </div>

            {/* Bill To + Bordered Invoice Metadata Table */}
            <div className="a4-mid-grid">
              <div className="a4-bill-col">
                <div className="a4-bill-heading">Bill To</div>
                <div className="a4-bill-name">{clientClinicName || 'Hospital / Clinic Name'}</div>
                {clientName && <div className="a4-bill-line">{clientName}</div>}
                {clientLocationLine && <div className="a4-bill-line">{clientLocationLine}</div>}
                {clientPhone && (
                  <div className="a4-bill-line">
                    <strong>Phone Number :</strong> {clientPhone}
                  </div>
                )}
                {clientEmail && (
                  <div className="a4-bill-line">
                    <strong>Gmail :</strong> {clientEmail}
                  </div>
                )}

                {(sellerUpi || sellerBank) && (
                  <div style={{ marginTop: '16px' }}>
                    <div className="a4-bill-heading">Payment Details</div>
                    {sellerUpi && <div className="a4-bill-line">UPI: {sellerUpi}</div>}
                    {sellerBank && <div className="a4-bill-line">{sellerBank}</div>}
                  </div>
                )}
              </div>

              <div className="a4-meta-col">
                <table className="a4-meta-table">
                  <tbody>
                    <tr>
                      <td className="a4-meta-key">Invoice#</td>
                      <td className="a4-meta-val">{invoiceNo}</td>
                    </tr>
                    <tr>
                      <td className="a4-meta-key">Invoice Date</td>
                      <td className="a4-meta-val">{formatDateOnly(invoiceDate)}</td>
                    </tr>
                    <tr>
                      <td className="a4-meta-key">Payment Status</td>
                      <td className="a4-meta-val">{paymentStatus}</td>
                    </tr>
                    <tr>
                      <td className="a4-meta-key">Payment Mode</td>
                      <td className="a4-meta-val">{paymentMode}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Line Items Table */}
            <table className="a4-table">
              <thead>
                <tr>
                  <th style={{ width: '44px', textAlign: 'center' }}>#</th>
                  <th>Item &amp; Description</th>
                  <th style={{ width: '72px', textAlign: 'right' }}>Qty</th>
                  <th style={{ width: '112px', textAlign: 'right' }}>Rate</th>
                  <th style={{ width: '122px', textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const lineAmt = (Number(it.qty) || 0) * (Number(it.rate) || 0);
                  return (
                    <tr key={it.id}>
                      <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                      <td>
                        <div className="a4-item-title">{it.description || 'Software License'}</div>
                      </td>
                      <td style={{ textAlign: 'right' }}>{(Number(it.qty) || 0).toFixed(2)}</td>
                      <td style={{ textAlign: 'right' }}>₹{(Number(it.rate) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td style={{ textAlign: 'right' }}>₹{lineAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Bottom Summary + Notes */}
            <div className="a4-bottom-grid">
              <div className="a4-bottom-left">
                <div className="a4-thanks-text">{notes || 'Thanks for your business.'}</div>
                <div className="a4-words-mini">
                  <strong>In Words:</strong> {numberToIndianWords(totals.grandTotal)}
                </div>
              </div>

              <div className="a4-bottom-right">
                <div className="a4-sum-row">
                  <span>Sub Total</span>
                  <span>₹{totals.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                {totals.disc > 0 && (
                  <div className="a4-sum-row">
                    <span>Discount</span>
                    <span>- ₹{totals.disc.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                )}
                {totals.effectiveGst > 0 && (
                  <div className="a4-sum-row">
                    <span>GST ({totals.effectiveGst}%)</span>
                    <span>₹{totals.taxAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                )}
                <div className="a4-sum-divider" />
                <div className="a4-sum-total-row">
                  <span>Total</span>
                  <span>₹{totals.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>

                <div className="a4-balance-bar">
                  <span>{paymentStatus === 'PAID' ? 'Amount Paid' : 'Balance Due'}</span>
                  <span>₹{totals.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </div>
            </div>

            {/* Terms & Conditions placed below Amount Paid with ~2 rows gap */}
            <div className="a4-terms-block">
              <div className="a4-terms-title">Terms &amp; Conditions</div>
              <div className="a4-terms-text">{sellerTerms}</div>
            </div>

            <div className="a4-bottom-rule" />
          </div>
        </div>
      </div>
      )}

      <style>{`
        .inv-page-layout {
          max-width: 1400px;
          margin: 0 auto;
          padding: 24px 40px 40px 40px;
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .inv-page-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
        }
        .inv-page-title { margin: 0; font-size: 1.32rem; font-weight: 800; color: var(--color-heading); }
        .inv-page-sub { margin: 2px 0 0 0; font-size: 0.76rem; color: var(--color-text-secondary); }
        .inv-actions-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .inv-btn {
          display: inline-flex; align-items: center; gap: 6px; height: 38px; padding: 0 16px;
          border-radius: 9px; border: none; font-size: 0.80rem; font-weight: 700; cursor: pointer;
          transition: transform 0.12s ease;
        }
        .inv-btn:hover { transform: translateY(-1px); }
        .inv-btn-print { background: var(--color-primary); color: #ffffff; }
        .inv-btn-download { background: var(--color-surface); color: var(--color-heading); border: 1px solid var(--color-border); }
        .inv-btn-whatsapp { background: #10b981; color: #ffffff; }
        .inv-btn-save { background: #0f766e; color: #ffffff; }
        .inv-btn-update { background: #d97706; color: #ffffff; }
        .inv-btn-history { background: rgba(139, 92, 246, 0.14); color: #8b5cf6; border: 1px solid rgba(139, 92, 246, 0.35); }
        .inv-toast {
          display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 10px;
          background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #10b981;
          font-size: 0.80rem; font-weight: 700;
        }
        .inv-history-wrap { display: flex; flex-direction: column; gap: 16px; }
        .inv-hist-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
        @media (max-width: 960px) { .inv-hist-cards { grid-template-columns: repeat(2, 1fr); } }
        @media (max-width: 560px) { .inv-hist-cards { grid-template-columns: 1fr; } }
        .inv-h-card {
          background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 12px;
          padding: 14px 16px; display: flex; flex-direction: column; gap: 6px; box-shadow: var(--card-shadow);
        }
        .inv-h-top { display: flex; align-items: center; justify-content: space-between; font-size: 0.70rem; font-weight: 700; color: var(--color-text-secondary); letter-spacing: 0.04em; }
        .inv-h-val { font-size: 1.40rem; font-weight: 800; color: var(--color-heading); }
        .inv-h-sub { font-size: 0.70rem; color: var(--color-text-muted); }
        .inv-hist-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
        .inv-hist-search {
          display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 12px; border-radius: 8px;
          border: 1px solid var(--color-border); background: var(--color-surface); flex: 1; min-width: 240px; max-width: 420px;
        }
        .inv-hist-search input { flex: 1; border: none; background: transparent; color: var(--color-heading); font-size: 0.80rem; outline: none; }
        .inv-hist-pills { display: flex; gap: 6px; flex-wrap: wrap; }
        .inv-hpill {
          height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--color-border);
          background: var(--color-surface); color: var(--color-text-secondary); font-size: 0.74rem; font-weight: 700; cursor: pointer;
        }
        .inv-hpill.active { border-color: var(--color-primary); background: rgba(37, 99, 235, 0.12); color: var(--color-heading); }
        .inv-hist-table-wrap { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 12px; overflow-x: auto; }
        .inv-hist-table { width: 100%; border-collapse: collapse; }
        .inv-hist-table th {
          text-align: left; padding: 12px 14px; font-size: 0.69rem; font-weight: 800; letter-spacing: 0.05em;
          color: var(--color-text-muted); border-bottom: 1px solid var(--color-border); background: var(--color-surface-secondary); white-space: nowrap;
        }
        .inv-hist-table td { padding: 12px 14px; border-bottom: 1px solid var(--color-border); font-size: 0.80rem; vertical-align: middle; }
        .inv-st-pill { font-size: 0.65rem; font-weight: 800; padding: 2px 9px; border-radius: 999px; }
        .st-paid { color: #10b981; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); }
        .st-pend { color: #f59e0b; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); }
        .inv-tbl-btn {
          display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 9px; border-radius: 6px;
          border: 1px solid var(--color-border); background: var(--color-surface-secondary); color: var(--color-heading);
          font-size: 0.71rem; font-weight: 700; cursor: pointer;
        }
        .inv-tbl-btn.btn-edit:hover { border-color: var(--color-primary); color: var(--color-primary); }
        .inv-tbl-btn.btn-del:hover { border-color: #ef4444; color: #ef4444; }
        .inv-hist-empty { padding: 44px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }
        .inv-hist-empty h4 { margin: 0; color: var(--color-heading); }
        .inv-hist-empty p { margin: 0; font-size: 0.78rem; color: var(--color-text-secondary); }
        .spin { animation: invSpin 0.8s linear infinite; }
        @keyframes invSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

        .inv-workspace {
          display: grid;
          grid-template-columns: 440px 1fr;
          gap: 20px;
          align-items: start;
        }
        @media (max-width: 1120px) {
          .inv-workspace { grid-template-columns: 1fr; }
        }
        @media (max-width: 640px) {
          .inv-page-layout { padding: 16px 12px; }
        }

        .inv-left-pane { display: flex; flex-direction: column; gap: 12px; }
        .inv-card {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 12px;
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 9px;
        }
        .inv-card-title {
          display: flex; align-items: center; gap: 6px; font-size: 0.75rem; font-weight: 800;
          text-transform: uppercase; letter-spacing: 0.04em; color: var(--color-primary);
        }
        .inv-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .inv-grid-3 { display: grid; grid-template-columns: 1fr 1fr 0.75fr; gap: 8px; }
        .inv-lbl { display: block; font-size: 0.70rem; font-weight: 700; color: var(--color-text-secondary); margin-bottom: 3px; }
        .inv-input {
          width: 100%; height: 34px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--color-border);
          background: var(--color-surface-secondary); color: var(--color-heading); font-size: 0.78rem; box-sizing: border-box;
        }
        .inv-input-locked { opacity: 0.85; cursor: default; font-weight: 700; }
        .inv-input-err { border-color: #ef4444 !important; }
        .inv-mini-edit-btn {
          width: 34px; height: 34px; border-radius: 7px; border: 1px solid var(--color-border);
          background: var(--color-surface-secondary); color: var(--color-text-secondary);
          display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;
        }
        .inv-mini-edit-btn:hover { border-color: var(--color-primary); color: var(--color-primary); }
        .inv-err-msg {
          display: flex; align-items: center; gap: 5px; margin-top: 4px;
          font-size: 0.70rem; font-weight: 700; color: #ef4444;
        }
        .inv-textarea {
          width: 100%; padding: 7px 10px; border-radius: 7px; border: 1px solid var(--color-border);
          background: var(--color-surface-secondary); color: var(--color-heading); font-size: 0.76rem; box-sizing: border-box; resize: vertical;
        }
        .inv-mini-add {
          display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 9px; border-radius: 6px;
          border: 1px solid var(--color-primary); background: rgba(37, 99, 235, 0.12); color: var(--color-primary);
          font-size: 0.70rem; font-weight: 700; cursor: pointer;
        }
        .inv-items-edit-list { display: flex; flex-direction: column; gap: 6px; }
        .inv-item-edit-row { display: flex; align-items: center; gap: 6px; }
        .inv-qty-in { width: 58px; flex-shrink: 0; text-align: center; }
        .inv-rate-in { width: 92px; flex-shrink: 0; }
        .inv-del-item {
          width: 30px; height: 34px; border-radius: 7px; border: 1px solid rgba(239, 68, 68, 0.4);
          background: rgba(239, 68, 68, 0.1); color: #ef4444; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;
        }
        .inv-collapse-btn {
          width: 100%; display: flex; align-items: center; justify-content: space-between; background: transparent;
          border: none; color: var(--color-heading); font-size: 0.78rem; font-weight: 800; cursor: pointer; padding: 0;
        }
        .inv-save-seller-btn {
          display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 32px; border-radius: 7px;
          border: 1px solid #10b981; background: rgba(16, 185, 129, 0.12); color: #10b981; font-size: 0.74rem; font-weight: 700; cursor: pointer;
        }
        .inv-gst-check {
          display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 10px;
          border-radius: 7px; border: 1px solid var(--color-border); background: var(--color-surface-secondary);
          color: var(--color-heading); font-size: 0.76rem; font-weight: 700; cursor: pointer;
        }

        .inv-right-pane {
          background: var(--color-surface-secondary);
          border: 1px solid var(--color-border);
          border-radius: 14px;
          padding: 20px;
          display: flex;
          justify-content: center;
        }

        /* Crisp A4 Sheet (always white paper look) */
        .a4-sheet {
          width: 100%;
          max-width: 210mm;
          min-height: 265mm;
          background: #ffffff;
          color: #0f172a;
          padding: 14mm 14mm;
          border-radius: 6px;
          box-shadow: 0 12px 35px rgba(0, 0, 0, 0.25);
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
        }
        ${INVOICE_SHEET_PRINT_CSS}

        @media print {
          @page { size: A4 portrait; margin: 14mm; }
          body, html, #root, #root > *, main {
            background: #ffffff !important;
            background-color: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            min-height: 0 !important;
          }
          .admin-navbar, .no-print { display: none !important; }
          .inv-page-layout { padding: 0 !important; margin: 0 !important; max-width: 100% !important; background: #ffffff !important; }
          .inv-workspace { display: block !important; background: #ffffff !important; }
          .inv-right-pane { background: #ffffff !important; border: none !important; padding: 0 !important; display: block !important; }
          .a4-sheet {
            background: #ffffff !important;
            box-shadow: none !important;
            border-radius: 0 !important;
            padding: 6mm !important;
            width: 100% !important;
            max-width: 100% !important;
            min-height: 256mm !important;
            box-sizing: border-box !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
    </div>
  );
};

const INVOICE_SHEET_PRINT_CSS = `
  .a4-top-header { display: flex; justify-content: flex-start; align-items: flex-start; margin-bottom: 14px; }
  .a4-seller-block { text-align: left; }
  .a4-company { font-size: 18px; font-weight: 800; color: #b45309; margin-bottom: 2px; }
  .a4-legal-name { font-size: 12.5px; font-weight: 700; color: #111827; margin-bottom: 4px; }
  .a4-meta-sm { font-size: 11.5px; color: #4b5563; line-height: 1.5; }

  .a4-title-rule-row { display: flex; align-items: center; gap: 14px; margin: 10px 0 22px 0; }
  .a4-rule-line { flex: 1; height: 1px; background: #e5e7eb; }
  .a4-main-title { font-size: 21px; font-weight: 500; letter-spacing: 0.06em; color: #b45309; white-space: nowrap; }

  .a4-mid-grid { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-bottom: 22px; }
  .a4-bill-col { flex: 1; }
  .a4-bill-heading { font-size: 13px; font-weight: 600; color: #111827; margin-bottom: 4px; }
  .a4-bill-name { font-size: 14px; font-weight: 700; color: #b45309; margin-bottom: 3px; }
  .a4-bill-line { font-size: 11.5px; color: #4b5563; line-height: 1.55; }

  .a4-meta-col { width: 290px; flex-shrink: 0; }
  .a4-meta-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  .a4-meta-table td { border: 1px solid #d1d5db; padding: 7px 11px; }
  .a4-meta-key { background: #b45309; color: #ffffff; font-weight: 600; width: 45%; }
  .a4-meta-val { background: #ffffff; color: #111827; font-weight: 600; text-align: left; }

  .a4-table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  .a4-table th {
    background: #b45309; color: #ffffff; font-size: 11.5px; font-weight: 600; padding: 10px 10px;
    text-align: left; border: 1px solid #b45309; border-right: 1px solid rgba(255,255,255,0.28);
  }
  .a4-table th:last-child { border-right: 1px solid #b45309; }
  .a4-table td {
    background: #f9fafb; color: #111827; font-size: 11.5px; padding: 12px 10px;
    border: 1px solid #d1d5db; vertical-align: top;
  }
  .a4-item-title { font-weight: 700; color: #111827; }

  .a4-bottom-grid { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-top: 4px; }
  .a4-bottom-left { flex: 1.2; display: flex; flex-direction: column; gap: 10px; }
  .a4-thanks-text { font-size: 11.5px; color: #6b7280; }
  .a4-words-mini { font-size: 11px; color: #374151; }
  .a4-terms-block { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e5e7eb; }
  .a4-terms-title { font-size: 12.5px; font-weight: 700; color: #111827; margin-bottom: 5px; }
  .a4-terms-text { font-size: 10.8px; color: #4b5563; line-height: 1.6; white-space: pre-line; }

  .a4-bottom-right { width: 290px; flex-shrink: 0; }
  .a4-sum-row { display: flex; justify-content: space-between; font-size: 12px; color: #374151; padding: 6px 10px; }
  .a4-sum-divider { height: 1px; background: #d1d5db; margin: 6px 0; }
  .a4-sum-total-row { display: flex; justify-content: space-between; font-size: 14px; font-weight: 800; color: #111827; padding: 8px 10px; }
  .a4-balance-bar {
    display: flex; justify-content: space-between; align-items: center;
    background: #b45309; color: #ffffff; font-size: 13px; font-weight: 700;
    padding: 9px 12px; margin-top: 4px;
  }
  .a4-bottom-rule { height: 1px; background: #d1d5db; margin-top: auto; padding-top: 0; }
`;
