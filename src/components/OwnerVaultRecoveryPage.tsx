// Hidden, unlinked Owner Vault Recovery page (/owner-vault-recovery)
// Intended to be gated behind Cloudflare Access (Zero Trust) in production.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { ownerVaultRecoverAdmin } from '../lib/apiService';
import { getTurnstileSiteKey, TurnstileWidget } from './TurnstileWidget';

interface OwnerVaultRecoveryPageProps {
  onGoToLogin: () => void;
}

export const OwnerVaultRecoveryPage: React.FC<OwnerVaultRecoveryPageProps> = ({
  onGoToLogin,
}) => {
  const [username, setUsername] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoverySecret, setRecoverySecret] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [rotatedCodes, setRotatedCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Enforce noindex, nofollow meta robots while mounted on this hidden route
  useEffect(() => {
    const existing = document.querySelector('meta[name="robots"]');
    const prevContent = existing?.getAttribute('content') ?? null;
    let created = false;
    let metaEl = existing;
    if (!metaEl) {
      metaEl = document.createElement('meta');
      metaEl.setAttribute('name', 'robots');
      document.head.appendChild(metaEl);
      created = true;
    }
    metaEl.setAttribute('content', 'noindex, nofollow');

    return () => {
      if (created && metaEl && metaEl.parentNode) {
        metaEl.parentNode.removeChild(metaEl);
      } else if (metaEl && prevContent !== null) {
        metaEl.setAttribute('content', prevContent);
      }
    };
  }, []);

  const handleCopyCodes = async (codes: string[]) => {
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

    const cleanUsername = username.trim().toLowerCase();
    const cleanCode = recoveryCode.trim();
    const cleanSecret = recoverySecret.trim();
    if (!cleanUsername || !cleanCode) {
      setErrorMsg('Please enter username and a valid one-time recovery code.');
      return;
    }
    if (!cleanSecret) {
      setErrorMsg('Please enter the server recovery secret.');
      return;
    }
    if (newPassword.length < 12) {
      setErrorMsg('New password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    if (getTurnstileSiteKey() && !turnstileToken) {
      setErrorMsg('Please complete the security verification check.');
      return;
    }

    setBusy(true);
    try {
      const res = await ownerVaultRecoverAdmin({
        username: cleanUsername,
        recoveryCode: cleanCode,
        recoverySecret: cleanSecret,
        newPassword,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      setRotatedCodes(res.recoveryCodes);
      setRecoveryCode('');
      setRecoverySecret('');
      setNewPassword('');
      setConfirmPassword('');
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setSuccessMsg(
        'Credentials updated. Save your 8 newly rotated one-time recovery codes offline before leaving this page.'
      );
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setErrorMsg(err instanceof Error ? err.message : 'Recovery verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="owner-vault-recovery-page"
      className="max-w-md mx-auto pt-8 sm:pt-10 px-1 sm:px-2 pb-20 bg-[#F8F6F0]"
    >
      <button
        type="button"
        onClick={onGoToLogin}
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#5B635D] hover:text-[#1E2420] mb-6 min-h-[36px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Go to Sign In</span>
      </button>

      <div className="space-y-6">
        <div className="space-y-1.5 pt-2 pb-4 border-b border-[#E4DFD3]">
          <div
            data-testid="owner-vault-shield-badge"
            className="w-11 h-11 rounded-xl bg-[#F1EDE4] border border-[#E4DFD3] text-[#1E2420] flex items-center justify-center mt-1.5 mb-3"
          >
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-extrabold text-[#1E2420]">Owner Vault Recovery</h1>
          <p className="text-xs text-[#5B635D] leading-relaxed">
            Use one of your unused offline 1-time recovery codes to rotate credentials and invalidate active sessions.
          </p>
        </div>

        {successMsg && (
          <div
            role="status"
            className="border-l-2 border-[#2E7D32] bg-[#EBF2EC] px-3 py-2.5 text-xs text-[#2E7D32] font-semibold"
          >
            {successMsg}
          </div>
        )}

        {rotatedCodes && rotatedCodes.length > 0 && (
          <div className="rounded-xl bg-[#F1EDE4] border border-[#E4DFD3] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#1E2420]">
                8 New One-Time Recovery Codes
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
                <div
                  key={code}
                  className="rounded-lg bg-[#F8F6F0] border border-[#E4DFD3] px-2.5 py-1.5 text-center"
                >
                  {code}
                </div>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="vault-username" className="block text-xs font-semibold text-[#5B635D] mb-1.5">
              Account Username
            </label>
            <input
              id="vault-username"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              required
              placeholder="Enter username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="flat-input text-sm"
            />
          </div>

          <div>
            <label htmlFor="vault-code" className="block text-xs font-semibold text-[#5B635D] mb-1.5">
              One-Time Recovery Code
            </label>
            <input
              id="vault-code"
              type="text"
              autoCapitalize="characters"
              autoCorrect="off"
              required
              placeholder="TK-XXXX-XXXX"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              className="flat-input text-sm font-mono"
            />
          </div>

          <div>
            <label htmlFor="vault-secret" className="block text-xs font-semibold text-[#5B635D] mb-1.5">
              Server Recovery Secret
            </label>
            <input
              id="vault-secret"
              type="password"
              autoComplete="off"
              required
              placeholder="Enter server recovery secret"
              value={recoverySecret}
              onChange={(e) => setRecoverySecret(e.target.value)}
              className="flat-input text-sm"
            />
          </div>

          <div>
            <label htmlFor="vault-new-password" className="block text-xs font-semibold text-[#5B635D] mb-1.5">
              New Password (min 12 characters)
            </label>
            <div className="relative flex items-center">
              <input
                id="vault-new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={12}
                placeholder="At least 12 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="flat-input pe-11 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                className="absolute end-1 w-9 h-9 rounded-lg flex items-center justify-center text-[#5B635D] hover:text-[#1E2420] hover:bg-[#F1EDE4]"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="vault-confirm-password" className="block text-xs font-semibold text-[#5B635D] mb-1.5">
              Confirm New Password
            </label>
            <div className="relative flex items-center">
              <input
                id="vault-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={12}
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="flat-input pe-11 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((v) => !v)}
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute end-1 w-9 h-9 rounded-lg flex items-center justify-center text-[#5B635D] hover:text-[#1E2420] hover:bg-[#F1EDE4]"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <TurnstileWidget
            onToken={setTurnstileToken}
            resetKey={turnstileResetKey}
            className="flex justify-center"
          />

          {errorMsg && (
            <div
              role="alert"
              className="border-l-2 border-[#A63A3A] bg-[#F9EFEF] px-3 py-2 text-xs text-[#A63A3A] font-semibold"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-full bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-sm font-bold transition-colors disabled:opacity-60"
          >
            {busy ? 'Verifying...' : 'Verify Code & Reset Password'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default OwnerVaultRecoveryPage;
