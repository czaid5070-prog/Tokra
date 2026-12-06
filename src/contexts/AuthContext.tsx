// v5 - Worker / D1 Bearer token authentication with resilient localStorage persistence & 1-hour idle timeout
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  fetchAuthStatus,
  fetchCurrentStaff,
  getApiAuthToken,
  getStaffSessionStorageKey,
  getStoredStaffSessionInfo,
  loginStaff,
  logoutStaff,
  refreshStaffSession,
  setApiAuthSession,
  setupFirstAdmin,
  STAFF_IDLE_TIMEOUT_MS,
  syncApiAuthTokenFromStorage,
  touchStaffSessionActivity,
  type AuthUser,
} from '../lib/apiService';
import type { Rider, SubAdmin } from '../types';

export type StaffRole = 'admin' | 'sub_admin' | 'rider' | null;

interface AuthContextValue {
  user: AuthUser | null;
  role: StaffRole;
  riderProfile: Rider | null;
  subAdminProfile: SubAdmin | null;
  loading: boolean;
  adminConfigured: boolean;
  defaultAdminUsername: string;
  sessionExpiredNotice: boolean;
  dismissSessionExpiredNotice: () => void;
  signIn: (username: string, password: string) => Promise<void>;
  claimAdmin: (username: string, password: string) => Promise<void>;
  updateSessionFromAuth: (data: { token: string; user: AuthUser }) => void;
  signOut: () => Promise<void>;
  refreshAuthRole: () => Promise<void>;
  ensureAuthStatusChecked: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_SLIDING_REFRESH_INTERVAL_MS = 5 * 60 * 1000; // Slide backend token every 5m while active

function isAuthRejection(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [role, setRole] = useState<StaffRole>(null);
  const [riderProfile, setRiderProfile] = useState<Rider | null>(null);
  const [subAdminProfile, setSubAdminProfile] = useState<SubAdmin | null>(null);
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [defaultAdminUsername, setDefaultAdminUsername] = useState<string>('admintokra');
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<boolean>(false);

  const lastTouchWriteRef = useRef<number>(Date.now());
  const lastBackendRefreshRef = useRef<number>(Date.now());
  const authStatusCheckedRef = useRef<boolean>(false);

  const clearSessionState = useCallback((expired = false) => {
    setApiAuthSession(null);
    setUser(null);
    setRole(null);
    setRiderProfile(null);
    setSubAdminProfile(null);
    if (expired) {
      setSessionExpiredNotice(true);
    }
  }, []);

  const checkStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      authStatusCheckedRef.current = true;
      setAdminConfigured(status.adminConfigured);
      if (status.defaultUsername) {
        setDefaultAdminUsername(status.defaultUsername);
      }
    } catch {
      // keep default
    }
  }, []);

  const ensureAuthStatusChecked = useCallback(async () => {
    if (authStatusCheckedRef.current) return;
    await checkStatus();
  }, [checkStatus]);

  // Restore persisted session on page load / reload / PWA launch if within 1-hour idle window
  useEffect(() => {
    let active = true;

    const restoreSession = async () => {
      try {
        const stored = getStoredStaffSessionInfo();
        if (!stored) {
          // Skip /api/auth/status on normal customer storefront visits; LoginPage checks lazily if opened
          return;
        }
        if (stored.expired) {
          if (active) clearSessionState(true);
          return;
        }

        // Hydrate immediately from valid non-expired localStorage session so PWA reloads/route changes don't bounce
        syncApiAuthTokenFromStorage();
        if (stored.user && active) {
          setUser(stored.user);
          setRole(stored.user.role);
          setRiderProfile(stored.riderProfile ?? null);
          setSubAdminProfile(stored.subAdminProfile ?? null);
          setAdminConfigured(true);
          setSessionExpiredNotice(false);
          setLoading(false);
        }

        // Verify and slide token against backend without wiping valid session on transient network/5xx errors
        try {
          const me = await fetchCurrentStaff();
          if (!active) return;
          if (me.token) {
            setApiAuthSession(
              {
                token: me.token,
                user: me.user,
                riderProfile: me.riderProfile,
                subAdminProfile: me.subAdminProfile ?? null,
              },
              Date.now()
            );
            lastTouchWriteRef.current = Date.now();
            lastBackendRefreshRef.current = Date.now();
          }
          setUser(me.user);
          setRole(me.user.role);
          setRiderProfile(me.riderProfile);
          setSubAdminProfile(me.subAdminProfile ?? null);
          setAdminConfigured(true);
          setSessionExpiredNotice(false);
        } catch (err) {
          if (!active) return;
          if (isAuthRejection(err)) {
            clearSessionState(true);
            await checkStatus();
          }
          // For offline / transient network errors, preserve hydrated session until connectivity resumes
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

  // 1-hour inactivity/idle timeout & sliding backend token refresh while user is active
  useEffect(() => {
    if (!userUid) return;

    const checkIdleAndRefresh = async (fromResume = false) => {
      const stored = getStoredStaffSessionInfo();
      if (!stored) {
        clearSessionState(false);
        return;
      }
      const idleMs = Date.now() - stored.lastActivity;
      if (idleMs >= STAFF_IDLE_TIMEOUT_MS) {
        clearSessionState(true);
        return;
      }

      const sinceBackendRefresh = Date.now() - lastBackendRefreshRef.current;
      if (
        sinceBackendRefresh >= TOKEN_SLIDING_REFRESH_INTERVAL_MS ||
        (fromResume && sinceBackendRefresh >= 60_000)
      ) {
        try {
          const refreshed = await refreshStaffSession();
          if (refreshed.token) {
            // Preserve real user lastActivity timestamp unless triggered by resume/activity
            setApiAuthSession(
              {
                token: refreshed.token,
                user: refreshed.user,
                riderProfile: refreshed.riderProfile,
                subAdminProfile: refreshed.subAdminProfile ?? null,
              },
              stored.lastActivity
            );
            lastBackendRefreshRef.current = Date.now();
            setUser(refreshed.user);
            setRole(refreshed.user.role);
            setRiderProfile(refreshed.riderProfile);
            setSubAdminProfile(refreshed.subAdminProfile ?? null);
          }
        } catch (err) {
          if (isAuthRejection(err)) {
            clearSessionState(true);
          }
          // Ignore transient offline/network errors so PWA doesn't log out on spotty mobile data
        }
      }
    };

    const recordActivity = () => {
      const now = Date.now();
      const stored = getStoredStaffSessionInfo();
      if (stored && stored.expired) {
        clearSessionState(true);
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
    document.addEventListener('visibilitychange', onVisibilityOrResume);
    window.addEventListener('focus', onFocusOrPageShow);
    window.addEventListener('pageshow', onFocusOrPageShow);

    const onStorageChange = (e: StorageEvent) => {
      if (e.key !== getStaffSessionStorageKey()) return;
      if (!e.newValue) {
        clearSessionState(false);
      } else {
        const nextToken = syncApiAuthTokenFromStorage();
        if (!nextToken) {
          clearSessionState(true);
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
      window.removeEventListener('storage', onStorageChange);
      window.clearInterval(intervalId);
    };
  }, [userUid, clearSessionState]);

  const signIn = async (username: string, password: string) => {
    const res = await loginStaff(username.trim(), password);
    const now = Date.now();
    setApiAuthSession(
      {
        token: res.token,
        user: res.user,
        riderProfile: res.riderProfile ?? null,
        subAdminProfile: res.subAdminProfile ?? null,
      },
      now
    );
    lastTouchWriteRef.current = now;
    lastBackendRefreshRef.current = now;
    setUser(res.user);
    setRole(res.user.role);
    setRiderProfile(res.riderProfile ?? null);
    setSubAdminProfile(res.subAdminProfile ?? null);
    setAdminConfigured(true);
    setSessionExpiredNotice(false);
  };

  const claimAdmin = async (username: string, password: string) => {
    const res = await setupFirstAdmin(username.trim(), password);
    const now = Date.now();
    setApiAuthSession({ token: res.token, user: res.user, riderProfile: null, subAdminProfile: null }, now);
    lastTouchWriteRef.current = now;
    lastBackendRefreshRef.current = now;
    setUser(res.user);
    setRole('admin');
    setRiderProfile(null);
    setSubAdminProfile(null);
    setAdminConfigured(true);
    setDefaultAdminUsername(res.user.username);
    setSessionExpiredNotice(false);
  };

  const updateSessionFromAuth = useCallback((data: { token: string; user: AuthUser }) => {
    const now = Date.now();
    setApiAuthSession(
      {
        token: data.token,
        user: data.user,
        riderProfile: null,
        subAdminProfile: null,
      },
      now
    );
    lastTouchWriteRef.current = now;
    lastBackendRefreshRef.current = now;
    setUser(data.user);
    setRole(data.user.role);
    setDefaultAdminUsername(data.user.username);
    setSessionExpiredNotice(false);
  }, []);

  const signOut = async () => {
    setSessionExpiredNotice(false);
    await logoutStaff();
    clearSessionState(false);
  };

  const refreshAuthRole = useCallback(async () => {
    if (!getApiAuthToken()) {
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
            subAdminProfile: me.subAdminProfile ?? null,
          },
          Date.now()
        );
        lastTouchWriteRef.current = Date.now();
        lastBackendRefreshRef.current = Date.now();
      }
      setUser(me.user);
      setRole(me.user.role);
      setRiderProfile(me.riderProfile);
      setSubAdminProfile(me.subAdminProfile ?? null);
      setSessionExpiredNotice(false);
    } catch (err) {
      if (isAuthRejection(err)) {
        clearSessionState(true);
      }
    }
  }, [checkStatus, clearSessionState]);

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        riderProfile,
        subAdminProfile,
        loading,
        adminConfigured,
        defaultAdminUsername,
        sessionExpiredNotice,
        dismissSessionExpiredNotice: () => setSessionExpiredNotice(false),
        signIn,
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
