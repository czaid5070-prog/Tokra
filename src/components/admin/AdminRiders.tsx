// v4 - Username-based Bilingual Admin Riders Management (English + Urdu)
import React, { useState } from 'react';
import { Edit3, Key, Trash2, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  createRiderAccount,
  deleteRiderProfile,
  toggleRiderActive,
  updateRiderAccount,
} from '../../lib/apiService';
import type { Rider } from '../../types';

interface AdminRidersProps {
  riders: Rider[];
  onRefresh: () => Promise<void>;
}

const USERNAME_PATTERN = /^[a-z0-9_.-]{3,50}$/;

export const AdminRiders: React.FC<AdminRidersProps> = ({ riders, onRefresh }) => {
  const { lang } = useLanguage();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Edit / Password Modal State
  const [editingRider, setEditingRider] = useState<Rider | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const handleAddRider = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanUsername = username.trim().toLowerCase();

    if (!name.trim()) {
      setErrorMsg(lang === 'ur' ? 'رائیڈر کا نام درج کریں۔' : 'Rider name is required.');
      return;
    }
    if (!USERNAME_PATTERN.test(cleanUsername)) {
      setErrorMsg(
        lang === 'ur'
          ? 'یوزر نیم 3 سے 50 حروف کا ہونا چاہیے (انگریزی حروف، اعداد، _ . -)۔'
          : 'Username must be 3-50 characters using letters, numbers, and _ . - only.'
      );
      return;
    }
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
        username: cleanUsername,
        password,
        phone: phone.trim(),
      });
      setSuccessMsg(
        lang === 'ur'
          ? `رائیڈر "${name.trim()}" (@${cleanUsername}) کا اکاؤنٹ بن گیا! آپ کا ایڈمن لاگ ان برقرار ہے۔`
          : `Rider "${name.trim()}" (@${cleanUsername}) created! You remain logged in as Main Admin.`
      );
      setName('');
      setUsername('');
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

  const openEditModal = (rider: Rider) => {
    setEditingRider(rider);
    setEditName(rider.name);
    setEditUsername(rider.username || rider.email || '');
    setEditPhone(rider.phone || '');
    setEditPassword('');
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRider) return;
    setEditError(null);

    const cleanName = editName.trim();
    const cleanUname = editUsername.trim().toLowerCase();
    if (!cleanName) {
      setEditError(lang === 'ur' ? 'رائیڈر کا نام درج کریں۔' : 'Rider name is required.');
      return;
    }
    if (!USERNAME_PATTERN.test(cleanUname)) {
      setEditError(
        lang === 'ur'
          ? 'یوزر نیم 3 سے 50 حروف کا ہونا چاہیے (انگریزی حروف، اعداد، _ . -)۔'
          : 'Username must be 3-50 characters using letters, numbers, and _ . - only.'
      );
      return;
    }
    if (editPassword && editPassword.length < 6) {
      setEditError(
        lang === 'ur' ? 'نیا پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔' : 'New password must be at least 6 characters.'
      );
      return;
    }

    setSavingEdit(true);
    try {
      await updateRiderAccount(editingRider.uid, {
        name: cleanName,
        username: cleanUname,
        phone: editPhone.trim(),
        ...(editPassword ? { password: editPassword } : {}),
      });
      setSuccessMsg(
        lang === 'ur'
          ? `رائیڈر "${cleanName}" (@${cleanUname}) اپ ڈیٹ ہو گیا!`
          : `Rider "${cleanName}" (@${cleanUname}) updated successfully!`
      );
      setEditingRider(null);
      setEditPassword('');
      await onRefresh();
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : lang === 'ur'
          ? 'رائیڈر اپ ڈیٹ نہیں ہو سکا۔'
          : 'Failed to update rider.'
      );
    } finally {
      setSavingEdit(false);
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
            ? 'رائیڈرز صرف اپنے یوزر نیم (مثلاً ridertokra) اور الگ پاس ورڈ سے لاگ ان کرتے ہیں۔ فون نمبر صرف رابطے کے لیے اختیاری ہے۔'
            : 'Riders sign in using their unique Username (e.g. ridertokra) and their own password. Phone number is optional for delivery contact.'}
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
            type="text"
            required
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder={lang === 'ur' ? 'یوزر نیم (مثلاً ridertokra) *' : 'Username (e.g. ridertokra) *'}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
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
            placeholder={lang === 'ur' ? 'فون نمبر (03xx... اختیاری)' : 'Phone (03xx... optional)'}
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
                <div className="flex items-center gap-2">
                  <div className="text-sm font-bold text-[#1A201C]">{r.name}</div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      r.active ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {r.active ? (lang === 'ur' ? 'فعال' : 'Active') : lang === 'ur' ? 'معطل' : 'Disabled'}
                  </span>
                </div>
                <div className="text-xs text-[#5C665F] mt-0.5">
                  <span className="font-semibold text-stone-700">@{r.username || r.email}</span>
                  {r.phone ? ` · ${r.phone}` : ''}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(r)}
                  className="min-h-[38px] px-3 rounded-xl text-xs font-semibold border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5 text-stone-500" />
                  <span>{lang === 'ur' ? 'ترمیم / پاس ورڈ' : 'Edit / Password'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setErrorMsg(null);
                    try {
                      await toggleRiderActive(r.uid, !r.active);
                      await onRefresh();
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to update rider status.');
                    }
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
                    const confirmMsg =
                      lang === 'ur'
                        ? `کیا آپ واقعی "${r.name}" کا رائیڈر اکاؤنٹ ڈیلیٹ کرنا چاہتے ہیں؟`
                        : `Are you sure you want to delete rider "${r.name}"?`;
                    if (window.confirm(confirmMsg)) {
                      setErrorMsg(null);
                      try {
                        await deleteRiderProfile(r.uid);
                        await onRefresh();
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Failed to delete rider.');
                      }
                    }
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

      {/* Edit Rider / Reset Password Modal */}
      {editingRider && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2">
              <Key className="w-5 h-5 text-[#15803d]" />
              <h3 className="text-base font-bold text-[#1A201C]">
                {lang === 'ur' ? 'رائیڈر اکاؤنٹ میں ترمیم' : 'Edit Rider Account'}
              </h3>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {lang === 'ur' ? 'پورا نام *' : 'Full Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {lang === 'ur' ? 'یوزر نیم *' : 'Username *'}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {lang === 'ur' ? 'فون نمبر (اختیاری)' : 'Phone (Optional)'}
                </label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="03xx..."
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {lang === 'ur' ? 'نیا پاس ورڈ (تبدیل نہ کرنا ہو تو خالی چھوڑ دیں)' : 'New Password (leave blank to keep current)'}
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder={lang === 'ur' ? 'کم از کم 6 حروف' : 'Min 6 characters'}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {editError && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
                  {editError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingRider(null);
                    setEditPassword('');
                  }}
                  className="min-h-[40px] px-4 rounded-xl border border-stone-300 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                >
                  {lang === 'ur' ? 'منسوخ کریں' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="min-h-[40px] px-4 rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] disabled:opacity-60"
                >
                  {savingEdit
                    ? lang === 'ur'
                      ? 'محفوظ ہو رہا ہے...'
                      : 'Saving...'
                    : lang === 'ur'
                    ? 'تبدیلیاں محفوظ کریں'
                    : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
