import React, { useState, useEffect } from 'react';
import { X, Clock, Infinity as InfinityIcon, Calendar, Check, Loader2 } from 'lucide-react';
import { ClinicLicense } from '../types/license';
import { licenseService } from '../services/licenseService';

interface ManagePlanModalProps {
  clinic: ClinicLicense;
  onClose: () => void;
  onUpdated: () => void;
}

function addDaysToIso(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

export const ManagePlanModal: React.FC<ManagePlanModalProps> = ({
  clinic,
  onClose,
  onUpdated,
}) => {
  const todayIso = new Date().toISOString().split('T')[0];
  const initialPlan: 'TRIAL' | 'LIFETIME' =
    clinic.planType === 'TRIAL' ? 'TRIAL' : 'LIFETIME';
  const initialStart =
    clinic.developerSettings?.planStartDate || clinic.issuedAt || todayIso;
  const initialEnd =
    clinic.developerSettings?.planEndDate || addDaysToIso(initialStart, 15);

  const [planType, setPlanType] = useState<'TRIAL' | 'LIFETIME'>(initialPlan);
  const [planStartDate, setPlanStartDate] = useState<string>(initialStart);
  const [planEndDate, setPlanEndDate] = useState<string>(initialEnd);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  const handleExtendDays = (days: number) => {
    const base = planEndDate && planEndDate > todayIso ? planEndDate : todayIso;
    setPlanEndDate(addDaysToIso(base, days));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await licenseService.updateClinicPlan(
        clinic.licenseKey,
        planType,
        planStartDate,
        planType === 'TRIAL' ? planEndDate : undefined
      );
      onUpdated();
      onClose();
    } catch (err: any) {
      alert(err?.message || 'Failed to update plan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mplan-backdrop">
      <div className="mplan-card" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="mplan-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className={`mplan-badge ${planType === 'TRIAL' ? 'badge-trial' : 'badge-lifetime'}`}>
              {planType === 'TRIAL' ? <Clock size={18} color="#ffffff" /> : <InfinityIcon size={18} color="#ffffff" />}
            </div>
            <div>
              <h3 className="mplan-title">Manage Subscription Plan</h3>
              <p className="mplan-sub">
                {clinic.clinicName} • Currently{' '}
                <strong>{clinic.planType === 'TRIAL' ? '15-DAY FREE TRIAL' : 'LIFETIME PLAN'}</strong>
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="mplan-close-btn">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} className="mplan-body">
          {/* Plan Switcher */}
          <div>
            <label className="mplan-label">Select Ongoing Plan</label>
            <div className="mplan-switcher">
              <button
                type="button"
                onClick={() => {
                  setPlanType('TRIAL');
                  if (!planEndDate) {
                    setPlanEndDate(addDaysToIso(planStartDate || todayIso, 15));
                  }
                }}
                className={`mplan-opt ${planType === 'TRIAL' ? 'selected-trial' : ''}`}
              >
                <Clock size={16} />
                <div style={{ textAlign: 'left' }}>
                  <div className="mplan-opt-title">15-Day Free Trial</div>
                  <div className="mplan-opt-sub">Adjustable start & end dates</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPlanType('LIFETIME')}
                className={`mplan-opt ${planType === 'LIFETIME' ? 'selected-lifetime' : ''}`}
              >
                <InfinityIcon size={16} />
                <div style={{ textAlign: 'left' }}>
                  <div className="mplan-opt-title">Lifetime Plan</div>
                  <div className="mplan-opt-sub">Unlimited permanent access</div>
                </div>
              </button>
            </div>
          </div>

          {/* Trial Date Controls */}
          {planType === 'TRIAL' ? (
            <div className="mplan-dates-box">
              <div className="mplan-dates-grid">
                <div>
                  <label className="mplan-label">
                    <Calendar size={12} />
                    <span>Trial Start Date</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={planStartDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setPlanStartDate(nextStart);
                      setPlanEndDate(addDaysToIso(nextStart, 15));
                    }}
                    className="mplan-input"
                  />
                </div>
                <div>
                  <label className="mplan-label">
                    <Calendar size={12} />
                    <span>Trial End Date</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={planEndDate}
                    onChange={(e) => setPlanEndDate(e.target.value)}
                    className="mplan-input"
                  />
                </div>
              </div>

              <div className="mplan-extend-row">
                <span className="mplan-extend-lbl">Quick Extend:</span>
                <button type="button" onClick={() => handleExtendDays(7)} className="mplan-ext-btn">
                  +7 Days
                </button>
                <button type="button" onClick={() => handleExtendDays(15)} className="mplan-ext-btn">
                  +15 Days
                </button>
                <button type="button" onClick={() => handleExtendDays(30)} className="mplan-ext-btn">
                  +30 Days
                </button>
              </div>
            </div>
          ) : (
            <div className="mplan-lifetime-note">
              <Check size={16} color="#10b981" style={{ flexShrink: 0 }} />
              <span>
                Upgrading or keeping this clinic on <strong>Lifetime Plan</strong> grants permanent access without changing their License Key or Machine ID.
              </span>
            </div>
          )}

          {/* Footer */}
          <div className="mplan-footer">
            <button type="button" onClick={onClose} className="mplan-btn-cancel">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="mplan-btn-save">
              {saving ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>Updating Plan...</span>
                </>
              ) : (
                <>
                  <Check size={15} />
                  <span>Save & Sync Plan</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      <style>{`
        .mplan-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(2, 6, 23, 0.72);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1100;
          padding: 16px;
        }

        .mplan-card {
          width: 100%;
          max-width: 500px;
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-lg, 14px);
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
          overflow: hidden;
        }

        .mplan-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 20px;
          border-bottom: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
        }

        .mplan-badge {
          width: 38px;
          height: 38px;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .mplan-badge.badge-trial {
          background: linear-gradient(135deg, #f59e0b, #d97706);
        }

        .mplan-badge.badge-lifetime {
          background: linear-gradient(135deg, #10b981, #059669);
        }

        .mplan-title {
          margin: 0;
          font-size: 1.0rem;
          font-weight: 800;
          color: var(--color-heading);
        }

        .mplan-sub {
          margin: 2px 0 0 0;
          font-size: 0.74rem;
          color: var(--color-text-secondary);
        }

        .mplan-close-btn {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text-secondary);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }

        .mplan-body {
          padding: 18px 20px;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }

        .mplan-label {
          display: flex;
          align-items: center;
          gap: 5px;
          font-size: 0.75rem;
          font-weight: 700;
          color: var(--color-heading);
          margin-bottom: 6px;
        }

        .mplan-switcher {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }

        .mplan-opt {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          color: var(--color-text-secondary);
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .mplan-opt.selected-trial {
          border-color: #f59e0b;
          background: rgba(245, 158, 11, 0.12);
          color: #f59e0b;
        }

        .mplan-opt.selected-lifetime {
          border-color: #10b981;
          background: rgba(16, 185, 129, 0.12);
          color: #10b981;
        }

        .mplan-opt-title {
          font-size: 0.80rem;
          font-weight: 800;
          color: var(--color-heading);
        }

        .mplan-opt-sub {
          font-size: 0.68rem;
          color: var(--color-text-muted);
        }

        .mplan-dates-box {
          padding: 12px;
          border-radius: 10px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .mplan-dates-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }

        .mplan-input {
          width: 100%;
          height: 36px;
          padding: 0 10px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-heading);
          font-size: 0.80rem;
          box-sizing: border-box;
        }

        .mplan-extend-row {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }

        .mplan-extend-lbl {
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--color-text-muted);
          margin-right: 4px;
        }

        .mplan-ext-btn {
          height: 26px;
          padding: 0 10px;
          border-radius: 999px;
          border: 1px solid rgba(245, 158, 11, 0.4);
          background: rgba(245, 158, 11, 0.1);
          color: #f59e0b;
          font-size: 0.71rem;
          font-weight: 700;
          cursor: pointer;
        }

        .mplan-ext-btn:hover {
          background: rgba(245, 158, 11, 0.2);
        }

        .mplan-lifetime-note {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          padding: 11px 12px;
          border-radius: 10px;
          border: 1px solid rgba(16, 185, 129, 0.35);
          background: rgba(16, 185, 129, 0.1);
          font-size: 0.76rem;
          color: var(--color-heading);
          line-height: 1.45;
        }

        .mplan-footer {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 10px;
          margin-top: 4px;
        }

        .mplan-btn-cancel {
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

        .mplan-btn-save {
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

        .spin {
          animation: mplanSpin 0.8s linear infinite;
        }

        @keyframes mplanSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};
