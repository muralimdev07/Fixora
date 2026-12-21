import React, { createContext, useContext, useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { CustomerProfile } from '@fixora/shared';
import {
  ApiError,
  checkBackendHealthApi,
  customerLoginApi,
  customerRegisterApi,
  getActiveApiBaseUrl,
  getCurrentUserApi,
  hydrateRuntimeApiBaseUrl,
  loginApi,
  registerApi,
  setRuntimeApiBaseUrl,
  technicianLoginApi,
  technicianRegisterApi,
  type BackendUser,
  type HealthCheckResult,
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
  loginCustomer: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerCustomer: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<void>;
  loginTechnician: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerTechnician: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    applianceExpertise: string[];
    brandExpertise: string[];
    serviceArea: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  updateApiUrl: (nextUrl: string | null) => Promise<string>;
  testServerConnection: (candidateUrl?: string) => Promise<HealthCheckResult>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function mapBackendUser(backendUser: BackendUser): CustomerProfile {
  return {
    uid: String(backendUser.id),
    email: backendUser.email,
    displayName: backendUser.fullName || backendUser.email.split('@')[0] || 'User',
    phone: backendUser.phone || null,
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
  const [apiUrl, setApiUrl] = useState<string>(() => getActiveApiBaseUrl());

  useEffect(() => {
    let isMounted = true;

    const restoreSession = async () => {
      const resolvedUrl = await hydrateRuntimeApiBaseUrl();
      if (isMounted) {
        setApiUrl(resolvedUrl);
      }

      if (!resolvedUrl) {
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

        setApiUrl(getActiveApiBaseUrl());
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

  const persistSession = async (
    authResponse: { token: string; user: BackendUser },
    rememberMe: boolean
  ) => {
    setApiUrl(getActiveApiBaseUrl());
    if (rememberMe) {
      await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, authResponse.token);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY).catch(() => {});
    }
    setToken(authResponse.token);
    setUser(mapBackendUser(authResponse.user));
  };

  const loginWithEmail = async (email: string, password: string, rememberMe: boolean) => {
    const response = await loginApi(email, password, rememberMe);
    await persistSession(response, rememberMe);
  };

  const registerWithEmail = async (fullName: string, email: string, password: string) => {
    const response = await registerApi(fullName, email, password);
    await persistSession(response, true);
  };

  const loginCustomer = async (email: string, password: string, rememberMe: boolean) => {
    const response = await customerLoginApi(email, password, rememberMe);
    if (response.user.role !== 'customer') {
      throw new ApiError(
        'This account is not a Customer account. Please sign in through the matching mode.',
        403
      );
    }
    await persistSession(response, rememberMe);
  };

  const registerCustomer = async (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }) => {
    const response = await customerRegisterApi(payload);
    if (response.user.role !== 'customer') {
      throw new ApiError('Unexpected account role returned for customer signup.', 403);
    }
    await persistSession(response, true);
  };

  const loginTechnician = async (email: string, password: string, rememberMe: boolean) => {
    const response = await technicianLoginApi(email, password, rememberMe);
    if (response.user.role !== 'technician') {
      throw new ApiError(
        'This account is not a Technician account. Please sign in through Customer Mode.',
        403
      );
    }
    await persistSession(response, rememberMe);
  };

  const registerTechnician = async (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    applianceExpertise: string[];
    brandExpertise: string[];
    serviceArea: string;
  }) => {
    const response = await technicianRegisterApi(payload);
    if (response.user.role !== 'technician') {
      throw new ApiError('Unexpected account role returned for technician signup.', 403);
    }
    await persistSession(response, true);
  };

  const logout = async () => {
    await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY).catch(() => {});
    setToken(null);
    setUser(null);
  };

  const updateApiUrl = async (nextUrl: string | null) => {
    const updated = await setRuntimeApiBaseUrl(nextUrl);
    setApiUrl(updated);
    return updated;
  };

  const testServerConnection = async (candidateUrl?: string) => {
    const result = await checkBackendHealthApi(candidateUrl);
    setApiUrl(getActiveApiBaseUrl());
    return result;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isConfigured: apiUrl.length > 0,
        apiUrl,
        loginWithEmail,
        registerWithEmail,
        loginCustomer,
        registerCustomer,
        loginTechnician,
        registerTechnician,
        logout,
        updateApiUrl,
        testServerConnection,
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
