// v3
import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';

interface LoginPageProps {
  onBackToShop: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onBackToShop }) => {
  const { t, lang } = useLanguage();
  const {
    adminConfigured,
    sessionExpiredNotice,
    dismissSessionExpiredNotice,
    signIn,
    claimAdmin,
    ensureAuthStatusChecked,
  } = useAuth();

  useEffect(() => {
    void ensureAuthStatusChecked();
  }, [ensureAuthStatusChecked]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    dismissSessionExpiredNotice();
    if (!email.trim() || !password) {
      setErrorMsg(
        lang === 'ur' ? 'ای میل اور پاس ورڈ دونوں درج کریں۔' : 'Please enter both email and password.'
      );
      return;
    }
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('invalid email or password')) {
        setErrorMsg(lang === 'ur' ? 'ای میل یا پاس ورڈ غلط ہے۔' : 'Invalid email or password.');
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
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg(lang === 'ur' ? 'درست ای میل درج کریں۔' : 'Please enter a valid admin email.');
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
      await claimAdmin(email, password);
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
                {lang === 'ur' ? 'ایڈمن اکاؤنٹ سیٹ اپ' : 'First-Time Admin Setup'}
              </h1>
              <p className="text-sm text-[#5C665F]">
                {lang === 'ur'
                  ? 'ڈیٹا بیس محفوظ کرنے کے لیے اپنا ایڈمن ای میل اور پاس ورڈ سیٹ کریں۔'
                  : 'Create the primary Admin email & password for your D1 database.'}
              </p>
            </div>

            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div>
                <label htmlFor="setup-email" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {t.email}
                </label>
                <input
                  id="setup-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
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
                    : 'Saving Admin...'
                  : lang === 'ur'
                  ? 'ایڈمن اکاؤنٹ بنائیں'
                  : 'Claim Admin Access'}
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
                <label htmlFor="staff-email" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  {lang === 'ur' ? 'ای میل، یوزر نیم یا فون نمبر' : 'Email, Username or Phone'}
                </label>
                <input
                  id="staff-email"
                  type="text"
                  autoComplete="username"
                  required
                  placeholder={lang === 'ur' ? 'admin@tazasabzi.pk یا یوزر نیم' : 'admin@tazasabzi.pk or username'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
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
