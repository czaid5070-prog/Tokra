// v2
import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Plus, Printer, Trash2 } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { deleteColony, saveColony } from '../../lib/apiService';
import type { Colony } from '../../types';
import { slugifyColony } from '../../utils/calculations';

interface AdminColoniesProps {
  colonies: Colony[];
  onRefresh: () => Promise<void>;
}

export const AdminColonies: React.FC<AdminColoniesProps> = ({ colonies, onRefresh }) => {
  const { lang } = useLanguage();
  const [nameEn, setNameEn] = useState('');
  const [nameUr, setNameUr] = useState('');
  const [city, setCity] = useState('');
  const [defaultLat, setDefaultLat] = useState('0');
  const [defaultLng, setDefaultLng] = useState('0');
  const [saving, setSaving] = useState(false);
  const [qrImages, setQrImages] = useState<Record<string, string>>({});
  const [printColony, setPrintColony] = useState<Colony | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    let active = true;
    const generateAll = async () => {
      const next: Record<string, string> = {};
      for (const c of colonies) {
        const link = `${baseUrl}/c/${c.slug}`;
        try {
          next[c.id] = await QRCode.toDataURL(link, {
            width: 320,
            margin: 2,
            color: { dark: '#15803d', light: '#ffffff' },
          });
        } catch {
          // ignore
        }
      }
      if (active) setQrImages(next);
    };
    void generateAll();
    return () => {
      active = false;
    };
  }, [colonies, baseUrl]);

  const handleAddColony = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const slug = slugifyColony(nameEn);
    if (!slug || !nameUr.trim()) {
      setErrorMsg(
        lang === 'ur'
          ? 'براہِ کرم انگریزی اور اردو دونوں کالونی نام درج کریں۔'
          : 'Please enter valid English and Urdu colony names.'
      );
      return;
    }
    const alreadyExists = colonies.some((c) => c.slug === slug || c.id === slug);
    setSaving(true);
    try {
      await saveColony(
        slug,
        {
          nameEn: nameEn.trim(),
          nameUr: nameUr.trim(),
          slug,
          city: city.trim() || 'Pakistan',
          defaultLat: Number.isFinite(Number(defaultLat)) ? Number(defaultLat) : 0,
          defaultLng: Number.isFinite(Number(defaultLng)) ? Number(defaultLng) : 0,
          active: true,
        },
        !alreadyExists
      );
      setNameEn('');
      setNameUr('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save colony.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadQr = (colony: Colony) => {
    const dataUrl = qrImages[colony.id];
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `qr-${colony.slug}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintQr = (colony: Colony) => {
    setPrintColony(colony);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-extrabold text-[#1A201C] no-print">
        {lang === 'ur' ? 'کالونیاں اور QR کوڈز' : 'Colonies & QR Codes'}
      </h2>

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 no-print">
          {errorMsg}
        </div>
      )}

      {/* Add Colony Form */}
      <form
        onSubmit={handleAddColony}
        className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm no-print"
      >
        <h3 className="text-sm font-bold text-[#1A201C]">
          {lang === 'ur' ? 'نئی کالونی شامل کریں' : 'Add New Colony'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label htmlFor="c-en" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'کالونی کا نام (انگریزی) *' : 'Colony Name (English) *'}
            </label>
            <input
              id="c-en"
              type="text"
              required
              placeholder="e.g. DHA Phase 2"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="c-ur" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'کالونی کا نام (اردو) *' : 'Colony Name (Urdu) *'}
            </label>
            <input
              id="c-ur"
              type="text"
              dir="rtl"
              required
              placeholder="مثال: ڈی ایچ اے فیز 2"
              value={nameUr}
              onChange={(e) => setNameUr(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="c-city" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'شہر' : 'City'}
            </label>
            <input
              id="c-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="c-lat" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'عرض بلد (Lat)' : 'Default Lat'}
            </label>
            <input
              id="c-lat"
              type="number"
              step="0.0001"
              value={defaultLat}
              onChange={(e) => setDefaultLat(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="c-lng" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'طول بلد (Lng)' : 'Default Lng'}
            </label>
            <input
              id="c-lng"
              type="number"
              step="0.0001"
              value={defaultLng}
              onChange={(e) => setDefaultLng(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl bg-[#15803d] text-white text-sm font-bold flex items-center gap-1.5 hover:bg-[#166534] disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'ur' ? 'کالونی شامل کریں اور QR بنائیں' : 'Add Colony & Generate QR'}</span>
          </button>
        </div>
      </form>

      {/* Colonies QR Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 no-print">
        {colonies.map((col) => {
          const link = `${baseUrl}/c/${col.slug}`;
          return (
            <div key={col.id} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#1A201C]">
                    {lang === 'ur' ? col.nameUr || col.nameEn : col.nameEn}
                  </h3>
                  <p className="text-xs text-[#5C665F]">
                    {lang === 'ur' ? col.nameEn : col.nameUr} · {col.city}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${col.nameEn}`}
                  onClick={async () => {
                    setErrorMsg(null);
                    try {
                      await deleteColony(col.id);
                      await onRefresh();
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete colony.');
                    }
                  }}
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {qrImages[col.id] && (
                <div className="bg-[#FAF9F6] rounded-xl p-4 flex flex-col items-center gap-2 border border-stone-200">
                  <img src={qrImages[col.id]} alt={`QR code for ${col.nameEn}`} className="w-40 h-40" />
                  <a
                    href={`/c/${col.slug}`}
                    className="text-xs font-mono text-[#15803d] underline break-all text-center"
                  >
                    {link}
                  </a>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadQr(col)}
                  className="min-h-[42px] rounded-xl border border-stone-300 bg-white text-xs font-semibold text-[#1A201C] flex items-center justify-center gap-1.5 hover:bg-stone-50"
                >
                  <Download className="w-4 h-4 text-[#15803d]" />
                  <span>{lang === 'ur' ? 'QR ڈاؤن لوڈ' : 'Download QR'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintQr(col)}
                  className="min-h-[42px] rounded-xl bg-[#15803d] text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#166534]"
                >
                  <Printer className="w-4 h-4" />
                  <span>{lang === 'ur' ? 'پوسٹر پرنٹ کریں' : 'Print Poster'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Printable QR Poster Area */}
      {printColony && qrImages[printColony.id] && (
        <div className="hidden print:flex flex-col items-center justify-center p-10 text-center space-y-4">
          <h1 className="text-3xl font-extrabold text-[#15803d]">TazaSabzi · تازہ سبزی</h1>
          <h2 className="text-2xl font-bold">{printColony.nameEn} ({printColony.nameUr})</h2>
          <p className="text-base">Scan QR code to order fresh vegetables · Cash on Delivery</p>
          <img src={qrImages[printColony.id]} alt="Colony QR" className="w-72 h-72" />
          <p className="font-mono text-sm">{baseUrl}/c/{printColony.slug}</p>
        </div>
      )}
    </div>
  );
};
