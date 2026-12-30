import React, { useState, useEffect } from 'react';
import { X, KeyRound, Copy, Check, MessageSquare, Sparkles, Loader2, Clock, ExternalLink, Infinity as InfinityIcon, ArrowLeft, ArrowRight } from 'lucide-react';
import { licenseService, DEFAULT_CATEGORIES } from '../services/licenseService';
import { ClinicLicense } from '../types/license';

function addDaysToIso(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

interface CreateLicenseModalProps {
  onClose: () => void;
  onCreated: (clinic: ClinicLicense) => void;
}

export const CreateLicenseModal: React.FC<CreateLicenseModalProps> = ({
  onClose,
  onCreated,
}) => {
  const todayIso = new Date().toISOString().split('T')[0];

  // Dynamic Categories & Plan / Setup Date
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [category, setCategory] = useState<string>('DENTAL HMS');
  const [showAddCategory, setShowAddCategory] = useState<boolean>(false);
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [addingCategory, setAddingCategory] = useState<boolean>(false);
  const [setupDate, setSetupDate] = useState<string>(todayIso);

  const [step, setStep] = useState<'CHOOSE_PLAN' | 'FORM' | 'SUCCESS'>('CHOOSE_PLAN');
  const [planType, setPlanType] = useState<'LIFETIME' | 'TRIAL'>('LIFETIME');
  const [planStartDate, setPlanStartDate] = useState<string>(todayIso);
  const [planEndDate, setPlanEndDate] = useState<string>(() => addDaysToIso(todayIso, 15));
  const [includeAmc, setIncludeAmc] = useState<boolean>(false);

  // Column 1: Client Details
  const [clinicName, setClinicName] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [phone, setPhone] = useState('');
  const [clinicEmail, setClinicEmail] = useState('');
  const [stateName, setStateName] = useState('');
  const [city, setCity] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [paymentReceiptLink, setPaymentReceiptLink] = useState('');

  // Column 2: Software Details
  const [softwareCost, setSoftwareCost] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'PAID' | 'PENDING'>('PAID');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [invoiceDetails, setInvoiceDetails] = useState('');
  const [machineId, setMachineId] = useState('');

  const [generating, setGenerating] = useState(false);
  const [createdClinic, setCreatedClinic] = useState<ClinicLicense | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  // Fetch dynamic categories on mount
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    licenseService.getCategories().then((list) => {
      if (list && list.length > 0) {
        setCategories(list);
        if (!category) setCategory(list[0]);
      }
    });
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  const handleAddNewCategory = async () => {
    const clean = newCategoryName.trim().toUpperCase();
    if (!clean) return;
    setAddingCategory(true);
    try {
      const updated = await licenseService.addCategory(clean);
      setCategories(updated);
      setCategory(clean);
      setNewCategoryName('');
      setShowAddCategory(false);
    } finally {
      setAddingCategory(false);
    }
  };

  const handleSelectPlan = (nextPlan: 'LIFETIME' | 'TRIAL') => {
    setPlanType(nextPlan);
    if (nextPlan === 'TRIAL') {
      setPaymentStatus('PENDING');
      setPaymentMode('FREE TRIAL');
      const start = planStartDate || todayIso;
      setPlanStartDate(start);
      setPlanEndDate(addDaysToIso(start, 15));
    } else {
      setPaymentStatus('PAID');
      if (paymentMode === 'FREE TRIAL') setPaymentMode('UPI');
    }
    setStep('FORM');
  };

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicName.trim() || !doctorName.trim() || !machineId.trim()) {
      alert('Please fill in Clinic / Hospital Name, Client Name, and Server Machine ID.');
      return;
    }

    const normalizedMid = machineId.trim().toUpperCase();
    const isMedflow = category.toLowerCase().includes('medflow');
    const isDental = category.toLowerCase().includes('dental');
    if (isMedflow && normalizedMid.startsWith('DHMS-')) {
      alert('Category Mismatch: You entered a Dental HMS Machine ID ("DHMS-..."), but the selected Software Category is "' + category + '". Please select "DENTAL HMS" in the Software Category dropdown.');
      return;
    }
    if (isDental && normalizedMid.startsWith('MFMS-')) {
      alert('Category Mismatch: You entered a Medflow HMS Machine ID ("MFMS-..."), but the selected Software Category is "' + category + '". Please select or add "MEDFLOW HMS" in the Software Category dropdown above.');
      return;
    }

    const amcStart = setupDate || todayIso;
    const amcEndDateObj = new Date(amcStart);
    if (!Number.isNaN(amcEndDateObj.getTime())) {
      amcEndDateObj.setFullYear(amcEndDateObj.getFullYear() + 1);
    }
    const amcEnd = amcEndDateObj.toISOString().split('T')[0];

    setGenerating(true);
    try {
      const result = await licenseService.createClinic({
        clinicName,
        doctorName,
        phone,
        state: stateName,
        city,
        pinCode,
        clinicEmail,
        customMessage,
        paymentReceiptLink: planType === 'LIFETIME' ? paymentReceiptLink : '',
        softwareCost: planType === 'LIFETIME' ? softwareCost : '',
        paymentStatus,
        paymentMode,
        category,
        setupDate,
        machineId,
        invoiceDetails,
        notes: invoiceDetails,
        planType,
        planStartDate,
        planEndDate: planType === 'TRIAL' ? planEndDate : undefined,
        ...(planType === 'LIFETIME' && includeAmc
          ? {
              amcDetails: {
                enabled: true,
                amount: 1999,
                startDate: amcStart,
                endDate: amcEnd,
                paymentStatus,
                paymentMode,
                paymentReceiptLink,
                renewalHistory: [
                  {
                    id: `amc_${Date.now()}`,
                    startDate: amcStart,
                    endDate: amcEnd,
                    amount: 1999,
                    paymentStatus,
                    paymentMode,
                    paymentReceiptLink,
                    paidAt: todayIso,
                    notes: invoiceDetails || 'Initial 1-Year Paid AMC',
                  },
                ],
              },
            }
          : {}),
      });
      setCreatedClinic(result);
      setStep('SUCCESS');
      onCreated(result);
    } catch (err: any) {
      alert(err.message || 'Error creating license.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyKey = () => {
    if (createdClinic) {
      navigator.clipboard.writeText(createdClinic.licenseKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
    }
  };

  const getWhatsAppMessage = (): string => {
    if (!createdClinic) return '';
    const prod = createdClinic.category || 'DENTAL HMS';
    const planLabel = createdClinic.planType === 'TRIAL'
      ? `15-Day Free Trial (Valid until ${createdClinic.developerSettings?.planEndDate || '15 days'})`
      : 'Lifetime Plan';
    const codeLine = createdClinic.uniqueCode ? `*Unique License Code:* ${createdClinic.uniqueCode}\n` : '';
    return `Hello ${createdClinic.doctorName},\n\nThank you for choosing ${prod}! Here is your ${planLabel} License Key for ${createdClinic.clinicName}:\n\n*Server Machine ID:* ${createdClinic.machineId}\n${codeLine}*License Key:*\n${createdClinic.licenseKey}\n\n*Instructions:*\n1. Open ${prod} on your Main Clinic Server PC.\n2. Enter your Unique License Code and paste this License Key into the activation box, then click "Verify & Activate License".\n3. Your clinic will be activated across your local LAN.`;
  };

  const handleCopyWhatsAppMsg = () => {
    const msg = getWhatsAppMessage();
    navigator.clipboard.writeText(msg);
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 2500);
  };

  return (
    <div className="modal-backdrop">
      <div
        className={`modal-card ${step === 'FORM' ? 'modal-card-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="modal-icon-badge">
              <KeyRound size={19} color="#ffffff" />
            </div>
            <div>
              <h3 className="modal-heading">
                {step === 'CHOOSE_PLAN'
                  ? 'Select License Plan Type'
                  : step === 'FORM'
                    ? planType === 'TRIAL'
                      ? 'Issue 15-Day Free Trial Key'
                      : 'Issue Lifetime License Key'
                    : 'License Key Generated'}
              </h3>
              <p className="modal-sub">
                {step === 'CHOOSE_PLAN'
                  ? 'Choose whether to activate a 15-day free trial or a lifetime plan'
                  : 'Register client details, software configuration & hardware-bound license key'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="modal-close-btn">
            <X size={18} />
          </button>
        </div>

        {/* Step 0: Choose Plan Type */}
        {step === 'CHOOSE_PLAN' ? (
          <div className="choose-plan-wrap">
            <button
              type="button"
              onClick={() => handleSelectPlan('TRIAL')}
              className="choose-plan-card choose-trial"
            >
              <div className="choose-plan-icon trial-icon">
                <Clock size={24} />
              </div>
              <div className="choose-plan-info">
                <div className="choose-plan-title">15-Day Free Trial</div>
                <div className="choose-plan-desc">
                  Start a 15-day evaluation with configurable start &amp; end dates. No payment receipt required.
                </div>
              </div>
              <ArrowRight size={18} className="choose-plan-arrow" />
            </button>

            <button
              type="button"
              onClick={() => handleSelectPlan('LIFETIME')}
              className="choose-plan-card choose-lifetime"
            >
              <div className="choose-plan-icon lifetime-icon">
                <InfinityIcon size={24} />
              </div>
              <div className="choose-plan-info">
                <div className="choose-plan-title">Lifetime Plan</div>
                <div className="choose-plan-desc">
                  Full permanent license with software cost, payment mode, invoice &amp; Google Drive receipt link.
                </div>
              </div>
              <ArrowRight size={18} className="choose-plan-arrow" />
            </button>
          </div>
        ) : step === 'FORM' ? (
          <form onSubmit={handleCreateNew} className="modal-form">
            {/* Compact Selected Plan Bar */}
            <div className="plan-bar">
              <div className="plan-toggle-wrap">
                <button
                  type="button"
                  onClick={() => setStep('CHOOSE_PLAN')}
                  className="plan-back-btn"
                >
                  <ArrowLeft size={13} />
                  <span>Change Plan</span>
                </button>
                <span className={`plan-chip ${planType === 'TRIAL' ? 'active-trial' : 'active-lifetime'}`} style={{ cursor: 'default' }}>
                  {planType === 'TRIAL' ? <Clock size={13} /> : <InfinityIcon size={14} />}
                  <span>{planType === 'TRIAL' ? '15-Day Free Trial' : 'Lifetime Plan'}</span>
                </span>
              </div>

              {planType === 'LIFETIME' && (
                <label className="plan-date-field" style={{ cursor: 'pointer', color: 'var(--color-heading)' }}>
                  <input
                    type="checkbox"
                    checked={includeAmc}
                    onChange={(e) => setIncludeAmc(e.target.checked)}
                    style={{ width: '15px', height: '15px', accentColor: '#10b981', cursor: 'pointer' }}
                  />
                  <span>Include 1-Year Paid AMC (₹1,999)</span>
                </label>
              )}

              {planType === 'TRIAL' && (
                <div className="plan-dates-inline">
                  <label className="plan-date-field">
                    <span>Start:</span>
                    <input
                      type="date"
                      value={planStartDate}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        setPlanStartDate(nextStart);
                        setPlanEndDate(addDaysToIso(nextStart, 15));
                      }}
                      className="form-input form-input-xs"
                    />
                  </label>
                  <label className="plan-date-field">
                    <span>End:</span>
                    <input
                      type="date"
                      value={planEndDate}
                      onChange={(e) => setPlanEndDate(e.target.value)}
                      className="form-input form-input-xs"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* 2-Column Main Body */}
            <div className="two-col-layout">
              {/* COLUMN 1: CLIENT DETAILS */}
              <div className="col-panel">
                <div className="col-panel-title">1. Client Details</div>

                <div className="form-grid-2">
                  <div>
                    <label className="form-label">
                      <span>Clinic / Hospital Name</span>
                      <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Apex Dental Hospital"
                      className="form-input"
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="form-label">
                      <span>Client Name</span>
                      <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Dr. Ramesh Sharma"
                      className="form-input"
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div>
                    <label className="form-label">Mobile Number</label>
                    <input
                      type="tel"
                      placeholder="+91 9876543210"
                      className="form-input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="form-label">Email Address</label>
                    <input
                      type="email"
                      placeholder="clinic@gmail.com"
                      className="form-input"
                      value={clinicEmail}
                      onChange={(e) => setClinicEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-3">
                  <div>
                    <label className="form-label">State</label>
                    <input
                      type="text"
                      placeholder="e.g. Maharashtra"
                      className="form-input"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="form-label">City</label>
                    <input
                      type="text"
                      placeholder="e.g. Mumbai"
                      className="form-input"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="form-label">PIN Code</label>
                    <input
                      type="text"
                      placeholder="400001"
                      className="form-input"
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="form-label">Custom Message (Optional)</label>
                  <input
                    type="text"
                    placeholder="Optional message from activation request"
                    className="form-input"
                    value={customMessage}
                    onChange={(e) => setCustomMessage(e.target.value)}
                  />
                </div>

                {planType === 'LIFETIME' && (
                  <div>
                    <label className="form-label">
                      <span>Payment Receipt Link (Private Google Drive)</span>
                    </label>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="url"
                        placeholder="https://drive.google.com/file/d/... (Restricted — Only You)"
                        className="form-input"
                        value={paymentReceiptLink}
                        onChange={(e) => setPaymentReceiptLink(e.target.value)}
                      />
                      {paymentReceiptLink.trim() && (
                        <a
                          href={paymentReceiptLink.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-open-link"
                          title="Open receipt link in new tab"
                        >
                          <ExternalLink size={14} />
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* COLUMN 2: SOFTWARE DETAILS */}
              <div className="col-panel">
                <div className="col-panel-title">2. Software Details</div>

                {planType === 'LIFETIME' && (
                  <>
                    <div className="form-grid-2">
                      <div>
                        <label className="form-label">Software Cost (₹)</label>
                        <input
                          type="text"
                          placeholder="e.g. 25,000"
                          className="form-input"
                          value={softwareCost}
                          onChange={(e) => setSoftwareCost(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="form-label">
                          <span>Payment Status</span>
                          <span style={{ color: '#ef4444' }}>*</span>
                        </label>
                        <div className="payment-toggle-group">
                          <button
                            type="button"
                            className={`payment-toggle-btn ${paymentStatus === 'PAID' ? 'active-paid' : ''}`}
                            onClick={() => setPaymentStatus('PAID')}
                          >
                            <Check size={13} />
                            <span>PAID</span>
                          </button>
                          <button
                            type="button"
                            className={`payment-toggle-btn ${paymentStatus === 'PENDING' ? 'active-pending' : ''}`}
                            onClick={() => setPaymentStatus('PENDING')}
                          >
                            <Clock size={13} />
                            <span>PENDING</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="form-grid-2">
                      <div>
                        <label className="form-label">Payment Mode</label>
                        <select
                          className="form-input form-select"
                          value={paymentMode}
                          onChange={(e) => setPaymentMode(e.target.value)}
                        >
                          <option value="UPI">UPI / QR</option>
                          <option value="BANK TRANSFER">Bank Transfer (NEFT/IMPS)</option>
                          <option value="CASH">Cash</option>
                          <option value="CARD">Card</option>
                        </select>
                      </div>

                      <div>
                        <label className="form-label">
                          <span>Setup / Installed Date</span>
                          <span style={{ color: '#ef4444' }}>*</span>
                        </label>
                        <input
                          type="date"
                          required
                          className="form-input"
                          value={setupDate}
                          onChange={(e) => setSetupDate(e.target.value)}
                        />
                      </div>
                    </div>
                  </>
                )}

                {planType === 'LIFETIME' && (
                <label className="plan-date-field" style={{ cursor: 'pointer', color: 'var(--color-heading)' }}>
                  <input
                    type="checkbox"
                    checked={includeAmc}
                    onChange={(e) => setIncludeAmc(e.target.checked)}
                    style={{ width: '15px', height: '15px', accentColor: '#10b981', cursor: 'pointer' }}
                  />
                  <span>Include 1-Year Paid AMC (₹1,999)</span>
                </label>
              )}

              {planType === 'TRIAL' && (
                  <div>
                    <label className="form-label">
                      <span>Software Setup / Installed Date</span>
                      <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <input
                      type="date"
                      required
                      className="form-input"
                      value={setupDate}
                      onChange={(e) => setSetupDate(e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <label className="form-label" style={{ margin: 0 }}>
                      <span>Software Category / Type</span>
                      <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    {!showAddCategory && (
                      <button
                        type="button"
                        onClick={() => setShowAddCategory(true)}
                        className="btn-text-action"
                      >
                        + Add Category
                      </button>
                    )}
                  </div>

                  {!showAddCategory ? (
                    <select
                      className="form-input form-select"
                      value={category}
                      onChange={(e) => {
                        if (e.target.value === '__NEW__') {
                          setShowAddCategory(true);
                        } else {
                          setCategory(e.target.value);
                        }
                      }}
                    >
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value="__NEW__">+ Add New Category...</option>
                    </select>
                  ) : (
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="text"
                        autoFocus
                        placeholder="e.g. AYUSH HMS"
                        className="form-input"
                        style={{ textTransform: 'uppercase' }}
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddNewCategory();
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleAddNewCategory}
                        disabled={addingCategory || !newCategoryName.trim()}
                        className="btn-cat-save"
                      >
                        {addingCategory ? '...' : 'Add'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddCategory(false)}
                        className="btn-cat-cancel"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="form-label">Internal Note & Invoice Details</label>
                  <input
                    type="text"
                    placeholder="e.g. Invoice #2026-104, UTR / Internal remarks"
                    className="form-input"
                    value={invoiceDetails}
                    onChange={(e) => setInvoiceDetails(e.target.value)}
                  />
                </div>

                <div>
                  <label className="form-label">
                    <span>Server Machine ID (From Clinic Server PC)</span>
                    <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={category.toLowerCase().includes('medflow') ? 'MFMS-XXXX-XXXX-XXXX-XXXX' : 'DHMS-XXXX-XXXX-XXXX-XXXX'}
                    className="form-input font-mono"
                    value={machineId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMachineId(val);
                      const upper = val.trim().toUpperCase();
                      if (upper.startsWith('MFMS-')) {
                        const medflowCat = categories.find((c) => c.toUpperCase().includes('MEDFLOW'));
                        if (medflowCat) setCategory(medflowCat);
                      } else if (upper.startsWith('DHMS-')) {
                        const dentalCat = categories.find((c) => c.toUpperCase().includes('DENTAL'));
                        if (dentalCat) setCategory(dentalCat);
                      }
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="modal-actions">
              <button type="button" onClick={onClose} className="btn-cancel">
                Cancel
              </button>
              <button type="submit" disabled={generating} className="btn-submit">
                {generating ? (
                  <>
                    <Loader2 size={16} className="btn-spin" />
                    <span>Generating & Signing Key...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    <span>Generate License Key</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : createdClinic ? (
          /* Step 2: Key Generated / Registered Success View */
          <div className="success-view">
            <div className="success-banner">
              <Sparkles size={24} color="#10b981" />
              <div>
                <h4 className="success-title">
                  {createdClinic.planType === 'TRIAL'
                    ? '15-Day Free Trial License Registered in Cloud!'
                    : 'Lifetime License Registered in Cloud!'}
                </h4>
                <p className="success-desc">
                  This license is now tracked live in Google Firebase. You can suspend, activate, or manage plans remotely.
                </p>
              </div>
            </div>

            {/* License Key Box */}
            <div className="key-box">
              <div className="key-box-header">
                <span className="key-box-title">
                  {createdClinic.planType === 'TRIAL'
                    ? 'Cryptographic 15-Day Trial License Key'
                    : 'Cryptographic Lifetime License Key'}
                </span>
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className={`btn-copy ${copiedKey ? 'copied' : ''}`}
                >
                  {copiedKey ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedKey ? 'Copied Key!' : 'Copy Key'}</span>
                </button>
              </div>
              <textarea
                readOnly
                rows={3}
                value={createdClinic.licenseKey}
                className="key-textarea font-mono"
              />
            </div>

            {/* Quick WhatsApp Dispatch */}
            <div className="whatsapp-box">
              <div className="whatsapp-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MessageSquare size={16} color="#10b981" />
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-heading)' }}>
                    Ready-to-Send Client Dispatch Message
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyWhatsAppMsg}
                  className={`btn-copy ${copiedMsg ? 'copied' : ''}`}
                >
                  {copiedMsg ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedMsg ? 'Copied Message!' : 'Copy WhatsApp Message'}</span>
                </button>
              </div>
              <pre className="whatsapp-pre">{getWhatsAppMessage()}</pre>
            </div>

            <div className="modal-actions" style={{ marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => {
                  if (createdClinic) onCreated(createdClinic);
                  onClose();
                }}
                className="btn-submit"
                style={{ width: '100%', height: '44px', fontSize: '0.86rem' }}
              >
                <span>Done & View in Dashboard</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <style>{`
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background-color: rgba(6, 7, 9, 0.85);
          backdrop-filter: blur(6px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
          padding: 16px;
        }

        .modal-card {
          width: 100%;
          max-width: 600px;
          max-height: 94vh;
          overflow-y: auto;
          background-color: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-xl);
          padding: 20px 22px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
        }

        .modal-card-wide {
          max-width: 980px;
          padding: 16px 22px;
          gap: 10px;
        }

        .plan-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 10px;
          padding: 8px 12px;
          border-radius: 10px;
          border: 1px solid var(--color-border);
          background-color: var(--color-surface-secondary);
        }

        .plan-toggle-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }

        .plan-bar-label {
          font-size: 0.74rem;
          font-weight: 800;
          color: var(--color-heading);
          margin-right: 4px;
        }

        .plan-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          height: 30px;
          padding: 0 12px;
          border-radius: 999px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text-secondary);
          font-size: 0.74rem;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .plan-chip.active-trial {
          border-color: #f59e0b;
          background: rgba(245, 158, 11, 0.14);
          color: #f59e0b;
        }

        .plan-chip.active-lifetime {
          border-color: #10b981;
          background: rgba(16, 185, 129, 0.14);
          color: #10b981;
        }

        .plan-dates-inline {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .plan-date-field {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--color-text-secondary);
        }

        .form-input-xs {
          height: 28px !important;
          padding: 0 8px !important;
          font-size: 0.74rem !important;
          width: auto !important;
        }

        .two-col-layout {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px;
        }

        .col-panel {
          border: 1px solid var(--color-border);
          background-color: var(--color-surface-secondary);
          border-radius: 12px;
          padding: 12px 14px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .col-panel-title {
          font-size: 0.74rem;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--color-primary);
          border-bottom: 1px solid var(--color-border);
          padding-bottom: 5px;
          margin-bottom: 2px;
        }

        .btn-open-link {
          width: 34px;
          height: 34px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-primary);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        @media (max-width: 820px) {
          .two-col-layout {
            grid-template-columns: 1fr;
          }
        }

        .modal-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
        }

        .modal-icon-badge {
          width: 42px;
          height: 42px;
          border-radius: 12px;
          background: linear-gradient(135deg, var(--color-primary) 0%, #0d9488 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 2px 10px rgba(37, 99, 235, 0.3);
          flex-shrink: 0;
        }

        .modal-heading {
          font-size: 1.15rem;
          font-weight: 800;
          color: var(--color-heading);
          margin: 0;
        }

        .modal-sub {
          font-size: 0.74rem;
          color: var(--color-text-secondary);
          margin: 2px 0 0 0;
        }

        .modal-close-btn {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background-color: var(--color-surface-secondary);
          color: var(--color-text-muted);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }

        .modal-close-btn:hover {
          color: var(--color-heading);
        }

        .tab-switcher {
          display: flex;
          gap: 6px;
          background-color: var(--color-surface-secondary);
          padding: 4px;
          border-radius: 10px;
          border: 1px solid var(--color-border);
        }

        .tab-btn {
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          height: 34px;
          border-radius: 8px;
          border: none;
          background-color: transparent;
          color: var(--color-text-secondary);
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .tab-btn.active {
          background-color: var(--color-surface);
          color: var(--color-heading);
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
        }

        .choose-plan-wrap {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 4px 0;
        }

        .choose-plan-card {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 16px 18px;
          border-radius: 12px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          text-align: left;
          cursor: pointer;
          transition: all 0.16s ease;
        }

        .choose-plan-card.choose-trial:hover {
          border-color: #f59e0b;
          background: rgba(245, 158, 11, 0.08);
          transform: translateY(-1px);
        }

        .choose-plan-card.choose-lifetime:hover {
          border-color: #10b981;
          background: rgba(16, 185, 129, 0.08);
          transform: translateY(-1px);
        }

        .choose-plan-icon {
          width: 46px;
          height: 46px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .trial-icon {
          background: rgba(245, 158, 11, 0.15);
          color: #f59e0b;
        }

        .lifetime-icon {
          background: rgba(16, 185, 129, 0.15);
          color: #10b981;
        }

        .choose-plan-info {
          flex: 1;
          min-width: 0;
        }

        .choose-plan-title {
          font-size: 0.96rem;
          font-weight: 800;
          color: var(--color-heading);
          margin-bottom: 3px;
        }

        .choose-plan-desc {
          font-size: 0.75rem;
          color: var(--color-text-secondary);
          line-height: 1.4;
        }

        .choose-plan-arrow {
          color: var(--color-text-muted);
          flex-shrink: 0;
        }

        .plan-back-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          height: 30px;
          padding: 0 10px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text-secondary);
          font-size: 0.72rem;
          font-weight: 700;
          cursor: pointer;
        }

        .plan-back-btn:hover {
          color: var(--color-heading);
          border-color: var(--color-primary);
        }

        .form-grid-3 {
          display: grid;
          grid-template-columns: 1fr 1fr 0.75fr;
          gap: 8px;
        }

        @media (max-width: 580px) {
          .form-grid-3 {
            grid-template-columns: 1fr;
          }
        }

        .modal-form {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .form-grid-2 {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }

        @media (max-width: 580px) {
          .form-grid-2 {
            grid-template-columns: 1fr;
          }
        }

        .form-label {
          display: flex;
          align-items: center;
          gap: 4px;
          font-size: 0.73rem;
          font-weight: 700;
          color: var(--color-heading);
          margin-bottom: 4px;
        }

        .form-hint {
          display: block;
          font-size: 0.68rem;
          color: var(--color-text-muted);
          margin-top: 3px;
        }

        .form-input {
          width: 100%;
          height: 34px;
          padding: 0 10px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background-color: var(--color-input-background);
          color: var(--color-heading);
          font-size: 0.79rem;
          outline: none;
          box-sizing: border-box;
        }

        .payment-toggle-group {
          display: flex;
          align-items: center;
          gap: 6px;
          height: 34px;
        }

        .payment-toggle-btn {
          flex: 1;
          height: 100%;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background-color: var(--color-input-background);
          color: var(--color-text-secondary);
          font-size: 0.78rem;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .payment-toggle-btn.active-paid {
          border-color: #10b981;
          background-color: rgba(16, 185, 129, 0.15);
          color: #10b981;
        }

        .payment-toggle-btn.active-pending {
          border-color: #f59e0b;
          background-color: rgba(245, 158, 11, 0.15);
          color: #f59e0b;
        }

        .form-select {
          cursor: pointer;
        }

        .btn-text-action {
          background: none;
          border: none;
          color: var(--color-primary);
          font-size: 0.70rem;
          font-weight: 700;
          cursor: pointer;
          padding: 0;
          transition: opacity 0.15s ease;
        }

        .btn-text-action:hover {
          text-decoration: underline;
        }

        .btn-cat-save {
          height: 38px;
          padding: 0 12px;
          border-radius: 8px;
          border: none;
          background-color: var(--color-primary);
          color: #ffffff;
          font-size: 0.76rem;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
        }

        .btn-cat-cancel {
          height: 38px;
          width: 38px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background-color: var(--color-surface-secondary);
          color: var(--color-text-muted);
          font-size: 0.82rem;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .form-input:focus {
          border-color: var(--color-primary);
        }

        .form-textarea {
          width: 100%;
          padding: 8px 12px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background-color: var(--color-input-background);
          color: var(--color-heading);
          font-size: 0.76rem;
          outline: none;
          resize: vertical;
        }

        .form-textarea:focus {
          border-color: var(--color-primary);
        }

        .decoded-preview-box {
          background-color: rgba(16, 185, 129, 0.08);
          border: 1px solid rgba(16, 185, 129, 0.3);
          border-radius: 10px;
          padding: 12px;
        }

        .decoded-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          font-size: 0.74rem;
        }

        .decoded-lbl {
          color: var(--color-text-muted);
          display: block;
          font-size: 0.68rem;
        }

        .decoded-val {
          color: var(--color-heading);
        }

        .font-mono {
          font-family: monospace;
        }

        .modal-actions {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 10px;
          margin-top: 6px;
        }

        .btn-cancel {
          height: 38px;
          padding: 0 16px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background-color: var(--color-surface-secondary);
          color: var(--color-text-secondary);
          font-size: 0.80rem;
          font-weight: 700;
          cursor: pointer;
        }

        .btn-submit {
          height: 38px;
          padding: 0 18px;
          border-radius: 8px;
          border: none;
          background: linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-hover) 100%);
          color: #ffffff;
          font-size: 0.80rem;
          font-weight: 800;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 6px;
          box-shadow: 0 2px 10px rgba(37, 99, 235, 0.3);
        }

        .btn-spin {
          animation: spin 1s linear infinite;
        }

        .success-view {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }

        .success-banner {
          display: flex;
          align-items: center;
          gap: 12px;
          background-color: rgba(16, 185, 129, 0.12);
          border: 1px solid rgba(16, 185, 129, 0.3);
          border-radius: 12px;
          padding: 14px;
        }

        .success-title {
          font-size: 0.94rem;
          font-weight: 800;
          color: var(--color-heading);
          margin: 0;
        }

        .success-desc {
          font-size: 0.74rem;
          color: var(--color-text-secondary);
          margin: 3px 0 0 0;
        }

        .key-box, .whatsapp-box {
          background-color: var(--color-surface-secondary);
          border: 1px solid var(--color-border);
          border-radius: 10px;
          padding: 12px;
        }

        .key-box-header, .whatsapp-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 8px;
        }

        .key-box-title {
          font-size: 0.76rem;
          font-weight: 700;
          color: var(--color-heading);
        }

        .btn-copy {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          height: 30px;
          padding: 0 12px;
          border-radius: 6px;
          border: 1px solid var(--color-border);
          background-color: var(--color-surface);
          color: var(--color-heading);
          font-size: 0.72rem;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap !important;
          flex-shrink: 0;
          transition: all 0.15s ease;
        }

        .btn-copy * {
          white-space: nowrap !important;
        }

        .btn-copy.copied {
          color: #10b981;
          border-color: #10b981;
          background-color: rgba(16, 185, 129, 0.12);
        }

        .key-textarea {
          width: 100%;
          border-radius: 6px;
          border: 1px solid var(--color-border);
          background-color: var(--color-input-background);
          color: #38bdf8;
          font-size: 0.72rem;
          padding: 8px;
          outline: none;
          resize: none;
        }

        .whatsapp-pre {
          background-color: var(--color-input-background);
          border: 1px solid var(--color-border);
          border-radius: 6px;
          padding: 10px;
          font-family: inherit;
          font-size: 0.72rem;
          color: var(--color-text-secondary);
          margin: 0;
          white-space: pre-wrap;
          max-height: 120px;
          overflow-y: auto;
          overflow-x: hidden;
          word-break: break-word;
        }

        @media (max-width: 600px) {
          .modal-backdrop {
            padding: 10px;
          }

          .modal-card {
            padding: 16px;
            max-height: 94vh;
          }

          .form-grid-2 {
            grid-template-columns: 1fr;
          }

          .key-box-header, .whatsapp-header {
            flex-direction: column;
            align-items: stretch;
            gap: 6px;
          }

          .btn-copy {
            width: 100%;
            height: 36px;
          }
        }

        @keyframes spin {
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};
