import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  Clock,
  AlertTriangle,
  Ban,
  IndianRupee,
  Search,
  Plus,
  RefreshCw,
  History,
  ExternalLink,
  X,
  Check,
  Loader2,
  Calendar,
} from 'lucide-react';
import { ClinicLicense, PaymentStatus } from '../types/license';
import { licenseService } from '../services/licenseService';
import { formatDateOnly } from '../utils/dateFormat';

interface AmcTrackerPageProps {
  onBackToLicenses: () => void;
}

type AmcComputedStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'DISCONTINUED';
type AmcFilter = 'ALL' | 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'DISCONTINUED' | 'PENDING_PAYMENT';

function addOneYearIso(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().split('T')[0];
}

function getDaysRemaining(endDateStr?: string): number {
  if (!endDateStr) return -999;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(endDateStr);
  end.setHours(0, 0, 0, 0);
  if (Number.isNaN(end.getTime())) return -999;
  return Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function getAmcComputedStatus(clinic: ClinicLicense): AmcComputedStatus {
  if (clinic.amcStatus === 'DISCONTINUED' || clinic.amcDetails?.discontinued) {
    return 'DISCONTINUED';
  }
  const days = getDaysRemaining(clinic.amcDetails?.endDate);
  if (days < 0) return 'EXPIRED';
  if (days <= 30) return 'EXPIRING_SOON';
  return 'ACTIVE';
}

export const AmcTrackerPage: React.FC<AmcTrackerPageProps> = ({ onBackToLicenses }) => {
  const [clinics, setClinics] = useState<ClinicLicense[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<AmcFilter>('ALL');

  // Enroll / Renew modal state
  const [actionModal, setActionModal] = useState<{
    mode: 'ENROLL' | 'RENEW';
    clinic?: ClinicLicense;
  } | null>(null);
  const [selectedLicenseKey, setSelectedLicenseKey] = useState('');
  const [amcStartDate, setAmcStartDate] = useState('');
  const [amcEndDate, setAmcEndDate] = useState('');
  const [amcAmount, setAmcAmount] = useState('1999');
  const [amcPaymentStatus, setAmcPaymentStatus] = useState<PaymentStatus>('PAID');
  const [amcPaymentMode, setAmcPaymentMode] = useState('UPI');
  const [amcReceiptLink, setAmcReceiptLink] = useState('');
  const [amcNotes, setAmcNotes] = useState('');
  const [savingAmc, setSavingAmc] = useState(false);

  // History modal
  const [historyClinic, setHistoryClinic] = useState<ClinicLicense | null>(null);

  // Discontinue modal
  const [discontinueClinic, setDiscontinueClinic] = useState<ClinicLicense | null>(null);
  const [discontinueReason, setDiscontinueReason] = useState('');
  const [savingDiscontinue, setSavingDiscontinue] = useState(false);

  useEffect(() => {
    const unsubscribe = licenseService.subscribeToClinics((list) => {
      setClinics(list);
    });
    return () => unsubscribe();
  }, []);

  // Clinics that have ever opted into paid AMC
  const amcClinics = useMemo(
    () => clinics.filter((c) => Boolean(c.amcDetails?.enabled)),
    [clinics]
  );

  // Eligible clinics to enroll (Lifetime clinics not currently enabled in AMC)
  const enrollableClinics = useMemo(
    () => clinics.filter((c) => !c.amcDetails?.enabled && c.planType !== 'TRIAL'),
    [clinics]
  );

  // Separate AMC Financial Calculations (never mixed with Software Revenue)
  const financials = useMemo(() => {
    let totalPaid = 0;
    let paidCount = 0;
    let totalPending = 0;
    let pendingCount = 0;

    for (const c of amcClinics) {
      const history = c.amcDetails?.renewalHistory || [];
      if (history.length > 0) {
        for (const rec of history) {
          const amt = Number(rec.amount) || 0;
          if (rec.paymentStatus === 'PENDING') {
            totalPending += amt;
            pendingCount += 1;
          } else {
            totalPaid += amt;
            paidCount += 1;
          }
        }
      } else if (c.amcDetails) {
        const amt = Number(c.amcDetails.amount) || 0;
        if (c.amcDetails.paymentStatus === 'PENDING') {
          totalPending += amt;
          pendingCount += 1;
        } else {
          totalPaid += amt;
          paidCount += 1;
        }
      }
    }

    return { totalPaid, paidCount, totalPending, pendingCount };
  }, [amcClinics]);

  const statusCounts = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    let discontinued = 0;
    let pendingPayment = 0;

    for (const c of amcClinics) {
      const st = getAmcComputedStatus(c);
      if (st === 'ACTIVE') active += 1;
      else if (st === 'EXPIRING_SOON') expiringSoon += 1;
      else if (st === 'EXPIRED') expired += 1;
      else if (st === 'DISCONTINUED') discontinued += 1;

      const hasPending =
        c.amcDetails?.paymentStatus === 'PENDING' ||
        (c.amcDetails?.renewalHistory || []).some((r) => r.paymentStatus === 'PENDING');
      if (hasPending) pendingPayment += 1;
    }

    return { active, expiringSoon, expired, discontinued, pendingPayment };
  }, [amcClinics]);

  const filteredAmcClinics = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return amcClinics.filter((c) => {
      const matchesSearch =
        !q ||
        c.clinicName.toLowerCase().includes(q) ||
        c.doctorName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        (c.category && c.category.toLowerCase().includes(q));

      if (!matchesSearch) return false;

      const st = getAmcComputedStatus(c);
      if (filter === 'ALL') return true;
      if (filter === 'PENDING_PAYMENT') {
        return (
          c.amcDetails?.paymentStatus === 'PENDING' ||
          (c.amcDetails?.renewalHistory || []).some((r) => r.paymentStatus === 'PENDING')
        );
      }
      return st === filter;
    });
  }, [amcClinics, searchTerm, filter]);

  const openEnrollModal = () => {
    const today = new Date().toISOString().split('T')[0];
    setSelectedLicenseKey(enrollableClinics[0]?.licenseKey || '');
    setAmcStartDate(today);
    setAmcEndDate(addOneYearIso(today));
    setAmcAmount('1999');
    setAmcPaymentStatus('PAID');
    setAmcPaymentMode('UPI');
    setAmcReceiptLink('');
    setAmcNotes('');
    setActionModal({ mode: 'ENROLL' });
  };

  const openRenewModal = (clinic: ClinicLicense) => {
    const today = new Date().toISOString().split('T')[0];
    const oldEnd = clinic.amcDetails?.endDate;
    const daysLeft = getDaysRemaining(oldEnd);
    // If renewing before or right around expiry, start from oldEnd; if long expired/discontinued, start today
    const suggestedStart = oldEnd && daysLeft >= -15 ? oldEnd : today;
    setSelectedLicenseKey(clinic.licenseKey);
    setAmcStartDate(suggestedStart);
    setAmcEndDate(addOneYearIso(suggestedStart));
    setAmcAmount('1999');
    setAmcPaymentStatus('PAID');
    setAmcPaymentMode('UPI');
    setAmcReceiptLink('');
    setAmcNotes('');
    setActionModal({ mode: 'RENEW', clinic });
  };

  const handleSaveAmc = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetKey = actionModal?.mode === 'RENEW' ? actionModal.clinic?.licenseKey : selectedLicenseKey;
    if (!targetKey) {
      alert('Please select a clinic.');
      return;
    }

    setSavingAmc(true);
    try {
      await licenseService.enrollOrRenewAmc(targetKey, {
        startDate: amcStartDate,
        endDate: amcEndDate,
        amount: Number(amcAmount) || 1999,
        paymentStatus: amcPaymentStatus,
        paymentMode: amcPaymentMode,
        paymentReceiptLink: amcReceiptLink,
        notes: amcNotes,
      });
      setActionModal(null);
    } catch (err: any) {
      alert(err?.message || 'Failed to save AMC record.');
    } finally {
      setSavingAmc(false);
    }
  };

  const handleConfirmDiscontinue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discontinueClinic) return;
    setSavingDiscontinue(true);
    try {
      await licenseService.discontinueAmc(discontinueClinic.licenseKey, discontinueReason);
      setDiscontinueClinic(null);
      setDiscontinueReason('');
    } catch (err: any) {
      alert(err?.message || 'Failed to mark AMC as discontinued.');
    } finally {
      setSavingDiscontinue(false);
    }
  };

  // Sync historyClinic live when clinics update
  const activeHistoryClinic = historyClinic
    ? clinics.find((c) => c.licenseKey === historyClinic.licenseKey) || historyClinic
    : null;

  return (
    <div className="amc-layout">
      {/* Header */}
      <div className="amc-header">
        <div className="amc-header-left">
          <button type="button" onClick={onBackToLicenses} className="amc-back-btn">
            <ArrowLeft size={16} />
            <span>Back to Licenses</span>
          </button>
          <div>
            <h2 className="amc-title">AMC Tracker (₹1,999 / Year)</h2>
            <p className="amc-subtitle">
              Track optional yearly AMC plans, renewals, payment receipts, and separate AMC income.
            </p>
          </div>
        </div>

        <button type="button" onClick={openEnrollModal} className="amc-enroll-btn">
          <Plus size={16} />
          <span>Enroll Clinic in AMC</span>
        </button>
      </div>

      {/* Top Financial & Status Summary Cards (100% Separate from Software Revenue) */}
      <div className="amc-cards-grid">
        <div className="amc-card card-paid">
          <div className="amc-card-top">
            <span className="amc-card-lbl">Total AMC Paid (Separate)</span>
            <div className="amc-icon-box bg-emerald">
              <IndianRupee size={15} color="#10b981" />
            </div>
          </div>
          <div className="amc-card-val font-mono" style={{ color: '#10b981' }}>
            ₹{financials.totalPaid.toLocaleString('en-IN')}
          </div>
          <div className="amc-card-sub">
            <span>{financials.paidCount} paid cycle(s)</span>
            <span style={{ color: '#10b981', fontWeight: 700 }}>Excluded from Software Rev</span>
          </div>
        </div>

        <div className="amc-card card-pending">
          <div className="amc-card-top">
            <span className="amc-card-lbl">Pending AMC Collection</span>
            <div className="amc-icon-box bg-amber">
              <Clock size={15} color="#f59e0b" />
            </div>
          </div>
          <div className="amc-card-val font-mono" style={{ color: '#f59e0b' }}>
            ₹{financials.totalPending.toLocaleString('en-IN')}
          </div>
          <div className="amc-card-sub">
            <span>{financials.pendingCount} pending invoice(s)</span>
            <span>Confirmed renewals only</span>
          </div>
        </div>

        <div className="amc-card card-active">
          <div className="amc-card-top">
            <span className="amc-card-lbl">Active AMC Clinics</span>
            <div className="amc-icon-box bg-blue">
              <ShieldCheck size={15} color="var(--color-primary)" />
            </div>
          </div>
          <div className="amc-card-val font-mono">
            {statusCounts.active + statusCounts.expiringSoon}
          </div>
          <div className="amc-card-sub">
            <span>{statusCounts.active} healthy</span>
            <span style={{ color: '#f59e0b', fontWeight: 700 }}>{statusCounts.expiringSoon} expiring ≤30d</span>
          </div>
        </div>

        <div className="amc-card card-expired">
          <div className="amc-card-top">
            <span className="amc-card-lbl">Expired / Discontinued</span>
            <div className="amc-icon-box bg-red">
              <AlertTriangle size={15} color="#ef4444" />
            </div>
          </div>
          <div className="amc-card-val font-mono" style={{ color: '#ef4444' }}>
            {statusCounts.expired} <span style={{ fontSize: '0.95rem', color: 'var(--color-text-muted)' }}>/ {statusCounts.discontinued}</span>
          </div>
          <div className="amc-card-sub">
            <span>{statusCounts.expired} need follow-up</span>
            <span>{statusCounts.discontinued} discontinued</span>
          </div>
        </div>
      </div>

      {/* Search & Filter Pills */}
      <div className="amc-filter-bar">
        <div className="amc-search-box">
          <Search size={15} color="var(--color-text-muted)" />
          <input
            type="text"
            placeholder="Search AMC clinic, client name, phone, city..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="amc-search-input"
          />
          {searchTerm && (
            <button type="button" onClick={() => setSearchTerm('')} className="amc-clear-btn">
              ✕
            </button>
          )}
        </div>

        <div className="amc-pills">
          <button type="button" onClick={() => setFilter('ALL')} className={`amc-pill ${filter === 'ALL' ? 'active' : ''}`}>
            <span>All AMC</span>
            <span className="amc-cnt">{amcClinics.length}</span>
          </button>
          <button type="button" onClick={() => setFilter('ACTIVE')} className={`amc-pill ${filter === 'ACTIVE' ? 'active' : ''}`}>
            <span>Active</span>
            <span className="amc-cnt">{statusCounts.active}</span>
          </button>
          <button type="button" onClick={() => setFilter('EXPIRING_SOON')} className={`amc-pill ${filter === 'EXPIRING_SOON' ? 'active' : ''}`}>
            <span>Expiring ≤30d</span>
            <span className="amc-cnt" style={{ color: '#f59e0b' }}>{statusCounts.expiringSoon}</span>
          </button>
          <button type="button" onClick={() => setFilter('EXPIRED')} className={`amc-pill ${filter === 'EXPIRED' ? 'active' : ''}`}>
            <span>Expired</span>
            <span className="amc-cnt" style={{ color: '#ef4444' }}>{statusCounts.expired}</span>
          </button>
          <button type="button" onClick={() => setFilter('DISCONTINUED')} className={`amc-pill ${filter === 'DISCONTINUED' ? 'active' : ''}`}>
            <span>Discontinued</span>
            <span className="amc-cnt">{statusCounts.discontinued}</span>
          </button>
          <button type="button" onClick={() => setFilter('PENDING_PAYMENT')} className={`amc-pill ${filter === 'PENDING_PAYMENT' ? 'active' : ''}`}>
            <span>Pending Pay</span>
            <span className="amc-cnt" style={{ color: '#f59e0b' }}>{statusCounts.pendingPayment}</span>
          </button>
        </div>
      </div>

      {/* AMC Table */}
      <div className="amc-table-wrap">
        {filteredAmcClinics.length === 0 ? (
          <div className="amc-empty">
            <ShieldCheck size={38} color="var(--color-text-muted)" />
            <h4>No AMC Clinics Found</h4>
            <p>
              {amcClinics.length === 0
                ? 'AMC is optional and no clinics have enrolled yet. Click "Enroll Clinic in AMC" above to record a ₹1,999/year AMC.'
                : 'No AMC clinics match the current search or filter.'}
            </p>
          </div>
        ) : (
          <table className="amc-table">
            <thead>
              <tr>
                <th style={{ width: '55px', textAlign: 'center' }}>SR NO</th>
                <th style={{ minWidth: '210px' }}>CLINIC / CLIENT</th>
                <th style={{ width: '155px' }}>AMC PERIOD</th>
                <th style={{ width: '145px' }}>AMC STATUS</th>
                <th style={{ width: '145px' }}>LATEST PAYMENT</th>
                <th style={{ width: '95px', textAlign: 'center' }}>RECEIPT</th>
                <th style={{ width: '250px', textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filteredAmcClinics.map((clinic, idx) => {
                const st = getAmcComputedStatus(clinic);
                const daysLeft = getDaysRemaining(clinic.amcDetails?.endDate);
                const amc = clinic.amcDetails!;
                const cyclesCount = amc.renewalHistory?.length || 1;

                return (
                  <tr key={clinic.id}>
                    <td style={{ textAlign: 'center' }}>
                      <span className="amc-sr">#{idx + 1}</span>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.84rem', color: 'var(--color-heading)' }}>
                            {clinic.clinicName}
                          </strong>
                          <span className="amc-cat-tag">{(clinic.category || 'DENTAL HMS').toUpperCase()}</span>
                        </div>
                        <span style={{ fontSize: '0.73rem', color: 'var(--color-text-secondary)' }}>
                          {clinic.doctorName} {clinic.phone ? `• ${clinic.phone}` : ''}
                        </span>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.75rem' }}>
                        <span style={{ color: 'var(--color-heading)', fontWeight: 600 }}>
                          {formatDateOnly(amc.startDate)} → {formatDateOnly(amc.endDate)}
                        </span>
                        <span style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>
                          {cyclesCount} cycle(s) recorded
                        </span>
                      </div>
                    </td>

                    <td>
                      {st === 'ACTIVE' && (
                        <div className="amc-st-col">
                          <span className="amc-st-pill st-active">ACTIVE</span>
                          <span className="amc-days">{daysLeft} days left</span>
                        </div>
                      )}
                      {st === 'EXPIRING_SOON' && (
                        <div className="amc-st-col">
                          <span className="amc-st-pill st-soon">EXPIRING SOON</span>
                          <span className="amc-days" style={{ color: '#f59e0b' }}>{daysLeft} days left</span>
                        </div>
                      )}
                      {st === 'EXPIRED' && (
                        <div className="amc-st-col">
                          <span className="amc-st-pill st-expired">EXPIRED</span>
                          <span className="amc-days" style={{ color: '#ef4444' }}>{Math.abs(daysLeft)}d overdue</span>
                        </div>
                      )}
                      {st === 'DISCONTINUED' && (
                        <div className="amc-st-col">
                          <span className="amc-st-pill st-disc">DISCONTINUED</span>
                          <span className="amc-days" title={amc.discontinuedReason}>
                            {amc.discontinuedReason || 'Opted out'}
                          </span>
                        </div>
                      )}
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <strong style={{ fontSize: '0.82rem', color: 'var(--color-heading)' }}>
                            ₹{Number(amc.amount || 1999).toLocaleString('en-IN')}
                          </strong>
                          <span className={`amc-pay-pill ${amc.paymentStatus === 'PENDING' ? 'pay-pend' : 'pay-paid'}`}>
                            {amc.paymentStatus || 'PAID'}
                          </span>
                        </div>
                        <span style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>
                          {amc.paymentMode || 'UPI'}
                        </span>
                      </div>
                    </td>

                    <td style={{ textAlign: 'center' }}>
                      {amc.paymentReceiptLink ? (
                        <a
                          href={amc.paymentReceiptLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="amc-receipt-link"
                          title="Open Private Google Drive Receipt"
                        >
                          <ExternalLink size={13} />
                          <span>Drive</span>
                        </a>
                      ) : (
                        <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>—</span>
                      )}
                    </td>

                    <td style={{ textAlign: 'right' }}>
                      <div className="amc-actions-row">
                        <button
                          type="button"
                          onClick={() => openRenewModal(clinic)}
                          className="amc-act-btn btn-renew"
                          title="Renew AMC for +1 Year (₹1,999)"
                        >
                          <RefreshCw size={12} />
                          <span>{st === 'DISCONTINUED' ? 'Reactivate' : 'Renew +1 Yr'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setHistoryClinic(clinic)}
                          className="amc-act-btn btn-hist"
                          title="View Year-by-Year AMC History & Receipts"
                        >
                          <History size={12} />
                          <span>History</span>
                        </button>

                        {st !== 'DISCONTINUED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setDiscontinueClinic(clinic);
                              setDiscontinueReason('');
                            }}
                            className="amc-act-btn btn-stop"
                            title="Mark Discontinued (Client declined / no response)"
                          >
                            <Ban size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal 1: Enroll / Renew AMC */}
      {actionModal && (
        <div className="amc-modal-backdrop">
          <div className="amc-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="amc-modal-head">
              <div>
                <h3>{actionModal.mode === 'ENROLL' ? 'Enroll Clinic in AMC Plan' : 'Renew AMC Plan (+1 Year)'}</h3>
                <p>
                  {actionModal.mode === 'ENROLL'
                    ? 'Record a paid ₹1,999/year AMC for a Lifetime Plan clinic.'
                    : `${actionModal.clinic?.clinicName} — Adds a new 1-year cycle while keeping previous receipts.`}
                </p>
              </div>
              <button type="button" onClick={() => setActionModal(null)} className="amc-close-btn">
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSaveAmc} className="amc-modal-form">
              {actionModal.mode === 'ENROLL' && (
                <div>
                  <label className="amc-field-lbl">Select Lifetime Clinic *</label>
                  <select
                    required
                    value={selectedLicenseKey}
                    onChange={(e) => setSelectedLicenseKey(e.target.value)}
                    className="amc-input"
                  >
                    {enrollableClinics.length === 0 ? (
                      <option value="">No unenrolled Lifetime clinics available</option>
                    ) : (
                      enrollableClinics.map((c) => (
                        <option key={c.licenseKey} value={c.licenseKey}>
                          {c.clinicName} ({c.doctorName}) — {(c.category || 'DENTAL HMS').toUpperCase()}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              <div className="amc-grid-2">
                <div>
                  <label className="amc-field-lbl">
                    <Calendar size={12} />
                    <span>AMC Start Date *</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={amcStartDate}
                    onChange={(e) => {
                      setAmcStartDate(e.target.value);
                      setAmcEndDate(addOneYearIso(e.target.value));
                    }}
                    className="amc-input"
                  />
                </div>
                <div>
                  <label className="amc-field-lbl">
                    <Calendar size={12} />
                    <span>AMC End Date (+1 Year) *</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={amcEndDate}
                    onChange={(e) => setAmcEndDate(e.target.value)}
                    className="amc-input"
                  />
                </div>
              </div>

              <div className="amc-grid-2">
                <div>
                  <label className="amc-field-lbl">AMC Amount (₹) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={amcAmount}
                    onChange={(e) => setAmcAmount(e.target.value)}
                    className="amc-input"
                  />
                </div>
                <div>
                  <label className="amc-field-lbl">Payment Status *</label>
                  <div className="amc-pay-toggle">
                    <button
                      type="button"
                      onClick={() => setAmcPaymentStatus('PAID')}
                      className={`amc-pt-btn ${amcPaymentStatus === 'PAID' ? 'pt-paid' : ''}`}
                    >
                      <Check size={13} />
                      <span>PAID</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmcPaymentStatus('PENDING')}
                      className={`amc-pt-btn ${amcPaymentStatus === 'PENDING' ? 'pt-pend' : ''}`}
                    >
                      <Clock size={13} />
                      <span>PENDING</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="amc-grid-2">
                <div>
                  <label className="amc-field-lbl">Payment Mode</label>
                  <select
                    value={amcPaymentMode}
                    onChange={(e) => setAmcPaymentMode(e.target.value)}
                    className="amc-input"
                  >
                    <option value="UPI">UPI / QR</option>
                    <option value="BANK TRANSFER">Bank Transfer (NEFT/IMPS)</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                  </select>
                </div>
                <div>
                  <label className="amc-field-lbl">Invoice / UTR Note (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. AMC-2026-01, UTR..."
                    value={amcNotes}
                    onChange={(e) => setAmcNotes(e.target.value)}
                    className="amc-input"
                  />
                </div>
              </div>

              <div>
                <label className="amc-field-lbl">AMC Payment Receipt Link (Private Google Drive)</label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/file/d/... (Restricted — Only You)"
                  value={amcReceiptLink}
                  onChange={(e) => setAmcReceiptLink(e.target.value)}
                  className="amc-input"
                />
              </div>

              <div className="amc-modal-foot">
                <button type="button" onClick={() => setActionModal(null)} className="amc-btn-cancel">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAmc || (actionModal.mode === 'ENROLL' && enrollableClinics.length === 0)}
                  className="amc-btn-save"
                >
                  {savingAmc ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
                  <span>{savingAmc ? 'Saving...' : 'Save AMC Record'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: AMC Renewal History */}
      {activeHistoryClinic && (
        <div className="amc-modal-backdrop">
          <div className="amc-modal-card amc-modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="amc-modal-head">
              <div>
                <h3>AMC Renewal History — {activeHistoryClinic.clinicName}</h3>
                <p>All yearly AMC payments &amp; Private Google Drive receipts for this clinic.</p>
              </div>
              <button type="button" onClick={() => setHistoryClinic(null)} className="amc-close-btn">
                <X size={17} />
              </button>
            </div>

            <div className="amc-hist-list">
              {(activeHistoryClinic.amcDetails?.renewalHistory || []).length === 0 ? (
                <p style={{ fontSize: '0.80rem', color: 'var(--color-text-muted)' }}>No renewal history recorded yet.</p>
              ) : (
                (activeHistoryClinic.amcDetails?.renewalHistory || []).map((rec, i) => (
                  <div key={rec.id} className="amc-hist-item">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <strong style={{ fontSize: '0.82rem', color: 'var(--color-heading)' }}>
                          Cycle #{(activeHistoryClinic.amcDetails?.renewalHistory?.length || 1) - i}: {formatDateOnly(rec.startDate)} → {formatDateOnly(rec.endDate)}
                        </strong>
                        <span className={`amc-pay-pill ${rec.paymentStatus === 'PENDING' ? 'pay-pend' : 'pay-paid'}`}>
                          {rec.paymentStatus}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--color-text-secondary)', marginTop: '3px' }}>
                        ₹{Number(rec.amount).toLocaleString('en-IN')} • {rec.paymentMode || 'UPI'} • Recorded: {formatDateOnly(rec.paidAt)}
                        {rec.notes ? ` • ${rec.notes}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() =>
                          licenseService.toggleAmcRecordPayment(
                            activeHistoryClinic.licenseKey,
                            rec.id,
                            rec.paymentStatus === 'PAID' ? 'PENDING' : 'PAID'
                          )
                        }
                        className="amc-toggle-sm"
                      >
                        Mark {rec.paymentStatus === 'PAID' ? 'Pending' : 'Paid'}
                      </button>

                      {rec.paymentReceiptLink ? (
                        <a
                          href={rec.paymentReceiptLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="amc-receipt-link"
                        >
                          <ExternalLink size={13} />
                          <span>View Receipt</span>
                        </a>
                      ) : (
                        <span style={{ fontSize: '0.70rem', color: 'var(--color-text-muted)' }}>No receipt</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Mark Discontinued */}
      {discontinueClinic && (
        <div className="amc-modal-backdrop">
          <div className="amc-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="amc-modal-head">
              <div>
                <h3>Mark AMC Discontinued</h3>
                <p>
                  {discontinueClinic.clinicName} — Moves to Discontinued tab while keeping all past paid AMC receipts intact.
                </p>
              </div>
              <button type="button" onClick={() => setDiscontinueClinic(null)} className="amc-close-btn">
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleConfirmDiscontinue} className="amc-modal-form">
              <div>
                <label className="amc-field-lbl">Reason / Follow-Up Note</label>
                <input
                  type="text"
                  placeholder="e.g. No response after 3 follow-up calls / Client declined Year 3 AMC"
                  value={discontinueReason}
                  onChange={(e) => setDiscontinueReason(e.target.value)}
                  className="amc-input"
                />
              </div>

              <div className="amc-modal-foot">
                <button type="button" onClick={() => setDiscontinueClinic(null)} className="amc-btn-cancel">
                  Cancel
                </button>
                <button type="submit" disabled={savingDiscontinue} className="amc-btn-danger">
                  <Ban size={14} />
                  <span>{savingDiscontinue ? 'Updating...' : 'Confirm Discontinued'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <style>{`
        .amc-layout {
          max-width: 1400px;
          margin: 0 auto;
          padding: 28px 40px;
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .amc-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 14px;
        }
        .amc-header-left {
          display: flex;
          align-items: center;
          gap: 14px;
          flex-wrap: wrap;
        }
        .amc-back-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 36px;
          padding: 0 13px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-heading);
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
        }
        .amc-back-btn:hover {
          border-color: var(--color-primary);
          color: var(--color-primary);
        }
        .amc-title {
          margin: 0;
          font-size: 1.30rem;
          font-weight: 800;
          color: var(--color-heading);
        }
        .amc-subtitle {
          margin: 2px 0 0 0;
          font-size: 0.76rem;
          color: var(--color-text-secondary);
        }
        .amc-enroll-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 16px;
          border-radius: 8px;
          border: none;
          background: var(--color-primary);
          color: #ffffff;
          font-size: 0.80rem;
          font-weight: 700;
          cursor: pointer;
        }
        .amc-cards-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 14px;
        }
        @media (max-width: 980px) {
          .amc-cards-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }
        @media (max-width: 560px) {
          .amc-layout {
            padding: 18px 14px;
          }
          .amc-cards-grid {
            grid-template-columns: 1fr;
          }
        }
        .amc-card {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 12px;
          padding: 15px 16px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          box-shadow: var(--card-shadow);
        }
        .amc-card-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .amc-card-lbl {
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--color-text-secondary);
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        .amc-icon-box {
          width: 30px;
          height: 30px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .bg-emerald { background: rgba(16, 185, 129, 0.14); }
        .bg-amber { background: rgba(245, 158, 11, 0.14); }
        .bg-blue { background: rgba(37, 99, 235, 0.14); }
        .bg-red { background: rgba(239, 68, 68, 0.14); }
        .amc-card-val {
          font-size: 1.45rem;
          font-weight: 800;
          color: var(--color-heading);
        }
        .amc-card-sub {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 0.70rem;
          color: var(--color-text-muted);
          gap: 8px;
        }
        .amc-filter-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
        }
        .amc-search-box {
          display: flex;
          align-items: center;
          gap: 8px;
          height: 40px;
          padding: 0 12px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          flex: 1;
          min-width: 240px;
          max-width: 400px;
        }
        .amc-search-input {
          flex: 1;
          border: none;
          background: transparent;
          color: var(--color-heading);
          font-size: 0.82rem;
          outline: none;
        }
        .amc-clear-btn {
          border: none;
          background: transparent;
          color: var(--color-text-muted);
          cursor: pointer;
        }
        .amc-pills {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .amc-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 34px;
          padding: 0 12px;
          border-radius: 999px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text-secondary);
          font-size: 0.75rem;
          font-weight: 700;
          cursor: pointer;
        }
        .amc-pill.active {
          border-color: var(--color-primary);
          background: rgba(37, 99, 235, 0.12);
          color: var(--color-heading);
        }
        .amc-cnt {
          font-size: 0.70rem;
          font-weight: 800;
          padding: 1px 6px;
          border-radius: 999px;
          background: var(--color-surface-secondary);
        }
        .amc-table-wrap {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 12px;
          overflow-x: auto;
        }
        .amc-table {
          width: 100%;
          border-collapse: collapse;
        }
        .amc-table th {
          text-align: left;
          padding: 12px 14px;
          font-size: 0.69rem;
          font-weight: 800;
          letter-spacing: 0.05em;
          color: var(--color-text-muted);
          border-bottom: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          white-space: nowrap;
        }
        .amc-table td {
          padding: 12px 14px;
          border-bottom: 1px solid var(--color-border);
          vertical-align: middle;
        }
        .amc-sr {
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--color-text-muted);
        }
        .amc-cat-tag {
          font-size: 0.63rem;
          font-weight: 800;
          padding: 1px 7px;
          border-radius: 999px;
          background: rgba(37, 99, 235, 0.12);
          color: var(--color-primary);
        }
        .amc-st-col {
          display: flex;
          flex-direction: column;
          gap: 3px;
          align-items: flex-start;
        }
        .amc-st-pill {
          font-size: 0.65rem;
          font-weight: 800;
          padding: 2px 8px;
          border-radius: 999px;
        }
        .st-active { color: #10b981; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); }
        .st-soon { color: #f59e0b; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); }
        .st-expired { color: #ef4444; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); }
        .st-disc { color: var(--color-text-secondary); background: var(--color-surface-secondary); border: 1px solid var(--color-border); }
        .amc-days {
          font-size: 0.68rem;
          color: var(--color-text-muted);
          max-width: 140px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .amc-pay-pill {
          font-size: 0.62rem;
          font-weight: 800;
          padding: 1px 6px;
          border-radius: 999px;
        }
        .pay-paid { color: #10b981; background: rgba(16, 185, 129, 0.12); }
        .pay-pend { color: #f59e0b; background: rgba(245, 158, 11, 0.12); }
        .amc-receipt-link {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--color-primary);
          text-decoration: none;
        }
        .amc-actions-row {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .amc-act-btn {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          height: 28px;
          padding: 0 9px;
          border-radius: 6px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          color: var(--color-heading);
          font-size: 0.71rem;
          font-weight: 700;
          cursor: pointer;
        }
        .btn-renew:hover { border-color: #10b981; color: #10b981; }
        .btn-hist:hover { border-color: var(--color-primary); color: var(--color-primary); }
        .btn-stop:hover { border-color: #ef4444; color: #ef4444; }
        .amc-empty {
          padding: 46px 20px;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
        }
        .amc-empty h4 { margin: 0; color: var(--color-heading); }
        .amc-empty p { margin: 0; font-size: 0.80rem; color: var(--color-text-secondary); max-width: 460px; }
        .amc-modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(2, 6, 23, 0.75);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1100;
          padding: 16px;
        }
        .amc-modal-card {
          width: 100%;
          max-width: 520px;
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 14px;
          overflow: hidden;
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
        }
        .amc-modal-wide { max-width: 660px; }
        .amc-modal-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          padding: 16px 20px;
          border-bottom: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
        }
        .amc-modal-head h3 { margin: 0; font-size: 1.0rem; color: var(--color-heading); font-weight: 800; }
        .amc-modal-head p { margin: 3px 0 0 0; font-size: 0.74rem; color: var(--color-text-secondary); }
        .amc-close-btn {
          width: 30px;
          height: 30px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text-secondary);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }
        .amc-modal-form {
          padding: 18px 20px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .amc-grid-2 {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .amc-field-lbl {
          display: flex;
          align-items: center;
          gap: 5px;
          font-size: 0.74rem;
          font-weight: 700;
          color: var(--color-heading);
          margin-bottom: 4px;
        }
        .amc-input {
          width: 100%;
          height: 36px;
          padding: 0 10px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          color: var(--color-heading);
          font-size: 0.80rem;
          box-sizing: border-box;
        }
        .amc-pay-toggle {
          display: flex;
          gap: 6px;
          height: 36px;
        }
        .amc-pt-btn {
          flex: 1;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          color: var(--color-text-secondary);
          font-size: 0.75rem;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          cursor: pointer;
        }
        .amc-pt-btn.pt-paid { border-color: #10b981; background: rgba(16, 185, 129, 0.14); color: #10b981; }
        .amc-pt-btn.pt-pend { border-color: #f59e0b; background: rgba(245, 158, 11, 0.14); color: #f59e0b; }
        .amc-modal-foot {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          margin-top: 4px;
        }
        .amc-btn-cancel {
          height: 36px;
          padding: 0 14px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          color: var(--color-text-secondary);
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
        }
        .amc-btn-save {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 36px;
          padding: 0 16px;
          border-radius: 8px;
          border: none;
          background: var(--color-primary);
          color: #ffffff;
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
        }
        .amc-btn-danger {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 36px;
          padding: 0 16px;
          border-radius: 8px;
          border: none;
          background: #ef4444;
          color: #ffffff;
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
        }
        .amc-hist-list {
          padding: 16px 20px;
          max-height: 65vh;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .amc-hist-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          flex-wrap: wrap;
        }
        .amc-toggle-sm {
          height: 26px;
          padding: 0 9px;
          border-radius: 6px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-heading);
          font-size: 0.70rem;
          font-weight: 700;
          cursor: pointer;
        }
        .spin { animation: amcSpin 0.8s linear infinite; }
        @keyframes amcSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
};
