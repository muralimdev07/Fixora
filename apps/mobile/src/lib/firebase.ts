import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import * as FirebaseAuthModule from 'firebase/auth';

const firebaseEnv = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

export const googleOAuthConfig = {
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '',
  androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '',
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '',
};

const REQUIRED_FIREBASE_KEYS: Array<{ name: string; value: string | undefined }> = [
  { name: 'EXPO_PUBLIC_FIREBASE_API_KEY', value: firebaseEnv.apiKey },
  { name: 'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN', value: firebaseEnv.authDomain },
  { name: 'EXPO_PUBLIC_FIREBASE_PROJECT_ID', value: firebaseEnv.projectId },
  { name: 'EXPO_PUBLIC_FIREBASE_APP_ID', value: firebaseEnv.appId },
];

export const missingFirebaseVars = REQUIRED_FIREBASE_KEYS.filter(
  (item) => !item.value || item.value.trim() === ''
).map((item) => item.name);

export const isFirebaseConfigured = missingFirebaseVars.length === 0;

export const isGoogleOAuthConfigured = Boolean(
  googleOAuthConfig.webClientId ||
    googleOAuthConfig.androidClientId ||
    googleOAuthConfig.iosClientId
);

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: FirebaseAuthModule.Auth | null = null;

if (isFirebaseConfigured) {
  const alreadyInitialized = getApps().length > 0;
  firebaseApp = alreadyInitialized
    ? getApp()
    : initializeApp({
        apiKey: firebaseEnv.apiKey,
        authDomain: firebaseEnv.authDomain,
        projectId: firebaseEnv.projectId,
        storageBucket: firebaseEnv.storageBucket,
        messagingSenderId: firebaseEnv.messagingSenderId,
        appId: firebaseEnv.appId,
      });

  if (alreadyInitialized) {
    firebaseAuth = FirebaseAuthModule.getAuth(firebaseApp);
  } else {
    const getReactNativePersistence = (
      FirebaseAuthModule as unknown as {
        getReactNativePersistence?: (
          storage: typeof AsyncStorage
        ) => FirebaseAuthModule.Persistence;
      }
    ).getReactNativePersistence;

    if (typeof getReactNativePersistence === 'function') {
      try {
        firebaseAuth = FirebaseAuthModule.initializeAuth(firebaseApp, {
          persistence: getReactNativePersistence(AsyncStorage),
        });
      } catch {
        firebaseAuth = FirebaseAuthModule.getAuth(firebaseApp);
      }
    } else {
      firebaseAuth = FirebaseAuthModule.getAuth(firebaseApp);
    }
  }
}

export { firebaseApp, firebaseAuth };
