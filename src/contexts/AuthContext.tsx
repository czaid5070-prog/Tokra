// v3 - Worker / D1 Bearer token authentication (stored in React memory only)
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  fetchAuthStatus,
  fetchCurrentStaff,
  getApiAuthToken,
  loginStaff,
  logoutStaff,
  setApiAuthToken,
  setupFirstAdmin,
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
  signIn: (email: string, password: string) => Promise<void>;
  claimAdmin: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshAuthRole: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [role, setRole] = useState<StaffRole>(null);
  const [riderProfile, setRiderProfile] = useState<Rider | null>(null);
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);

  const checkStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAdminConfigured(status.adminConfigured);
    } catch {
      // keep default
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const signIn = async (email: string, password: string) => {
    const res = await loginStaff(email.trim(), password);
    setApiAuthToken(res.token);
    setUser(res.user);
    setRole(res.user.role);
    setRiderProfile(res.riderProfile ?? null);
    setAdminConfigured(true);
  };

  const claimAdmin = async (email: string, password: string) => {
    const res = await setupFirstAdmin(email.trim(), password);
    setApiAuthToken(res.token);
    setUser(res.user);
    setRole('admin');
    setRiderProfile(null);
    setAdminConfigured(true);
  };

  const signOut = async () => {
    await logoutStaff();
    setApiAuthToken(null);
    setUser(null);
    setRole(null);
    setRiderProfile(null);
  };

  const refreshAuthRole = async () => {
    if (!getApiAuthToken()) {
      await checkStatus();
      return;
    }
    try {
      const me = await fetchCurrentStaff();
      setUser(me.user);
      setRole(me.user.role);
      setRiderProfile(me.riderProfile);
    } catch {
      setApiAuthToken(null);
      setUser(null);
      setRole(null);
      setRiderProfile(null);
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
