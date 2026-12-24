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
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  forgotChangePassword,
  forgotPassword,
  resetAdminPassword,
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
  | 'forgot_email_otp'
  | 'admin_reset';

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
      <label htmlFor={id} className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
          className="w-full min-h-[46px] rounded-xl border border-gray-200 bg-gray-50/70 focus:bg-white ps-3.5 pe-11 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] focus:border-transparent transition"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute end-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-gray-500 hover:text-[#1A201C] hover:bg-gray-100 transition-colors"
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
    defaultAdminUsername,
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

  // Option 1: Change Password with Old Password (+ smart Admin username routing)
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

  // Admin high-security recovery (routed seamlessly from Option 1 when username matches Admin)
  const [adminResetUsername, setAdminResetUsername] = useState(defaultAdminUsername || 'admintokra');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoverySecret, setRecoverySecret] = useState('');
  const [adminNewPassword, setAdminNewPassword] = useState('');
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
    if (regPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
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

  // Option 1: Change Password with Old Password (smart routing for Admin account)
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
    if (!forgotNewPassword || forgotNewPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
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
      if (res.routeToAdmin) {
        setAdminResetUsername(uname);
        setRecoveryCode('');
        setRecoverySecret('');
        setAdminNewPassword('');
        switchMode('admin_reset');
        return;
      }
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
    if (opt2NewPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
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
    if (opt3NewPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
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

  const handleAdminReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (adminNewPassword.length < 12) {
      setErrorMsg('Admin password must be at least 12 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await resetAdminPassword({
        username: adminResetUsername.trim().toLowerCase(),
        recoveryCode: recoveryCode.trim(),
        recoverySecret: recoverySecret.trim() || undefined,
        newPassword: adminNewPassword,
      });
      setRotatedCodes(res.recoveryCodes);
      setRecoveryCode('');
      setRecoverySecret('');
      setAdminNewPassword('');
      setSuccessMsg('Admin password reset! Save your 8 new one-time recovery codes below before signing in.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Admin password reset failed.');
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
    'w-full min-h-[46px] rounded-xl border border-gray-200 bg-gray-50/70 focus:bg-white px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] focus:border-transparent transition';

  return (
    <div className="max-w-md mx-auto py-4 px-1 sm:px-2 pb-24 bg-white">
      <button
        type="button"
        onClick={onBackToShop}
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#5C665F] hover:text-[#1A201C] mb-5 min-h-[36px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Shop</span>
      </button>

      <div className="space-y-6">
        {!adminConfigured ? (
          <>
            <div className="space-y-1.5 pb-4 border-b border-gray-100">
              <div className="flex items-center gap-3 mb-3">
                <img
                  src="/tokra-icon.png"
                  alt="Tokra"
                  width={44}
                  height={44}
                  className="w-11 h-11 object-contain shrink-0 select-none"
                />
                <div className="flex flex-col leading-none">
                  <span className="text-lg font-extrabold tracking-tight text-[#1A201C]">Tokra</span>
                  <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#1B7F4B] mt-0.5">
                    FRESH &amp; CLEAN
                  </span>
                </div>
              </div>
              <h1 className="text-2xl font-extrabold text-[#1A201C]">First-Time Main Admin Setup</h1>
              <p className="text-sm text-[#5C665F]">
                Create the primary Main Admin username &amp; password for your database.
              </p>
            </div>

            {rotatedCodes && rotatedCodes.length > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-900">
                    8 One-Time Recovery Codes (save offline now)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCodes(rotatedCodes)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-950"
                  >
                    {copiedCodes ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCodes ? 'Copied' : 'Copy All'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-amber-950">
                  {rotatedCodes.map((code) => (
                    <div key={code} className="rounded-lg bg-white border border-amber-200 px-2.5 py-1.5 text-center">
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div>
                <label htmlFor="setup-username" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                <label htmlFor="setup-secret" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
              >
                {busy ? 'Creating Admin...' : 'Set Up Main Admin'}
              </button>
            </form>
          </>
        ) : (
          <>
            {mode === 'login' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="flex items-center gap-3 mb-3">
                    <img
                      src="/tokra-icon.png"
                      alt="Tokra"
                      width={44}
                      height={44}
                      className="w-11 h-11 object-contain shrink-0 select-none"
                    />
                    <div className="flex flex-col leading-none">
                      <span className="text-lg font-extrabold tracking-tight text-[#1A201C]">Tokra</span>
                      <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#1B7F4B] mt-0.5">
                        FRESH &amp; CLEAN
                      </span>
                    </div>
                  </div>
                  <h1 className="text-2xl font-extrabold text-[#1A201C]">Sign In</h1>
                  <p className="text-sm text-[#5C665F]">
                    Sign in with your username and password to access your Tokra account.
                  </p>
                </div>

                {sessionExpiredNotice && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                    Your session expired after inactivity. Please sign in again to continue.
                  </div>
                )}

                {successMsg && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label htmlFor="login-username" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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

                  <div className="flex justify-end -mt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotUsername(username.trim().toLowerCase());
                        setOpt2Username(username.trim().toLowerCase());
                        switchMode('forgot_hub');
                      }}
                      className="text-xs font-semibold text-[#1B7F4B] hover:underline"
                    >
                      Forgot?
                    </button>
                  </div>

                  <TurnstileWidget
                    onToken={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
                  >
                    {busy ? 'Signing in...' : 'Sign In'}
                  </button>

                  <div className="pt-4 border-t border-gray-100 text-center text-sm text-[#5C665F]">
                    <span>Don&apos;t have an account? </span>
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-bold text-[#1B7F4B] hover:underline"
                    >
                      Create Account
                    </button>
                  </div>
                </form>
              </>
            )}

            {mode === 'register' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mb-2">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <h1 className="text-2xl font-extrabold text-[#1A201C]">Create Account</h1>
                  <p className="text-xs text-[#5C665F]">
                    Save your address &amp; GPS pin for faster checkouts. All fields below are required.
                  </p>
                </div>

                <form onSubmit={handleRegister} className="space-y-3.5">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
                      First Name *
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      maxLength={100}
                      placeholder="e.g. Ayesha"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-username" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    <label htmlFor="reg-email" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    <label htmlFor="reg-phone" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    label="Password (min 6 characters) *"
                    value={regPassword}
                    onChange={setRegPassword}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    placeholder="At least 6 characters"
                  />

                  <TurnstileWidget
                    onToken={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
                  >
                    {busy ? 'Creating Account...' : 'Create Account'}
                  </button>

                  <div className="pt-4 border-t border-gray-100 text-center text-sm text-[#5C665F]">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-bold text-[#1B7F4B] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* 3-Option Flat Recovery Hub */}
            {mode === 'forgot_hub' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mb-2">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <h1 className="text-2xl font-extrabold text-[#1A201C]">Account Recovery</h1>
                  <p className="text-xs text-[#5C665F]">
                    Choose how you would like to update or recover your account.
                  </p>
                </div>

                <div className="divide-y divide-gray-100 border-y border-gray-100">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot_change')}
                    className="w-full py-4 flex items-center justify-between gap-3 text-left hover:bg-gray-50/80 transition px-1"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0 mt-0.5">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1A201C]">Change Password with Old Password</p>
                        <p className="text-xs text-[#5C665F] mt-0.5">
                          Enter your username and current password to set a new password.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode('forgot_user_phone')}
                    className="w-full py-4 flex items-center justify-between gap-3 text-left hover:bg-gray-50/80 transition px-1"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0 mt-0.5">
                        <UserCheck className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1A201C]">Reset Password (I know my Username)</p>
                        <p className="text-xs text-[#5C665F] mt-0.5">
                          Verify with your username &amp; registered phone to receive a 6-digit email code.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode('forgot_email_phone')}
                    className="w-full py-4 flex items-center justify-between gap-3 text-left hover:bg-gray-50/80 transition px-1"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0 mt-0.5">
                        <Mail className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1A201C]">Forgot Username &amp; Password</p>
                        <p className="text-xs text-[#5C665F] mt-0.5">
                          Verify with your registered email &amp; phone to reset both username and password.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                  </button>
                </div>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-xs font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                  >
                    Back to Sign In
                  </button>
                </div>
              </>
            )}

            {/* Option 1: Change Password with Old Password (+ Smart Admin Username Routing) */}
            {mode === 'forgot_change' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mb-2">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Change Password with Old Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter your username, old password, and a new password to update your account.
                  </p>
                </div>

                <form onSubmit={handleForgotChangeSubmit} className="space-y-3.5">
                  <div>
                    <label htmlFor="fc-username" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    label="New Password"
                    value={forgotNewPassword}
                    onChange={setForgotNewPassword}
                    autoComplete="new-password"
                    minLength={6}
                    placeholder="At least 6 characters"
                  />

                  <PasswordField
                    id="fc-confirm-pass"
                    label="Confirm New Password"
                    value={forgotConfirmPassword}
                    onChange={setForgotConfirmPassword}
                    autoComplete="new-password"
                    minLength={6}
                    placeholder="Re-enter new password"
                  />

                  <TurnstileWidget
                    onToken={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
                  >
                    {busy ? 'Updating...' : 'Update Password'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_hub')}
                      className="font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                    >
                      All Recovery Options
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#1B7F4B] hover:underline"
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
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mb-2">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Reset Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter your username and registered phone number. We will send a 6-digit verification code to the email saved on your account.
                  </p>
                </div>

                <form onSubmit={handleOpt2SendOtp} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt2-username" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    <label htmlFor="opt2-phone" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
                  >
                    {busy ? 'Sending Code...' : 'Send 6-Digit Code'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_hub')}
                      className="font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                    >
                      All Recovery Options
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#1B7F4B] hover:underline"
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
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mb-2">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Enter Code &amp; New Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter the 6-digit code sent to your registered email and choose a new password.
                  </p>
                </div>

                {successMsg && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleOpt2ResetPassword} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt2-otp" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    label="New Password (min 6 characters) *"
                    value={opt2NewPassword}
                    onChange={setOpt2NewPassword}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    placeholder="At least 6 characters"
                  />

                  <PasswordField
                    id="opt2-confirm-pass"
                    label="Confirm New Password *"
                    value={opt2ConfirmPassword}
                    onChange={setOpt2ConfirmPassword}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    placeholder="Re-enter new password"
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
                  >
                    {busy ? 'Resetting Password...' : 'Reset Password'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_user_phone')}
                      className="font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                    >
                      Resend Code
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#1B7F4B] hover:underline"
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
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mb-2">
                    <Mail className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Forgot Username &amp; Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter your registered email address and registered phone number. We will send a 6-digit verification code to that email.
                  </p>
                </div>

                <form onSubmit={handleOpt3SendOtp} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt3-email" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    <label htmlFor="opt3-phone" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
                  >
                    {busy ? 'Sending Code...' : 'Send 6-Digit Code'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_hub')}
                      className="font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                    >
                      All Recovery Options
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#1B7F4B] hover:underline"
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
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mb-2">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Reset Username &amp; Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter the 6-digit code sent to your email along with a new username and password.
                  </p>
                </div>

                {successMsg && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleOpt3ResetBoth} className="space-y-3.5">
                  <div>
                    <label htmlFor="opt3-otp" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    <label htmlFor="opt3-new-username" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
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
                    label="New Password (min 6 characters) *"
                    value={opt3NewPassword}
                    onChange={setOpt3NewPassword}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    placeholder="At least 6 characters"
                  />

                  <PasswordField
                    id="opt3-confirm-pass"
                    label="Confirm New Password *"
                    value={opt3ConfirmPassword}
                    onChange={setOpt3ConfirmPassword}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    placeholder="Re-enter new password"
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition disabled:opacity-60"
                  >
                    {busy ? 'Resetting Account...' : 'Reset Username & Password'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot_email_phone')}
                      className="font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                    >
                      Resend Code
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#1B7F4B] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Admin High-Security Recovery (hidden from customer links; reachable via smart username routing) */}
            {mode === 'admin_reset' && (
              <>
                <div className="space-y-1.5 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center mb-2">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Main Admin Recovery</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter one of your unused 1-time recovery codes (and Cloudflare Recovery Secret if enabled).
                  </p>
                </div>

                {successMsg && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                    {successMsg}
                  </div>
                )}

                {rotatedCodes && rotatedCodes.length > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-900">
                        8 New One-Time Recovery Codes (save offline now)
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCodes(rotatedCodes)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-950"
                      >
                        {copiedCodes ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedCodes ? 'Copied' : 'Copy All'}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-amber-950">
                      {rotatedCodes.map((code) => (
                        <div key={code} className="rounded-lg bg-white border border-amber-200 px-2.5 py-1.5 text-center">
                          {code}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <form onSubmit={handleAdminReset} className="space-y-3.5">
                  <div>
                    <label htmlFor="ar-username" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
                      Admin Username
                    </label>
                    <input
                      id="ar-username"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      value={adminResetUsername}
                      onChange={(e) => setAdminResetUsername(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="ar-code" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
                      One-Time Recovery Code
                    </label>
                    <input
                      id="ar-code"
                      type="text"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      required
                      placeholder="TK-XXXX-XXXX"
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      className={`${inputClass} font-mono`}
                    />
                  </div>

                  <div>
                    <label htmlFor="ar-secret" className="block text-xs font-semibold text-[#5C665F] mb-1.5">
                      Server Recovery Secret (optional unless enabled in Cloudflare)
                    </label>
                    <input
                      id="ar-secret"
                      type="password"
                      autoComplete="off"
                      placeholder="ADMIN_RECOVERY_SECRET"
                      value={recoverySecret}
                      onChange={(e) => setRecoverySecret(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <PasswordField
                    id="ar-newpass"
                    label="New Admin Password (min 12 characters)"
                    value={adminNewPassword}
                    onChange={setAdminNewPassword}
                    autoComplete="new-password"
                    required
                    minLength={12}
                    placeholder="At least 12 characters"
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-amber-800 text-white text-sm font-bold hover:bg-amber-900 transition disabled:opacity-60"
                  >
                    {busy ? 'Verifying Code...' : 'Reset Main Admin Password'}
                  </button>

                  <div className="pt-3 border-t border-gray-100 text-center text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#1B7F4B] hover:underline"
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
