import React, { createContext, useContext, useEffect, useState } from 'react';
import type { CustomerProfile } from '@fixora/shared';
import { webApi, type BackendUser } from '@/lib/api';

const TOKEN_STORAGE_KEY = 'resolveai_jwt_token';

interface AuthContextValue {
  user: CustomerProfile | null;
  token: string | null;
  loading: boolean;
  loginWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerWithEmail: (
    fullName: string,
    email: string,
    password: string,
    role?: 'customer' | 'technician' | 'admin',
    adminInviteCode?: string,
    technicianDetails?: {
      phone?: string;
      serviceArea?: string;
      applianceExpertise?: string[];
      brandExpertise?: string[];
    }
  ) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function mapBackendUser(u: BackendUser): CustomerProfile {
  return {
    uid: String(u.id),
    email: u.email,
    displayName: u.fullName,
    photoURL: null,
    providerId: 'mysql-jwt',
    role: u.role || 'customer',
    emailVerified: true,
  };
}

function readStoredToken(): string | null {
  return (
    window.localStorage.getItem(TOKEN_STORAGE_KEY) ||
    window.sessionStorage.getItem(TOKEN_STORAGE_KEY)
  );
}

function saveStoredToken(token: string, rememberMe: boolean): void {
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  if (rememberMe) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  }
}

function clearStoredToken(): void {
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<CustomerProfile | null>(null);
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    const existingToken = readStoredToken();
    if (!existingToken) {
      setLoading(false);
      return;
    }

    webApi
      .me(existingToken)
      .then(({ user: backendUser }) => {
        if (!active) return;
        setUser(mapBackendUser(backendUser));
        setToken(existingToken);
      })
      .catch(() => {
        if (!active) return;
        clearStoredToken();
        setUser(null);
        setToken(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const loginWithEmail = async (
    email: string,
    password: string,
    rememberMe: boolean
  ) => {
    const res = await webApi.login({
      email: email.trim(),
      password,
      rememberMe,
    });
    saveStoredToken(res.token, rememberMe);
    setToken(res.token);
    setUser(mapBackendUser(res.user));
  };

  const registerWithEmail = async (
    fullName: string,
    email: string,
    password: string,
    role: 'customer' | 'technician' | 'admin' = 'customer',
    adminInviteCode?: string,
    technicianDetails?: {
      phone?: string;
      serviceArea?: string;
      applianceExpertise?: string[];
      brandExpertise?: string[];
    }
  ) => {
    const res = await webApi.register({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
      role,
      adminInviteCode,
      ...(technicianDetails || {}),
    });
    saveStoredToken(res.token, true);
    setToken(res.token);
    setUser(mapBackendUser(res.user));
  };

  const logout = async () => {
    clearStoredToken();
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        loginWithEmail,
        registerWithEmail,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
