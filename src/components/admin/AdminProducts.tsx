// v4 - Tokra Phase 5 Admin Items: Mobile-friendly vertical cards (zero horizontal scroll), inline price/unit/stock/Show-on-Home editing
import React, { useMemo, useState } from 'react';
import { Check, Home, Pencil, Plus, Save, Search, Trash2, Upload, X } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { deleteProduct, saveProduct } from '../../lib/apiService';
import type { Product, ProductCategory, ProductUnit } from '../../types';
import { getCategoryLabel } from '../../utils/i18n';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminProductsProps {
  products: Product[];
  onRefresh: () => Promise<void>;
}

const CATEGORIES: ProductCategory[] = ['everyday', 'leafy', 'root', 'herbs', 'seasonal', 'fruits'];
const UNITS: ProductUnit[] = ['kg', 'dozen', 'bunch'];

export const AdminProducts: React.FC<AdminProductsProps> = ({ products, onRefresh }) => {
  const { lang } = useLanguage();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const [saving, setSaving] = useState(false);
  const [quickPrices, setQuickPrices] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.nameEn.toLowerCase().includes(q) ||
        p.nameUr.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, search]);

  const startNew = () => {
    setEditing({
      id: `veg_${Date.now().toString(36)}`,
      nameEn: '',
      nameUr: '',
      category: 'everyday',
      pricePerUnit: 100,
      unit: 'kg',
      inStock: true,
      showOnHome: false,
      imageUrl: '',
      sortOrder: products.length + 1,
    });
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    const dataUrl = await compressImageFile(file, 480, 120_000);
    setEditing({ ...editing, imageUrl: dataUrl });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.id || !editing.nameEn?.trim()) return;
    setSaving(true);
    try {
      await saveProduct(editing.id, {
        nameEn: editing.nameEn.trim(),
        nameUr: (editing.nameUr || editing.nameEn).trim(),
        category: editing.category || 'everyday',
        pricePerUnit: Number(editing.pricePerUnit) || 0,
        unit: editing.unit || 'kg',
        inStock: editing.inStock !== false,
        showOnHome: Boolean(editing.showOnHome),
        imageUrl: editing.imageUrl || '',
        sortOrder: Number(editing.sortOrder) || 10,
      });
      setEditing(null);
      await onRefresh();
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
      nameUr: product.nameUr,
      category: product.category,
      pricePerUnit: product.pricePerUnit,
      unit: product.unit,
      inStock: product.inStock,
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
    try {
      await saveUpdatedProduct(product, { pricePerUnit: val });
      setQuickPrices((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickUnitChange = async (product: Product, nextUnit: ProductUnit) => {
    setBusyId(product.id);
    try {
      await saveUpdatedProduct(product, { unit: nextUnit });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStock = async (product: Product) => {
    setBusyId(product.id);
    try {
      await saveUpdatedProduct(product, { inStock: !product.inStock });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleHome = async (product: Product) => {
    setBusyId(product.id);
    try {
      await saveUpdatedProduct(product, { showOnHome: !product.showOnHome });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteProduct(id);
      setConfirmDeleteId(null);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Add Button */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-lg sm:text-xl font-extrabold text-[#1A201C]">
            {lang === 'ur' ? 'اشیاء اور ریٹس' : 'Items & Daily Rates'}
          </h2>
          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#1B7F4B] tabular-nums">
            {products.length}
          </span>
        </div>

        <button
          type="button"
          onClick={startNew}
          className="min-h-[40px] px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs transition"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'ur' ? 'نئی آئٹم شامل کریں' : 'Add Item'}</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-stone-400 absolute start-3 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={lang === 'ur' ? 'سبزی یا پھل تلاش کریں...' : 'Search items by name or category...'}
          aria-label={lang === 'ur' ? 'آئٹم تلاش کریں' : 'Search items'}
          className="w-full min-h-[40px] ps-9 pe-3 rounded-xl border border-stone-300 bg-white text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
        />
      </div>

      {/* Add / Edit Item Form */}
      {editing && (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-2xl border border-emerald-200 p-4 sm:p-5 space-y-3.5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-bold text-[#1A201C]">
              {editing.nameEn
                ? lang === 'ur'
                  ? 'آئٹم میں ترمیم کریں'
                  : 'Edit Item'
                : lang === 'ur'
                ? 'نئی آئٹم شامل کریں'
                : 'New Item'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              aria-label="Close item form"
              className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">English Name *</label>
              <input
                type="text"
                required
                value={editing.nameEn || ''}
                onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Urdu Name (اردو نام) *</label>
              <input
                type="text"
                required
                dir="rtl"
                value={editing.nameUr || ''}
                onChange={(e) => setEditing({ ...editing, nameUr: e.target.value })}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm font-urdu focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {lang === 'ur' ? 'کیٹیگری' : 'Category'}
              </label>
              <select
                value={editing.category || 'everyday'}
                onChange={(e) => setEditing({ ...editing, category: e.target.value as ProductCategory })}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getCategoryLabel(c, lang)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {lang === 'ur' ? 'ریٹ (روپے) *' : 'Price (Rs) *'}
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editing.pricePerUnit ?? 0}
                  onChange={(e) => setEditing({ ...editing, pricePerUnit: Number(e.target.value) })}
                  className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {lang === 'ur' ? 'یونٹ' : 'Unit'}
                </label>
                <select
                  value={editing.unit || 'kg'}
                  onChange={(e) => setEditing({ ...editing, unit: e.target.value as ProductUnit })}
                  className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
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
              <label className="block text-xs font-semibold mb-1">
                {lang === 'ur' ? 'تصویر اپ لوڈ' : 'Photo Upload'}
              </label>
              <label className="min-h-[40px] px-3 rounded-xl border border-dashed border-stone-300 flex items-center gap-2 text-xs font-semibold text-[#1B7F4B] cursor-pointer hover:bg-emerald-50">
                <Upload className="w-4 h-4 shrink-0" />
                <span>{lang === 'ur' ? 'تصویر منتخب کریں' : 'Choose Image'}</span>
                <input type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {lang === 'ur' ? 'ترتیب نمبر' : 'Sort Order'}
              </label>
              <input
                type="number"
                value={editing.sortOrder ?? 10}
                onChange={(e) => setEditing({ ...editing, sortOrder: Number(e.target.value) })}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-semibold text-[#1A201C]">
                <input
                  type="checkbox"
                  checked={editing.inStock !== false}
                  onChange={(e) => setEditing({ ...editing, inStock: e.target.checked })}
                  className="w-4 h-4 rounded border-stone-300 text-[#1B7F4B] focus:ring-[#1B7F4B]"
                />
                <span>{lang === 'ur' ? 'اسٹاک میں دستیاب' : 'In Stock'}</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-semibold text-[#1A201C]">
                <input
                  type="checkbox"
                  checked={Boolean(editing.showOnHome)}
                  onChange={(e) => setEditing({ ...editing, showOnHome: e.target.checked })}
                  className="w-4 h-4 rounded border-stone-300 text-[#1B7F4B] focus:ring-[#1B7F4B]"
                />
                <span>{lang === 'ur' ? 'ہوم پیج پر دکھائیں' : 'Show on Home Page'}</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-[40px] px-4 rounded-xl border border-stone-300 text-xs font-semibold"
            >
              {lang === 'ur' ? 'منسوخ' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? '...' : lang === 'ur' ? 'محفوظ کریں' : 'Save Item'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Mobile-friendly Vertical Cards Grid (Zero Horizontal Scroll) */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-stone-200 p-6 text-center text-sm text-[#5C665F]">
          {lang === 'ur' ? 'کوئی آئٹم نہیں ملی۔' : 'No matching items found.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="admin-items-cards">
          {filtered.map((p) => {
            const draftPrice = quickPrices[p.id];
            const isDirty = draftPrice !== undefined && Number(draftPrice) !== p.pricePerUnit;
            const isBusy = busyId === p.id;

            return (
              <article
                key={p.id}
                className="bg-white rounded-xl border border-stone-200 p-3.5 space-y-3 shadow-xs"
              >
                {/* Top row: thumbnail + title + edit/delete */}
                <div className="flex items-start gap-3">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.nameEn}
                      loading="lazy"
                      decoding="async"
                      className="w-14 h-14 rounded-xl object-cover border border-stone-200 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-stone-100 border border-stone-200 shrink-0" />
                  )}

                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-bold text-[#1A201C] truncate">{p.nameEn}</h3>
                    <p className="text-xs text-[#5C665F] font-urdu leading-relaxed py-0.5">{p.nameUr}</p>
                    <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md bg-stone-100 text-[10.5px] font-semibold text-[#5C665F]">
                      {getCategoryLabel(p.category, lang)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditing(p)}
                      aria-label={`Edit ${p.nameEn}`}
                      className="w-8 h-8 rounded-lg border border-stone-200 flex items-center justify-center text-stone-600 hover:bg-stone-100"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === p.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmDelete(p.id)}
                          className="px-2 h-8 rounded-lg bg-red-600 text-white text-[11px] font-bold"
                        >
                          {lang === 'ur' ? 'حذف' : 'Del'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="w-7 h-8 rounded-lg border border-stone-200 flex items-center justify-center text-stone-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        aria-label={`Delete ${p.nameEn}`}
                        className="w-8 h-8 rounded-lg border border-red-100 flex items-center justify-center text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Price & Unit Editor */}
                <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[#5C665F]">Rs</span>
                    <input
                      type="number"
                      min="0"
                      aria-label={`Price for ${p.nameEn}`}
                      value={draftPrice ?? String(p.pricePerUnit)}
                      onChange={(e) =>
                        setQuickPrices((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      className="w-24 min-h-[36px] rounded-lg border border-stone-300 px-2.5 text-sm font-bold tabular-nums text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                    />
                    {isDirty && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickPriceSave(p)}
                        aria-label={`Save price for ${p.nameEn}`}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{lang === 'ur' ? 'سیو' : 'Save'}</span>
                      </button>
                    )}
                  </div>

                  <select
                    aria-label={`Unit for ${p.nameEn}`}
                    disabled={isBusy}
                    value={p.unit}
                    onChange={(e) => handleQuickUnitChange(p, e.target.value as ProductUnit)}
                    className="min-h-[36px] px-2.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-[#1A201C]"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        / {u}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Toggles Row: In Stock + Show on Home Page */}
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-stone-100">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleStock(p)}
                    aria-pressed={p.inStock}
                    className={`min-h-[36px] px-2.5 rounded-lg text-xs font-bold border transition ${
                      p.inStock
                        ? 'bg-emerald-50 text-[#1B7F4B] border-emerald-200 hover:bg-emerald-100'
                        : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                    }`}
                  >
                    {p.inStock
                      ? lang === 'ur'
                        ? 'اسٹاک میں دستیاب'
                        : 'In Stock'
                      : lang === 'ur'
                      ? 'اسٹاک ختم'
                      : 'Out of Stock'}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleHome(p)}
                    aria-pressed={p.showOnHome}
                    className={`min-h-[36px] px-2.5 rounded-lg text-xs font-bold border transition inline-flex items-center justify-center gap-1.5 ${
                      p.showOnHome
                        ? 'bg-[#1B7F4B] text-white border-[#1B7F4B] hover:bg-[#15663C]'
                        : 'bg-stone-50 text-[#5C665F] border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {lang === 'ur' ? 'ہوم پیج' : 'Show on Home'}
                    </span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
