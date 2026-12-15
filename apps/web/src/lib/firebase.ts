import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';

const firebaseEnv = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined,
};

const REQUIRED_ENV_KEYS: Array<{ envName: string; value: string | undefined }> = [
  { envName: 'VITE_FIREBASE_API_KEY', value: firebaseEnv.apiKey },
  { envName: 'VITE_FIREBASE_AUTH_DOMAIN', value: firebaseEnv.authDomain },
  { envName: 'VITE_FIREBASE_PROJECT_ID', value: firebaseEnv.projectId },
  { envName: 'VITE_FIREBASE_APP_ID', value: firebaseEnv.appId },
];

export const missingFirebaseVars = REQUIRED_ENV_KEYS.filter(
  (item) => !item.value || item.value.trim() === ''
).map((item) => item.envName);

export const isFirebaseConfigured = missingFirebaseVars.length === 0;

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let googleAuthProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  firebaseApp =
    getApps().length > 0
      ? getApp()
      : initializeApp({
          apiKey: firebaseEnv.apiKey,
          authDomain: firebaseEnv.authDomain,
          projectId: firebaseEnv.projectId,
          storageBucket: firebaseEnv.storageBucket,
          messagingSenderId: firebaseEnv.messagingSenderId,
          appId: firebaseEnv.appId,
          measurementId: firebaseEnv.measurementId,
        });

  firebaseAuth = getAuth(firebaseApp);
  googleAuthProvider = new GoogleAuthProvider();
  googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
}

export { firebaseApp, firebaseAuth, googleAuthProvider };
