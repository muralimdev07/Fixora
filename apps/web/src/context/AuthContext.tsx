import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { mapFirebaseAuthError, type CustomerProfile } from '@fixora/shared';
import {
  firebaseAuth,
  googleAuthProvider,
  isFirebaseConfigured,
  missingFirebaseVars,
} from '@/lib/firebase';

interface AuthContextValue {
  user: CustomerProfile | null;
  loading: boolean;
  isConfigured: boolean;
  missingConfigVars: string[];
  loginWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerWithEmail: (fullName: string, email: string, password: string) => Promise<void>;
  loginWithGoogle: (rememberMe?: boolean) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function mapFirebaseUser(firebaseUser: User): CustomerProfile {
  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email,
    displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Customer',
    photoURL: firebaseUser.photoURL,
    providerId: firebaseUser.providerData[0]?.providerId || 'password',
    role: 'customer',
    emailVerified: firebaseUser.emailVerified,
  };
}

function assertConfigured(): void {
  if (!isFirebaseConfigured || !firebaseAuth) {
    throw {
      code: 'auth/missing-config',
      message: `Firebase configuration missing (${missingFirebaseVars.join(', ')}). Check apps/web/.env.example.`,
    };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    getRedirectResult(firebaseAuth).catch(() => {
      // Redirect errors are surfaced during login flows if initiated there.
    });

    const unsubscribe = onAuthStateChanged(firebaseAuth, (firebaseUser) => {
      if (!isMounted) return;
      setUser(firebaseUser ? mapFirebaseUser(firebaseUser) : null);
      setLoading(false);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const loginWithEmail = async (email: string, password: string, rememberMe: boolean) => {
    assertConfigured();
    try {
      await setPersistence(
        firebaseAuth!,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithEmailAndPassword(firebaseAuth!, email.trim(), password);
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error));
    }
  };

  const registerWithEmail = async (fullName: string, email: string, password: string) => {
    assertConfigured();
    try {
      await setPersistence(firebaseAuth!, browserLocalPersistence);
      const credential = await createUserWithEmailAndPassword(
        firebaseAuth!,
        email.trim(),
        password
      );
      await updateProfile(credential.user, {
        displayName: fullName.trim(),
      });
      setUser(
        mapFirebaseUser({
          ...credential.user,
          displayName: fullName.trim(),
        } as User)
      );
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error));
    }
  };

  const loginWithGoogle = async (rememberMe = true) => {
    assertConfigured();
    if (!googleAuthProvider) {
      throw new Error('Google Auth Provider is not initialized.');
    }

    try {
      await setPersistence(
        firebaseAuth!,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithPopup(firebaseAuth!, googleAuthProvider);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      if (code === 'auth/popup-blocked') {
        await signInWithRedirect(firebaseAuth!, googleAuthProvider);
        return;
      }
      throw new Error(mapFirebaseAuthError(error));
    }
  };

  const resetPassword = async (email: string) => {
    assertConfigured();
    try {
      await sendPasswordResetEmail(firebaseAuth!, email.trim());
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error));
    }
  };

  const logout = async () => {
    if (!firebaseAuth) return;
    await signOut(firebaseAuth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isConfigured: isFirebaseConfigured,
        missingConfigVars: missingFirebaseVars,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        resetPassword,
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
