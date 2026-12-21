import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ApplianceId } from '@/config/appliances';
import { useAuth } from '@/context/AuthContext';
import type {
  ApplianceAnalysis,
  SelectedAudioClip,
  UploadImageInput,
} from '@/lib/api';

export interface ActiveDiagnosisSession {
  sessionId: string;
  selectedAppliance: ApplianceId;
  applianceTitle: string;
  applianceName: string;
  brand: string;
  model: string;
  symptoms: string[];
  otherProblem: string;
  selectedPhotoCount: number;
  uploadedPhotos: UploadImageInput[];
  uploadedAudio: SelectedAudioClip | null;
  hasAudioInput: boolean;
  analysisResult: ApplianceAnalysis;
  followUpAnswers: Record<string, string>;
  followUpStatusMessage: { tone: 'success' | 'error'; text: string } | null;
}

interface DiagnosisSessionContextValue {
  activeSession: ActiveDiagnosisSession | null;
  setDiagnosisSession: (session: ActiveDiagnosisSession) => void;
  updateDiagnosisSession: (
    updater: (prev: ActiveDiagnosisSession) => ActiveDiagnosisSession
  ) => void;
  clearDiagnosisSession: () => void;
}

const DiagnosisSessionContext = createContext<DiagnosisSessionContextValue | undefined>(
  undefined
);

export function DiagnosisSessionProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [activeSession, setActiveSession] = useState<ActiveDiagnosisSession | null>(null);

  useEffect(() => {
    if (!user) {
      setActiveSession(null);
    }
  }, [user]);

  const setDiagnosisSession = useCallback((session: ActiveDiagnosisSession) => {
    setActiveSession(session);
  }, []);

  const updateDiagnosisSession = useCallback(
    (updater: (prev: ActiveDiagnosisSession) => ActiveDiagnosisSession) => {
      setActiveSession((prev) => (prev ? updater(prev) : prev));
    },
    []
  );

  const clearDiagnosisSession = useCallback(() => {
    setActiveSession(null);
  }, []);

  const value = useMemo(
    () => ({
      activeSession,
      setDiagnosisSession,
      updateDiagnosisSession,
      clearDiagnosisSession,
    }),
    [activeSession, setDiagnosisSession, updateDiagnosisSession, clearDiagnosisSession]
  );

  return (
    <DiagnosisSessionContext.Provider value={value}>
      {children}
    </DiagnosisSessionContext.Provider>
  );
}

export function useDiagnosisSession(): DiagnosisSessionContextValue {
  const ctx = useContext(DiagnosisSessionContext);
  if (!ctx) {
    throw new Error('useDiagnosisSession must be used inside DiagnosisSessionProvider');
  }
  return ctx;
}
