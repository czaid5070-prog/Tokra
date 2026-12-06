// v3 - Bilingual Admin Riders Management (English + Urdu)
import React, { useState } from 'react';
import { Trash2, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { createRiderAccount, deleteRiderProfile, toggleRiderActive } from '../../lib/apiService';
import type { Rider } from '../../types';

interface AdminRidersProps {
  riders: Rider[];
  onRefresh: () => Promise<void>;
}

export const AdminRiders: React.FC<AdminRidersProps> = ({ riders, onRefresh }) => {
  const { lang } = useLanguage();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleAddRider = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (password.length < 6) {
      setErrorMsg(
        lang === 'ur' ? 'پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔' : 'Password must be at least 6 characters.'
      );
      return;
    }
    setCreating(true);
    try {
      await createRiderAccount({
        name: name.trim(),
        email: email.trim(),
        password,
        phone: phone.trim(),
      });
      setSuccessMsg(
        lang === 'ur'
          ? `رائیڈر "${name.trim()}" کا اکاؤنٹ بن گیا! آپ کا ایڈمن لاگ ان برقرار ہے۔`
          : `Rider "${name.trim()}" created! You remain logged in as Admin.`
      );
      setName('');
      setEmail('');
      setPassword('');
      setPhone('');
      await onRefresh();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : lang === 'ur'
          ? 'رائیڈر اکاؤنٹ نہیں بن سکا۔'
          : 'Failed to create rider.';
      setErrorMsg(msg);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-extrabold text-[#1A201C]">
          {lang === 'ur' ? 'ڈیلیوری رائیڈرز' : 'Delivery Riders'}
        </h2>
        <p className="text-xs text-[#5C665F]">
          {lang === 'ur'
            ? 'آپ کے ایڈمن سیشن کو برقرار رکھتے ہوئے براہِ راست D1 میں رائیڈر اکاؤنٹس بنائے جاتے ہیں۔'
            : 'Creates rider credentials directly in Cloudflare D1 while keeping your Admin session active.'}
        </p>
      </div>

      <form onSubmit={handleAddRider} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
        <h3 className="text-sm font-bold text-[#1A201C] flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-[#15803d]" />
          <span>{lang === 'ur' ? 'نیا رائیڈر شامل کریں' : 'Add New Rider'}</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            placeholder={lang === 'ur' ? 'رائیڈر کا پورا نام *' : 'Rider Full Name *'}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
          />
          <input
            type="email"
            required
            placeholder={lang === 'ur' ? 'رائیڈر ای میل *' : 'Rider Email *'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder={lang === 'ur' ? 'پاس ورڈ (کم از کم 6 حروف) *' : 'Password (6+ chars) *'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
          />
          <input
            type="tel"
            placeholder={lang === 'ur' ? 'فون نمبر (03xx...)' : 'Phone (03xx...)'}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
          />
        </div>

        {errorMsg && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">{errorMsg}</div>}
        {successMsg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-[#15803d]">{successMsg}</div>}

        <button
          type="submit"
          disabled={creating}
          className="min-h-[44px] px-5 rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] disabled:opacity-60"
        >
          {creating
            ? lang === 'ur'
              ? 'رائیڈر بنایا جا رہا ہے...'
              : 'Creating Rider...'
            : lang === 'ur'
            ? 'رائیڈر اکاؤنٹ بنائیں'
            : 'Create Rider Account'}
        </button>
      </form>

      {/* Riders List */}
      <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100 shadow-sm">
        {riders.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5C665F]">
            {lang === 'ur' ? 'ابھی کوئی رائیڈر شامل نہیں کیا گیا۔' : 'No riders added yet.'}
          </div>
        ) : (
          riders.map((r) => (
            <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#1A201C]">{r.name}</div>
                <div className="text-xs text-[#5C665F]">
                  {r.email} · {r.phone || (lang === 'ur' ? 'فون درج نہیں' : 'No phone')} ·{' '}
                  {r.active ? (lang === 'ur' ? 'فعال' : 'Active') : lang === 'ur' ? 'معطل' : 'Disabled'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await toggleRiderActive(r.uid, !r.active);
                    await onRefresh();
                  }}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border flex items-center gap-1.5 ${
                    r.active
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-emerald-200 bg-emerald-50 text-[#15803d]'
                  }`}
                >
                  {r.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                  <span>
                    {r.active
                      ? lang === 'ur'
                        ? 'معطل کریں'
                        : 'Disable'
                      : lang === 'ur'
                      ? 'فعال کریں'
                      : 'Enable'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${r.name}`}
                  onClick={async () => {
                    await deleteRiderProfile(r.uid);
                    await onRefresh();
                  }}
                  className="p-2 rounded-xl text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
