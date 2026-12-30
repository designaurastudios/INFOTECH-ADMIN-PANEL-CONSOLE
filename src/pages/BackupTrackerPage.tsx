import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Database,
  HardDriveDownload,
  Wifi,
  WifiOff,
  Radio,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ExternalLink,
  Loader2,
  X,
  Download,
  Building2,
} from 'lucide-react';
import { ClinicLicense } from '../types/license';
import { licenseService } from '../services/licenseService';
import { formatDateTime } from '../utils/dateFormat';

interface BackupTrackerPageProps {
  onBackToLicenses: () => void;
}

type PcStatusState = 'UNCHECKED' | 'CHECKING' | 'ONLINE' | 'OFFLINE';
type BackupFilter = 'ALL' | 'BACKED_UP' | 'NEVER_BACKED_UP' | 'ONLINE';

interface PcCheckEntry {
  state: PcStatusState;
  checkedAt?: string;
}

export const BackupTrackerPage: React.FC<BackupTrackerPageProps> = ({ onBackToLicenses }) => {
  const [clinics, setClinics] = useState<ClinicLicense[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<BackupFilter>('ALL');

  // Per-clinic on-demand PC status map
  const [pcStatuses, setPcStatuses] = useState<Record<string, PcCheckEntry>>({});
  const checkUnsubRef = useRef<Record<string, () => void>>({});
  const checkTimerRef = useRef<Record<string, number>>({});

  // Confirmation & live backup download modal state
  const [confirmClinic, setConfirmClinic] = useState<ClinicLicense | null>(null);
  const [backupPhase, setBackupPhase] = useState<'CONFIRM' | 'REQUESTING' | 'COMPLETED' | 'ERROR'>('CONFIRM');
  const [backupStatusText, setBackupStatusText] = useState('');
  const [completedDriveUrl, setCompletedDriveUrl] = useState('');
  const [completedFileName, setCompletedFileName] = useState('');
  const backupUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const unsubscribe = licenseService.subscribeToClinics((list) => {
      setClinics(list);
    });
    return () => {
      unsubscribe();
      Object.values(checkUnsubRef.current).forEach((fn) => fn());
      Object.values(checkTimerRef.current).forEach((t) => window.clearTimeout(t));
      if (backupUnsubRef.current) backupUnsubRef.current();
    };
  }, []);

  const analytics = useMemo(() => {
    const total = clinics.length;
    const backedUp = clinics.filter((c) => Boolean(c.lastBackupAt || c.lastBackupDriveLink)).length;
    const neverBackedUp = total - backedUp;
    const onlineCount = clinics.filter((c) => pcStatuses[c.licenseKey]?.state === 'ONLINE').length;
    const rate = total > 0 ? Math.round((backedUp / total) * 100) : 0;
    return { total, backedUp, neverBackedUp, onlineCount, rate };
  }, [clinics, pcStatuses]);

  const filteredClinics = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return clinics.filter((c) => {
      const matchesSearch =
        !q ||
        c.clinicName.toLowerCase().includes(q) ||
        c.doctorName.toLowerCase().includes(q) ||
        c.machineId.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        (c.category && c.category.toLowerCase().includes(q));

      if (!matchesSearch) return false;

      const hasBackup = Boolean(c.lastBackupAt || c.lastBackupDriveLink);
      if (filter === 'BACKED_UP') return hasBackup;
      if (filter === 'NEVER_BACKED_UP') return !hasBackup;
      if (filter === 'ONLINE') return pcStatuses[c.licenseKey]?.state === 'ONLINE';
      return true;
    });
  }, [clinics, searchTerm, filter, pcStatuses]);

  const handleCheckStatus = async (clinic: ClinicLicense) => {
    const key = clinic.licenseKey;

    // Clean previous listeners/timers for this clinic
    if (checkUnsubRef.current[key]) checkUnsubRef.current[key]();
    if (checkTimerRef.current[key]) window.clearTimeout(checkTimerRef.current[key]);

    const nonce = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setPcStatuses((prev) => ({ ...prev, [key]: { state: 'CHECKING' } }));

    // Subscribe to RTDB for instant ONLINE reply
    const unsub = licenseService.subscribeToRtdbClinic(key, (val) => {
      const sc = val?.statusCheck;
      if (sc && sc.status === 'ONLINE' && sc.nonce === nonce) {
        if (checkTimerRef.current[key]) window.clearTimeout(checkTimerRef.current[key]);
        unsub();
        delete checkUnsubRef.current[key];
        setPcStatuses((prev) => ({
          ...prev,
          [key]: { state: 'ONLINE', checkedAt: new Date().toLocaleTimeString() },
        }));
      }
    });
    checkUnsubRef.current[key] = unsub;

    // 30-second timeout -> OFFLINE (covers 8s clinic sync cycle + network buffer)
    checkTimerRef.current[key] = window.setTimeout(() => {
      unsub();
      delete checkUnsubRef.current[key];
      setPcStatuses((prev) => ({
        ...prev,
        [key]: { state: 'OFFLINE', checkedAt: new Date().toLocaleTimeString() },
      }));
    }, 30000);

    try {
      await licenseService.requestStatusCheck(key, nonce);
    } catch {
      if (checkTimerRef.current[key]) window.clearTimeout(checkTimerRef.current[key]);
      unsub();
      setPcStatuses((prev) => ({
        ...prev,
        [key]: { state: 'OFFLINE', checkedAt: new Date().toLocaleTimeString() },
      }));
    }
  };

  const triggerBrowserDownload = (url: string, fileName?: string) => {
    const a = document.createElement('a');
    a.href = url;
    if (fileName) a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const openDownloadConfirm = (clinic: ClinicLicense) => {
    if (backupUnsubRef.current) {
      backupUnsubRef.current();
      backupUnsubRef.current = null;
    }
    setConfirmClinic(clinic);
    setBackupPhase('CONFIRM');
    setBackupStatusText('');
    setCompletedDriveUrl('');
    setCompletedFileName('');
  };

  const closeBackupModal = () => {
    if (backupUnsubRef.current) {
      backupUnsubRef.current();
      backupUnsubRef.current = null;
    }
    setConfirmClinic(null);
  };

  const handleConfirmFreshBackup = async () => {
    if (!confirmClinic) return;
    const key = confirmClinic.licenseKey;
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    setBackupPhase('REQUESTING');
    setBackupStatusText('Sending silent snapshot request to clinic PC...');

    const unsub = licenseService.subscribeToRtdbClinic(key, async (val) => {
      const br = val?.backupRequest;
      if (!br || (br.requestId && br.requestId !== requestId)) return;

      if (br.status === 'COMPLETED' && br.driveLink) {
        unsub();
        backupUnsubRef.current = null;

        setBackupPhase('COMPLETED');
        setCompletedDriveUrl(br.driveLink);
        const nowD = new Date();
        const fallbackName = `DENTALHMS_BACKUP_${String(nowD.getDate()).padStart(2, '0')}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${nowD.getFullYear()}_${confirmClinic.clinicName.replace(/[^a-zA-Z0-9]+/g, '_')}.sqlite`;
        setCompletedFileName(br.fileName || fallbackName);
        setBackupStatusText('Backup saved to clinic Google Drive folder! Starting download to your PC...');

        try {
          await licenseService.saveCompletedBackupMeta(key, {
            lastBackupAt: br.completedAt || new Date().toISOString(),
            lastBackupFileName: br.fileName || fallbackName,
            lastBackupSizeKb: Number(br.sizeKb) || 0,
            lastBackupDriveLink: br.driveLink,
          });
        } catch {
          // non-blocking metadata sync
        }

        triggerBrowserDownload(br.driveLink, br.fileName);
      } else if (br.status === 'FAILED') {
        unsub();
        backupUnsubRef.current = null;
        setBackupPhase('ERROR');
        setBackupStatusText(br.error || 'Clinic PC reported an error while creating/uploading backup.');
      }
    });
    backupUnsubRef.current = unsub;

    try {
      await licenseService.requestRemoteBackup(key, requestId);
      setBackupStatusText('Waiting for clinic PC to silently snapshot & upload SQLite database to Google Drive...');
    } catch (err: any) {
      unsub();
      backupUnsubRef.current = null;
      setBackupPhase('ERROR');
      setBackupStatusText(err?.message || 'Failed to send backup request.');
    }
  };

  return (
    <div className="bkp-layout">
      {/* Header */}
      <div className="bkp-header">
        <div className="bkp-header-left">
          <button type="button" onClick={onBackToLicenses} className="bkp-back-btn">
            <ArrowLeft size={16} />
            <span>Back to Licenses</span>
          </button>
          <div>
            <h2 className="bkp-title">Backup Tracker</h2>
            <p className="bkp-subtitle">
              Check if a clinic PC is online and download a database backup to Google Drive.
            </p>
          </div>
        </div>
      </div>

      {/* Top Analytics Cards */}
      <div className="bkp-cards-grid">
        <div className="bkp-card">
          <div className="bkp-card-top">
            <span className="bkp-card-lbl">Total Registered Clinics</span>
            <div className="bkp-icon-box bg-blue">
              <Building2 size={15} color="var(--color-primary)" />
            </div>
          </div>
          <div className="bkp-card-val font-mono">{analytics.total}</div>
          <div className="bkp-card-sub">
            <span>All Trial &amp; Lifetime Clinics</span>
            <strong style={{ color: 'var(--color-primary)' }}>100% Eligible</strong>
          </div>
        </div>

        <div className="bkp-card">
          <div className="bkp-card-top">
            <span className="bkp-card-lbl">Backed Up (Central Drive)</span>
            <div className="bkp-icon-box bg-emerald">
              <CheckCircle2 size={15} color="#10b981" />
            </div>
          </div>
          <div className="bkp-card-val font-mono" style={{ color: '#10b981' }}>
            {analytics.backedUp}
          </div>
          <div className="bkp-card-sub">
            <span>Stored in Clinic Folders</span>
            <strong style={{ color: '#10b981' }}>{analytics.rate}% Coverage</strong>
          </div>
        </div>

        <div className="bkp-card">
          <div className="bkp-card-top">
            <span className="bkp-card-lbl">Never Backed Up Yet</span>
            <div className="bkp-icon-box bg-amber">
              <AlertTriangle size={15} color="#f59e0b" />
            </div>
          </div>
          <div className="bkp-card-val font-mono" style={{ color: '#f59e0b' }}>
            {analytics.neverBackedUp}
          </div>
          <div className="bkp-card-sub">
            <span>No Central Snapshot Yet</span>
            <span>On-Demand Ready</span>
          </div>
        </div>

        <div className="bkp-card">
          <div className="bkp-card-top">
            <span className="bkp-card-lbl">PCs Online (Checked)</span>
            <div className="bkp-icon-box bg-violet">
              <Wifi size={15} color="#8b5cf6" />
            </div>
          </div>
          <div className="bkp-card-val font-mono" style={{ color: '#8b5cf6' }}>
            {analytics.onlineCount}
          </div>
          <div className="bkp-card-sub">
            <span>Verified via Check Status</span>
            <span>0 Background Noise</span>
          </div>
        </div>
      </div>

      {/* Search & Filter Pills */}
      <div className="bkp-filter-bar">
        <div className="bkp-search-box">
          <Search size={15} color="var(--color-text-muted)" />
          <input
            type="text"
            placeholder="Search clinic, doctor, city, or Machine ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="bkp-search-input"
          />
          {searchTerm && (
            <button type="button" onClick={() => setSearchTerm('')} className="bkp-clear-btn">
              ✕
            </button>
          )}
        </div>

        <div className="bkp-pills">
          <button type="button" onClick={() => setFilter('ALL')} className={`bkp-pill ${filter === 'ALL' ? 'active' : ''}`}>
            <span>All Clinics</span>
            <span className="bkp-cnt">{clinics.length}</span>
          </button>
          <button type="button" onClick={() => setFilter('BACKED_UP')} className={`bkp-pill ${filter === 'BACKED_UP' ? 'active' : ''}`}>
            <span>Backed Up</span>
            <span className="bkp-cnt" style={{ color: '#10b981' }}>{analytics.backedUp}</span>
          </button>
          <button type="button" onClick={() => setFilter('NEVER_BACKED_UP')} className={`bkp-pill ${filter === 'NEVER_BACKED_UP' ? 'active' : ''}`}>
            <span>Never Backed Up</span>
            <span className="bkp-cnt" style={{ color: '#f59e0b' }}>{analytics.neverBackedUp}</span>
          </button>
          <button type="button" onClick={() => setFilter('ONLINE')} className={`bkp-pill ${filter === 'ONLINE' ? 'active' : ''}`}>
            <span>Online Now</span>
            <span className="bkp-cnt" style={{ color: '#8b5cf6' }}>{analytics.onlineCount}</span>
          </button>
        </div>
      </div>

      {/* Clinics Backup Table */}
      <div className="bkp-table-wrap">
        {filteredClinics.length === 0 ? (
          <div className="bkp-empty">
            <Database size={38} color="var(--color-text-muted)" />
            <h4>No Clinics Found</h4>
            <p>No clinics match the selected backup filter or search query.</p>
          </div>
        ) : (
          <table className="bkp-table">
            <thead>
              <tr>
                <th style={{ width: '55px', textAlign: 'center' }}>SR NO</th>
                <th style={{ minWidth: '220px' }}>CLINIC / CLIENT</th>
                <th style={{ width: '140px' }}>PLAN &amp; CATEGORY</th>
                <th style={{ width: '155px' }}>PC STATUS</th>
                <th style={{ width: '180px' }}>LAST CENTRAL BACKUP</th>
                <th style={{ width: '120px', textAlign: 'center' }}>DRIVE FILE</th>
                <th style={{ width: '275px', textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filteredClinics.map((clinic, idx) => {
                const statusEntry = pcStatuses[clinic.licenseKey] || { state: 'UNCHECKED' };
                return (
                  <tr key={clinic.id}>
                    <td style={{ textAlign: 'center' }}>
                      <span className="bkp-sr">#{idx + 1}</span>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <strong style={{ fontSize: '0.84rem', color: 'var(--color-heading)' }}>
                          {clinic.clinicName}
                        </strong>
                        <span style={{ fontSize: '0.73rem', color: 'var(--color-text-secondary)' }}>
                          {clinic.doctorName} {clinic.city ? `• ${clinic.city}` : ''}
                        </span>
                        <code style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>
                          {clinic.machineId}
                        </code>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                        <span className="bkp-cat-tag">{(clinic.category || 'DENTAL HMS').toUpperCase()}</span>
                        <span className={`bkp-plan-tag ${clinic.planType === 'TRIAL' ? 'pt-trial' : 'pt-life'}`}>
                          {clinic.planType === 'TRIAL' ? 'FREE TRIAL' : 'LIFETIME'}
                        </span>
                      </div>
                    </td>

                    <td>
                      {statusEntry.state === 'UNCHECKED' && (
                        <span className="pc-pill pc-unchecked">
                          <Clock size={11} />
                          <span>Not Checked</span>
                        </span>
                      )}
                      {statusEntry.state === 'CHECKING' && (
                        <span className="pc-pill pc-checking">
                          <Loader2 size={11} className="spin" />
                          <span>Checking...</span>
                        </span>
                      )}
                      {statusEntry.state === 'ONLINE' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}>
                          <span className="pc-pill pc-online">
                            <Wifi size={11} />
                            <span>ONLINE</span>
                          </span>
                          <span style={{ fontSize: '0.66rem', color: 'var(--color-text-muted)' }}>
                            at {statusEntry.checkedAt}
                          </span>
                        </div>
                      )}
                      {statusEntry.state === 'OFFLINE' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}>
                          <span className="pc-pill pc-offline">
                            <WifiOff size={11} />
                            <span>OFFLINE</span>
                          </span>
                          <span style={{ fontSize: '0.66rem', color: 'var(--color-text-muted)' }}>
                            at {statusEntry.checkedAt}
                          </span>
                        </div>
                      )}
                    </td>

                    <td>
                      {clinic.lastBackupAt ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-heading)' }}>
                            {formatDateTime(clinic.lastBackupAt)}
                          </span>
                          <span style={{ fontSize: '0.69rem', color: 'var(--color-text-muted)' }}>
                            {clinic.lastBackupSizeKb ? `${clinic.lastBackupSizeKb} KB` : 'Saved in Drive'}
                          </span>
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.73rem', color: 'var(--color-text-muted)' }}>Never backed up</span>
                      )}
                    </td>

                    <td style={{ textAlign: 'center' }}>
                      {clinic.lastBackupDriveLink ? (
                        <a
                          href={clinic.lastBackupDriveLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="bkp-drive-link"
                          title={clinic.lastBackupFileName || 'Open Drive Backup'}
                        >
                          <ExternalLink size={13} />
                          <span>Drive File</span>
                        </a>
                      ) : (
                        <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>—</span>
                      )}
                    </td>

                    <td style={{ textAlign: 'right' }}>
                      <div className="bkp-actions-row">
                        <button
                          type="button"
                          onClick={() => handleCheckStatus(clinic)}
                          disabled={statusEntry.state === 'CHECKING'}
                          className="bkp-act-btn btn-check"
                          title="Ping this clinic PC to verify if it is online right now"
                        >
                          <Radio size={12} />
                          <span>{statusEntry.state === 'CHECKING' ? 'Checking...' : 'Check Status'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openDownloadConfirm(clinic)}
                          className="bkp-act-btn btn-dl"
                          title="Request silent SQLite backup to Google Drive & download to Admin PC"
                        >
                          <HardDriveDownload size={12} />
                          <span>Download DB</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Confirmation & Live Download Modal */}
      {confirmClinic && (
        <div className="bkp-modal-backdrop">
          <div className="bkp-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="bkp-modal-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div className="bkp-modal-icon">
                  <Database size={18} color="#ffffff" />
                </div>
                <div>
                  <h3>Download Database Backup</h3>
                  <p>{confirmClinic.clinicName} ({confirmClinic.machineId})</p>
                </div>
              </div>
              <button type="button" onClick={closeBackupModal} className="bkp-close-btn">
                <X size={17} />
              </button>
            </div>

            <div className="bkp-modal-body">
              {backupPhase === 'CONFIRM' && (
                <>
                  <p className="bkp-confirm-msg">
                    Do you really want to request &amp; download the latest SQLite database backup for{' '}
                    <strong>{confirmClinic.clinicName}</strong>?
                  </p>
                  <p className="bkp-confirm-sub">
                    • A folder named <strong>{confirmClinic.clinicName}</strong> will store this dated database file in your centralized Google Drive.
                    <br />• The clinic PC runs this silently in the background with <strong>zero notification</strong> to staff.
                  </p>

                  {pcStatuses[confirmClinic.licenseKey]?.state === 'OFFLINE' && (
                    <div className="bkp-warn-box">
                      <WifiOff size={15} style={{ flexShrink: 0 }} />
                      <span>
                        Last status check showed this PC is <strong>OFFLINE</strong>. If you request now, it will wait until the clinic opens Dental HMS.
                      </span>
                    </div>
                  )}

                  {confirmClinic.lastBackupDriveLink && (
                    <div className="bkp-last-saved-box">
                      <div>
                        <strong style={{ fontSize: '0.78rem', color: 'var(--color-heading)' }}>
                          Previous Snapshot Available
                        </strong>
                        <div style={{ fontSize: '0.71rem', color: 'var(--color-text-secondary)' }}>
                          {formatDateTime(confirmClinic.lastBackupAt)} ({confirmClinic.lastBackupFileName})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          triggerBrowserDownload(
                            confirmClinic.lastBackupDriveLink!,
                            confirmClinic.lastBackupFileName
                          )
                        }
                        className="bkp-btn-secondary"
                      >
                        <Download size={13} />
                        <span>Download Last Saved</span>
                      </button>
                    </div>
                  )}

                  <div className="bkp-modal-foot">
                    <button type="button" onClick={closeBackupModal} className="bkp-btn-cancel">
                      Cancel
                    </button>
                    <button type="button" onClick={handleConfirmFreshBackup} className="bkp-btn-primary">
                      <HardDriveDownload size={15} />
                      <span>Confirm &amp; Download Fresh DB</span>
                    </button>
                  </div>
                </>
              )}

              {backupPhase === 'REQUESTING' && (
                <div className="bkp-progress-box">
                  <Loader2 size={28} color="var(--color-primary)" className="spin" />
                  <h4>Creating Silent Snapshot...</h4>
                  <p>{backupStatusText}</p>
                  <button type="button" onClick={closeBackupModal} className="bkp-btn-cancel" style={{ marginTop: '8px' }}>
                    Close &amp; Wait in Background
                  </button>
                </div>
              )}

              {backupPhase === 'COMPLETED' && (
                <div className="bkp-progress-box">
                  <CheckCircle2 size={32} color="#10b981" />
                  <h4 style={{ color: '#10b981' }}>Backup Saved &amp; Ready!</h4>
                  <p>{backupStatusText}</p>
                  <div className="bkp-modal-foot" style={{ justifyContent: 'center', marginTop: '10px' }}>
                    <button
                      type="button"
                      onClick={() => triggerBrowserDownload(completedDriveUrl, completedFileName)}
                      className="bkp-btn-primary"
                    >
                      <Download size={15} />
                      <span>Download Again ({completedFileName})</span>
                    </button>
                    <button type="button" onClick={closeBackupModal} className="bkp-btn-cancel">
                      Done
                    </button>
                  </div>
                </div>
              )}

              {backupPhase === 'ERROR' && (
                <div className="bkp-progress-box">
                  <AlertTriangle size={30} color="#ef4444" />
                  <h4 style={{ color: '#ef4444' }}>Backup Request Failed</h4>
                  <p>{backupStatusText}</p>
                  <button type="button" onClick={closeBackupModal} className="bkp-btn-cancel" style={{ marginTop: '8px' }}>
                    Close
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        .bkp-layout {
          max-width: 1400px;
          margin: 0 auto;
          padding: 28px 40px;
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .bkp-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
        .bkp-header-left { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
        .bkp-back-btn {
          display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 13px;
          border-radius: 8px; border: 1px solid var(--color-border); background: var(--color-surface);
          color: var(--color-heading); font-size: 0.78rem; font-weight: 700; cursor: pointer;
        }
        .bkp-back-btn:hover { border-color: var(--color-primary); color: var(--color-primary); }
        .bkp-title { margin: 0; font-size: 1.30rem; font-weight: 800; color: var(--color-heading); }
        .bkp-subtitle { margin: 2px 0 0 0; font-size: 0.76rem; color: var(--color-text-secondary); }
        .bkp-cards-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
        @media (max-width: 980px) { .bkp-cards-grid { grid-template-columns: repeat(2, 1fr); } }
        @media (max-width: 560px) {
          .bkp-layout { padding: 18px 14px; }
          .bkp-cards-grid { grid-template-columns: 1fr; }
        }
        .bkp-card {
          background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 12px;
          padding: 15px 16px; display: flex; flex-direction: column; gap: 8px; box-shadow: var(--card-shadow);
        }
        .bkp-card-top { display: flex; align-items: center; justify-content: space-between; }
        .bkp-card-lbl { font-size: 0.72rem; font-weight: 700; color: var(--color-text-secondary); text-transform: uppercase; letter-spacing: 0.04em; }
        .bkp-icon-box { width: 30px; height: 30px; border-radius: 8px; display: flex; align-items: center; justify-content: center; }
        .bg-blue { background: rgba(37, 99, 235, 0.14); }
        .bg-emerald { background: rgba(16, 185, 129, 0.14); }
        .bg-amber { background: rgba(245, 158, 11, 0.14); }
        .bg-violet { background: rgba(139, 92, 246, 0.14); }
        .bkp-card-val { font-size: 1.45rem; font-weight: 800; color: var(--color-heading); }
        .bkp-card-sub { display: flex; align-items: center; justify-content: space-between; font-size: 0.70rem; color: var(--color-text-muted); gap: 8px; }
        .bkp-filter-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
        .bkp-search-box {
          display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 8px;
          border: 1px solid var(--color-border); background: var(--color-surface); flex: 1; min-width: 240px; max-width: 420px;
        }
        .bkp-search-input { flex: 1; border: none; background: transparent; color: var(--color-heading); font-size: 0.82rem; outline: none; }
        .bkp-clear-btn { border: none; background: transparent; color: var(--color-text-muted); cursor: pointer; }
        .bkp-pills { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .bkp-pill {
          display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border-radius: 999px;
          border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text-secondary);
          font-size: 0.75rem; font-weight: 700; cursor: pointer;
        }
        .bkp-pill.active { border-color: var(--color-primary); background: rgba(37, 99, 235, 0.12); color: var(--color-heading); }
        .bkp-cnt { font-size: 0.70rem; font-weight: 800; padding: 1px 6px; border-radius: 999px; background: var(--color-surface-secondary); }
        .bkp-table-wrap { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 12px; overflow-x: auto; }
        .bkp-table { width: 100%; border-collapse: collapse; }
        .bkp-table th {
          text-align: left; padding: 12px 14px; font-size: 0.69rem; font-weight: 800; letter-spacing: 0.05em;
          color: var(--color-text-muted); border-bottom: 1px solid var(--color-border); background: var(--color-surface-secondary); white-space: nowrap;
        }
        .bkp-table td { padding: 12px 14px; border-bottom: 1px solid var(--color-border); vertical-align: middle; }
        .bkp-sr { font-size: 0.72rem; font-weight: 700; color: var(--color-text-muted); }
        .bkp-cat-tag { font-size: 0.63rem; font-weight: 800; padding: 1px 7px; border-radius: 999px; background: rgba(37, 99, 235, 0.12); color: var(--color-primary); }
        .bkp-plan-tag { font-size: 0.62rem; font-weight: 800; padding: 1px 7px; border-radius: 999px; }
        .pt-trial { color: #f59e0b; background: rgba(245, 158, 11, 0.12); }
        .pt-life { color: #8b5cf6; background: rgba(139, 92, 246, 0.12); }
        .pc-pill {
          display: inline-flex; align-items: center; gap: 5px; font-size: 0.68rem; font-weight: 800;
          padding: 3px 9px; border-radius: 999px; white-space: nowrap;
        }
        .pc-unchecked { color: var(--color-text-muted); background: var(--color-surface-secondary); border: 1px solid var(--color-border); }
        .pc-checking { color: #3b82f6; background: rgba(59, 130, 246, 0.12); border: 1px solid rgba(59, 130, 246, 0.3); }
        .pc-online { color: #10b981; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); }
        .pc-offline { color: #ef4444; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); }
        .bkp-drive-link { display: inline-flex; align-items: center; gap: 4px; font-size: 0.72rem; font-weight: 700; color: var(--color-primary); text-decoration: none; }
        .bkp-actions-row { display: inline-flex; align-items: center; gap: 6px; }
        .bkp-act-btn {
          display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 11px; border-radius: 7px;
          border: 1px solid var(--color-border); background: var(--color-surface-secondary); color: var(--color-heading);
          font-size: 0.72rem; font-weight: 700; cursor: pointer; white-space: nowrap;
        }
        .btn-check:hover:not(:disabled) { border-color: #8b5cf6; color: #8b5cf6; }
        .btn-dl { border-color: rgba(16, 185, 129, 0.4); background: rgba(16, 185, 129, 0.1); color: #10b981; }
        .btn-dl:hover { background: rgba(16, 185, 129, 0.2); }
        .bkp-empty { padding: 46px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }
        .bkp-empty h4 { margin: 0; color: var(--color-heading); }
        .bkp-empty p { margin: 0; font-size: 0.80rem; color: var(--color-text-secondary); }
        .bkp-modal-backdrop {
          position: fixed; inset: 0; background: rgba(2, 6, 23, 0.75); backdrop-filter: blur(4px);
          display: flex; align-items: center; justify-content: center; z-index: 1100; padding: 16px;
        }
        .bkp-modal-card {
          width: 100%; max-width: 500px; background: var(--color-surface); border: 1px solid var(--color-border);
          border-radius: 14px; overflow: hidden; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
        }
        .bkp-modal-head {
          display: flex; align-items: center; justify-content: space-between; padding: 16px 20px;
          border-bottom: 1px solid var(--color-border); background: var(--color-surface-secondary);
        }
        .bkp-modal-icon {
          width: 36px; height: 36px; border-radius: 10px; background: linear-gradient(135deg, #10b981, #059669);
          display: flex; align-items: center; justify-content: center;
        }
        .bkp-modal-head h3 { margin: 0; font-size: 1.0rem; color: var(--color-heading); font-weight: 800; }
        .bkp-modal-head p { margin: 2px 0 0 0; font-size: 0.74rem; color: var(--color-text-secondary); }
        .bkp-close-btn {
          width: 30px; height: 30px; border-radius: 8px; border: 1px solid var(--color-border);
          background: var(--color-surface); color: var(--color-text-secondary); display: flex; align-items: center; justify-content: center; cursor: pointer;
        }
        .bkp-modal-body { padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
        .bkp-confirm-msg { margin: 0; font-size: 0.86rem; color: var(--color-heading); line-height: 1.45; }
        .bkp-confirm-sub { margin: 0; font-size: 0.75rem; color: var(--color-text-secondary); line-height: 1.5; }
        .bkp-warn-box {
          display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border-radius: 8px;
          background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #ef4444; font-size: 0.75rem;
        }
        .bkp-last-saved-box {
          display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px;
          border-radius: 10px; border: 1px solid var(--color-border); background: var(--color-surface-secondary); flex-wrap: wrap;
        }
        .bkp-modal-foot { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
        .bkp-btn-cancel {
          height: 36px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--color-border);
          background: var(--color-surface-secondary); color: var(--color-text-secondary); font-size: 0.78rem; font-weight: 700; cursor: pointer;
        }
        .bkp-btn-secondary {
          display: inline-flex; align-items: center; gap: 5px; height: 32px; padding: 0 11px; border-radius: 7px;
          border: 1px solid var(--color-primary); background: rgba(37, 99, 235, 0.1); color: var(--color-primary);
          font-size: 0.73rem; font-weight: 700; cursor: pointer;
        }
        .bkp-btn-primary {
          display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 16px; border-radius: 8px;
          border: none; background: #10b981; color: #ffffff; font-size: 0.78rem; font-weight: 700; cursor: pointer;
        }
        .bkp-progress-box { text-align: center; padding: 14px 8px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
        .bkp-progress-box h4 { margin: 0; color: var(--color-heading); }
        .bkp-progress-box p { margin: 0; font-size: 0.78rem; color: var(--color-text-secondary); line-height: 1.45; }
        .spin { animation: bkpSpin 0.8s linear infinite; }
        @keyframes bkpSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
};
