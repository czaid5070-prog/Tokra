// v2 - Dedicated Main Admin Account Section with 8 One-Time Recovery Codes Display on Password Change
import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, KeyRound, ShieldAlert, ShieldCheck, UserCog } from 'lucide-react';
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
  const [recoveryCodesRemaining, setRecoveryCodesRemaining] = useState<number>(0);
  const [recoverySecretEnabled, setRecoverySecretEnabled] = useState<boolean>(false);
  const [newRecoveryCodes, setNewRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState<boolean>(false);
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
        setRecoveryCodesRemaining(info.recoveryCodesRemaining ?? 0);
        setRecoverySecretEnabled(Boolean(info.recoverySecretEnabled));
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

  const handleCopyRecoveryCodes = async (codes: string[]) => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopiedCodes(true);
      window.setTimeout(() => setCopiedCodes(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setCopiedCodes(false);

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
      if (res.recoveryCodes && res.recoveryCodes.length > 0) {
        setNewRecoveryCodes(res.recoveryCodes);
        setRecoveryCodesRemaining(res.recoveryCodes.length);
      }
      setSuccessMsg(
        lang === 'ur'
          ? `مین ایڈمن اکاؤنٹ (@${res.user.username}) کامیابی سے اپ ڈیٹ ہو گیا! آپ کا سیشن فعال ہے۔`
          : `Main Admin account updated (@${res.user.username})! Your session remains active.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const lower = msg.toLowerCase();
      if (lower.includes('current password is incorrect')) {
        setErrorMsg(lang === 'ur' ? 'موجودہ پاس ورڈ غلط ہے۔' : 'Current password is incorrect.');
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
            {lang === 'ur' ? 'مین ایڈمن اکاؤنٹ اور ریکوری کوڈز' : 'Main Admin Account & Recovery Codes'}
          </h2>
        </div>
        <p className="text-xs text-[#5C665F] mt-1">
          {lang === 'ur'
            ? 'اپنا مین ایڈمن یوزر نیم اور پاس ورڈ تبدیل کریں۔ جب بھی آپ پاس ورڈ تبدیل کریں گے، 8 نئے ایک مرتبہ استعمال ہونے والے ریکوری کوڈز تیار ہوں گے۔'
            : 'Update your Main Admin username and password. Whenever you change your password, 8 new one-time recovery codes are generated and shown once.'}
        </p>
      </div>

      {/* Current Account & Recovery Summary */}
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
        <div className="text-end text-xs text-[#5C665F] space-y-0.5">
          <div className="font-bold text-[#1A201C]">
            {lang === 'ur'
              ? `باقی ریکوری کوڈز: ${recoveryCodesRemaining}`
              : `Unused Recovery Codes: ${recoveryCodesRemaining}`}
          </div>
          <div>
            {recoverySecretEnabled
              ? lang === 'ur'
                ? 'اضافی ریکوری سیکرٹ فعال ہے'
                : 'Extra Recovery Secret Active'
              : sourceNote === 'env'
              ? lang === 'ur'
                ? 'ڈیفالٹ سیٹ اپ'
                : 'Env bootstrap'
              : updatedAt
              ? `${lang === 'ur' ? 'آخری تبدیلی:' : 'Updated:'} ${updatedAt.slice(0, 10)}`
              : 'D1 Secured'}
          </div>
        </div>
      </div>

      {/* One-Time Recovery Codes Display Box (Shown Once after Password Change) */}
      {newRecoveryCodes && newRecoveryCodes.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-5 space-y-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-amber-950">
                {lang === 'ur'
                  ? 'اپنے 8 نئے ریکوری کوڈز ابھی محفوظ کریں (یہ صرف ایک بار دکھائے جاتے ہیں)'
                  : 'Save Your 8 One-Time Recovery Codes Now (Shown Only Once)'}
              </h3>
              <p className="text-xs text-amber-900 mt-0.5">
                {lang === 'ur'
                  ? 'ان کوڈز کو کاپی کر کے کسی محفوظ جگہ پر رکھ لیں۔ پاس ورڈ بھول جانے پر ہر کوڈ ایک بار استعمال ہو سکتا ہے۔'
                  : 'Copy and store these codes safely offline. Each code can be used once to recover your admin password and is stored hashed in D1.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {newRecoveryCodes.map((code) => (
              <div
                key={code}
                className="rounded-xl bg-white border border-amber-200 px-3 py-2.5 text-center font-mono text-xs font-extrabold text-[#1A201C] select-all"
              >
                {code}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopyRecoveryCodes(newRecoveryCodes)}
              className="min-h-[42px] px-4 rounded-xl bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-amber-800"
            >
              {copiedCodes ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>
                {copiedCodes
                  ? lang === 'ur'
                    ? 'کاپی ہو گئے!'
                    : 'Copied All 8 Codes!'
                  : lang === 'ur'
                  ? 'تمام 8 کوڈز کاپی کریں'
                  : 'Copy All 8 Codes'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setNewRecoveryCodes(null)}
              className="min-h-[42px] px-4 rounded-xl border border-amber-300 bg-white text-amber-950 text-xs font-bold hover:bg-amber-100"
            >
              {lang === 'ur' ? 'میں نے کوڈز محفوظ کر لیے ہیں' : 'I Have Saved These Codes'}
            </button>
          </div>
        </div>
      )}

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
