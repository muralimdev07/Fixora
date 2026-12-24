export type UserRole = 'customer' | 'shop_owner' | 'technician' | 'admin';

export interface CustomerProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  phone?: string | null;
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

export type ResolveApplianceType =
  | 'washing_machine'
  | 'refrigerator'
  | 'air_conditioner'
  | 'microwave'
  | 'dishwasher'
  | 'water_purifier'
  | 'television'
  | 'other_appliance';

export type ComplaintStatus =
  | 'Open'
  | 'Assigned'
  | 'In Progress'
  | 'Awaiting Customer Confirmation'
  | 'Escalated'
  | 'Resolved'
  | 'Closed';
export type EscalationStatus = 'none' | 'escalated';
export type CustomerConfirmationStatus =
  | 'not_requested'
  | 'pending'
  | 'confirmed'
  | 'rejected';
export type ComplaintPriority = 'low' | 'medium' | 'high' | 'critical';
export type SafetyRiskLevel = 'low' | 'moderate' | 'high' | 'critical';

export interface KnowledgeSourceCitation {
  docSlug: string;
  title: string;
  applianceType: string;
  brand: string;
  model?: string;
  category: string;
  sourceAttribution: string;
  snippet: string;
  relevanceScore?: number;
  compatibility?: string;
  brandCompatible?: boolean;
  modelMatch?: boolean;
  matchedFaultTerms?: string[];
}

export interface AgentTraceStep {
  agent: string;
  responsibility?: string;
  status?: string;
  operation?: string;
  evidence?: string;
  summary: string;
  decision?: string;
  explanation?: string;
  output_to_next_agent?: string;
  result?: string;
}

export interface ComplaintMessageItem {
  id: number;
  complaintId: number;
  senderType: 'customer' | 'ai_agent' | 'admin' | 'technician' | 'system';
  agentName?: string | null;
  messageText: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface ComplaintRecord {
  id: number;
  ticketCode: string;
  userId: number;
  customerName?: string;
  customerEmail?: string;
  applianceType: ResolveApplianceType | string;
  brand: string;
  model: string;
  complaintCategory: string;
  issueSummary: string;
  issueSignature: string;
  description: string;
  priority: ComplaintPriority;
  safetyRisk: SafetyRiskLevel;
  status: ComplaintStatus;
  escalationStatus?: EscalationStatus;
  customerConfirmationStatus?: CustomerConfirmationStatus;
  assignedQueue?: string | null;
  technicianAssignmentStatus?: string | null;
  customerNotificationStatus?: string | null;
  diagnosisConfidence?: string | null;
  repeatCount: number;
  parentTicketId?: number | null;
  parentTicketCode?: string | null;
  parentIssueSummary?: string | null;
  parentSolutionSummary?: string | null;
  aiSolutionSummary?: string | null;
  latestBooking?: {
    bookingCode: string;
    status: string;
    preferredDate?: string | null;
    technicianName?: string | null;
    serviceArea?: string | null;
    technicianNotes?: string | null;
  } | null;
  agent2Summary?: {
    relationship?: string | null;
    explanation?: string | null;
    result?: string | null;
    evidence?: string | null;
  } | null;
  ragSources: KnowledgeSourceCitation[];
  visionAnalysis?: Record<string, unknown> | null;
  safetyWarnings: string[];
  agentTrace: AgentTraceStep[];
  needsCustomerConfirmation: boolean;
  customerConfirmedResolved: boolean;
  escalatedReason?: string | null;
  escalatedAt?: string | null;
  overdueAfter?: string | null;
  isOverdue?: boolean;
  lastCustomerActivityAt?: string;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  messages?: ComplaintMessageItem[];
}

export interface AdminDashboardMetrics {
  totalComplaints: number;
  openCount: number;
  inProgressCount: number;
  escalatedCount: number;
  resolvedCount: number;
  repeatComplaintCount: number;
  overdueCount: number;
  byCategory: Array<{ category: string; count: number }>;
  byPriority: Array<{ priority: string; count: number }>;
  byAppliance: Array<{ applianceType: string; count: number }>;
}

export interface TechnicianProfileRecord {
  id: number;
  userId: number;
  fullName: string;
  email: string;
  applianceExpertise: string[];
  brandExpertise: string[];
  serviceArea: string;
  isAvailable: boolean;
  phone?: string | null;
  exactBrandMatch?: boolean;
}

export interface TechnicianBookingRecord {
  id: number;
  bookingCode: string;
  complaintId: number;
  ticketCode?: string;
  applianceType?: string;
  brand?: string;
  model?: string;
  issueSummary?: string;
  customerUserId: number;
  customerName?: string;
  customerEmail?: string;
  technicianUserId: number;
  technicianName?: string;
  serviceArea?: string;
  preferredDate?: string | null;
  customerNotes?: string | null;
  status: 'Pending' | 'Accepted' | 'Rejected' | 'In Service' | 'Completed' | 'Cancelled';
  technicianNotes?: string | null;
  createdAt: string;
  updatedAt: string;
}
