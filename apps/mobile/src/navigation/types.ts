import type { ChatAttachment, DiagnosisRecord } from '@fixora/shared';

export type AuthStackParamList = {
  Landing: undefined;
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
};

export type CustomerTabParamList = {
  Dashboard: undefined;
  Assistant: { stagedAttachment?: ChatAttachment; startFresh?: number } | undefined;
  Shops: undefined;
  History: undefined;
  Profile: undefined;
};

export type CustomerRootStackParamList = {
  CustomerTabs: undefined;
  DiagnosisResult: {
    diagnosis: DiagnosisRecord;
    imageUri?: string;
    isPreview?: boolean;
  };
  WashingMachineUpload: undefined;
};
