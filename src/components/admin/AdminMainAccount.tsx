// v1 - Dedicated Main Admin Account Section (update username & password safely with current password verification)
import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, UserCog } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { fetchMainAdminAccount, updateMainAdminAccount } from '../../lib/apiService';

const USERNAME_PATTERN = /^[a-z0-9_.-]{3,50}$/;

export const AdminMainAccount: React.FC = () => {
  const { lang } = useLanguage();
  const { user, updateSessionFromAuth } = useAuth();

  const [currentUsername, setCurrentUsername] = useState<string>(user?.username || 'admintokra');
  const [newUsername, setNewUsername] = useState<string>(user?.username || 'admintokra');
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [sourceNote, setSourceNote] = useState<'d1' | 'env' | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const info = await fetchMainAdminAccount();
        if (!active) return;
        setCurrentUsername(info.username);
        setNewUsername(info.username);
        setSourceNote(info.source === 'env' ? 'env' : 'd1');
        setUpdatedAt(info.updatedAt);
      } catch {
        if (!active) return;
        const fallback = user?.username || 'admintokra';
        setCurrentUsername(fallback);
        setNewUsername(fallback);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [user?.username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const normalizedNext = newUsername.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(normalizedNext)) {
      setErrorMsg(
        lang === 'ur'
          ? 'یوزر نیم 3 سے 50 حروف پر مشتمل ہونا چاہیے (انگریزی حروف، اعداد، _ . -)۔'
          : 'Username must be 3-50 characters using letters, numbers, and _ . - only.'
      );
      return;
    }

    if (!currentPassword) {
      setErrorMsg(
        lang === 'ur'
          ? 'تبدیلی محفوظ کرنے کے لیے موجودہ پاس ورڈ درج کرنا ضروری ہے۔'
          : 'Current password is required to save changes.'
      );
      return;
    }

    if (newPassword && newPassword.length < 6) {
      setErrorMsg(
        lang === 'ur'
          ? 'نیا پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔'
          : 'New password must be at least 6 characters.'
      );
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setErrorMsg(
        lang === 'ur'
          ? 'نیا پاس ورڈ اور تصدیقی پاس ورڈ آپس میں مطابقت نہیں رکھتے۔'
          : 'New password and confirmation do not match.'
      );
      return;
    }

    if (normalizedNext === currentUsername && !newPassword) {
      setErrorMsg(
        lang === 'ur'
          ? 'محفوظ کرنے کے لیے یوزر نیم تبدیل کریں یا نیا پاس ورڈ درج کریں۔'
          : 'Please change the username or enter a new password to save.'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await updateMainAdminAccount({
        currentPassword,
        newUsername: normalizedNext,
        ...(newPassword ? { newPassword } : {}),
      });
      updateSessionFromAuth({ token: res.token, user: res.user });
      setCurrentUsername(res.user.username);
      setNewUsername(res.user.username);
      setSourceNote('d1');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSuccessMsg(
        lang === 'ur'
          ? `مین ایڈمن اکاؤنٹ (@${res.user.username}) کامیابی سے اپ ڈیٹ ہو گیا! آپ کا سیشن فعال ہے۔`
          : `Main Admin account updated (@${res.user.username})! Your session remains active.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const lower = msg.toLowerCase();
      if (lower.includes('current password is incorrect')) {
        setErrorMsg(
          lang === 'ur' ? 'موجودہ پاس ورڈ غلط ہے۔' : 'Current password is incorrect.'
        );
      } else if (lower.includes('already used')) {
        setErrorMsg(
          lang === 'ur'
            ? 'یہ یوزر نیم پہلے ہی کسی دوسرے اکاؤنٹ کے زیرِ استعمال ہے۔'
            : 'This username is already used by another account.'
        );
      } else {
        setErrorMsg(
          msg || (lang === 'ur' ? 'اکاؤنٹ اپ ڈیٹ نہیں ہو سکا۔' : 'Failed to update Main Admin account.')
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <div className="flex items-center gap-2">
          <UserCog className="w-5 h-5 text-[#15803d]" />
          <h2 className="text-xl font-extrabold text-[#1A201C]">
            {lang === 'ur' ? 'مین ایڈمن اکاؤنٹ' : 'Main Admin Account'}
          </h2>
        </div>
        <p className="text-xs text-[#5C665F] mt-1">
          {lang === 'ur'
            ? 'اپنا مین ایڈمن لاگ ان یوزر نیم (مثلاً admintokra) اور پاس ورڈ تبدیل کریں۔ محفوظ کرنے کے لیے موجودہ پاس ورڈ کی تصدیق لازمی ہے۔'
            : 'Update your Main Admin login username (e.g. admintokra) and password. Current password verification is required before saving changes.'}
        </p>
      </div>

      {/* Current Account Summary */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#15803d] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[#5C665F]">
              {lang === 'ur' ? 'فعال مین ایڈمن یوزر نیم' : 'Active Main Admin Username'}
            </div>
            <div className="text-sm font-extrabold text-[#1A201C]">
              @{loading ? '...' : currentUsername}
            </div>
          </div>
        </div>
        <div className="text-xs text-[#5C665F]">
          {sourceNote === 'env'
            ? lang === 'ur'
              ? 'ڈیفالٹ سیٹ اپ · تبدیلی کے بعد D1 میں محفوظ ہو جائے گا'
              : 'Env bootstrap · saving stores hashed credentials in D1'
            : updatedAt
            ? `${lang === 'ur' ? 'آخری تبدیلی:' : 'Last updated:'} ${updatedAt}`
            : lang === 'ur'
            ? 'D1 میں محفوظ'
            : 'Stored in D1'}
        </div>
      </div>

      {/* Update Form */}
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-4 shadow-sm">
        <div>
          <label htmlFor="main-admin-username" className="block text-xs font-semibold text-[#5C665F] mb-1">
            {lang === 'ur' ? 'لاگ ان یوزر نیم *' : 'Login Username *'}
          </label>
          <input
            id="main-admin-username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            required
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            placeholder="admintokra"
            className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
          />
          <p className="text-[11px] text-[#5C665F] mt-1">
            {lang === 'ur'
              ? 'بڑے یا چھوٹے حروف سے فرق نہیں پڑتا (خودکار چھوٹے حروف میں محفوظ ہوگا)۔'
              : 'Trimmed and case-insensitive (letters, numbers, _, ., - only).'}
          </p>
        </div>

        <div className="pt-2 border-t border-stone-100">
          <label htmlFor="main-admin-current-pass" className="block text-xs font-semibold text-[#1A201C] mb-1">
            {lang === 'ur' ? 'موجودہ پاس ورڈ (لازمی) *' : 'Current Password (Required) *'}
          </label>
          <input
            id="main-admin-current-pass"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder={lang === 'ur' ? 'تصدیق کے لیے موجودہ پاس ورڈ لکھیں' : 'Enter current password to authorize changes'}
            className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="main-admin-new-pass" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'نیا پاس ورڈ (اختیاری)' : 'New Password (Optional)'}
            </label>
            <input
              id="main-admin-new-pass"
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={lang === 'ur' ? 'کم از کم 6 حروف' : 'Min 6 characters'}
              className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
            />
          </div>

          <div>
            <label htmlFor="main-admin-confirm-pass" className="block text-xs font-semibold text-[#5C665F] mb-1">
              {lang === 'ur' ? 'نئے پاس ورڈ کی تصدیق' : 'Confirm New Password'}
            </label>
            <input
              id="main-admin-confirm-pass"
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder={lang === 'ur' ? 'نیا پاس ورڈ دوبارہ لکھیں' : 'Re-enter new password'}
              className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">{errorMsg}</div>
        )}
        {successMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-[#15803d] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={saving || loading}
          className="min-h-[44px] px-5 rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] inline-flex items-center gap-2 disabled:opacity-60 transition"
        >
          <KeyRound className="w-4 h-4" />
          <span>
            {saving
              ? lang === 'ur'
                ? 'محفوظ ہو رہا ہے...'
                : 'Updating Account...'
              : lang === 'ur'
              ? 'مین ایڈمن اکاؤنٹ اپ ڈیٹ کریں'
              : 'Save Main Admin Account'}
          </span>
        </button>
      </form>
    </div>
  );
};
