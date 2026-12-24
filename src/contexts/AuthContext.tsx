// v6 - Unified Auto-Role Authentication (Admin, Rider, Customer) with 1-hour idle timeout
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  fetchAuthStatus,
  fetchCurrentStaff,
  getApiAuthToken,
  getIdleTimeoutMsForRole,
  getStaffSessionStorageKey,
  getStoredStaffSessionInfo,
  loginAccount,
  logoutStaff,
  refreshStaffSession,
  registerCustomer,
  setApiAuthSession,
  setupFirstAdmin,
  syncApiAuthTokenFromStorage,
  touchStaffSessionActivity,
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
  updateSessionFromAuth: (data: { token: string; user: AuthUser }) => void;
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

  const lastTouchWriteRef = useRef<number>(Date.now());
  const lastBackendRefreshRef = useRef<number>(Date.now());
  const authStatusCheckedRef = useRef<boolean>(false);

  const clearSessionState = useCallback((expired = false) => {
    setApiAuthSession(null);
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

  useEffect(() => {
    let active = true;

    const restoreSession = async () => {
      try {
        const stored = getStoredStaffSessionInfo();
        if (!stored) {
          return;
        }
        if (stored.expired) {
          if (active) clearSessionState(true);
          return;
        }

        syncApiAuthTokenFromStorage();
        if (stored.user && active) {
          setUser(stored.user);
          setRole(stored.user.role);
          setRiderProfile(stored.riderProfile ?? null);
          setCustomerProfile(stored.customerProfile ?? null);
          setAdminConfigured(true);
          setSessionExpiredNotice(false);
          setLoading(false);
        }

        try {
          const me = await fetchCurrentStaff();
          if (!active) return;
          if (me.token) {
            setApiAuthSession(
              {
                token: me.token,
                user: me.user,
                riderProfile: me.riderProfile,
                customerProfile: me.customerProfile ?? null,
              },
              Date.now()
            );
            lastTouchWriteRef.current = Date.now();
            lastBackendRefreshRef.current = Date.now();
          }
          setUser(me.user);
          setRole(me.user.role);
          setRiderProfile(me.riderProfile);
          setCustomerProfile(me.customerProfile ?? null);
          setAdminConfigured(true);
          setSessionExpiredNotice(false);
        } catch (err) {
          if (!active) return;
          if (isAuthRejection(err)) {
            clearSessionState(true);
            await checkStatus();
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void restoreSession();
    return () => {
      active = false;
    };
  }, [checkStatus, clearSessionState]);

  const userUid = user?.uid ?? null;
  const userRole = user?.role ?? role;

  useEffect(() => {
    if (!userUid) return;

    const handleSessionExpiry = () => {
      if (userRole === 'admin') {
        setAdminReloginRequired(true);
      } else {
        clearSessionState(true);
      }
    };

    const checkIdleAndRefresh = async (fromResume = false) => {
      const stored = getStoredStaffSessionInfo();
      if (!stored) {
        if (userRole === 'admin') {
          setAdminReloginRequired(true);
        } else {
          clearSessionState(false);
        }
        return;
      }
      const idleMs = Date.now() - stored.lastActivity;
      const roleTimeoutMs = getIdleTimeoutMsForRole(stored.user?.role ?? userRole);
      if (idleMs >= roleTimeoutMs) {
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
          if (refreshed.token) {
            setApiAuthSession(
              {
                token: refreshed.token,
                user: refreshed.user,
                riderProfile: refreshed.riderProfile,
                customerProfile: refreshed.customerProfile ?? null,
              },
              stored.lastActivity
            );
            lastBackendRefreshRef.current = Date.now();
            setUser(refreshed.user);
            setRole(refreshed.user.role);
            setRiderProfile(refreshed.riderProfile);
            setCustomerProfile(refreshed.customerProfile ?? null);
            setAdminReloginRequired(false);
          }
        } catch (err) {
          if (isAuthRejection(err)) {
            handleSessionExpiry();
          }
        }
      }
    };

    const recordActivity = () => {
      const now = Date.now();
      const stored = getStoredStaffSessionInfo();
      if (stored && stored.expired) {
        handleSessionExpiry();
        return;
      }
      if (now - lastTouchWriteRef.current >= 5_000) {
        lastTouchWriteRef.current = now;
        touchStaffSessionActivity(now);
      }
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
    const onAdmin401 = () => {
      if (userRole === 'admin') {
        setAdminReloginRequired(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityOrResume);
    window.addEventListener('focus', onFocusOrPageShow);
    window.addEventListener('pageshow', onFocusOrPageShow);
    window.addEventListener('tokra:auth-401', onAdmin401);

    const onStorageChange = (e: StorageEvent) => {
      if (e.key !== getStaffSessionStorageKey()) return;
      if (!e.newValue) {
        if (userRole === 'admin') {
          setAdminReloginRequired(true);
        } else {
          clearSessionState(false);
        }
      } else {
        const nextToken = syncApiAuthTokenFromStorage();
        if (!nextToken) {
          handleSessionExpiry();
        }
      }
    };
    window.addEventListener('storage', onStorageChange);

    const intervalId = window.setInterval(() => {
      void checkIdleAndRefresh(false);
    }, 30_000);

    return () => {
      for (const ev of activityEvents) {
        window.removeEventListener(ev, recordActivity);
      }
      document.removeEventListener('visibilitychange', onVisibilityOrResume);
      window.removeEventListener('focus', onFocusOrPageShow);
      window.removeEventListener('pageshow', onFocusOrPageShow);
      window.removeEventListener('tokra:auth-401', onAdmin401);
      window.removeEventListener('storage', onStorageChange);
      window.clearInterval(intervalId);
    };
  }, [userUid, userRole, clearSessionState]);

  const signIn = async (username: string, password: string, turnstileToken?: string): Promise<AuthUser> => {
    const res = await loginAccount(username.trim(), password, turnstileToken);
    const now = Date.now();
    setApiAuthSession(
      {
        token: res.token,
        user: res.user,
        riderProfile: res.riderProfile ?? null,
        customerProfile: res.customerProfile ?? null,
      },
      now
    );
    lastTouchWriteRef.current = now;
    lastBackendRefreshRef.current = now;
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
    setApiAuthSession(
      {
        token: res.token,
        user: res.user,
        riderProfile: null,
        customerProfile: res.customerProfile ?? null,
      },
      now
    );
    lastTouchWriteRef.current = now;
    lastBackendRefreshRef.current = now;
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
    setApiAuthSession({ token: res.token, user: res.user, riderProfile: null, customerProfile: null }, now);
    lastTouchWriteRef.current = now;
    lastBackendRefreshRef.current = now;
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

  const updateSessionFromAuth = useCallback((data: { token: string; user: AuthUser }) => {
    const now = Date.now();
    setApiAuthSession(
      {
        token: data.token,
        user: data.user,
      },
      now
    );
    lastTouchWriteRef.current = now;
    lastBackendRefreshRef.current = now;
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
    if (!getApiAuthToken()) {
      if (role === 'admin') {
        setAdminReloginRequired(true);
        return;
      }
      clearSessionState(false);
      await checkStatus();
      return;
    }
    try {
      const me = await fetchCurrentStaff();
      if (me.token) {
        setApiAuthSession(
          {
            token: me.token,
            user: me.user,
            riderProfile: me.riderProfile,
            customerProfile: me.customerProfile ?? null,
          },
          Date.now()
        );
        lastTouchWriteRef.current = Date.now();
        lastBackendRefreshRef.current = Date.now();
      }
      setUser(me.user);
      setRole(me.user.role);
      setRiderProfile(me.riderProfile);
      setCustomerProfile(me.customerProfile ?? null);
      setSessionExpiredNotice(false);
      setAdminReloginRequired(false);
    } catch (err) {
      if (isAuthRejection(err)) {
        if (role === 'admin') {
          setAdminReloginRequired(true);
        } else {
          clearSessionState(true);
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
