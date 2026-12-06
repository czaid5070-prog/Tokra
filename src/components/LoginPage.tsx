// v4 - Clean Username + Password Login for Main Admin, Sub-Admin & Riders
import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';

interface LoginPageProps {
  onBackToShop: () => void;
}

const USERNAME_PATTERN = /^[a-z0-9_.-]{3,50}$/;

export const LoginPage: React.FC<LoginPageProps> = ({ onBackToShop }) => {
  const { t, lang } = useLanguage();
  const {
    adminConfigured,
    defaultAdminUsername,
    sessionExpiredNotice,
    dismissSessionExpiredNotice,
    signIn,
    claimAdmin,
    ensureAuthStatusChecked,
  } = useAuth();

  useEffect(() => {
    void ensureAuthStatusChecked();
  }, [ensureAuthStatusChecked]);

  const [username, setUsername] = useState('');
  const [setupUsername, setSetupUsername] = useState('admintokra');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!adminConfigured && defaultAdminUsername) {
      setSetupUsername(defaultAdminUsername);
    }
  }, [adminConfigured, defaultAdminUsername]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    dismissSessionExpiredNotice();
    const normalized = username.trim().toLowerCase();
    if (!normalized || !password) {
      setErrorMsg(
        lang === 'ur'
          ? 'یوزر نیم اور پاس ورڈ دونوں درج کریں۔'
          : 'Please enter both username and password.'
      );
      return;
    }
    setBusy(true);
    try {
      await signIn(normalized, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const lower = msg.toLowerCase();
      if (lower.includes('invalid username or password') || lower.includes('invalid email or password')) {
        setErrorMsg(
          lang === 'ur' ? 'یوزر نیم یا پاس ورڈ غلط ہے۔' : 'Invalid username or password.'
        );
      } else if (lower.includes('too many failed login attempts')) {
        setErrorMsg(
          lang === 'ur'
            ? 'اس اکاؤنٹ پر بہت زیادہ ناکام کوششیں کی گئیں۔ براہِ کرم 15 منٹ بعد دوبارہ کوشش کریں۔'
            : 'Too many failed login attempts for this account. Please wait 15 minutes.'
        );
      } else if (lower.includes('disabled by admin')) {
        setErrorMsg(
          lang === 'ur'
            ? 'آپ کا اکاؤنٹ ایڈمن کی جانب سے معطل کر دیا گیا ہے۔'
            : msg
        );
      } else {
        setErrorMsg(msg || (lang === 'ur' ? 'لاگ ان نہیں ہو سکا۔' : 'Sign-in failed.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const normalized = setupUsername.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(normalized)) {
      setErrorMsg(
        lang === 'ur'
          ? 'درست یوزر نیم درج کریں (کم از کم 3 حروف: انگریزی حروف، اعداد، _ . -)۔'
          : 'Please enter a valid username (3-50 lowercase letters, numbers, or _ . -).'
      );
      return;
    }
    if (password.length < 6) {
      setErrorMsg(
        lang === 'ur' ? 'پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔' : 'Password must be at least 6 characters.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg(lang === 'ur' ? 'پاس ورڈ آپس میں مطابقت نہیں رکھتے۔' : 'Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await claimAdmin(normalized, password);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'ur'
          ? 'ایڈمن اکاؤنٹ سیٹ اپ نہیں ہو سکا۔'
          : 'Could not set up admin account.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-10 px-4">
      <button
        type="button"
        onClick={onBackToShop}
        className="inline-flex items-center gap-2 text-sm font-semibold text-[#5C665F] hover:text-[#1A201C] mb-5 min-h-[40px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{t.backToShop}</span>
      </button>

      <div className="bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6">
        {!adminConfigured ? (
          <>
            <div className="space-y-1.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-[#15803d] flex items-center justify-center mb-3">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h1 className="text-2xl font-extrabold text-[#1A201C]">
                {lang === 'ur' ? 'مین ایڈمن اکاؤنٹ سیٹ اپ' : 'First-Time Main Admin Setup'}
              </h1>
              <p className="text-sm text-[#5C665F]">
                {lang === 'ur'
                  ? 'ڈیٹا بیس محفوظ کرنے کے لیے اپنا مین ایڈمن یوزر نیم اور پاس ورڈ سیٹ کریں۔'
                  : 'Create the primary Main Admin username & password for your D1 database.'}
              </p>
            </div>

            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div>
                <label htmlFor="setup-username" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {t.username}
                </label>
                <input
                  id="setup-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  placeholder="admintokra"
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                />
              </div>

              <div>
                <label htmlFor="setup-password" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {t.password} {lang === 'ur' ? '(کم از کم 6 حروف)' : '(6+ chars)'}
                </label>
                <input
                  id="setup-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                />
              </div>

              <div>
                <label htmlFor="setup-confirm" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {lang === 'ur' ? 'پاس ورڈ کی تصدیق کریں' : 'Confirm Password'}
                </label>
                <input
                  id="setup-confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">{errorMsg}</div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
              >
                {busy
                  ? lang === 'ur'
                    ? 'سیٹ اپ ہو رہا ہے...'
                    : 'Saving Main Admin...'
                  : lang === 'ur'
                  ? 'مین ایڈمن اکاؤنٹ بنائیں'
                  : 'Create Main Admin Account'}
              </button>
            </form>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-[#15803d] flex items-center justify-center mb-3">
                <KeyRound className="w-5 h-5" />
              </div>
              <h1 className="text-2xl font-extrabold text-[#1A201C]">{t.loginTitle}</h1>
              <p className="text-sm text-[#5C665F]">{t.loginSubtitle}</p>
            </div>

            {sessionExpiredNotice && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-medium text-amber-900">
                {lang === 'ur'
                  ? '1 گھنٹہ غیر فعال رہنے کی وجہ سے آپ کا سیشن ختم ہو گیا ہے۔ براہِ کرم دوبارہ لاگ ان کریں۔'
                  : 'Your session expired after 1 hour of inactivity. Please sign in again.'}
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="staff-username" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {t.username}
                </label>
                <input
                  id="staff-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  placeholder={lang === 'ur' ? 'admintokra / subadmintokra / ridertokra' : 'admintokra / subadmintokra / ridertokra'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                />
              </div>

              <div>
                <label htmlFor="staff-password" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {t.password}
                </label>
                <input
                  id="staff-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">{errorMsg}</div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
              >
                {busy ? (lang === 'ur' ? 'لاگ ان ہو رہا ہے...' : 'Signing In...') : t.signIn}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
