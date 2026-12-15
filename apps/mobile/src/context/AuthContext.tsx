import React, { createContext, useContext, useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { CustomerProfile } from '@fixora/shared';
import {
  apiBaseUrl,
  ApiError,
  getCurrentUserApi,
  isApiConfigured,
  loginApi,
  registerApi,
  type BackendUser,
} from '@/lib/api';

const TOKEN_STORAGE_KEY = 'fixora.auth.token';

interface AuthContextValue {
  user: CustomerProfile | null;
  token: string | null;
  loading: boolean;
  isConfigured: boolean;
  apiUrl: string;
  loginWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerWithEmail: (fullName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function mapBackendUser(backendUser: BackendUser): CustomerProfile {
  return {
    uid: String(backendUser.id),
    email: backendUser.email,
    displayName: backendUser.fullName || backendUser.email.split('@')[0] || 'Customer',
    photoURL: null,
    providerId: 'mysql-jwt',
    role: backendUser.role || 'customer',
    emailVerified: true,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<CustomerProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let isMounted = true;

    const restoreSession = async () => {
      if (!isApiConfigured) {
        if (isMounted) setLoading(false);
        return;
      }

      try {
        const storedToken = await SecureStore.getItemAsync(TOKEN_STORAGE_KEY);
        if (!storedToken) {
          if (isMounted) setLoading(false);
          return;
        }

        const meResponse = await getCurrentUserApi(storedToken);
        if (!isMounted) return;

        setToken(storedToken);
        setUser(mapBackendUser(meResponse.user));
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY).catch(() => {});
        }
        if (isMounted) {
          setToken(null);
          setUser(null);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    restoreSession();

    return () => {
      isMounted = false;
    };
  }, []);

  const loginWithEmail = async (email: string, password: string, rememberMe: boolean) => {
    const response = await loginApi(email, password, rememberMe);

    if (rememberMe) {
      await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, response.token);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY).catch(() => {});
    }

    setToken(response.token);
    setUser(mapBackendUser(response.user));
  };

  const registerWithEmail = async (fullName: string, email: string, password: string) => {
    const response = await registerApi(fullName, email, password);
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, response.token);
    setToken(response.token);
    setUser(mapBackendUser(response.user));
  };

  const logout = async () => {
    await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY).catch(() => {});
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isConfigured: isApiConfigured,
        apiUrl: apiBaseUrl,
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
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
