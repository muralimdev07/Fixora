import type { ChatAttachment, DiagnosisRecord } from '@fixora/shared';
import type { ApplianceId } from '@/config/appliances';

export type AuthStackParamList = {
  Landing: undefined;
  ModeSelection: undefined;
  CustomerAuth: undefined;
  Login: undefined;
  Register: undefined;
  TechnicianAuth: undefined;
  TechnicianLogin: undefined;
  TechnicianRegister: undefined;
  ForgotPassword: undefined;
};

export type CustomerTabParamList = {
  Dashboard: undefined;
  Assistant:
    | {
        stagedAttachment?: ChatAttachment;
        startFresh?: number;
        initialApplianceType?: string;
        initialBrand?: string;
        initialQuery?: string;
      }
    | undefined;
  Shops: undefined;
  History: { initialFilter?: 'ALL' | 'ACTIVE' | 'ESCALATED' | 'RESOLVED' } | undefined;
  Profile: undefined;
};

export type CustomerRootStackParamList = {
  CustomerTabs: undefined;
  RaiseComplaint:
    | {
        initialApplianceType?: string;
        initialBrand?: string;
        initialModel?: string;
        initialDescription?: string;
        initialImage?: ChatAttachment;
      }
    | undefined;
  ComplaintDetail: {
    complaintId: number;
  };
  DiagnosisResult: {
    diagnosis: DiagnosisRecord;
    imageUri?: string;
    isPreview?: boolean;
  };
  InspectionResults:
    | {
        sessionId?: string;
      }
    | undefined;
  WashingMachineUpload: undefined;
  ApplianceInspection:
    | {
        applianceType?: ApplianceId;
        stagedAttachment?: ChatAttachment;
      }
    | undefined;
};

export type TechnicianTabParamList = {
  TechnicianDashboard: undefined;
  TechnicianProfile: undefined;
};

export type TechnicianRootStackParamList = {
  TechnicianTabs: undefined;
};
