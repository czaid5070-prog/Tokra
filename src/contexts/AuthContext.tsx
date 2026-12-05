// v4 - Worker / D1 Bearer token authentication with localStorage persistence & 1-hour idle timeout
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  fetchAuthStatus,
  fetchCurrentStaff,
  getApiAuthToken,
  getStaffSessionStorageKey,
  getStoredStaffSessionInfo,
  loginStaff,
  logoutStaff,
  refreshStaffSession,
  setApiAuthToken,
  setupFirstAdmin,
  STAFF_IDLE_TIMEOUT_MS,
  touchStaffSessionActivity,
  type AuthUser,
} from '../lib/apiService';
import type { Rider } from '../types';

export type StaffRole = 'admin' | 'rider' | null;

interface AuthContextValue {
  user: AuthUser | null;
  role: StaffRole;
  riderProfile: Rider | null;
  loading: boolean;
  adminConfigured: boolean;
  sessionExpiredNotice: boolean;
  dismissSessionExpiredNotice: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  claimAdmin: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshAuthRole: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_SLIDING_REFRESH_INTERVAL_MS = 10 * 60 * 1000; // Refresh backend token every 10m while active

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [role, setRole] = useState<StaffRole>(null);
  const [riderProfile, setRiderProfile] = useState<Rider | null>(null);
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<boolean>(false);

  const lastTouchWriteRef = useRef<number>(Date.now());
  const lastBackendRefreshRef = useRef<number>(Date.now());

  const clearSessionState = useCallback((expired = false) => {
    setApiAuthToken(null);
    setUser(null);
    setRole(null);
    setRiderProfile(null);
    if (expired) {
      setSessionExpiredNotice(true);
    }
  }, []);

  const checkStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAdminConfigured(status.adminConfigured);
    } catch {
      // keep default
    }
  }, []);

  // Restore persisted session on page load / reload if within 1-hour idle window
  useEffect(() => {
    let active = true;

    const restoreSession = async () => {
      try {
        const stored = getStoredStaffSessionInfo();
        if (!stored) {
          await checkStatus();
          return;
        }
        if (stored.expired) {
          if (active) clearSessionState(true);
          await checkStatus();
          return;
        }

        // Token exists and is within 1-hour idle window; verify & slide token on backend
        setApiAuthToken(stored.token);
        try {
          const me = await fetchCurrentStaff();
          if (!active) return;
          if (me.token) {
            setApiAuthToken(me.token);
            lastBackendRefreshRef.current = Date.now();
          }
          setUser(me.user);
          setRole(me.user.role);
          setRiderProfile(me.riderProfile);
          setAdminConfigured(true);
          setSessionExpiredNotice(false);
        } catch {
          if (!active) return;
          clearSessionState(true);
          await checkStatus();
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

  // 1-hour inactivity/idle timeout & sliding backend token refresh while user is active
  useEffect(() => {
    if (!user) return;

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
    };

    const checkIdleAndRefresh = async (fromVisibilityResume = false) => {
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

      // If active within the idle window, keep backend token fresh periodically or on tab resume
      const sinceBackendRefresh = Date.now() - lastBackendRefreshRef.current;
      if (sinceBackendRefresh >= TOKEN_SLIDING_REFRESH_INTERVAL_MS || (fromVisibilityResume && sinceBackendRefresh >= 60_000)) {
        try {
          const refreshed = await refreshStaffSession();
          if (refreshed.token) {
            setApiAuthToken(refreshed.token);
            touchStaffSessionActivity(stored.lastActivity); // preserve real user idle timestamp
            lastBackendRefreshRef.current = Date.now();
            setUser(refreshed.user);
            setRole(refreshed.user.role);
            setRiderProfile(refreshed.riderProfile);
          }
        } catch {
          clearSessionState(true);
        }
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

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkIdleAndRefresh(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const onStorageChange = (e: StorageEvent) => {
      if (e.key === getStaffSessionStorageKey() && !e.newValue) {
        clearSessionState(false);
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
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('storage', onStorageChange);
      window.clearInterval(intervalId);
    };
  }, [user, clearSessionState]);

  const signIn = async (email: string, password: string) => {
    const res = await loginStaff(email.trim(), password);
    setApiAuthToken(res.token);
    lastTouchWriteRef.current = Date.now();
    lastBackendRefreshRef.current = Date.now();
    setUser(res.user);
    setRole(res.user.role);
    setRiderProfile(res.riderProfile ?? null);
    setAdminConfigured(true);
    setSessionExpiredNotice(false);
  };

  const claimAdmin = async (email: string, password: string) => {
    const res = await setupFirstAdmin(email.trim(), password);
    setApiAuthToken(res.token);
    lastTouchWriteRef.current = Date.now();
    lastBackendRefreshRef.current = Date.now();
    setUser(res.user);
    setRole('admin');
    setRiderProfile(null);
    setAdminConfigured(true);
    setSessionExpiredNotice(false);
  };

  const signOut = async () => {
    setSessionExpiredNotice(false);
    await logoutStaff();
    clearSessionState(false);
  };

  const refreshAuthRole = async () => {
    if (!getApiAuthToken()) {
      clearSessionState(false);
      await checkStatus();
      return;
    }
    try {
      const me = await fetchCurrentStaff();
      if (me.token) {
        setApiAuthToken(me.token);
        lastBackendRefreshRef.current = Date.now();
      }
      setUser(me.user);
      setRole(me.user.role);
      setRiderProfile(me.riderProfile);
      setSessionExpiredNotice(false);
    } catch {
      clearSessionState(true);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        riderProfile,
        loading,
        adminConfigured,
        sessionExpiredNotice,
        dismissSessionExpiredNotice: () => setSessionExpiredNotice(false),
        signIn,
        claimAdmin,
        signOut,
        refreshAuthRole,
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
