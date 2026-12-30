// v5 - Flat open-layout Auth & 3-Option Account Recovery (No boxed cards, English-only)
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  forgotChangePassword,
  forgotPassword,
  resetPasswordWithOtp,
} from '../lib/apiService';
import { normalizePakistaniPhone } from '../utils/calculations';
import { getTurnstileSiteKey, TurnstileWidget } from './TurnstileWidget';

interface LoginPageProps {
  onBackToShop: () => void;
  whatsappNumber?: string;
}

type AuthMode =
  | 'login'
  | 'register'
  | 'forgot_hub'
  | 'forgot_change'
  | 'forgot_user_phone'
  | 'forgot_user_otp'
  | 'forgot_email_phone'
  | 'forgot_email_otp';

const USERNAME_PATTERN = /^[a-z0-9_.-]{3,50}$/;

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  autoComplete?: string;
  required?: boolean;
  minLength?: number;
  placeholder?: string;
}

const PasswordField: React.FC<PasswordFieldProps> = ({
  id,
  label,
  value,
  onChange,
  autoComplete,
  required,
  minLength,
  placeholder,
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-[#4A554E] mb-1.5">
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-h-[44px] rounded-xl border border-[#DDD5C7] bg-[#FDFCF9] px-3.5 pe-11 py-2.5 text-sm text-[#1E2420] placeholder:text-[#8A918B] focus:border-[#2E7D32] focus:bg-[#FFFFFF] focus:outline-none transition-colors"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute end-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-[#5B635D] hover:text-[#1E2420] hover:bg-[#F3EFE6] transition-colors"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};

export const LoginPage: React.FC<LoginPageProps> = ({ onBackToShop }) => {
  const {
    adminConfigured,
    sessionExpiredNotice,
    dismissSessionExpiredNotice,
    signIn,
    signUpCustomer,
    claimAdmin,
    ensureAuthStatusChecked,
  } = useAuth();

  useEffect(() => {
    void ensureAuthStatusChecked();
  }, [ensureAuthStatusChecked]);

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupUsername, setSetupUsername] = useState('admintokra');
  const [setupSecret, setSetupSecret] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Customer registration fields (email, username, phone, password ALL required)
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Option 1: Change Password with Old Password
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotOldPassword, setForgotOldPassword] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');

  // Option 2: Reset Password (Username + Registered Phone -> Brevo OTP)
  const [opt2Username, setOpt2Username] = useState('');
  const [opt2Phone, setOpt2Phone] = useState('');
  const [opt2Otp, setOpt2Otp] = useState('');
  const [opt2NewPassword, setOpt2NewPassword] = useState('');
  const [opt2ConfirmPassword, setOpt2ConfirmPassword] = useState('');

  // Option 3: Forgot Username & Password (Registered Email + Registered Phone -> Brevo OTP)
  const [opt3Email, setOpt3Email] = useState('');
  const [opt3Phone, setOpt3Phone] = useState('');
  const [opt3Otp, setOpt3Otp] = useState('');
  const [opt3NewUsername, setOpt3NewUsername] = useState('');
  const [opt3NewPassword, setOpt3NewPassword] = useState('');
  const [opt3ConfirmPassword, setOpt3ConfirmPassword] = useState('');

  // First-time setup recovery codes display
  const [rotatedCodes, setRotatedCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setSuccessMsg(null);
    setRotatedCodes(null);
    setCopiedCodes(false);
    setTurnstileToken('');
    setTurnstileResetKey((k) => k + 1);
  };

  const handleCopyCodes = async (codes: string[]) => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopiedCodes(true);
      window.setTimeout(() => setCopiedCodes(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    dismissSessionExpiredNotice();
    const normalized = username.trim().toLowerCase();
    if (!normalized || !password) {
      setErrorMsg('Please enter both username and password.');
      return;
    }
    if (getTurnstileSiteKey() && !turnstileToken) {
      setErrorMsg('Please complete the security verification check.');
      return;
    }
    setBusy(true);
    try {
      await signIn(normalized, password, turnstileToken || undefined);
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      const msg = err instanceof Error ? err.message : '';
      const lower = msg.toLowerCase();
      if (lower.includes('invalid username or password') || lower.includes('invalid email or password')) {
        setErrorMsg('Invalid username or password.');
      } else if (lower.includes('too many failed login attempts')) {
        setErrorMsg('Too many failed login attempts. Please wait 15 minutes.');
      } else {
        setErrorMsg(msg || 'Sign-in failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const normalized = regUsername.trim().toLowerCase();
    const phoneNorm = normalizePakistaniPhone(regPhone);
    if (!USERNAME_PATTERN.test(normalized)) {
      setErrorMsg('Username must be 3-50 characters (lowercase letters, numbers, _ . -).');
      return;
    }
    if (!regEmail.trim() || !regEmail.includes('@')) {
      setErrorMsg('A valid email address is required.');
      return;
    }
    if (!/^03\d{9}$/.test(phoneNorm)) {
      setErrorMsg('Please enter a valid 11-digit Pakistani mobile number (e.g. 03001234567 or +923001234567).');
      return;
    }
    if (regPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (getTurnstileSiteKey() && !turnstileToken) {
      setErrorMsg('Please complete the security verification check.');
      return;
    }
    setBusy(true);
    try {
      await signUpCustomer({
        name: regName.trim(),
        username: normalized,
        email: regEmail.trim().toLowerCase(),
        phone: phoneNorm,
        password: regPassword,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setErrorMsg(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  // Option 1: Change Password with Old Password
  const handleForgotChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const uname = forgotUsername.trim().toLowerCase();
    if (!uname) {
      setErrorMsg('Please enter your username.');
      return;
    }
    if (!forgotOldPassword) {
      setErrorMsg('Please enter your old password.');
      return;
    }
    if (!forgotNewPassword || forgotNewPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    if (getTurnstileSiteKey() && !turnstileToken) {
      setErrorMsg('Please complete the security verification check.');
      return;
    }
    setBusy(true);
    try {
      const res = await forgotChangePassword({
        username: uname,
        oldPassword: forgotOldPassword,
        newPassword: forgotNewPassword,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      setForgotOldPassword('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setUsername(res.username || uname);
      setPassword('');
      switchMode('login');
      setSuccessMsg('Password updated successfully! Please sign in with your new password.');
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setErrorMsg(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  // Option 2 Step 1: Username + Registered Phone -> send Brevo OTP to registered email
  const handleOpt2SendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const uname = opt2Username.trim().toLowerCase();
    const phoneNorm = normalizePakistaniPhone(opt2Phone);
    if (!uname) {
      setErrorMsg('Please enter your username.');
      return;
    }
    if (!/^03\d{9}$/.test(phoneNorm)) {
      setErrorMsg('Please enter a valid 11-digit Pakistani mobile number (e.g. 03001234567).');
      return;
    }
    if (getTurnstileSiteKey() && !turnstileToken) {
      setErrorMsg('Please complete the security verification check.');
      return;
    }
    setBusy(true);
    try {
      const res = await forgotPassword({
        mode: 'username_phone',
        username: uname,
        phone: phoneNorm,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      setOpt2Username(uname);
      setOpt2Phone(phoneNorm);
      setOpt2Otp('');
      setOpt2NewPassword('');
      setOpt2ConfirmPassword('');
      setMode('forgot_user_otp');
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setSuccessMsg(
        res.message ||
          'If an account with those details exists, a 6-digit verification code has been sent to its registered email.'
      );
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setErrorMsg(err instanceof Error ? err.message : 'Could not send verification code.');
    } finally {
      setBusy(false);
    }
  };

  // Option 2 Step 2: Verify OTP & set new password
  const handleOpt2ResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const otpClean = opt2Otp.replace(/\D/g, '').trim();
    if (!/^\d{6}$/.test(otpClean)) {
      setErrorMsg('Please enter the 6-digit verification code.');
      return;
    }
    if (opt2NewPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }
    if (opt2NewPassword !== opt2ConfirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await resetPasswordWithOtp({
        mode: 'username_phone',
        username: opt2Username,
        phone: opt2Phone,
        otp: otpClean,
        newPassword: opt2NewPassword,
      });
      setOpt2Otp('');
      setOpt2NewPassword('');
      setOpt2ConfirmPassword('');
      setUsername(opt2Username);
      setPassword('');
      setMode('login');
      setSuccessMsg('Password reset successfully! Please sign in with your new password.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid or expired verification code.');
    } finally {
      setBusy(false);
    }
  };

  // Option 3 Step 1: Registered Email + Registered Phone -> send Brevo OTP
  const handleOpt3SendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const emailClean = opt3Email.trim().toLowerCase();
    const phoneNorm = normalizePakistaniPhone(opt3Phone);
    if (!emailClean || !emailClean.includes('@')) {
      setErrorMsg('Please enter your registered email address.');
      return;
    }
    if (!/^03\d{9}$/.test(phoneNorm)) {
      setErrorMsg('Please enter a valid 11-digit Pakistani mobile number (e.g. 03001234567).');
      return;
    }
    if (getTurnstileSiteKey() && !turnstileToken) {
      setErrorMsg('Please complete the security verification check.');
      return;
    }
    setBusy(true);
    try {
      const res = await forgotPassword({
        mode: 'email_phone',
        email: emailClean,
        phone: phoneNorm,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      setOpt3Email(emailClean);
      setOpt3Phone(phoneNorm);
      setOpt3Otp('');
      setOpt3NewUsername('');
      setOpt3NewPassword('');
      setOpt3ConfirmPassword('');
      setMode('forgot_email_otp');
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setSuccessMsg(
        res.message ||
          'If an account with those details exists, a 6-digit verification code has been sent to its registered email.'
      );
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setErrorMsg(err instanceof Error ? err.message : 'Could not send verification code.');
    } finally {
      setBusy(false);
    }
  };

  // Option 3 Step 2: Verify OTP & reset BOTH username and password
  const handleOpt3ResetBoth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const otpClean = opt3Otp.replace(/\D/g, '').trim();
    const unameClean = opt3NewUsername.trim().toLowerCase();
    if (!/^\d{6}$/.test(otpClean)) {
      setErrorMsg('Please enter the 6-digit verification code.');
      return;
    }
    if (!USERNAME_PATTERN.test(unameClean)) {
      setErrorMsg('New username must be 3-50 characters (lowercase letters, numbers, _ . -).');
      return;
    }
    if (opt3NewPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }
    if (opt3NewPassword !== opt3ConfirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await resetPasswordWithOtp({
        mode: 'email_phone',
        email: opt3Email,
        phone: opt3Phone,
        otp: otpClean,
        newUsername: unameClean,
        newPassword: opt3NewPassword,
      });
      setOpt3Otp('');
      setOpt3NewUsername('');
      setOpt3NewPassword('');
      setOpt3ConfirmPassword('');
      setUsername(res.username || unameClean);
      setPassword('');
      setMode('login');
      setSuccessMsg('Username and password updated! You can now sign in.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid or expired verification code.');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const normalized = setupUsername.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(normalized)) {
      setErrorMsg('Please enter a valid username (3-50 lowercase letters, numbers, or _ . -).');
      return;
    }
    if (password.length < 12) {
      setErrorMsg('Admin password must be at least 12 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await claimAdmin(normalized, password, setupSecret.trim() || undefined);
      if (res.recoveryCodes && res.recoveryCodes.length > 0) {
        setRotatedCodes(res.recoveryCodes);
        setSuccessMsg('Main Admin created! Save your 8 one-time recovery codes below.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not set up admin account.');
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'w-full min-h-[44px] rounded-xl border border-[#DDD5C7] bg-[#FDFCF9] px-3.5 py-2.5 text-sm text-[#1E2420] placeholder:text-[#8A918B] focus:border-[#2E7D32] focus:bg-[#FFFFFF] focus:outline-none transition-colors';
  const primaryBtnClass =
    'w-full min-h-[48px] rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-bold transition-colors disabled:opacity-60';

  const isAuthTabMode = mode === 'login' || mode === 'register';

  return (
    <div className="max-w-[440px] mx-auto py-4 sm:py-8 px-1 pb-20">
      <button
        type="button"
        onClick={onBackToShop}
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#5B635D] hover:text-[#1E2420] mb-5 min-h-[36px] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Shop</span>
      </button>

      <div
        data-testid="auth-card"
        className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] shadow-[0_2px_12px_rgba(30,36,32,0.04)] p-5 sm:p-7 space-y-5"
      >
        {!adminConfigured ? (
          <>
            <div className="space-y-1.5 pb-4 border-b border-[#EAE4D8]">
              <div className="flex items-center gap-3 mb-3">
                <img
                  src="/tokra-icon.png"
                  alt="Tokra"
                  width={42}
                  height={42}
                  className="w-10 h-10 object-contain shrink-0 select-none"
                />
                <div className="flex flex-col leading-none">
                  <span className="text-lg font-extrabold tracking-tight text-[#1E2420]">Tokra</span>
                  <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#2E7D32] mt-0.5">
                    FRESH &amp; CLEAN
                  </span>
                </div>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#1E2420]">First-Time Main Admin Setup</h1>
              <p className="text-xs sm:text-sm text-[#5B635D]">
                Create the primary Main Admin username &amp; password for your database.
              </p>
            </div>

            {rotatedCodes && rotatedCodes.length > 0 && (
              <div className="rounded-xl bg-[#F8F6F0] border border-[#EAE4D8] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1E2420]">
                    8 One-Time Recovery Codes (save offline now)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCodes(rotatedCodes)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1E2420] px-2.5 py-1 text-[11px] font-bold text-[#F8F6F0] hover:bg-[#1E2420]/90"
                  >
                    {copiedCodes ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCodes ? 'Copied' : 'Copy All'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-[#1E2420]">
                  {rotatedCodes.map((code) => (
                    <div key={code} className="rounded-lg bg-[#FFFFFF] border border-[#EAE4D8] px-2.5 py-1.5 text-center">
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div>
                <label htmlFor="setup-username" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                  Username
                </label>
                <input
                  id="setup-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  className={inputClass}
                />
              </div>

              <PasswordField
                id="setup-password"
                label="New Password (min 12 characters)"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
                required
                minLength={12}
                placeholder="At least 12 characters"
              />

              <PasswordField
                id="setup-confirm"
                label="Confirm Password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                autoComplete="new-password"
                required
                minLength={12}
                placeholder="Re-enter password"
              />

              <div>
                <label htmlFor="setup-secret" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                  Admin Setup Key (if configured on server)
                </label>
                <input
                  id="setup-secret"
                  type="password"
                  autoComplete="off"
                  placeholder="Optional in local dev; required if SETUP_SECRET is set"
                  value={setupSecret}
                  onChange={(e) => setSetupSecret(e.target.value)}
                  className={inputClass}
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                  {errorMsg}
                </div>
              )}

              <button type="submit" disabled={busy} className={primaryBtnClass}>
                {busy ? 'Creating Admin...' : 'Set Up Main Admin'}
              </button>
            </form>
          </>
        ) : (
          <>
            {/* Brand Header + Clean Login | Register Tabs */}
            {isAuthTabMode && (
              <div className="space-y-4">
                <div className="flex flex-col items-center text-center">
                  <img
                    src="/tokra-icon.png"
                    alt="Tokra"
                    width={46}
                    height={46}
                    className="w-11 h-11 object-contain select-none mb-2"
                  />
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#1E2420]">
                    {mode === 'login' ? 'Welcome back' : 'Create your account'}
                  </h1>
                  <p className="text-xs sm:text-sm text-[#5B635D] mt-1">
                    {mode === 'login'
                      ? 'Sign in to access your Tokra orders and saved address.'
                      : 'Save your Arifwala address & GPS pin for faster checkouts.'}
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Account authentication"
                  className="grid grid-cols-2 p-1 rounded-xl bg-[#F3EFE6] border border-[#EAE4D8]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    data-testid="auth-tab-login"
                    onClick={() => switchMode('login')}
                    className={`min-h-[40px] rounded-lg text-sm font-bold transition-colors ${
                      mode === 'login'
                        ? 'bg-[#FFFFFF] text-[#1E2420] shadow-[0_1px_3px_rgba(30,36,32,0.08)]'
                        : 'text-[#5B635D] hover:text-[#1E2420]'
                    }`}
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    data-testid="auth-tab-register"
                    onClick={() => switchMode('register')}
                    className={`min-h-[40px] rounded-lg text-sm font-bold transition-colors ${
                      mode === 'register'
                        ? 'bg-[#FFFFFF] text-[#1E2420] shadow-[0_1px_3px_rgba(30,36,32,0.08)]'
                        : 'text-[#5B635D] hover:text-[#1E2420]'
                    }`}
                  >
                    Register
                  </button>
                </div>
              </div>
            )}

            {mode === 'login' && (
              <>
                {sessionExpiredNotice && (
                  <div className="rounded-xl border border-[#EAE4D8] bg-[#F8F6F0] px-3.5 py-2.5 text-xs text-[#1E2420] font-medium">
                    Your session expired. Please sign in again to continue.
                  </div>
                )}

                {successMsg && (
                  <div className="rounded-xl border border-[#2E7D32]/25 bg-[#EBF2EC] px-3.5 py-2.5 text-xs text-[#2E7D32] font-semibold">
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label htmlFor="login-username" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      Username
                    </label>
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      placeholder="Enter your username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <PasswordField
                    id="login-password"
                    label="Password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                    required
                    placeholder="••••••••"
                  />

                  <div className="flex justify-end -mt-1.5">
                    <button
                      type="button"
                      data-testid="auth-forgot-link"
                      onClick={() => {
                        setForgotUsername(username.trim().toLowerCase());
                        setOpt2Username(username.trim().toLowerCase());
                        switchMode('forgot_hub');
                      }}
                      className="text-xs font-semibold text-[#2E7D32] hover:underline"
                    >
                      Lost password / Account recovery?
                    </button>
                  </div>

                  <TurnstileWidget
                    onToken={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {errorMsg && (
                    <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                      {errorMsg}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className={primaryBtnClass}>
                    {busy ? 'Signing in...' : 'Sign In'}
                  </button>
                </form>
              </>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                    Full Name *
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    maxLength={100}
                    placeholder="e.g. Ayesha Khan"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="reg-username" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                    Username *
                  </label>
                  <input
                    id="reg-username"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    required
                    placeholder="e.g. ayesha_k"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                    Email *
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                    Mobile Number *
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    autoComplete="tel"
                    required
                    placeholder="03001234567 or +923001234567"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    onBlur={() => {
                      const norm = normalizePakistaniPhone(regPhone);
                      if (/^03\d{9}$/.test(norm)) setRegPhone(norm);
                    }}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>

                <PasswordField
                  id="reg-password"
                  label="Password (min 8 characters) *"
                  value={regPassword}
                  onChange={setRegPassword}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                />

                <TurnstileWidget
                  onToken={setTurnstileToken}
                  resetKey={turnstileResetKey}
                  className="flex justify-center"
                />

                {errorMsg && (
                  <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                    {errorMsg}
                  </div>
                )}

                <button type="submit" disabled={busy} className={primaryBtnClass}>
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <UserPlus className="w-4 h-4" />
                    <span>{busy ? 'Creating Account...' : 'Create Account'}</span>
                  </span>
                </button>
              </form>
            )}

            {/* 3-Option Account Recovery Hub (ALL 3 options preserved intact) */}
            {mode === 'forgot_hub' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-[#EAE4D8]">
                  <div className="w-10 h-10 rounded-xl bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center mb-2">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1E2420]">Account Recovery</h1>
                  <p className="text-xs text-[#5B635D]">
                    Choose how you would like to update or recover your account.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot_change')}
                    className="w-full p-3.5 rounded-xl border border-[#EAE4D8] bg-[#FDFCF9] hover:border-[#2E7D32] hover:bg-[#F8F6F0] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center shrink-0 mt-0.5">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1E2420]">Change Password with Old Password</p>
                        <p className="text-xs text-[#5B635D] mt-0.5">
                          Enter your username and current password to set a new password.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#5B635D] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode('forgot_user_phone')}
                    className="w-full p-3.5 rounded-xl border border-[#EAE4D8] bg-[#FDFCF9] hover:border-[#2E7D32] hover:bg-[#F8F6F0] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center shrink-0 mt-0.5">
                        <UserCheck className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1E2420]">Reset Password (I know my Username)</p>
                        <p className="text-xs text-[#5B635D] mt-0.5">
                          Verify with your username &amp; registered phone to receive a 6-digit email code.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#5B635D] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode('forgot_email_phone')}
                    className="w-full p-3.5 rounded-xl border border-[#EAE4D8] bg-[#FDFCF9] hover:border-[#2E7D32] hover:bg-[#F8F6F0] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center shrink-0 mt-0.5">
                        <Mail className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1E2420]">Forgot Username &amp; Password</p>
                        <p className="text-xs text-[#5B635D] mt-0.5">
                          Verify with your registered email &amp; phone to reset both username and password.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#5B635D] shrink-0" />
                  </button>
                </div>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-xs font-semibold text-[#2E7D32] hover:underline"
                  >
                    Back to Sign In
                  </button>
                </div>
              </>
            )}

            {/* Option 1: Change Password with Old Password */}
            {mode === 'forgot_change' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-[#EAE4D8]">
                  <div className="w-10 h-10 rounded-xl bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center mb-2">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1E2420]">Change Password with Old Password</h1>
                  <p className="text-xs text-[#5B635D]">
                    Enter your username, old password, and a new password to update your account.
                  </p>
                </div>

                <form onSubmit={handleForgotChangeSubmit} className="space-y-3.5">
                  <div>
                    <label htmlFor="fc-username" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      Username *
                    </label>
                    <input
                      id="fc-username"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      placeholder="Enter your username"
                      value={forgotUsername}
                      onChange={(e) => setForgotUsername(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <PasswordField
                    id="fc-old-pass"
                    label="Old Password"
                    value={forgotOldPassword}
                    onChange={setForgotOldPassword}
                    autoComplete="current-password"
                    placeholder="Enter your old password"
                  />

                  <PasswordField
                    id="fc-new-pass"
                    label="New Password (min 8 characters)"
                    value={forgotNewPassword}
                    onChange={setForgotNewPassword}
                    autoComplete="new-password"
                    minLength={8}
                    placeholder="At least 8 characters"
                  />

                  <PasswordField
                    id="fc-confirm-pass"
                    label="Confirm New Password"
                    value={forgotConfirmPassword}
                    onChange={setForgotConfirmPassword}
                    autoComplete="new-password"
                    minLength={8}
                    placeholder="Re-enter new password"
                  />

                  <TurnstileWidget
                    onToken={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {errorMsg && (
                    <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                      {errorMsg}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className={primaryBtnClass}>
                    {busy ? 'Updating...' : 'Update Password'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EAE4D8] text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_hub')}
                      className="font-semibold text-[#5B635D] hover:text-[#1E2420] hover:underline"
                    >
                      All Recovery Options
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#2E7D32] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Option 2 Step 1: Reset Password (Username + Registered Phone -> Brevo OTP) */}
            {mode === 'forgot_user_phone' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-[#EAE4D8]">
                  <div className="w-10 h-10 rounded-xl bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center mb-2">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1E2420]">Reset Password</h1>
                  <p className="text-xs text-[#5B635D]">
                    Enter your username and registered phone number. We will send a 6-digit verification code to the email saved on your account.
                  </p>
                </div>

                <form onSubmit={handleOpt2SendOtp} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt2-username" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      Username *
                    </label>
                    <input
                      id="opt2-username"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      placeholder="Enter your username"
                      value={opt2Username}
                      onChange={(e) => setOpt2Username(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="opt2-phone" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      Registered Phone Number *
                    </label>
                    <input
                      id="opt2-phone"
                      type="tel"
                      autoComplete="tel"
                      required
                      placeholder="03001234567 or +923001234567"
                      value={opt2Phone}
                      onChange={(e) => setOpt2Phone(e.target.value)}
                      onBlur={() => {
                        const norm = normalizePakistaniPhone(opt2Phone);
                        if (/^03\d{9}$/.test(norm)) setOpt2Phone(norm);
                      }}
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>

                  <TurnstileWidget
                    onToken={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {errorMsg && (
                    <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                      {errorMsg}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className={primaryBtnClass}>
                    {busy ? 'Sending Code...' : 'Send 6-Digit Code'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EAE4D8] text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_hub')}
                      className="font-semibold text-[#5B635D] hover:text-[#1E2420] hover:underline"
                    >
                      All Recovery Options
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#2E7D32] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Option 2 Step 2: Verify OTP & Set New Password */}
            {mode === 'forgot_user_otp' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-[#EAE4D8]">
                  <div className="w-10 h-10 rounded-xl bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center mb-2">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1E2420]">Enter Code &amp; New Password</h1>
                  <p className="text-xs text-[#5B635D]">
                    Enter the 6-digit code sent to your registered email and choose a new password.
                  </p>
                </div>

                {successMsg && (
                  <div className="rounded-xl border border-[#2E7D32]/25 bg-[#EBF2EC] px-3.5 py-2.5 text-xs text-[#2E7D32] font-semibold">
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleOpt2ResetPassword} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt2-otp" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      6-Digit Verification Code *
                    </label>
                    <input
                      id="opt2-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="123456"
                      value={opt2Otp}
                      onChange={(e) => setOpt2Otp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className={`${inputClass} font-mono tracking-[0.25em] text-center text-base`}
                    />
                  </div>

                  <PasswordField
                    id="opt2-new-pass"
                    label="New Password (min 8 characters) *"
                    value={opt2NewPassword}
                    onChange={setOpt2NewPassword}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder="At least 8 characters"
                  />

                  <PasswordField
                    id="opt2-confirm-pass"
                    label="Confirm New Password *"
                    value={opt2ConfirmPassword}
                    onChange={setOpt2ConfirmPassword}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder="Re-enter new password"
                  />

                  {errorMsg && (
                    <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                      {errorMsg}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className={primaryBtnClass}>
                    {busy ? 'Resetting Password...' : 'Reset Password'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EAE4D8] text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_user_phone')}
                      className="font-semibold text-[#5B635D] hover:text-[#1E2420] hover:underline"
                    >
                      Resend Code
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#2E7D32] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Option 3 Step 1: Forgot Username & Password (Registered Email + Phone -> Brevo OTP) */}
            {mode === 'forgot_email_phone' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-[#EAE4D8]">
                  <div className="w-10 h-10 rounded-xl bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center mb-2">
                    <Mail className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1E2420]">Forgot Username &amp; Password</h1>
                  <p className="text-xs text-[#5B635D]">
                    Enter your registered email address and registered phone number. We will send a 6-digit verification code to that email.
                  </p>
                </div>

                <form onSubmit={handleOpt3SendOtp} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt3-email" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      Registered Email *
                    </label>
                    <input
                      id="opt3-email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="you@example.com"
                      value={opt3Email}
                      onChange={(e) => setOpt3Email(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="opt3-phone" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      Registered Phone Number *
                    </label>
                    <input
                      id="opt3-phone"
                      type="tel"
                      autoComplete="tel"
                      required
                      placeholder="03001234567 or +923001234567"
                      value={opt3Phone}
                      onChange={(e) => setOpt3Phone(e.target.value)}
                      onBlur={() => {
                        const norm = normalizePakistaniPhone(opt3Phone);
                        if (/^03\d{9}$/.test(norm)) setOpt3Phone(norm);
                      }}
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>

                  <TurnstileWidget
                    onToken={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {errorMsg && (
                    <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                      {errorMsg}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className={primaryBtnClass}>
                    {busy ? 'Sending Code...' : 'Send 6-Digit Code'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EAE4D8] text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_hub')}
                      className="font-semibold text-[#5B635D] hover:text-[#1E2420] hover:underline"
                    >
                      All Recovery Options
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#2E7D32] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Option 3 Step 2: Verify OTP & Reset BOTH Username and Password */}
            {mode === 'forgot_email_otp' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-[#EAE4D8]">
                  <div className="w-10 h-10 rounded-xl bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center mb-2">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1E2420]">Reset Username &amp; Password</h1>
                  <p className="text-xs text-[#5B635D]">
                    Enter the 6-digit code sent to your email along with a new username and password.
                  </p>
                </div>

                {successMsg && (
                  <div className="rounded-xl border border-[#2E7D32]/25 bg-[#EBF2EC] px-3.5 py-2.5 text-xs text-[#2E7D32] font-semibold">
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleOpt3ResetBoth} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt3-otp" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      6-Digit Verification Code *
                    </label>
                    <input
                      id="opt3-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="123456"
                      value={opt3Otp}
                      onChange={(e) => setOpt3Otp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className={`${inputClass} font-mono tracking-[0.25em] text-center text-base`}
                    />
                  </div>

                  <div>
                    <label htmlFor="opt3-new-username" className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      New Username *
                    </label>
                    <input
                      id="opt3-new-username"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      placeholder="e.g. ayesha_fresh"
                      value={opt3NewUsername}
                      onChange={(e) => setOpt3NewUsername(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <PasswordField
                    id="opt3-new-pass"
                    label="New Password (min 8 characters) *"
                    value={opt3NewPassword}
                    onChange={setOpt3NewPassword}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder="At least 8 characters"
                  />

                  <PasswordField
                    id="opt3-confirm-pass"
                    label="Confirm New Password *"
                    value={opt3ConfirmPassword}
                    onChange={setOpt3ConfirmPassword}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder="Re-enter new password"
                  />

                  {errorMsg && (
                    <div className="rounded-xl border border-[#A63A3A]/25 bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#A63A3A] font-semibold">
                      {errorMsg}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className={primaryBtnClass}>
                    {busy ? 'Resetting Account...' : 'Reset Username & Password'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EAE4D8] text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_email_phone')}
                      className="font-semibold text-[#5B635D] hover:text-[#1E2420] hover:underline"
                    >
                      Resend Code
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#2E7D32] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
