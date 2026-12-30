// v7 - HttpOnly Cookie Session Auth (Admin, Rider, Customer) — Zero localStorage/sessionStorage auth tokens
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  clearLegacyAuthStorage,
  fetchAuthStatus,
  fetchCurrentStaff,
  getIdleTimeoutMsForRole,
  loginAccount,
  logoutStaff,
  refreshStaffSession,
  registerApiActivityListener,
  registerCustomer,
  setClientSessionActive,
  setupFirstAdmin,
  type AuthUser,
} from '../lib/apiService';
import type { Customer, Rider, UserRole } from '../types';

export type StaffRole = UserRole;

interface AuthContextValue {
  user: AuthUser | null;
  role: UserRole;
  riderProfile: Rider | null;
  customerProfile: Customer | null;
  loading: boolean;
  adminConfigured: boolean;
  defaultAdminUsername: string;
  sessionExpiredNotice: boolean;
  dismissSessionExpiredNotice: () => void;
  initialAdminRecoveryCodes: string[] | null;
  dismissInitialAdminRecoveryCodes: () => void;
  adminReloginRequired: boolean;
  triggerAdminRelogin: () => void;
  signIn: (username: string, password: string, turnstileToken?: string) => Promise<AuthUser>;
  signUpCustomer: (data: {
    name: string;
    username: string;
    email?: string;
    phone: string;
    password: string;
    houseNo?: string;
    lat?: number | null;
    lng?: number | null;
    turnstileToken?: string;
  }) => Promise<AuthUser>;
  claimAdmin: (username: string, password: string, setupSecret?: string) => Promise<{ recoveryCodes?: string[] }>;
  updateSessionFromAuth: (data: { user: AuthUser; token?: string }) => void;
  signOut: () => Promise<void>;
  refreshAuthRole: () => Promise<void>;
  ensureAuthStatusChecked: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_SLIDING_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

function isAuthRejection(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [role, setRole] = useState<UserRole>(null);
  const [riderProfile, setRiderProfile] = useState<Rider | null>(null);
  const [customerProfile, setCustomerProfile] = useState<Customer | null>(null);
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [defaultAdminUsername, setDefaultAdminUsername] = useState<string>('admintokra');
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<boolean>(false);
  const [initialAdminRecoveryCodes, setInitialAdminRecoveryCodes] = useState<string[] | null>(null);
  const [adminReloginRequired, setAdminReloginRequired] = useState<boolean>(false);

  const lastActivityRef = useRef<number>(Date.now());
  const lastBackendRefreshRef = useRef<number>(Date.now());
  const authStatusCheckedRef = useRef<boolean>(false);

  const clearSessionState = useCallback((expired = false) => {
    clearLegacyAuthStorage();
    setClientSessionActive(false);
    setUser(null);
    setRole(null);
    setRiderProfile(null);
    setCustomerProfile(null);
    setAdminReloginRequired(false);
    if (expired) {
      setSessionExpiredNotice(true);
    }
  }, []);

  const checkStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      authStatusCheckedRef.current = true;
      setAdminConfigured(status.adminConfigured);
    } catch {
      // keep default
    }
  }, []);

  const ensureAuthStatusChecked = useCallback(async () => {
    if (authStatusCheckedRef.current) return;
    await checkStatus();
  }, [checkStatus]);

  // Boot: clear any legacy localStorage/sessionStorage tokens and restore session via HttpOnly cookie (/api/auth/me)
  useEffect(() => {
    let active = true;
    clearLegacyAuthStorage();

    const restoreSession = async () => {
      try {
        const me = await fetchCurrentStaff();
        if (!active) return;
        const now = Date.now();
        lastActivityRef.current = now;
        lastBackendRefreshRef.current = now;
        setClientSessionActive(true);
        setUser(me.user);
        setRole(me.user.role);
        setRiderProfile(me.riderProfile);
        setCustomerProfile(me.customerProfile ?? null);
        setAdminConfigured(true);
        setSessionExpiredNotice(false);
        setAdminReloginRequired(false);
      } catch (err) {
        if (!active) return;
        setClientSessionActive(false);
        if (isAuthRejection(err)) {
          // Expected unauthenticated guest boot — do not flash "session expired" on cold load
          setUser(null);
          setRole(null);
          setRiderProfile(null);
          setCustomerProfile(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const userUid = user?.uid ?? null;
  const userRole = user?.role ?? role;

  useEffect(() => {
    if (!userUid) {
      setClientSessionActive(false);
      registerApiActivityListener(null);
      return;
    }

    setClientSessionActive(true);
    registerApiActivityListener((ts) => {
      lastActivityRef.current = ts;
    });

    const handleSessionExpiry = () => {
      setClientSessionActive(false);
      if (userRole === 'admin') {
        setAdminReloginRequired(true);
      } else {
        clearSessionState(true);
      }
    };

    const checkIdleAndRefresh = async (fromResume = false) => {
      const idleMs = Date.now() - lastActivityRef.current;
      const roleTimeoutMs = getIdleTimeoutMsForRole(userRole);
      if (idleMs >= roleTimeoutMs) {
        void logoutStaff().catch(() => {});
        handleSessionExpiry();
        return;
      }

      const sinceBackendRefresh = Date.now() - lastBackendRefreshRef.current;
      const isVisibleAndOnline =
        (typeof document === 'undefined' || document.visibilityState === 'visible') &&
        (typeof navigator === 'undefined' || navigator.onLine !== false);
      if (
        isVisibleAndOnline &&
        (sinceBackendRefresh >= TOKEN_SLIDING_REFRESH_INTERVAL_MS ||
          (fromResume && sinceBackendRefresh >= 60_000))
      ) {
        try {
          const refreshed = await refreshStaffSession();
          lastBackendRefreshRef.current = Date.now();
          setClientSessionActive(true);
          setUser(refreshed.user);
          setRole(refreshed.user.role);
          setRiderProfile(refreshed.riderProfile);
          setCustomerProfile(refreshed.customerProfile ?? null);
          setAdminReloginRequired(false);
        } catch (err) {
          if (isAuthRejection(err)) {
            handleSessionExpiry();
          }
        }
      }
    };

    const recordActivity = () => {
      const now = Date.now();
      const idleMs = now - lastActivityRef.current;
      if (idleMs >= getIdleTimeoutMsForRole(userRole)) {
        void logoutStaff().catch(() => {});
        handleSessionExpiry();
        return;
      }
      lastActivityRef.current = now;
      if (now - lastBackendRefreshRef.current >= TOKEN_SLIDING_REFRESH_INTERVAL_MS) {
        void checkIdleAndRefresh(false);
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
      'mousemove',
      'click',
    ];
    for (const ev of activityEvents) {
      window.addEventListener(ev, recordActivity, { passive: true });
    }

    const onVisibilityOrResume = () => {
      if (document.visibilityState === 'visible') {
        void checkIdleAndRefresh(true);
      }
    };
    const onFocusOrPageShow = () => {
      void checkIdleAndRefresh(true);
    };
    const onSession401 = () => {
      handleSessionExpiry();
    };
    document.addEventListener('visibilitychange', onVisibilityOrResume);
    window.addEventListener('focus', onFocusOrPageShow);
    window.addEventListener('pageshow', onFocusOrPageShow);
    window.addEventListener('tokra:auth-401', onSession401);

    const intervalId = window.setInterval(() => {
      void checkIdleAndRefresh(false);
    }, 30_000);

    return () => {
      registerApiActivityListener(null);
      for (const ev of activityEvents) {
        window.removeEventListener(ev, recordActivity);
      }
      document.removeEventListener('visibilitychange', onVisibilityOrResume);
      window.removeEventListener('focus', onFocusOrPageShow);
      window.removeEventListener('pageshow', onFocusOrPageShow);
      window.removeEventListener('tokra:auth-401', onSession401);
      window.clearInterval(intervalId);
    };
  }, [userUid, userRole, clearSessionState]);

  const signIn = async (username: string, password: string, turnstileToken?: string): Promise<AuthUser> => {
    const res = await loginAccount(username.trim(), password, turnstileToken);
    const now = Date.now();
    clearLegacyAuthStorage();
    lastActivityRef.current = now;
    lastBackendRefreshRef.current = now;
    setClientSessionActive(true);
    setUser(res.user);
    setRole(res.user.role);
    setRiderProfile(res.riderProfile ?? null);
    setCustomerProfile(res.customerProfile ?? null);
    setAdminConfigured(true);
    setSessionExpiredNotice(false);
    setAdminReloginRequired(false);
    return res.user;
  };

  const signUpCustomer = async (data: {
    name: string;
    username: string;
    email?: string;
    phone: string;
    password: string;
    houseNo?: string;
    lat?: number | null;
    lng?: number | null;
    turnstileToken?: string;
  }): Promise<AuthUser> => {
    const res = await registerCustomer(data);
    const now = Date.now();
    clearLegacyAuthStorage();
    lastActivityRef.current = now;
    lastBackendRefreshRef.current = now;
    setClientSessionActive(true);
    setUser(res.user);
    setRole('customer');
    setRiderProfile(null);
    setCustomerProfile(res.customerProfile ?? null);
    setSessionExpiredNotice(false);
    return res.user;
  };

  const claimAdmin = async (
    username: string,
    password: string,
    setupSecret?: string
  ): Promise<{ recoveryCodes?: string[] }> => {
    const res = await setupFirstAdmin(username.trim(), password, setupSecret);
    const now = Date.now();
    clearLegacyAuthStorage();
    lastActivityRef.current = now;
    lastBackendRefreshRef.current = now;
    setClientSessionActive(true);
    setUser(res.user);
    setRole('admin');
    setRiderProfile(null);
    setCustomerProfile(null);
    setAdminConfigured(true);
    setDefaultAdminUsername(res.user.username);
    setSessionExpiredNotice(false);
    setAdminReloginRequired(false);
    if (Array.isArray(res.recoveryCodes) && res.recoveryCodes.length > 0) {
      setInitialAdminRecoveryCodes(res.recoveryCodes);
    }
    return { recoveryCodes: res.recoveryCodes };
  };

  const updateSessionFromAuth = useCallback((data: { user: AuthUser; token?: string }) => {
    const now = Date.now();
    clearLegacyAuthStorage();
    lastActivityRef.current = now;
    lastBackendRefreshRef.current = now;
    setClientSessionActive(true);
    setUser(data.user);
    setRole(data.user.role);
    if (data.user.role === 'admin') {
      setDefaultAdminUsername(data.user.username);
    }
    setSessionExpiredNotice(false);
    setAdminReloginRequired(false);
  }, []);

  const signOut = async () => {
    setSessionExpiredNotice(false);
    setInitialAdminRecoveryCodes(null);
    await logoutStaff();
    clearSessionState(false);
  };

  const refreshAuthRole = useCallback(async () => {
    try {
      const me = await fetchCurrentStaff();
      const now = Date.now();
      lastActivityRef.current = now;
      lastBackendRefreshRef.current = now;
      setClientSessionActive(true);
      setUser(me.user);
      setRole(me.user.role);
      setRiderProfile(me.riderProfile);
      setCustomerProfile(me.customerProfile ?? null);
      setSessionExpiredNotice(false);
      setAdminReloginRequired(false);
    } catch (err) {
      if (isAuthRejection(err)) {
        setClientSessionActive(false);
        if (role === 'admin') {
          setAdminReloginRequired(true);
        } else {
          clearSessionState(true);
          await checkStatus();
        }
      }
    }
  }, [checkStatus, clearSessionState, role]);

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        riderProfile,
        customerProfile,
        loading,
        adminConfigured,
        defaultAdminUsername,
        sessionExpiredNotice,
        dismissSessionExpiredNotice: () => setSessionExpiredNotice(false),
        initialAdminRecoveryCodes,
        dismissInitialAdminRecoveryCodes: () => setInitialAdminRecoveryCodes(null),
        adminReloginRequired,
        triggerAdminRelogin: () => setAdminReloginRequired(true),
        signIn,
        signUpCustomer,
        claimAdmin,
        updateSessionFromAuth,
        signOut,
        refreshAuthRole,
        ensureAuthStatusChecked,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
