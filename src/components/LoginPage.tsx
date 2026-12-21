// v7 - English-only Clean Login Page
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { resetAdminPassword, resetCustomerPassword } from '../lib/apiService';

interface LoginPageProps {
  onBackToShop: () => void;
}

type AuthMode =
  | 'login'
  | 'register'
  | 'forgot_identify'
  | 'customer_reset'
  | 'customer_forgot_username'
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
      <label htmlFor={id} className="block text-xs font-semibold text-[#5C665F] mb-1">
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
          className="w-full min-h-[46px] rounded-xl border border-stone-300 ps-3.5 pe-11 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute end-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-stone-500 hover:text-[#1A201C] hover:bg-stone-100 transition-colors"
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

  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [identifyUsername, setIdentifyUsername] = useState('');
  const [resetUsername, setResetUsername] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetPhone, setResetPhone] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [recoveredUsername, setRecoveredUsername] = useState<string | null>(null);

  const [adminResetUsername, setAdminResetUsername] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoverySecret, setRecoverySecret] = useState('');
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [rotatedCodes, setRotatedCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!adminConfigured && defaultAdminUsername) {
      setSetupUsername(defaultAdminUsername);
    }
  }, [adminConfigured, defaultAdminUsername]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setSuccessMsg(null);
    setRotatedCodes(null);
    setCopiedCodes(false);
    setRecoveredUsername(null);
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
    setBusy(true);
    try {
      await signIn(normalized, password);
    } catch (err) {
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
    if (!USERNAME_PATTERN.test(normalized)) {
      setErrorMsg('Username must be 3-50 characters (lowercase letters, numbers, _ . -).');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      await signUpCustomer({
        name: regName.trim(),
        username: normalized,
        email: regEmail.trim().toLowerCase(),
        phone: regPhone.trim(),
        password: regPassword,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleIdentifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const normalized = identifyUsername.trim().toLowerCase();
    if (!normalized) {
      setErrorMsg('Please enter your username.');
      return;
    }

    const adminUser = (defaultAdminUsername || 'admintokra').trim().toLowerCase();
    if (normalized === adminUser || normalized === 'admintokra') {
      setAdminResetUsername(normalized);
      setRecoveryCode('');
      setRecoverySecret('');
      setAdminNewPassword('');
      switchMode('admin_reset');
      return;
    }

    setResetUsername(normalized);
    setResetEmail('');
    setResetPhone('');
    setResetNewPassword('');
    switchMode('customer_reset');
  };

  const handleCustomerReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (resetNewPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await resetCustomerPassword({
        username: resetUsername.trim().toLowerCase(),
        email: resetEmail.trim().toLowerCase(),
        phone: resetPhone.trim(),
        newPassword: resetNewPassword,
      });
      const resolvedUser = res.username || resetUsername.trim().toLowerCase();
      setSuccessMsg('Password reset successfully! You can now sign in with your new password.');
      setUsername(resolvedUser);
      setPassword('');
      setResetNewPassword('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Details did not match our records.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotUsernameReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (resetNewPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await resetCustomerPassword({
        forgotUsername: true,
        email: resetEmail.trim().toLowerCase(),
        phone: resetPhone.trim(),
        newPassword: resetNewPassword,
      });
      const foundUsername = res.username || '';
      setRecoveredUsername(foundUsername || null);
      if (foundUsername) setUsername(foundUsername);
      setPassword('');
      setResetNewPassword('');
      setSuccessMsg('Account verified and password updated! Use your username below to sign in.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Email and phone number did not match any customer account.'
      );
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
      await claimAdmin(normalized, password, setupSecret.trim() || undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not set up admin account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8 px-4 pb-24">
      <button
        type="button"
        onClick={onBackToShop}
        className="inline-flex items-center gap-2 text-sm font-semibold text-[#5C665F] hover:text-[#1A201C] mb-5 min-h-[40px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Shop</span>
      </button>

      <div className="bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6">
        {!adminConfigured ? (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center gap-3 mb-3">
                <img
                  src="/tokra-icon.png"
                  alt="Tokra"
                  width={48}
                  height={48}
                  className="w-12 h-12 object-contain shrink-0 select-none"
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

            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div>
                <label htmlFor="setup-username" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  Username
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

              <PasswordField
                id="setup-password"
                label="Password (12+ chars)"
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
              />

              <PasswordField
                id="setup-secret"
                label="Setup Secret (required in production)"
                value={setupSecret}
                onChange={setSetupSecret}
                autoComplete="off"
                placeholder="Enter SETUP_SECRET if configured"
              />

              {errorMsg && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">{errorMsg}</div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
              >
                {busy ? 'Saving Main Admin...' : 'Create Main Admin Account'}
              </button>
            </form>
          </>
        ) : (
          <>
            {mode === 'login' && (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3 mb-3">
                    <img
                      src="/tokra-icon.png"
                      alt="Tokra"
                      width={48}
                      height={48}
                      className="w-12 h-12 object-contain shrink-0 select-none"
                    />
                    <div className="flex flex-col leading-none">
                      <span className="text-lg font-extrabold tracking-tight text-[#1A201C]">Tokra</span>
                      <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#1B7F4B] mt-0.5">
                        FRESH &amp; CLEAN
                      </span>
                    </div>
                  </div>
                  <h1 className="text-2xl font-extrabold text-[#1A201C]">Sign In</h1>
                </div>

                {sessionExpiredNotice && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-medium text-amber-900">
                    Your session expired after 1 hour of inactivity. Please sign in again.
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label htmlFor="login-username" className="block text-xs font-semibold text-[#5C665F] mb-1">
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
                      className="w-full min-h-[46px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>

                  <PasswordField
                    id="login-password"
                    label="Password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                    required
                    placeholder="Enter your password"
                  />

                  <div className="flex justify-end -mt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIdentifyUsername(username.trim().toLowerCase());
                        switchMode('forgot_identify');
                      }}
                      className="text-xs font-semibold text-[#15803d] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
                  >
                    {busy ? 'Signing In...' : 'Sign In'}
                  </button>

                  <div className="pt-3 border-t border-stone-100 text-center text-sm text-[#5C665F]">
                    <span>Don&apos;t have an account? </span>
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-bold text-[#15803d] hover:underline"
                    >
                      Sign Up
                    </button>
                  </div>
                </form>
              </>
            )}

            {mode === 'register' && (
              <>
                <div className="space-y-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-[#15803d] flex items-center justify-center mb-3">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Create Account</h1>
                  <p className="text-xs text-[#5C665F]">
                    Save your order history across devices and reorder faster.
                  </p>
                </div>

                <form onSubmit={handleRegister} className="space-y-3.5">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Full Name *
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-username" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Username *
                    </label>
                    <input
                      id="reg-username"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      placeholder="e.g. ali_khan"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Email *
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      placeholder="name@example.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Phone Number *
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      required
                      placeholder="03001234567"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>

                  <PasswordField
                    id="reg-pass"
                    label="Password *"
                    value={regPassword}
                    onChange={setRegPassword}
                    autoComplete="new-password"
                    required
                    minLength={6}
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
                  >
                    {busy ? 'Creating Account...' : 'Create Account'}
                  </button>

                  <div className="pt-3 border-t border-stone-100 text-center text-sm text-[#5C665F]">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-bold text-[#15803d] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {mode === 'forgot_identify' && (
              <>
                <div className="space-y-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-[#15803d] flex items-center justify-center mb-3">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Reset Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter your username to continue to account recovery.
                  </p>
                </div>

                <form onSubmit={handleIdentifySubmit} className="space-y-4">
                  <div>
                    <label htmlFor="forgot-username-input" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Username
                    </label>
                    <input
                      id="forgot-username-input"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      placeholder="Enter your username"
                      value={identifyUsername}
                      onChange={(e) => setIdentifyUsername(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition"
                  >
                    Continue
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-stone-100 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail('');
                        setResetPhone('');
                        setResetNewPassword('');
                        switchMode('customer_forgot_username');
                      }}
                      className="font-semibold text-[#15803d] hover:underline"
                    >
                      Forgot username?
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {mode === 'customer_reset' && (
              <>
                <div className="space-y-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mb-3">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Verify &amp; Reset Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Verify your registered email and phone number to set a new password.
                  </p>
                </div>

                <form onSubmit={handleCustomerReset} className="space-y-3.5">
                  <div>
                    <label htmlFor="cr-user" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Username *
                    </label>
                    <input
                      id="cr-user"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      required
                      value={resetUsername}
                      onChange={(e) => setResetUsername(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cr-email" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Email *
                    </label>
                    <input
                      id="cr-email"
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cr-phone" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Phone Number *
                    </label>
                    <input
                      id="cr-phone"
                      type="tel"
                      required
                      placeholder="03001234567"
                      value={resetPhone}
                      onChange={(e) => setResetPhone(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>

                  <PasswordField
                    id="cr-pass"
                    label="New Password *"
                    value={resetNewPassword}
                    onChange={setResetNewPassword}
                    autoComplete="new-password"
                    required
                    minLength={6}
                  />

                  {errorMsg && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}
                  {successMsg && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-[#15803d]">
                      {successMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
                  >
                    {busy ? 'Resetting...' : 'Reset Password'}
                  </button>

                  <div className="pt-3 border-t border-stone-100 text-center text-xs">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#15803d] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </>
            )}

            {mode === 'customer_forgot_username' && (
              <>
                <div className="space-y-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mb-3">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Recover Username &amp; Password</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter your registered email and phone number to recover your username and set a new password.
                  </p>
                </div>

                {recoveredUsername ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-2 text-center">
                      <p className="text-xs font-semibold text-[#15803d]">{successMsg}</p>
                      <div className="rounded-xl bg-white border border-emerald-200 px-4 py-2.5">
                        <span className="text-[11px] text-[#5C665F] block">Username</span>
                        <span className="text-base font-extrabold font-mono text-[#1A201C]">
                          {recoveredUsername}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="w-full min-h-[46px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition"
                    >
                      Proceed to Sign In
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleForgotUsernameReset} className="space-y-3.5">
                    <div>
                      <label htmlFor="fu-email" className="block text-xs font-semibold text-[#5C665F] mb-1">
                        Email *
                      </label>
                      <input
                        id="fu-email"
                        type="email"
                        required
                        placeholder="name@example.com"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>
                    <div>
                      <label htmlFor="fu-phone" className="block text-xs font-semibold text-[#5C665F] mb-1">
                        Phone Number *
                      </label>
                      <input
                        id="fu-phone"
                        type="tel"
                        required
                        placeholder="03001234567"
                        value={resetPhone}
                        onChange={(e) => setResetPhone(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>

                    <PasswordField
                      id="fu-pass"
                      label="New Password *"
                      value={resetNewPassword}
                      onChange={setResetNewPassword}
                      autoComplete="new-password"
                      required
                      minLength={6}
                    />

                    {errorMsg && (
                      <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
                    >
                      {busy ? 'Verifying...' : 'Recover Username & Reset Password'}
                    </button>

                    <div className="pt-3 border-t border-stone-100 text-center text-xs">
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-semibold text-[#15803d] hover:underline"
                      >
                        Back to Sign In
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}

            {mode === 'admin_reset' && (
              <>
                <div className="space-y-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-700 flex items-center justify-center mb-3">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <h1 className="text-xl font-extrabold text-[#1A201C]">Admin High-Security Recovery</h1>
                  <p className="text-xs text-[#5C665F]">
                    Enter one unused one-time recovery code (plus recovery secret if configured) to set a new admin password.
                  </p>
                </div>

                {rotatedCodes ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
                      <p className="text-xs font-bold text-[#15803d]">{successMsg}</p>
                      <div className="grid grid-cols-2 gap-2">
                        {rotatedCodes.map((code) => (
                          <div
                            key={code}
                            className="rounded-lg bg-white border border-emerald-200 px-2.5 py-2 text-center font-mono text-xs font-extrabold text-[#1A201C]"
                          >
                            {code}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyCodes(rotatedCodes)}
                        className="w-full min-h-[42px] rounded-xl bg-[#15803d] text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#166534]"
                      >
                        {copiedCodes ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedCodes ? 'Copied' : 'Copy All 8 Codes'}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 text-sm font-bold text-[#1A201C]"
                    >
                      Proceed to Sign In
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleAdminReset} className="space-y-3.5">
                    <div>
                      <label htmlFor="ar-user" className="block text-xs font-semibold text-[#5C665F] mb-1">
                        Username *
                      </label>
                      <input
                        id="ar-user"
                        type="text"
                        required
                        value={adminResetUsername}
                        onChange={(e) => setAdminResetUsername(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm bg-stone-50"
                      />
                    </div>
                    <div>
                      <label htmlFor="ar-code" className="block text-xs font-semibold text-[#5C665F] mb-1">
                        One-Time Recovery Code *
                      </label>
                      <input
                        id="ar-code"
                        type="text"
                        required
                        placeholder="ABCD-1234"
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>

                    <PasswordField
                      id="ar-secret"
                      label="Admin Recovery Secret (if configured)"
                      value={recoverySecret}
                      onChange={setRecoverySecret}
                      autoComplete="off"
                    />

                    <PasswordField
                      id="ar-pass"
                      label="New Admin Password (12+ chars) *"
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
                      className="w-full min-h-[48px] rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition disabled:opacity-60"
                    >
                      {busy ? 'Verifying...' : 'Reset Admin Password'}
                    </button>

                    <div className="pt-3 border-t border-stone-100 text-center text-xs">
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-semibold text-[#15803d] hover:underline"
                      >
                        Back to Sign In
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
