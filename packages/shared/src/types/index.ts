export type UserRole = 'customer' | 'shop_owner' | 'admin';

export interface CustomerProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  providerId: string;
  role: UserRole;
  emailVerified: boolean;
}

export type FaultSeverity = 'low' | 'moderate' | 'critical';

export interface DiagnosisRecord {
  id: string;
  applianceName: string;
  category: string;
  symptomSummary: string;
  probableCause: string;
  severity: FaultSeverity;
  safetyNote: string;
  dateLabel: string;
  status: 'Analyzed' | 'Repair Booked' | 'Resolved';
}

export interface RepairShop {
  id: string;
  name: string;
  specialty: string;
  distance: string;
  rating: number;
  reviewCount: number;
  availability: string;
  verified: boolean;
  address: string;
}

export interface RepairHistoryEntry {
  id: string;
  appliance: string;
  issue: string;
  actionTaken: string;
  date: string;
  outcome: 'DIY Fixed' | 'Technician Visited' | 'Monitoring';
}

export interface ChatAttachment {
  id: string;
  uri: string;
  name: string;
}

export interface ChatMessage {
  id: string;
  sender: 'assistant' | 'user';
  text: string;
  timestamp: string;
  attachment?: ChatAttachment;
}
