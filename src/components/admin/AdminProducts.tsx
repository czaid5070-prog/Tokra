// Flat zero-dabba Admin Items & Daily Rates (Page 6) with category tabs, inline rate edit, and FlatBottomSheet form
import React, { useMemo, useState } from 'react';
import { Check, Home, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { deleteProduct, saveProduct } from '../../lib/adminApi';
import type { Product, ProductCategory, ProductUnit } from '../../types';
import { resolveStorefrontCategory } from '../../data/defaultSettings';
import { getCategoryLabel } from '../../utils/labels';
import { formatProductName } from '../../utils/calculations';
import { compressImageUpload } from '../../utils/imageCompress';
import { ALL_PRODUCT_UNITS, getAdminUnitOptionLabel } from '../../utils/packSizes';
import { FlatBottomSheet } from '../ui/FlatBottomSheet';

interface AdminProductsProps {
  products: Product[];
  onRefresh: () => Promise<void>;
}

const ADMIN_CATEGORY_OPTIONS: readonly { value: ProductCategory; label: string }[] = [
  { value: 'everyday', label: 'Vegetables' },
  { value: 'fruits', label: 'Fruits' },
  { value: 'meat', label: 'Meat' },
  { value: 'dairy_eggs', label: 'Dairy & Eggs' },
] as const;

function normalizeAdminCategoryValue(cat?: ProductCategory | string): ProductCategory {
  const group = resolveStorefrontCategory(cat ?? '');
  if (group === 'fruits') return 'fruits';
  if (group === 'meat') return 'meat';
  if (group === 'dairy_eggs') return 'dairy_eggs';
  return 'everyday';
}

function getAdminCategoryDisplayLabel(cat?: ProductCategory | string): string {
  const group = resolveStorefrontCategory(cat ?? '');
  if (group === 'fruits') return 'Fruits';
  if (group === 'meat') return 'Meat';
  if (group === 'dairy_eggs') return 'Dairy & Eggs';
  return 'Vegetables';
}

const UNITS: readonly ProductUnit[] = ALL_PRODUCT_UNITS;

type ProductFilterTab = 'all' | 'vegetables' | 'fruits' | 'meat' | 'dairy_eggs' | 'out_of_stock';

export const AdminProducts: React.FC<AdminProductsProps> = ({ products, onRefresh }) => {
  const [search, setSearch] = useState('');
  const [categoryTab, setCategoryTab] = useState<ProductFilterTab>('all');
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const [saving, setSaving] = useState(false);
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [photoSizeChip, setPhotoSizeChip] = useState('');
  const [quickPrices, setQuickPrices] = useState<Record<string, string>>({});
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const outOfStockCount = useMemo(
    () => products.filter((p) => !p.inStock || (p.stockQty != null && p.stockQty <= 0)).length,
    [products]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const group = resolveStorefrontCategory(p.category);
      if (categoryTab === 'vegetables' && group !== 'vegetables') return false;
      if (categoryTab === 'fruits' && group !== 'fruits') return false;
      if (categoryTab === 'meat' && group !== 'meat') return false;
      if (categoryTab === 'dairy_eggs' && group !== 'dairy_eggs') return false;
      if (categoryTab === 'out_of_stock' && p.inStock && (p.stockQty == null || p.stockQty > 0)) {
        return false;
      }
      if (!q) return true;
      return (
        p.nameEn.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        getCategoryLabel(p.category).toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryTab]);

  const startNew = () => {
    setActionError('');
    setPhotoSizeChip('');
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
    e.target.value = '';
    if (!file || !editing) return;
    setOptimizingPhoto(true);
    setActionError('');
    try {
      const result = await compressImageUpload(file, 'product');
      if (result.isImage && result.dataUrl) {
        setEditing((prev) => (prev ? { ...prev, imageUrl: result.dataUrl } : prev));
        setPhotoSizeChip(result.summaryLabel);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not process product image.');
    } finally {
      setOptimizingPhoto(false);
    }
  };

  const handleSave = async () => {
    if (!editing || !editing.id || !editing.nameEn?.trim()) {
      setActionError('Product name is required.');
      return;
    }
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
        category: normalizeAdminCategoryValue(editing.category),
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
      setEditingPriceId(null);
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
    <div className="bg-[#F8F6F0] py-3 space-y-5">
      {actionError && (
        <div className="tokra-toast-in flex items-center justify-between gap-2 border-l-2 border-[#A63A3A] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A]">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError('')}
            className="text-[#5B635D] hover:text-[#A63A3A]"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Flat Header & Add Item Button */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E4DFD3]">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
            Tokra Admin
          </p>
          <h2 className="text-[20px] sm:text-2xl font-extrabold text-[#1E2420] mt-0.5 leading-tight">
            Items &amp; Daily Rates
          </h2>
          <p className="text-xs sm:text-sm text-[#5B635D] mt-0.5 tabular-nums">
            {products.length} {products.length === 1 ? 'item' : 'items'}
          </p>
        </div>

        <button
          type="button"
          onClick={startNew}
          className="min-h-[38px] px-3.5 sm:px-4 rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Add Item</span>
        </button>
      </div>

      {/* Hairline Search Input */}
      <div className="relative flex items-center border-b border-[#E4DFD3] pb-1">
        <Search className="w-4 h-4 text-[#5B635D] shrink-0 me-2.5" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search items by name or category..."
          aria-label="Search items"
          className="w-full min-h-[38px] bg-transparent text-sm text-[#1E2420] placeholder:text-[#5B635D] focus:outline-none"
        />
      </div>

      {/* Category Underline Tabs */}
      <div className="flex items-center gap-4 border-b border-[#E4DFD3] overflow-x-auto whitespace-nowrap no-scrollbar -mx-1 px-1">
        {(
          [
            { id: 'all', label: `All (${products.length})` },
            { id: 'vegetables', label: 'Vegetables' },
            { id: 'fruits', label: 'Fruits' },
            { id: 'meat', label: 'Meat' },
            { id: 'dairy_eggs', label: 'Dairy & Eggs' },
            {
              id: 'out_of_stock',
              label: outOfStockCount > 0 ? `Out of Stock (${outOfStockCount})` : 'Out of Stock',
            },
          ] as { id: ProductFilterTab; label: string }[]
        ).map((tab) => {
          const isActive = categoryTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryTab(tab.id)}
              className={`shrink-0 pb-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                isActive
                  ? 'border-[#2E7D32] text-[#2E7D32]'
                  : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Flat Hairline-Divided Items List */}
      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-[#5B635D]">No matching items found.</p>
      ) : (
        <div
          key={categoryTab}
          className="tokra-tab-panel divide-y divide-[#E4DFD3] lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0"
          data-testid="admin-items-cards"
        >
          {filtered.map((p) => {
            const draftPrice = quickPrices[p.id];
            const isDirty = draftPrice !== undefined && Number(draftPrice) !== p.pricePerUnit;
            const isQuickEditing = editingPriceId === p.id || isDirty;
            const isBusy = busyId === p.id;

            const displayName = formatProductName(p.nameEn);
            return (
              <article key={p.id} className="py-4 space-y-3 bg-[#F8F6F0] lg:border-b lg:border-[#E4DFD3]">
                {/* Top row: thumbnail + name/category + Edit/Delete */}
                <div className="flex items-start gap-3">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={displayName}
                      loading="lazy"
                      decoding="async"
                      className="w-12 h-12 rounded-lg object-cover bg-[#F1EDE4] shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg border border-[#E4DFD3] shrink-0" />
                  )}

                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-bold text-[#1E2420] truncate">{displayName}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-block px-2 py-0.5 rounded-full border border-[#E4DFD3] text-[11px] font-medium text-[#5B635D]">
                        {getAdminCategoryDisplayLabel(p.category)}
                      </span>
                      {p.stockQty != null && (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                            p.stockQty <= 0
                              ? 'bg-[#F9EFEF] text-[#A63A3A]'
                              : p.stockQty <= 5
                              ? 'bg-[#F1EDE4] text-[#1E2420]'
                              : 'bg-[#EBF2EC] text-[#2E7D32]'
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
                      onClick={() =>
                        setEditing({
                          ...p,
                          category: normalizeAdminCategoryValue(p.category),
                        })
                      }
                      aria-label={`Edit ${p.nameEn}`}
                      className="w-8 h-8 rounded-full hover:bg-[#F1EDE4] flex items-center justify-center text-[#5B635D]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === p.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmDelete(p.id)}
                          className="px-2.5 h-8 rounded-full bg-[#A63A3A] text-[#F8F6F0] text-[11px] font-bold"
                        >
                          Del
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label={`Cancel deleting ${p.nameEn}`}
                          className="w-7 h-8 rounded-full border border-[#E4DFD3] flex items-center justify-center text-[#5B635D]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        aria-label={`Delete ${p.nameEn}`}
                        className="w-8 h-8 rounded-full hover:bg-[#F9EFEF] flex items-center justify-center text-[#A63A3A]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Rate + Stock & Home Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {isQuickEditing ? (
                      <>
                        <span className="text-xs font-semibold text-[#5B635D]">Rs</span>
                        <input
                          type="number"
                          min="0"
                          aria-label={`Price for ${p.nameEn}`}
                          value={draftPrice ?? String(p.pricePerUnit)}
                          onChange={(e) =>
                            setQuickPrices((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          className="w-20 min-h-[34px] border-b border-[#2E7D32] bg-transparent px-1 text-sm font-bold tabular-nums text-[#1E2420] focus:outline-none"
                        />
                        <select
                          aria-label={`Unit for ${p.nameEn}`}
                          disabled={isBusy}
                          value={p.unit}
                          onChange={(e) => handleQuickUnitChange(p, e.target.value as ProductUnit)}
                          className="min-h-[34px] px-1 border-b border-[#E4DFD3] bg-transparent text-xs font-semibold text-[#5B635D]"
                        >
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              / {u}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickPriceSave(p)}
                          aria-label={`Save price for ${p.nameEn}`}
                          className="min-h-[32px] px-2.5 rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPriceId(null);
                            setQuickPrices((prev) => {
                              const next = { ...prev };
                              delete next[p.id];
                              return next;
                            });
                          }}
                          aria-label={`Cancel price edit for ${p.nameEn}`}
                          className="p-1 text-[#5B635D] hover:text-[#5B635D]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPriceId(p.id);
                          setQuickPrices((prev) => ({
                            ...prev,
                            [p.id]: String(p.pricePerUnit),
                          }));
                        }}
                        className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#2E7D32] hover:underline tabular-nums"
                      >
                        <span>
                          Rs {p.pricePerUnit}/{p.unit}
                        </span>
                        <Pencil className="w-3 h-3 text-[#5B635D]" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleStock(p)}
                      aria-pressed={p.inStock}
                      className={`min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                        p.inStock
                          ? 'bg-[#EBF2EC] text-[#2E7D32] hover:bg-[#EBF2EC]'
                          : 'bg-[#F9EFEF] text-[#A63A3A] hover:bg-[#F9EFEF]'
                      }`}
                    >
                      {p.inStock ? '✓ In Stock' : 'Out of Stock'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleHome(p)}
                      aria-pressed={p.showOnHome}
                      className={`min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center gap-1 ${
                        p.showOnHome
                          ? 'bg-[#EBF3FF] text-[#1D4ED8] hover:bg-[#dbeafe]'
                          : 'border border-[#E4DFD3] text-[#5B635D] hover:border-[#CFC8B8]'
                      }`}
                    >
                      <Home className="w-3 h-3 shrink-0" />
                      <span>On Home Page</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Flat White Slide-Up Bottom Sheet for Add / Edit Item */}
      <FlatBottomSheet
        open={Boolean(editing)}
        title={editing?.nameEn ? 'Edit Item' : 'Add New Item'}
        onClose={() => {
          setEditing(null);
          setPhotoSizeChip('');
        }}
        onSubmit={handleSave}
        submitLabel={optimizingPhoto ? 'Optimizing photo...' : editing?.nameEn ? 'Save Changes' : 'Save Item'}
        saving={saving || optimizingPhoto}
      >
        {editing && (
          <div className="space-y-4" data-testid="admin-item-form">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={editing.nameEn || ''}
                onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })}
                placeholder="e.g. Fresh Tomatoes"
                className="flat-input"
              />
            </div>

            <div>
              <label
                htmlFor="admin-item-category"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
              >
                Category
              </label>
              <select
                id="admin-item-category"
                data-testid="admin-item-category-select"
                value={normalizeAdminCategoryValue(editing.category)}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    category: normalizeAdminCategoryValue(e.target.value),
                  })
                }
                className="flat-input"
              >
                {ADMIN_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Price (Rs) *
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editing.pricePerUnit ?? 0}
                  onChange={(e) => setEditing({ ...editing, pricePerUnit: Number(e.target.value) })}
                  className="flat-input tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Unit
                </label>
                <select
                  value={editing.unit || 'kg'}
                  onChange={(e) => setEditing({ ...editing, unit: e.target.value as ProductUnit })}
                  className="flat-input"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {getAdminUnitOptionLabel(u)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="admin-item-stock-qty"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
                >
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
                  className="flat-input tabular-nums"
                />
                <p className="text-[10px] text-[#5B635D] mt-1">Leave blank for unlimited</p>
              </div>
              <div>
                <label
                  htmlFor="admin-item-sort-order"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
                >
                  Sort Order
                </label>
                <input
                  id="admin-item-sort-order"
                  type="number"
                  value={editing.sortOrder ?? 10}
                  onChange={(e) => setEditing({ ...editing, sortOrder: Number(e.target.value) })}
                  className="flat-input tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1.5">
                Photo Upload <span className="font-normal normal-case">(auto-optimized)</span>
              </label>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className={`min-h-[42px] px-3 rounded-lg border border-dashed border-[#E4DFD3] flex items-center gap-2 text-xs font-semibold text-[#2E7D32] cursor-pointer hover:bg-[#EBF2EC]/50 ${optimizingPhoto ? 'opacity-60 pointer-events-none' : ''}`}>
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>
                    {optimizingPhoto
                      ? 'Optimizing photo...'
                      : editing.imageUrl
                      ? 'Replace Image'
                      : 'Choose Image'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={optimizingPhoto}
                    onChange={handleImagePick}
                    className="hidden"
                  />
                </label>
                {photoSizeChip && !optimizingPhoto && (
                  <span
                    data-testid="image-compress-chip"
                    className="inline-flex items-center rounded-full bg-[#EBF2EC] border border-[#2E7D32]/25 px-2.5 py-1 text-[11px] font-semibold text-[#2E7D32] tabular-nums"
                  >
                    {photoSizeChip}
                  </span>
                )}
              </div>
              {editing.imageUrl && (
                <div className="mt-2 flex items-center gap-2.5">
                  <img
                    src={editing.imageUrl}
                    alt="Product preview"
                    className="w-12 h-12 rounded-lg border border-[#E4DFD3] object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setEditing({ ...editing, imageUrl: '' });
                      setPhotoSizeChip('');
                    }}
                    className="text-xs font-semibold text-[#A63A3A] hover:underline"
                  >
                    Remove Photo
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-[#E4DFD3]">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-semibold text-[#1E2420]">
                <input
                  type="checkbox"
                  checked={editing.inStock !== false}
                  onChange={(e) => setEditing({ ...editing, inStock: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#2E7D32]"
                />
                <span>In Stock</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-semibold text-[#1E2420]">
                <input
                  type="checkbox"
                  checked={Boolean(editing.showOnHome)}
                  onChange={(e) => setEditing({ ...editing, showOnHome: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#2E7D32]"
                />
                <span>Show on Home Page</span>
              </label>
            </div>
          </div>
        )}
      </FlatBottomSheet>
    </div>
  );
};
