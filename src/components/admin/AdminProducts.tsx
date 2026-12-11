// v2
import React, { useState } from 'react';
import { Check, Edit3, Plus, Trash2, Upload } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { deleteProduct, saveProduct } from '../../lib/apiService';
import type { Product, ProductCategory, ProductUnit } from '../../types';
import { getCategoryLabel, getUnitLabel } from '../../utils/i18n';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminProductsProps {
  products: Product[];
  onRefresh: () => Promise<void>;
}

const CATEGORIES: ProductCategory[] = ['everyday', 'leafy', 'root', 'herbs', 'seasonal', 'fruits'];
const UNITS: ProductUnit[] = ['kg', 'dozen', 'bunch'];

export const AdminProducts: React.FC<AdminProductsProps> = ({ products, onRefresh }) => {
  const { lang } = useLanguage();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameEn, setNameEn] = useState('');
  const [nameUr, setNameUr] = useState('');
  const [category, setCategory] = useState<ProductCategory>('everyday');
  const [pricePerUnit, setPricePerUnit] = useState('');
  const [unit, setUnit] = useState<ProductUnit>('kg');
  const [inStock, setInStock] = useState(true);
  const [showOnHome, setShowOnHome] = useState(true);
  const [imageUrl, setImageUrl] = useState('');
  const [sortOrder, setSortOrder] = useState('10');
  const [saving, setSaving] = useState(false);
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setNameEn('');
    setNameUr('');
    setCategory('everyday');
    setPricePerUnit('');
    setUnit('kg');
    setInStock(true);
    setShowOnHome(true);
    setImageUrl('');
    setSortOrder(String(products.length + 1));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file, 600, 260_000);
    setImageUrl(compressed);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const rate = Number(pricePerUnit);
    if (!nameEn.trim() || !nameUr.trim() || !(rate > 0)) return;
    setSaving(true);
    try {
      const baseSlug = nameEn
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'item';
      const id = editingId || `${baseSlug}-${Date.now().toString(36)}`;
      await saveProduct(id, {
        nameEn: nameEn.trim(),
        nameUr: nameUr.trim(),
        category,
        pricePerUnit: rate,
        unit,
        inStock,
        showOnHome,
        imageUrl: imageUrl || '',
        sortOrder: Number(sortOrder) || 10,
      });
      resetForm();
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickRateSave = async (prod: Product) => {
    const nextRate = Number(rateDrafts[prod.id]);
    if (!(nextRate > 0)) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      await saveProduct(prod.id, {
        nameEn: prod.nameEn,
        nameUr: prod.nameUr,
        category: prod.category,
        pricePerUnit: nextRate,
        unit: prod.unit,
        inStock: prod.inStock,
        showOnHome: prod.showOnHome !== false,
        imageUrl: prod.imageUrl,
        sortOrder: prod.sortOrder,
      });
      setRateDrafts((prev) => {
        const copy = { ...prev };
        delete copy[prod.id];
        return copy;
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update rate.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStock = async (prod: Product) => {
    setErrorMsg(null);
    try {
      await saveProduct(prod.id, {
        nameEn: prod.nameEn,
        nameUr: prod.nameUr,
        category: prod.category,
        pricePerUnit: prod.pricePerUnit,
        unit: prod.unit,
        inStock: !prod.inStock,
        showOnHome: prod.showOnHome !== false,
        imageUrl: prod.imageUrl,
        sortOrder: prod.sortOrder,
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update stock status.');
    }
  };

  const handleToggleShowOnHome = async (prod: Product) => {
    setErrorMsg(null);
    try {
      await saveProduct(prod.id, {
        nameEn: prod.nameEn,
        nameUr: prod.nameUr,
        category: prod.category,
        pricePerUnit: prod.pricePerUnit,
        unit: prod.unit,
        inStock: prod.inStock,
        showOnHome: !(prod.showOnHome !== false),
        imageUrl: prod.imageUrl,
        sortOrder: prod.sortOrder,
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update home visibility.');
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-extrabold text-[#1A201C]">
        {lang === 'ur' ? 'سبزیوں، پھلوں اور روزمرہ نرخوں کا انتظام' : 'Products, Vegetables & Fruits Rates'}
      </h2>

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Add / Edit Form */}
      <form onSubmit={handleSave} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1A201C]">
            {editingId
              ? lang === 'ur'
                ? 'آئٹم میں ترمیم کریں'
                : 'Edit Item'
              : lang === 'ur'
              ? 'نئی سبزی یا پھل شامل کریں'
              : 'Add New Vegetable or Fruit'}
          </h3>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-xs font-semibold text-[#5C665F] hover:underline">
              {lang === 'ur' ? 'ترمیم منسوخ کریں' : 'Cancel Edit'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <label htmlFor="p-en" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'انگریزی نام *' : 'English Name *'}
            </label>
            <input
              id="p-en"
              type="text"
              required
              placeholder="e.g. Cauliflower (Phool Gobhi)"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="p-ur" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'اردو نام *' : 'Urdu Name *'}
            </label>
            <input
              id="p-ur"
              type="text"
              dir="rtl"
              required
              placeholder="مثال: پھول گوبھی"
              value={nameUr}
              onChange={(e) => setNameUr(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="p-cat" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'زمرہ (Category)' : 'Category'}
            </label>
            <select
              id="p-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ProductCategory)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {getCategoryLabel(c, lang)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="p-rate" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'نرخ (روپے) *' : 'Rate (Rs) *'}
            </label>
            <input
              id="p-rate"
              type="number"
              min="1"
              required
              value={pricePerUnit}
              onChange={(e) => setPricePerUnit(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="p-unit" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'یونٹ' : 'Unit'}
            </label>
            <select
              id="p-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value as ProductUnit)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {getUnitLabel(u, lang)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'تصویر (خودکار ہلکی فائل)' : 'Photo (auto-compressed)'}
            </label>
            <label className="min-h-[42px] rounded-xl border border-dashed border-stone-300 px-3 flex items-center gap-2 text-xs font-semibold text-[#15803d] cursor-pointer hover:bg-emerald-50">
              <Upload className="w-4 h-4" />
              <span>
                {imageUrl
                  ? lang === 'ur'
                    ? 'تصویر تیار ہے (تبدیل کریں)'
                    : 'Photo Ready (Change)'
                  : lang === 'ur'
                  ? 'تصویر اپ لوڈ کریں'
                  : 'Upload Photo'}
              </span>
              <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-[#1A201C] cursor-pointer">
              <input
                type="checkbox"
                checked={inStock}
                onChange={(e) => setInStock(e.target.checked)}
                className="w-4 h-4 accent-[#15803d]"
              />
              <span>{lang === 'ur' ? 'دستیاب ہے (In Stock)' : 'In Stock'}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm font-medium text-[#1A201C] cursor-pointer">
              <input
                type="checkbox"
                checked={showOnHome}
                onChange={(e) => setShowOnHome(e.target.checked)}
                className="w-4 h-4 accent-[#15803d]"
              />
              <span>{lang === 'ur' ? 'ہوم پیج پر دکھائیں' : 'Show on Home'}</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl bg-[#15803d] text-white text-sm font-bold flex items-center gap-1.5 hover:bg-[#166534] disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            <span>
              {editingId
                ? lang === 'ur'
                  ? 'تبدیلیاں محفوظ کریں'
                  : 'Save Changes'
                : lang === 'ur'
                ? 'سبزی / پھل شامل کریں'
                : 'Add Vegetable'}
            </span>
          </button>
        </div>
      </form>

      {/* Fast Daily Rate Table */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-stone-200">
          <h3 className="text-sm font-bold text-[#1A201C]">
            {lang === 'ur' ? 'تیز روزانہ نرخ اپڈیٹ' : 'Fast Daily Rate Update'}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="bg-[#FAF9F6] text-xs text-[#5C665F] border-b border-stone-200">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">{lang === 'ur' ? 'آئٹم' : 'Vegetable'}</th>
                <th className="py-3 px-4 text-start font-semibold">{lang === 'ur' ? 'یونٹ' : 'Unit'}</th>
                <th className="py-3 px-4 text-start font-semibold">{lang === 'ur' ? 'نرخ (روپے)' : 'Rate (Rs)'}</th>
                <th className="py-3 px-4 text-start font-semibold">{lang === 'ur' ? 'دستیابی' : 'Availability'}</th>
                <th className="py-3 px-4 text-start font-semibold">{lang === 'ur' ? 'ہوم' : 'Home'}</th>
                <th className="py-3 px-4 text-end font-semibold">{lang === 'ur' ? 'عمل' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {products.map((prod) => {
                const draft = rateDrafts[prod.id] ?? String(prod.pricePerUnit);
                const dirty = rateDrafts[prod.id] !== undefined && Number(draft) !== prod.pricePerUnit;
                return (
                  <tr key={prod.id} className="hover:bg-stone-50/70">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <img
                          src={prod.imageUrl}
                          alt={prod.nameEn}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-lg object-cover bg-stone-100 shrink-0"
                        />
                        <div>
                          <div className="font-bold text-[#1A201C]">
                            {lang === 'ur' ? prod.nameUr : prod.nameEn}
                          </div>
                          <div className="text-xs text-[#5C665F]">
                            {lang === 'ur' ? prod.nameEn : prod.nameUr} · {getCategoryLabel(prod.category, lang)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#5C665F]">{getUnitLabel(prod.unit, lang)}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          aria-label={`Rate for ${prod.nameEn}`}
                          value={draft}
                          onChange={(e) =>
                            setRateDrafts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                          }
                          className="w-24 min-h-[38px] rounded-lg border border-stone-300 px-2.5 text-sm font-semibold tabular-nums"
                        />
                        {dirty && (
                          <button
                            type="button"
                            aria-label={`Save rate for ${prod.nameEn}`}
                            onClick={() => handleQuickRateSave(prod)}
                            className="w-9 h-9 rounded-lg bg-[#15803d] text-white flex items-center justify-center"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => handleToggleStock(prod)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                          prod.inStock
                            ? 'bg-emerald-50 border-emerald-200 text-[#15803d]'
                            : 'bg-stone-100 border-stone-300 text-stone-600'
                        }`}
                      >
                        {prod.inStock
                          ? lang === 'ur'
                            ? 'دستیاب'
                            : 'In Stock'
                          : lang === 'ur'
                          ? 'ختم'
                          : 'Out of Stock'}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => handleToggleShowOnHome(prod)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                          prod.showOnHome !== false
                            ? 'bg-emerald-50 border-emerald-200 text-[#15803d]'
                            : 'bg-stone-100 border-stone-300 text-stone-500'
                        }`}
                      >
                        {prod.showOnHome !== false
                          ? lang === 'ur'
                            ? 'ہوم پر'
                            : 'On Home'
                          : lang === 'ur'
                          ? 'پوشیدہ'
                          : 'Hidden'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-end">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit ${prod.nameEn}`}
                          onClick={() => {
                            setEditingId(prod.id);
                            setNameEn(prod.nameEn);
                            setNameUr(prod.nameUr);
                            setCategory(prod.category);
                            setPricePerUnit(String(prod.pricePerUnit));
                            setUnit(prod.unit);
                            setInStock(prod.inStock);
                            setShowOnHome(prod.showOnHome !== false);
                            setImageUrl(prod.imageUrl);
                            setSortOrder(String(prod.sortOrder));
                          }}
                          className="p-2 rounded-lg text-stone-600 hover:bg-stone-100"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {confirmDeleteId === prod.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              setErrorMsg(null);
                              try {
                                await deleteProduct(prod.id);
                                setConfirmDeleteId(null);
                                await onRefresh();
                              } catch (err) {
                                setErrorMsg(err instanceof Error ? err.message : 'Failed to delete vegetable.');
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                          >
                            {lang === 'ur' ? 'حذف کی تصدیق' : 'Confirm'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Delete ${prod.nameEn}`}
                            onClick={() => setConfirmDeleteId(prod.id)}
                            className="p-2 rounded-lg text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
