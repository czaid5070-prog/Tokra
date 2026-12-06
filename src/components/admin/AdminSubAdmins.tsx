// v1 - Bilingual Admin Sub-Admins / Staff Management (English + Urdu)
import React, { useState } from 'react';
import { Key, Shield, Trash2, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  createSubAdminAccount,
  deleteSubAdminAccount,
  resetSubAdminPassword,
  toggleSubAdminActive,
} from '../../lib/apiService';
import type { SubAdmin } from '../../types';

interface AdminSubAdminsProps {
  subAdmins: SubAdmin[];
  onRefresh: () => Promise<void>;
}

export const AdminSubAdmins: React.FC<AdminSubAdminsProps> = ({ subAdmins, onRefresh }) => {
  const { lang } = useLanguage();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Reset password modal state
  const [resetModalUser, setResetModalUser] = useState<SubAdmin | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const handleAddSubAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanUsername = username.trim().toLowerCase();

    if (cleanUsername.length < 3) {
      setErrorMsg(
        lang === 'ur'
          ? 'صارف کا نام (یوزر نیم) کم از کم 3 حروف کا ہونا چاہیے۔'
          : 'Username must be at least 3 characters.'
      );
      return;
    }
    if (!/^[a-z0-9_.-]+$/.test(cleanUsername)) {
      setErrorMsg(
        lang === 'ur'
          ? 'یوزر نیم میں صرف انگریزی حروف، اعداد اور _ . - استعمال کیے جا سکتے ہیں۔'
          : 'Username can only contain letters, numbers, and _ . -'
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
      await createSubAdminAccount({
        name: name.trim(),
        username: cleanUsername,
        password,
        phone: phone.trim(),
      });
      setSuccessMsg(
        lang === 'ur'
          ? `سب ایڈمن "${name.trim()}" کا اکاؤنٹ کامیابی سے بن گیا!`
          : `Sub-Admin "${name.trim()}" created successfully!`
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
          ? 'سب ایڈمن اکاؤنٹ بنانے میں خرابی پیش آگئی۔'
          : 'Failed to create sub-admin.';
      setErrorMsg(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetModalUser) return;
    setResetError(null);

    if (newPassword.length < 6) {
      setResetError(
        lang === 'ur' ? 'پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔' : 'Password must be at least 6 characters.'
      );
      return;
    }

    setResetting(true);
    try {
      await resetSubAdminPassword(resetModalUser.uid, newPassword);
      setSuccessMsg(
        lang === 'ur'
          ? `"${resetModalUser.name}" کا پاس ورڈ کامیابی سے تبدیل ہو گیا!`
          : `Password for "${resetModalUser.name}" updated successfully!`
      );
      setResetModalUser(null);
      setNewPassword('');
      await onRefresh();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : lang === 'ur'
          ? 'پاس ورڈ تبدیل نہیں ہو سکا۔'
          : 'Failed to reset password.';
      setResetError(msg);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#15803d]" />
          <h2 className="text-xl font-extrabold text-[#1A201C]">
            {lang === 'ur' ? 'سب ایڈمن / اسٹاف اکاؤنٹس' : 'Sub-Admins / Staff Accounts'}
          </h2>
        </div>
        <p className="text-xs text-[#5C665F] mt-1">
          {lang === 'ur'
            ? 'سب ایڈمن صرف آرڈرز اور آئٹمز کی قیمتیں اپ ڈیٹ کر سکتے ہیں۔ مالیاتی اعداد و شمار اور آن لائن ادائیگی کی تصدیق ان سے پوشیدہ رہتی ہے۔'
            : 'Sub-admins can only view orders and update item rates/stock. Financial summaries and online payment verification are strictly restricted to Main Admin.'}
        </p>
      </div>

      {/* Add Sub-Admin Form */}
      <form onSubmit={handleAddSubAdmin} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
        <h3 className="text-sm font-bold text-[#1A201C] flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-[#15803d]" />
          <span>{lang === 'ur' ? 'نیا سب ایڈمن شامل کریں' : 'Add New Sub-Admin / Staff'}</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            placeholder={lang === 'ur' ? 'اسٹاف کا پورا نام *' : 'Staff Full Name *'}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <input
            type="text"
            required
            placeholder={lang === 'ur' ? 'یوزر نیم (لاگ ان کے لیے) *' : 'Username (for login) *'}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder={lang === 'ur' ? 'پاس ورڈ (کم از کم 6 حروف) *' : 'Password (6+ chars) *'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <input
            type="tel"
            placeholder={lang === 'ur' ? 'فون نمبر (03xx... اختیاری)' : 'Phone (03xx... optional)'}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">{errorMsg}</div>
        )}
        {successMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-[#15803d]">
            {successMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={creating}
          className="min-h-[44px] px-5 rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] disabled:opacity-60 transition-colors"
        >
          {creating
            ? lang === 'ur'
              ? 'اکاؤنٹ بنایا جا رہا ہے...'
              : 'Creating Sub-Admin...'
            : lang === 'ur'
            ? 'سب ایڈمن اکاؤنٹ بنائیں'
            : 'Create Sub-Admin Account'}
        </button>
      </form>

      {/* Sub-Admins List */}
      <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100 shadow-sm overflow-hidden">
        {subAdmins.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5C665F]">
            {lang === 'ur' ? 'ابھی کوئی سب ایڈمن شامل نہیں کیا گیا۔' : 'No sub-admins added yet.'}
          </div>
        ) : (
          subAdmins.map((sa) => (
            <div key={sa.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <div className="text-sm font-bold text-[#1A201C]">{sa.name}</div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      sa.active ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {sa.active ? (lang === 'ur' ? 'فعال' : 'Active') : lang === 'ur' ? 'معطل' : 'Disabled'}
                  </span>
                </div>
                <div className="text-xs text-[#5C665F] mt-0.5">
                  <span className="font-medium text-stone-700">@{sa.username}</span>
                  {sa.phone ? ` · ${sa.phone}` : ''}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* Reset Password Button */}
                <button
                  type="button"
                  onClick={() => {
                    setResetModalUser(sa);
                    setNewPassword('');
                    setResetError(null);
                  }}
                  className="min-h-[38px] px-3 rounded-xl text-xs font-semibold border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 flex items-center gap-1.5 transition-colors"
                >
                  <Key className="w-3.5 h-3.5 text-stone-500" />
                  <span>{lang === 'ur' ? 'پاس ورڈ بدلیں' : 'Reset Password'}</span>
                </button>

                {/* Toggle Active Button */}
                <button
                  type="button"
                  onClick={async () => {
                    await toggleSubAdminActive(sa.uid, !sa.active);
                    await onRefresh();
                  }}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                    sa.active
                      ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-emerald-200 bg-emerald-50 text-[#15803d] hover:bg-emerald-100'
                  }`}
                >
                  {sa.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                  <span>
                    {sa.active
                      ? lang === 'ur'
                        ? 'معطل کریں'
                        : 'Disable'
                      : lang === 'ur'
                      ? 'فعال کریں'
                      : 'Enable'}
                  </span>
                </button>

                {/* Delete Button */}
                <button
                  type="button"
                  aria-label={`Remove ${sa.name}`}
                  onClick={async () => {
                    const confirmMsg =
                      lang === 'ur'
                        ? `کیا آپ واقعی "${sa.name}" کا سب ایڈمن اکاؤنٹ ڈیلیٹ کرنا چاہتے ہیں؟`
                        : `Are you sure you want to delete sub-admin account "${sa.name}"?`;
                    if (window.confirm(confirmMsg)) {
                      await deleteSubAdminAccount(sa.uid);
                      await onRefresh();
                    }
                  }}
                  className="p-2 rounded-xl text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Reset Password Modal */}
      {resetModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2">
              <Key className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-bold text-[#1A201C]">
                {lang === 'ur' ? 'پاس ورڈ ری سیٹ کریں' : 'Reset Sub-Admin Password'}
              </h3>
            </div>
            <p className="text-xs text-[#5C665F]">
              {lang === 'ur'
                ? `"${resetModalUser.name}" (@${resetModalUser.username}) کے لیے نیا پاس ورڈ درج کریں۔`
                : `Enter a new password for "${resetModalUser.name}" (@${resetModalUser.username}).`}
            </p>

            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              <input
                type="password"
                required
                minLength={6}
                placeholder={lang === 'ur' ? 'نیا پاس ورڈ (کم از کم 6 حروف)' : 'New password (min 6 characters)'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />

              {resetError && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
                  {resetError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setResetModalUser(null);
                    setNewPassword('');
                  }}
                  className="min-h-[40px] px-4 rounded-xl border border-stone-300 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                >
                  {lang === 'ur' ? 'منسوخ کریں' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="min-h-[40px] px-4 rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] disabled:opacity-60"
                >
                  {resetting
                    ? lang === 'ur'
                      ? 'محفوظ ہو رہا ہے...'
                      : 'Saving...'
                    : lang === 'ur'
                    ? 'پاس ورڈ تبدیل کریں'
                    : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
