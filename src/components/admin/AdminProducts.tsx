// v5 - Flat modern Admin Items with hairline dividers, inline price/unit/stock/home controls, and preserved Product Urdu Name field
import React, { useMemo, useState } from 'react';
import { Check, Home, Pencil, Plus, Save, Search, Trash2, Upload, X } from 'lucide-react';
import { deleteProduct, saveProduct } from '../../lib/apiService';
import type { Product, ProductCategory, ProductUnit } from '../../types';
import { getCategoryLabel } from '../../utils/labels';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminProductsProps {
  products: Product[];
  onRefresh: () => Promise<void>;
}

const CATEGORIES: ProductCategory[] = ['everyday', 'leafy', 'root', 'herbs', 'seasonal', 'fruits'];
const UNITS: ProductUnit[] = ['kg', 'dozen', 'bunch'];

export const AdminProducts: React.FC<AdminProductsProps> = ({ products, onRefresh }) => {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const [saving, setSaving] = useState(false);
  const [quickPrices, setQuickPrices] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.nameEn.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, search]);

  const startNew = () => {
    setActionError('');
    setEditing({
      id: `veg_${Date.now().toString(36)}`,
      nameEn: '',
      nameUr: '',
      category: 'everyday',
      pricePerUnit: 100,
      unit: 'kg',
      inStock: true,
      stockQty: null,
      showOnHome: false,
      imageUrl: '',
      sortOrder: products.length + 1,
    });
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    try {
      const dataUrl = await compressImageFile(file, 480, 120_000);
      setEditing({ ...editing, imageUrl: dataUrl });
      setActionError('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not process product image.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.id || !editing.nameEn?.trim()) return;
    setSaving(true);
    setActionError('');
    try {
      const normalizedStock =
        editing.stockQty === null || editing.stockQty === undefined || String(editing.stockQty).trim() === ''
          ? null
          : Math.max(0, Number(editing.stockQty));
      await saveProduct(editing.id, {
        nameEn: editing.nameEn.trim(),
        nameUr: editing.nameUr?.trim() || editing.nameEn.trim(),
        category: editing.category || 'everyday',
        pricePerUnit: Number(editing.pricePerUnit) || 0,
        unit: editing.unit || 'kg',
        inStock: normalizedStock !== null && normalizedStock <= 0 ? false : editing.inStock !== false,
        stockQty: normalizedStock,
        showOnHome: Boolean(editing.showOnHome),
        imageUrl: editing.imageUrl || '',
        sortOrder: Number(editing.sortOrder) || 10,
      });
      setEditing(null);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const saveUpdatedProduct = async (
    product: Product,
    patch: Partial<Omit<Product, 'id' | 'updatedAt'>>
  ) => {
    await saveProduct(product.id, {
      nameEn: product.nameEn,
      nameUr: product.nameUr || product.nameEn,
      category: product.category,
      pricePerUnit: product.pricePerUnit,
      unit: product.unit,
      inStock: product.inStock,
      stockQty: product.stockQty ?? null,
      showOnHome: product.showOnHome,
      imageUrl: product.imageUrl,
      sortOrder: product.sortOrder,
      ...patch,
    });
  };

  const handleQuickPriceSave = async (product: Product) => {
    const val = Number(quickPrices[product.id]);
    if (!Number.isFinite(val) || val < 0) return;
    setBusyId(product.id);
    setActionError('');
    try {
      await saveUpdatedProduct(product, { pricePerUnit: val });
      setQuickPrices((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update product price.');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickUnitChange = async (product: Product, nextUnit: ProductUnit) => {
    setBusyId(product.id);
    setActionError('');
    try {
      await saveUpdatedProduct(product, { unit: nextUnit });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update product unit.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStock = async (product: Product) => {
    setBusyId(product.id);
    setActionError('');
    try {
      await saveUpdatedProduct(product, { inStock: !product.inStock });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update stock status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleHome = async (product: Product) => {
    setBusyId(product.id);
    setActionError('');
    try {
      await saveUpdatedProduct(product, { showOnHome: !product.showOnHome });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update home visibility.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setBusyId(id);
    setActionError('');
    try {
      await deleteProduct(id);
      setConfirmDeleteId(null);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete product.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white px-4 sm:px-6 py-4 space-y-5">
      {actionError && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError('')}
            className="text-red-500 hover:text-red-700"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* Clean Header & Add Button */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-4 border-b border-gray-100">
        <div className="flex items-center gap-2">
          <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">Items & Daily Rates</h2>
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-xs font-bold text-[#1B7F4B] tabular-nums">
            {products.length}
          </span>
        </div>

        <button
          type="button"
          onClick={startNew}
          className="min-h-[40px] px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Add Item</span>
        </button>
      </div>

      {/* Flat Search Bar */}
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-gray-400 absolute start-3.5 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search items by name or category..."
          aria-label="Search items"
          className="w-full min-h-[42px] ps-10 pe-3.5 rounded-xl bg-gray-50 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1B7F4B]/30"
        />
      </div>

      {/* Flat Add / Edit Item Form (Preserves Urdu Name Field) */}
      {editing && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-gray-50/80 p-4 sm:p-5 space-y-3.5"
          data-testid="admin-item-form"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-bold text-gray-900">
              {editing.nameEn ? 'Edit Item' : 'New Item'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              aria-label="Close item form"
              className="p-1.5 rounded-lg hover:bg-gray-200/70 text-gray-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={editing.nameEn || ''}
                onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })}
                placeholder="e.g. Fresh Tomatoes"
                className="w-full min-h-[40px] rounded-xl bg-white border border-gray-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Category</label>
              <select
                value={editing.category || 'everyday'}
                onChange={(e) => setEditing({ ...editing, category: e.target.value as ProductCategory })}
                className="w-full min-h-[40px] rounded-xl bg-white border border-gray-200 px-3 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getCategoryLabel(c)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Price (Rs) *
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editing.pricePerUnit ?? 0}
                  onChange={(e) => setEditing({ ...editing, pricePerUnit: Number(e.target.value) })}
                  className="w-full min-h-[40px] rounded-xl bg-white border border-gray-200 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Unit</label>
                <select
                  value={editing.unit || 'kg'}
                  onChange={(e) => setEditing({ ...editing, unit: e.target.value as ProductUnit })}
                  className="w-full min-h-[40px] rounded-xl bg-white border border-gray-200 px-3 text-sm"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Photo Upload</label>
              <label className="min-h-[40px] px-3 rounded-xl bg-white border border-dashed border-gray-300 flex items-center gap-2 text-xs font-semibold text-[#1B7F4B] cursor-pointer hover:bg-emerald-50/50">
                <Upload className="w-4 h-4 shrink-0" />
                <span>{editing.imageUrl ? 'Replace Image' : 'Choose Image'}</span>
                <input type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="admin-item-stock-qty" className="block text-xs font-semibold text-gray-700 mb-1">
                  Available Stock ({editing.unit || 'kg'})
                </label>
                <input
                  id="admin-item-stock-qty"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Unlimited"
                  value={editing.stockQty == null ? '' : String(editing.stockQty)}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    setEditing({
                      ...editing,
                      stockQty: raw === '' ? null : Math.max(0, Number(raw)),
                    });
                  }}
                  className="w-full min-h-[40px] rounded-xl bg-white border border-gray-200 px-3 text-sm tabular-nums"
                />
                <p className="text-[10px] text-gray-400 mt-0.5">Leave blank for unlimited</p>
              </div>
              <div>
                <label htmlFor="admin-item-sort-order" className="block text-xs font-semibold text-gray-700 mb-1">
                  Sort Order
                </label>
                <input
                  id="admin-item-sort-order"
                  type="number"
                  value={editing.sortOrder ?? 10}
                  onChange={(e) => setEditing({ ...editing, sortOrder: Number(e.target.value) })}
                  className="w-full min-h-[40px] rounded-xl bg-white border border-gray-200 px-3 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={editing.inStock !== false}
                  onChange={(e) => setEditing({ ...editing, inStock: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#1B7F4B]"
                />
                <span>In Stock</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={Boolean(editing.showOnHome)}
                  onChange={(e) => setEditing({ ...editing, showOnHome: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#1B7F4B]"
                />
                <span>Show on Home Page</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-[38px] px-4 rounded-xl bg-white text-gray-600 hover:bg-gray-100 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[38px] px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Item'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Flat Hairline-Divided Items List */}
      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-400">No matching items found.</p>
      ) : (
        <div
          className="divide-y divide-gray-100"
          data-testid="admin-items-cards"
        >
          {filtered.map((p) => {
            const draftPrice = quickPrices[p.id];
            const isDirty = draftPrice !== undefined && Number(draftPrice) !== p.pricePerUnit;
            const isBusy = busyId === p.id;

            return (
              <article key={p.id} className="py-4 space-y-3">
                {/* Top row: thumbnail + English/Urdu name + Edit/Delete */}
                <div className="flex items-start gap-3">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.nameEn}
                      loading="lazy"
                      decoding="async"
                      className="w-14 h-14 rounded-xl object-cover bg-gray-50 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-gray-100 shrink-0" />
                  )}

                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-bold text-gray-900 truncate">{p.nameEn}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-gray-100 text-[11px] font-medium text-gray-600">
                        {getCategoryLabel(p.category)}
                      </span>
                      {p.stockQty != null && (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                            p.stockQty <= 0
                              ? 'bg-red-50 text-red-700'
                              : p.stockQty <= 5
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-emerald-50 text-[#1B7F4B]'
                          }`}
                        >
                          {p.stockQty} {p.unit} left
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditing(p)}
                      aria-label={`Edit ${p.nameEn}`}
                      className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200/70 flex items-center justify-center text-gray-600"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === p.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmDelete(p.id)}
                          className="px-2.5 h-8 rounded-lg bg-red-600 text-white text-[11px] font-bold"
                        >
                          Del
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label={`Cancel deleting ${p.nameEn}`}
                          className="w-7 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-gray-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        aria-label={`Delete ${p.nameEn}`}
                        className="w-8 h-8 rounded-lg bg-red-50/70 hover:bg-red-100/70 flex items-center justify-center text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Price, Unit & Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-gray-500">Rs</span>
                    <input
                      type="number"
                      min="0"
                      aria-label={`Price for ${p.nameEn}`}
                      value={draftPrice ?? String(p.pricePerUnit)}
                      onChange={(e) =>
                        setQuickPrices((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      className="w-24 min-h-[36px] rounded-lg bg-gray-50 border border-gray-200 px-2.5 text-sm font-bold tabular-nums text-gray-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1B7F4B]/30"
                    />
                    <select
                      aria-label={`Unit for ${p.nameEn}`}
                      disabled={isBusy}
                      value={p.unit}
                      onChange={(e) => handleQuickUnitChange(p, e.target.value as ProductUnit)}
                      className="min-h-[36px] px-2 rounded-lg bg-gray-50 border border-gray-200 text-xs font-semibold text-gray-800"
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          / {u}
                        </option>
                      ))}
                    </select>
                    {isDirty && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickPriceSave(p)}
                        aria-label={`Save price for ${p.nameEn}`}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleStock(p)}
                      aria-pressed={p.inStock}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                        p.inStock
                          ? 'bg-emerald-50 text-[#1B7F4B] hover:bg-emerald-100'
                          : 'bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      {p.inStock ? 'In Stock' : 'Out of Stock'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleHome(p)}
                      aria-pressed={p.showOnHome}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1 ${
                        p.showOnHome
                          ? 'bg-[#1B7F4B] text-white hover:bg-[#15663C]'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200/70'
                      }`}
                    >
                      <Home className="w-3.5 h-3.5 shrink-0" />
                      <span>Home</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
