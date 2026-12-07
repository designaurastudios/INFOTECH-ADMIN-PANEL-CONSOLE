import React, { useState, useEffect } from 'react';
import { X, Tags, Plus, Pencil, Trash2, Check, Loader2, ShieldCheck, AlertCircle } from 'lucide-react';
import { licenseService, DEFAULT_CATEGORIES } from '../services/licenseService';
import { ClinicLicense } from '../types/license';

interface ManageCategoriesModalProps {
  clinics?: ClinicLicense[];
  onClose: () => void;
  onUpdated?: (categories: string[]) => void;
}

export const ManageCategoriesModal: React.FC<ManageCategoriesModalProps> = ({
  clinics = [],
  onClose,
  onUpdated,
}) => {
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

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    licenseService
      .getCategories()
      .then((list) => {
        if (list && list.length > 0) {
          setCategories(list);
        }
      })
      .finally(() => setLoading(false));
    return () => {
      document.body.style.overflow = originalOverflow;
    };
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
      onUpdated?.(updated);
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
      onUpdated?.(updated);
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
      onUpdated?.(updated);
      showSuccess(`Category "${cat}" deleted.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to delete category.');
    } finally {
      setDeletingCat(null);
    }
  };

  return (
    <div className="cat-modal-backdrop">
      <div className="cat-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="cat-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div className="cat-modal-icon-badge">
              <Tags size={19} color="#ffffff" />
            </div>
            <div>
              <h3 className="cat-modal-title">Software Categories</h3>
              <p className="cat-modal-subtitle">
                Manage product types (always stored in CAPITAL LETTERS).
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="cat-modal-close-btn" title="Close">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="cat-modal-body">
          {/* Add Category Form */}
          <form onSubmit={handleAdd} className="cat-add-form">
            <div className="cat-add-input-wrap">
              <input
                type="text"
                placeholder="NEW CATEGORY (E.G. AYUSH HMS, HOMEOPATHY HMS)"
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
              All category names are automatically converted to UPPERCASE.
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
          <div className="cat-list-section">
            <div className="cat-list-header">
              <span>Configured Categories ({categories.length})</span>
              <span>Clinics</span>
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
                              {count}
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

        {/* Footer */}
        <div className="cat-modal-footer">
          <span className="cat-footer-note">
            Renaming a category updates matching clinic labels without affecting License Keys or Machine IDs.
          </span>
          <button type="button" onClick={onClose} className="cat-btn-done">
            Done
          </button>
        </div>
      </div>

      <style>{`
        .cat-modal-backdrop {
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

        .cat-modal-card {
          width: 100%;
          max-width: 560px;
          max-height: 88vh;
          display: flex;
          flex-direction: column;
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-lg, 14px);
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.4);
          overflow: hidden;
        }

        .cat-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 18px 22px;
          border-bottom: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
        }

        .cat-modal-icon-badge {
          width: 38px;
          height: 38px;
          border-radius: 10px;
          background: linear-gradient(135deg, var(--color-primary), #1d4ed8);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .cat-modal-title {
          margin: 0;
          font-size: 1.02rem;
          font-weight: 800;
          color: var(--color-heading);
        }

        .cat-modal-subtitle {
          margin: 2px 0 0 0;
          font-size: 0.74rem;
          color: var(--color-text-secondary);
        }

        .cat-modal-close-btn {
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
          transition: all 0.15s ease;
        }

        .cat-modal-close-btn:hover {
          color: var(--color-heading);
          border-color: var(--color-primary);
        }

        .cat-modal-body {
          padding: 20px 22px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }

        .cat-add-form {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .cat-add-input-wrap {
          display: flex;
          gap: 8px;
        }

        .cat-input {
          flex: 1;
          height: 38px;
          padding: 0 12px;
          border-radius: var(--radius-md, 8px);
          border: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
          color: var(--color-heading);
          font-size: 0.80rem;
          font-weight: 700;
          letter-spacing: 0.03em;
          outline: none;
        }

        .cat-input:focus {
          border-color: var(--color-primary);
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
        }

        .cat-input-sm {
          height: 32px;
          font-size: 0.78rem;
        }

        .cat-btn-add {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 14px;
          border-radius: var(--radius-md, 8px);
          border: none;
          background: var(--color-primary);
          color: #ffffff;
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
          transition: all 0.15s ease;
        }

        .cat-btn-add:hover:not(:disabled) {
          background: var(--color-primary-hover, #1d4ed8);
        }

        .cat-btn-add:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .cat-hint {
          font-size: 0.70rem;
          color: var(--color-text-muted);
        }

        .cat-alert {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 9px 12px;
          border-radius: 8px;
          font-size: 0.76rem;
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

        .cat-list-section {
          display: flex;
          flex-direction: column;
          gap: 8px;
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
          padding: 0 4px;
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
          padding: 10px 12px;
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
          min-width: 0;
          flex-wrap: wrap;
        }

        .cat-name {
          font-size: 0.82rem;
          font-weight: 800;
          letter-spacing: 0.03em;
          color: var(--color-heading);
          word-break: break-word;
        }

        .cat-default-badge {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 0.63rem;
          font-weight: 800;
          letter-spacing: 0.04em;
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
          min-width: 24px;
          height: 22px;
          padding: 0 7px;
          border-radius: 999px;
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--color-text-secondary);
          display: inline-flex;
          align-items: center;
          justify-content: center;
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
          transition: all 0.15s ease;
        }

        .cat-btn-edit:hover {
          color: var(--color-primary);
          border-color: var(--color-primary);
        }

        .cat-btn-delete:hover {
          color: #ef4444;
          border-color: rgba(239, 68, 68, 0.5);
          background: rgba(239, 68, 68, 0.08);
        }

        .cat-btn-save {
          color: #10b981;
          border-color: rgba(16, 185, 129, 0.45);
          background: rgba(16, 185, 129, 0.1);
        }

        .cat-btn-cancel:hover {
          color: var(--color-heading);
        }

        .cat-confirm-delete {
          display: flex;
          align-items: center;
          gap: 5px;
        }

        .cat-confirm-yes {
          height: 26px;
          padding: 0 9px;
          border-radius: 6px;
          border: none;
          background: #ef4444;
          color: #ffffff;
          font-size: 0.70rem;
          font-weight: 700;
          cursor: pointer;
        }

        .cat-confirm-no {
          height: 26px;
          padding: 0 8px;
          border-radius: 6px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text-secondary);
          font-size: 0.70rem;
          font-weight: 600;
          cursor: pointer;
        }

        .cat-modal-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 14px 22px;
          border-top: 1px solid var(--color-border);
          background: var(--color-surface-secondary);
        }

        .cat-footer-note {
          font-size: 0.70rem;
          color: var(--color-text-muted);
          line-height: 1.35;
        }

        .cat-btn-done {
          height: 36px;
          padding: 0 18px;
          border-radius: var(--radius-md, 8px);
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-heading);
          font-size: 0.80rem;
          font-weight: 700;
          cursor: pointer;
          flex-shrink: 0;
        }

        .cat-btn-done:hover {
          border-color: var(--color-primary);
          color: var(--color-primary);
        }

        .spin {
          animation: catSpin 0.8s linear infinite;
        }

        @keyframes catSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        @media (max-width: 520px) {
          .cat-add-input-wrap {
            flex-direction: column;
          }
          .cat-modal-footer {
            flex-direction: column;
            align-items: stretch;
          }
        }
      `}</style>
    </div>
  );
};
