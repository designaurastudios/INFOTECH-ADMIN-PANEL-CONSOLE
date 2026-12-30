import React, { useState, useEffect } from 'react';
import {
  Tags,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  Loader2,
  ShieldCheck,
  AlertCircle,
  Settings,
  Database,
  Copy,
  Building2,
} from 'lucide-react';
import { licenseService, DEFAULT_CATEGORIES } from '../services/licenseService';
import { DEFAULT_SELLER_PROFILE } from '../config/branding';
import { ClinicLicense } from '../types/license';

export const SettingsPage: React.FC = () => {
  const [clinics, setClinics] = useState<ClinicLicense[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [loading, setLoading] = useState<boolean>(true);
  const [newCategory, setNewCategory] = useState<string>('');
  const [adding, setAdding] = useState<boolean>(false);

  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editValue, setEditValue] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState<boolean>(false);

  const [confirmDeleteCat, setConfirmDeleteCat] = useState<string | null>(null);
  const [deletingCat, setDeletingCat] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Central Google Drive Backup Relay Config
  const [scriptUrl, setScriptUrl] = useState('');
  const [backupSecret, setBackupSecret] = useState('');
  const [savingRelay, setSavingRelay] = useState(false);
  const [relayMsg, setRelayMsg] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);

  // Company Info (Default Invoice Details)
  const [companyInfo, setCompanyInfo] = useState(DEFAULT_SELLER_PROFILE);
  const [savingCompany, setSavingCompany] = useState(false);
  const [companyMsg, setCompanyMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = licenseService.subscribeToClinics((list) => {
      setClinics(list);
    });
    licenseService
      .getCategories()
      .then((list) => {
        if (list && list.length > 0) {
          setCategories(list);
        }
      })
      .finally(() => setLoading(false));
    licenseService.getBackupRelayConfig().then((cfg) => {
      if (cfg.scriptUrl) setScriptUrl(cfg.scriptUrl);
      if (cfg.secret) setBackupSecret(cfg.secret);
    });
    licenseService.getInvoiceSellerProfile().then((prof) => {
      if (prof) {
        setCompanyInfo({
          companyName: prof.companyName || DEFAULT_SELLER_PROFILE.companyName,
          legalName: prof.legalName || DEFAULT_SELLER_PROFILE.legalName,
          phone: prof.phone ?? DEFAULT_SELLER_PROFILE.phone,
          email: prof.email || DEFAULT_SELLER_PROFILE.email,
          address: prof.address ?? DEFAULT_SELLER_PROFILE.address,
          state: prof.state ?? DEFAULT_SELLER_PROFILE.state,
          city: prof.city ?? DEFAULT_SELLER_PROFILE.city,
          pinCode: prof.pinCode ?? DEFAULT_SELLER_PROFILE.pinCode,
          gstin: prof.gstin || '',
          upiId: prof.upiId || '',
          bankDetails: prof.bankDetails || '',
          terms: prof.terms || DEFAULT_SELLER_PROFILE.terms,
        });
      }
    });
    const handleSaveCompanyInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCompany(true);
    setCompanyMsg(null);
    try {
      await licenseService.saveInvoiceSellerProfile(companyInfo);
      setCompanyMsg('Company info saved! Invoice Tracker will use these details by default.');
      setTimeout(() => setCompanyMsg(null), 3000);
    } catch (err: any) {
      setCompanyMsg(err?.message || 'Failed to save company info.');
    } finally {
      setSavingCompany(false);
    }
  };

  return () => unsubscribe();
  }, []);

  const showSuccess = (msg: string) => {
    setErrorMsg(null);
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 2600);
  };

  const getClinicCount = (cat: string) => {
    const upper = cat.trim().toUpperCase();
    return clinics.filter((c) => (c.category?.trim() || 'DENTAL HMS').toUpperCase() === upper).length;
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCategory.trim().toUpperCase();
    if (!clean) {
      setErrorMsg('Please enter a category name.');
      return;
    }
    if (categories.some((c) => c.trim().toUpperCase() === clean)) {
      setErrorMsg(`Category "${clean}" already exists.`);
      return;
    }

    setAdding(true);
    setErrorMsg(null);
    try {
      const updated = await licenseService.addCategory(clean);
      setCategories(updated);
      setNewCategory('');
      showSuccess(`Category "${clean}" added.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to add category.');
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (cat: string) => {
    setErrorMsg(null);
    setConfirmDeleteCat(null);
    setEditingCategory(cat);
    setEditValue(cat.toUpperCase());
  };

  const handleSaveEdit = async () => {
    if (!editingCategory) return;
    const cleanNew = editValue.trim().toUpperCase();
    if (!cleanNew) {
      setErrorMsg('Category name cannot be empty.');
      return;
    }
    if (cleanNew === editingCategory) {
      setEditingCategory(null);
      return;
    }
    if (categories.some((c) => c.trim().toUpperCase() === cleanNew)) {
      setErrorMsg(`Category "${cleanNew}" already exists.`);
      return;
    }

    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const updated = await licenseService.updateCategory(editingCategory, cleanNew);
      setCategories(updated);
      setEditingCategory(null);
      setEditValue('');
      showSuccess(`Category renamed to "${cleanNew}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update category.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (cat: string) => {
    setDeletingCat(cat);
    setErrorMsg(null);
    try {
      const updated = await licenseService.deleteCategory(cat);
      setCategories(updated);
      setConfirmDeleteCat(null);
      showSuccess(`Category "${cat}" deleted.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to delete category.');
    } finally {
      setDeletingCat(null);
    }
  };

  const APPS_SCRIPT_CODE = `// Paste into Google Apps Script (script.google.com) -> Deploy as Web App (Execute as: Me, Access: Anyone)
const ROOT_FOLDER_NAME = 'Medimax Infotech Backups';
const SHARED_SECRET = '${backupSecret || 'CHANGE_ME_SECRET_2026'}';

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (SHARED_SECRET && body.secret !== SHARED_SECRET) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const rootIt = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);
    const rootFolder = rootIt.hasNext() ? rootIt.next() : DriveApp.createFolder(ROOT_FOLDER_NAME);

    const safeFolder = String(body.folderName || body.clinicName || 'Clinic').replace(/[\\\\/:*?"<>|]/g, '_');
    const subIt = rootFolder.getFoldersByName(safeFolder);
    const clinicFolder = subIt.hasNext() ? subIt.next() : rootFolder.createFolder(safeFolder);

    // Replace any existing backup for the same date / filename so no duplicates accumulate
    const existingFiles = clinicFolder.getFiles();
    while (existingFiles.hasNext()) {
      const existingFile = existingFiles.next();
      const existingName = existingFile.getName();
      if (
        existingName === body.fileName ||
        (body.replaceSameDate && body.datePrefix && existingName.indexOf(body.datePrefix) === 0)
      ) {
        existingFile.setTrashed(true);
      }
    }

    const bytes = Utilities.base64Decode(body.fileBase64);
    const blob = Utilities.newBlob(bytes, body.mimeType || 'application/vnd.sqlite3', body.fileName);
    const file = clinicFolder.createFile(blob);
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);

    const downloadUrl = 'https://drive.google.com/uc?export=download&id=' + file.getId();
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      fileId: file.getId(),
      downloadUrl: downloadUrl,
      viewUrl: file.getUrl(),
      folderName: safeFolder
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

  const handleSaveRelay = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRelay(true);
    setRelayMsg(null);
    try {
      await licenseService.saveBackupRelayConfig(scriptUrl, backupSecret);
      setRelayMsg('Central Google Drive backup relay saved & synced to cloud.');
      setTimeout(() => setRelayMsg(null), 3000);
    } catch (err: any) {
      setRelayMsg(err?.message || 'Failed to save relay configuration.');
    } finally {
      setSavingRelay(false);
    }
  };

  const handleSaveCompanyInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCompany(true);
    setCompanyMsg(null);
    try {
      await licenseService.saveInvoiceSellerProfile(companyInfo);
      setCompanyMsg('Company info saved! Invoice Tracker will use these details by default.');
      setTimeout(() => setCompanyMsg(null), 3000);
    } catch (err: any) {
      setCompanyMsg(err?.message || 'Failed to save company info.');
    } finally {
      setSavingCompany(false);
    }
  };

  return (
    <div className="settings-layout">
      {/* Page Header */}
      <div className="settings-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div className="settings-icon-badge">
            <Settings size={20} color="#ffffff" />
          </div>
          <div>
            <h2 className="settings-title">Settings</h2>
            <p className="settings-subtitle">
              Manage software product categories (always in CAPITAL LETTERS) and Google Drive backup connection.
            </p>
          </div>
        </div>
      </div>

      {/* Company Information (Default Invoice Details) Card */}
      <div className="settings-card">
        <div className="settings-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="cat-badge-icon" style={{ background: 'rgba(139, 92, 246, 0.14)' }}>
              <Building2 size={18} color="#8b5cf6" />
            </div>
            <div>
              <h3 className="settings-card-title">Company Information (Invoice Defaults)</h3>
              <p className="settings-card-desc">
                These company details automatically appear on your Invoice Tracker. Edits made inside Invoice Tracker only apply to that single invoice and won&apos;t change Settings.
              </p>
            </div>
          </div>
        </div>

        <div className="settings-card-body">
          <form onSubmit={handleSaveCompanyInfo} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="co-grid-2">
              <div>
                <label className="co-lbl">Company Name</label>
                <input
                  type="text"
                  className="cat-input"
                  value={companyInfo.companyName}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, companyName: e.target.value })}
                />
              </div>
              <div>
                <label className="co-lbl">Legal Name</label>
                <input
                  type="text"
                  className="cat-input"
                  value={companyInfo.legalName}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, legalName: e.target.value })}
                />
              </div>
            </div>

            <div className="co-grid-2">
              <div>
                <label className="co-lbl">Phone</label>
                <input
                  type="text"
                  className="cat-input"
                  value={companyInfo.phone}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, phone: e.target.value })}
                />
              </div>
              <div>
                <label className="co-lbl">Email</label>
                <input
                  type="email"
                  className="cat-input"
                  value={companyInfo.email}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, email: e.target.value })}
                />
              </div>
            </div>

            <div className="co-grid-4">
              <div style={{ gridColumn: 'span 2' }}>
                <label className="co-lbl">Street Address</label>
                <input
                  type="text"
                  className="cat-input"
                  value={companyInfo.address}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, address: e.target.value })}
                />
              </div>
              <div>
                <label className="co-lbl">State</label>
                <input
                  type="text"
                  className="cat-input"
                  value={companyInfo.state}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, state: e.target.value })}
                />
              </div>
              <div>
                <label className="co-lbl">City</label>
                <input
                  type="text"
                  className="cat-input"
                  value={companyInfo.city}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, city: e.target.value })}
                />
              </div>
            </div>

            <div className="co-grid-4">
              <div>
                <label className="co-lbl">PIN Code</label>
                <input
                  type="text"
                  className="cat-input"
                  value={companyInfo.pinCode}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, pinCode: e.target.value })}
                />
              </div>
              <div>
                <label className="co-lbl">GSTIN (Optional)</label>
                <input
                  type="text"
                  placeholder="15-digit GSTIN"
                  className="cat-input"
                  value={companyInfo.gstin}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, gstin: e.target.value })}
                />
              </div>
              <div>
                <label className="co-lbl">UPI ID (Optional)</label>
                <input
                  type="text"
                  placeholder="name@upi"
                  className="cat-input"
                  value={companyInfo.upiId}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, upiId: e.target.value })}
                />
              </div>
              <div>
                <label className="co-lbl">Bank Details (Optional)</label>
                <input
                  type="text"
                  placeholder="Bank Name, A/C, IFSC"
                  className="cat-input"
                  value={companyInfo.bankDetails}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, bankDetails: e.target.value })}
                />
              </div>
            </div>

            <div>
              <label className="co-lbl">Default Invoice Terms &amp; Conditions</label>
              <textarea
                rows={2}
                className="cat-input"
                style={{ height: 'auto', padding: '8px 12px', resize: 'vertical' }}
                value={companyInfo.terms}
                onChange={(e) => setCompanyInfo({ ...companyInfo, terms: e.target.value })}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" disabled={savingCompany} className="cat-btn-add">
                {savingCompany ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
                <span>{savingCompany ? 'Saving...' : 'Save Company Info'}</span>
              </button>
            </div>
          </form>

          {companyMsg && (
            <div className="cat-alert cat-alert-success">
              <Check size={15} style={{ flexShrink: 0 }} />
              <span>{companyMsg}</span>
            </div>
          )}
        </div>
      </div>

      {/* Software Categories Card */}
      <div className="settings-card">
        <div className="settings-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="cat-badge-icon">
              <Tags size={18} color="var(--color-primary)" />
            </div>
            <div>
              <h3 className="settings-card-title">Software Categories / Products</h3>
              <p className="settings-card-desc">
                Add, rename, or remove software product types (e.g., DENTAL HMS, AYUSH HMS, HOMEOPATHY HMS, FAMILY OPD).
              </p>
            </div>
          </div>
          <span className="settings-count-pill">{categories.length} Categories</span>
        </div>

        <div className="settings-card-body">
          {/* Add Category Form */}
          <form onSubmit={handleAdd} className="cat-add-form">
            <div className="cat-add-row">
              <input
                type="text"
                placeholder="ENTER NEW CATEGORY (E.G. AYUSH HMS, HOMEOPATHY HMS)"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value.toUpperCase())}
                className="cat-input"
                style={{ textTransform: 'uppercase' }}
                disabled={adding}
              />
              <button
                type="submit"
                disabled={adding || !newCategory.trim()}
                className="cat-btn-add"
              >
                {adding ? <Loader2 size={15} className="spin" /> : <Plus size={15} />}
                <span>Add Category</span>
              </button>
            </div>
            <span className="cat-hint">
              All category names are automatically forced to UPPERCASE. Renaming a category updates matching clinic labels without affecting License Keys or Machine IDs.
            </span>
          </form>

          {/* Status Messages */}
          {errorMsg && (
            <div className="cat-alert cat-alert-error">
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="cat-alert cat-alert-success">
              <Check size={15} style={{ flexShrink: 0 }} />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Category List */}
          <div className="cat-list-header">
            <span>Configured Categories ({categories.length})</span>
            <span>Assigned Clinics</span>
          </div>

          {loading ? (
            <div className="cat-loading">
              <Loader2 size={18} className="spin" />
              <span>Loading categories...</span>
            </div>
          ) : (
            <div className="cat-list">
              {categories.map((cat) => {
                const isDefault = cat.trim().toUpperCase() === 'DENTAL HMS';
                const isEditing = editingCategory === cat;
                const isConfirmDelete = confirmDeleteCat === cat;
                const count = getClinicCount(cat);

                const handleSaveCompanyInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCompany(true);
    setCompanyMsg(null);
    try {
      await licenseService.saveInvoiceSellerProfile(companyInfo);
      setCompanyMsg('Company info saved! Invoice Tracker will use these details by default.');
      setTimeout(() => setCompanyMsg(null), 3000);
    } catch (err: any) {
      setCompanyMsg(err?.message || 'Failed to save company info.');
    } finally {
      setSavingCompany(false);
    }
  };

  return (
                  <div key={cat} className={`cat-item ${isDefault ? 'cat-item-default' : ''}`}>
                    {isEditing ? (
                      <div className="cat-edit-row">
                        <input
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value.toUpperCase())}
                          className="cat-input cat-input-sm"
                          style={{ textTransform: 'uppercase' }}
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveEdit();
                            } else if (e.key === 'Escape') {
                              setEditingCategory(null);
                            }
                          }}
                        />
                        <div className="cat-actions">
                          <button
                            type="button"
                            onClick={handleSaveEdit}
                            disabled={savingEdit || !editValue.trim()}
                            className="cat-icon-btn cat-btn-save"
                            title="Save changes"
                          >
                            {savingEdit ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCategory(null)}
                            disabled={savingEdit}
                            className="cat-icon-btn cat-btn-cancel"
                            title="Cancel"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="cat-item-left">
                          <span className="cat-name">{cat.toUpperCase()}</span>
                          {isDefault && (
                            <span className="cat-default-badge" title="Default primary product category (protected)">
                              <ShieldCheck size={11} />
                              <span>DEFAULT</span>
                            </span>
                          )}
                        </div>

                        <div className="cat-item-right">
                          <span className="cat-count-pill" title={`${count} clinic(s) assigned`}>
                            {count} {count === 1 ? 'clinic' : 'clinics'}
                          </span>

                          {!isDefault && (
                            isConfirmDelete ? (
                              <div className="cat-confirm-delete">
                                <button
                                  type="button"
                                  onClick={() => handleDelete(cat)}
                                  disabled={deletingCat === cat}
                                  className="cat-confirm-yes"
                                >
                                  {deletingCat === cat ? 'Deleting...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCat(null)}
                                  disabled={deletingCat === cat}
                                  className="cat-confirm-no"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="cat-actions">
                                <button
                                  type="button"
                                  onClick={() => startEdit(cat)}
                                  className="cat-icon-btn cat-btn-edit"
                                  title={`Rename ${cat}`}
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCategory(null);
                                    setConfirmDeleteCat(cat);
                                  }}
                                  className="cat-icon-btn cat-btn-delete"
                                  title={`Delete ${cat}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Central Google Drive Backup Relay Card */}
      <div className="settings-card">
        <div className="settings-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="cat-badge-icon" style={{ background: 'rgba(16, 185, 129, 0.14)' }}>
              <Database size={18} color="#10b981" />
            </div>
            <div>
              <h3 className="settings-card-title">Centralized Google Drive Backup Relay</h3>
              <p className="settings-card-desc">
                Connect your Google Apps Script Web App so on-demand clinic SQLite backups upload privately to per-clinic folders in your Drive (0 KB Firebase Storage used).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(APPS_SCRIPT_CODE);
              setCopiedScript(true);
              setTimeout(() => setCopiedScript(false), 2500);
            }}
            className="cat-confirm-no"
            style={{ height: '32px', padding: '0 12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            {copiedScript ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
            <span>{copiedScript ? 'Copied Script!' : 'Copy Apps Script Code'}</span>
          </button>
        </div>

        <div className="settings-card-body">
          <form onSubmit={handleSaveRelay} className="cat-add-form">
            <div className="cat-add-row">
              <input
                type="url"
                placeholder="Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec)"
                value={scriptUrl}
                onChange={(e) => setScriptUrl(e.target.value)}
                className="cat-input"
              />
              <input
                type="text"
                placeholder="Shared Secret (e.g. MY_SECRET_2026)"
                value={backupSecret}
                onChange={(e) => setBackupSecret(e.target.value)}
                className="cat-input"
                style={{ maxWidth: '240px' }}
              />
              <button type="submit" disabled={savingRelay} className="cat-btn-add">
                {savingRelay ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
                <span>{savingRelay ? 'Saving...' : 'Save Relay'}</span>
              </button>
            </div>
            <span className="cat-hint">
              Deploy the copied script at script.google.com as a Web App (&quot;Execute as: Me&quot;, &quot;Who has access: Anyone&quot;), paste its /exec URL above, and click Save Relay.
            </span>
          </form>

          {relayMsg && (
            <div className="cat-alert cat-alert-success">
              <Check size={15} style={{ flexShrink: 0 }} />
              <span>{relayMsg}</span>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .settings-layout {
          max-width: 1400px;
          margin: 0 auto;
          padding: 28px 40px;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        @media (max-width: 640px) {
          .settings-layout {
            padding: 18px 14px;
          }
        }
        .settings-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
        }
        .settings-icon-badge {
          width: 42px;
          height: 42px;
          border-radius: 12px;
          background: linear-gradient(135deg, var(--color-primary), #1d4ed8);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .settings-title {
          margin: 0;
          font-size: 1.35rem;
          font-weight: 800;
          color: var(--color-heading);
        }
        .settings-subtitle {
          margin: 3px 0 0 0;
          font-size: 0.78rem;
          color: var(--color-text-secondary);
        }
        .settings-card {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-lg, 14px);
          box-shadow: var(--card-shadow);
          overflow: hidden;
        }
        .settings-card-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 18px 22px;
          border-bottom: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          flex-wrap: wrap;
        }
        .cat-badge-icon {
          width: 36px;
          height: 36px;
          border-radius: 10px;
          background: rgba(37, 99, 235, 0.14);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .settings-card-title {
          margin: 0;
          font-size: 0.98rem;
          font-weight: 800;
          color: var(--color-heading);
        }
        .settings-card-desc {
          margin: 2px 0 0 0;
          font-size: 0.74rem;
          color: var(--color-text-secondary);
        }
        .settings-count-pill {
          font-size: 0.72rem;
          font-weight: 800;
          padding: 4px 10px;
          border-radius: 999px;
          background: rgba(37, 99, 235, 0.12);
          color: var(--color-primary);
          border: 1px solid rgba(37, 99, 235, 0.3);
        }
        .settings-card-body {
          padding: 20px 22px;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .cat-add-form {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .cat-add-row {
          display: flex;
          gap: 10px;
        }
        @media (max-width: 560px) {
          .cat-add-row {
            flex-direction: column;
          }
        }
        .cat-input {
          flex: 1;
          width: 100%;
          box-sizing: border-box;
          height: 40px;
          padding: 0 12px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          color: var(--color-heading);
          font-size: 0.82rem;
          font-weight: 700;
          letter-spacing: 0.03em;
          outline: none;
        }
        .co-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .co-grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
        .co-lbl { display: block; font-size: 0.72rem; font-weight: 700; color: var(--color-text-secondary); margin-bottom: 4px; }
        @media (max-width: 760px) {
          .co-grid-2, .co-grid-4 { grid-template-columns: 1fr; }
        }
        .cat-input:focus {
          border-color: var(--color-primary);
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
        }
        .cat-input-sm {
          height: 34px;
          font-size: 0.80rem;
        }
        .cat-btn-add {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          height: 40px;
          padding: 0 18px;
          border-radius: 8px;
          border: none;
          background: var(--color-primary);
          color: #ffffff;
          font-size: 0.80rem;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
        }
        .cat-btn-add:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
        .cat-hint {
          font-size: 0.71rem;
          color: var(--color-text-muted);
        }
        .cat-alert {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 12px;
          border-radius: 8px;
          font-size: 0.78rem;
          font-weight: 600;
        }
        .cat-alert-error {
          background: rgba(239, 68, 68, 0.12);
          border: 1px solid rgba(239, 68, 68, 0.35);
          color: #ef4444;
        }
        .cat-alert-success {
          background: rgba(16, 185, 129, 0.12);
          border: 1px solid rgba(16, 185, 129, 0.35);
          color: #10b981;
        }
        .cat-list-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 0.71rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--color-text-muted);
          padding: 4px 4px 0 4px;
        }
        .cat-loading {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 24px;
          font-size: 0.80rem;
          color: var(--color-text-secondary);
        }
        .cat-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .cat-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 11px 14px;
          border-radius: 10px;
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
        }
        .cat-item-default {
          border-color: rgba(37, 99, 235, 0.35);
          background: rgba(37, 99, 235, 0.06);
        }
        .cat-item-left {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .cat-name {
          font-size: 0.84rem;
          font-weight: 800;
          letter-spacing: 0.03em;
          color: var(--color-heading);
        }
        .cat-default-badge {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 0.64rem;
          font-weight: 800;
          padding: 2px 7px;
          border-radius: 999px;
          background: rgba(37, 99, 235, 0.14);
          color: var(--color-primary);
          border: 1px solid rgba(37, 99, 235, 0.3);
        }
        .cat-item-right {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-shrink: 0;
        }
        .cat-count-pill {
          height: 24px;
          padding: 0 9px;
          border-radius: 999px;
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--color-text-secondary);
          display: inline-flex;
          align-items: center;
        }
        .cat-actions {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .cat-edit-row {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
        }
        .cat-icon-btn {
          width: 30px;
          height: 30px;
          border-radius: 7px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text-secondary);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }
        .cat-btn-edit:hover { color: var(--color-primary); border-color: var(--color-primary); }
        .cat-btn-delete:hover { color: #ef4444; border-color: rgba(239, 68, 68, 0.5); background: rgba(239, 68, 68, 0.08); }
        .cat-btn-save { color: #10b981; border-color: rgba(16, 185, 129, 0.45); background: rgba(16, 185, 129, 0.1); }
        .cat-confirm-delete { display: flex; align-items: center; gap: 6px; }
        .cat-confirm-yes {
          height: 26px; padding: 0 10px; border-radius: 6px; border: none;
          background: #ef4444; color: #ffffff; font-size: 0.71rem; font-weight: 700; cursor: pointer;
        }
        .cat-confirm-no {
          height: 26px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--color-border);
          background: var(--color-surface); color: var(--color-text-secondary); font-size: 0.71rem; font-weight: 600; cursor: pointer;
        }
        .spin { animation: catPageSpin 0.8s linear infinite; }
        @keyframes catPageSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
};
