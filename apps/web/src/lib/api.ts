import type {
  AdminDashboardMetrics,
  AgentTraceStep,
  ComplaintMessageItem,
  ComplaintRecord,
  KnowledgeSourceCitation,
  TechnicianBookingRecord,
  TechnicianProfileRecord,
  UserRole,
} from '@fixora/shared';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:5000'
).replace(/\/+$/, '');

export interface BackendUser {
  id: number;
  fullName: string;
  email: string;
  role: UserRole;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthResponse {
  message: string;
  token: string;
  user: BackendUser;
}

export interface ComplaintSubmissionResponse {
  message: string;
  ticket: ComplaintRecord;
  messages: ComplaintMessageItem[];
  aiSummary: {
    ticketCode: string;
    status: string;
    isRepeatComplaint: boolean;
    repeatCount: number;
    ticketAction: string;
    complaintCategory: string;
    priority: string;
    safetyRisk: string;
    safetyWarnings: string[];
    solutionText: string;
    troubleshootingSteps: string[];
    ragSources: KnowledgeSourceCitation[];
    needsCustomerConfirmation: boolean;
    escalated: boolean;
    escalationReason: string | null;
    followUpStatus: string | null;
    agentTrace: AgentTraceStep[];
    visionContext?: Record<string, unknown> | null;
  };
}

export interface KnowledgeDocumentRecord {
  id: number;
  docSlug: string;
  title: string;
  applianceType: string;
  brand: string;
  model: string;
  category: string;
  sourceAttribution: string;
  chunkCount: number;
  createdAt: string;
}

export interface WebDiagnosisAnalysis {
  selected_appliance?: string;
  appliance_type: string;
  condition_classification: 'visible_damage' | 'normal_condition' | 'uncertain' | 'unrelated_image' | string;
  fault_category: string;
  visible_observations: string[];
  identified_components?: string[];
  possible_faults: string[];
  potential_causes?: string[];
  recommended_next_steps?: string[];
  safety_risk?: {
    level: 'low' | 'moderate' | 'high' | 'critical' | string;
    hazards?: string[];
    immediate_actions?: string[];
    summary?: string;
  };
  repair_priority?: {
    level: string;
    reason?: string;
  };
  missing_information?: {
    missing_details?: string[];
    follow_up_questions?: string[];
  };
  confidenceAndLimitations?: {
    confidenceLevel: string;
    summary: string;
    limitations: string[];
  };
  safetyWarnings?: string[];
  professional_help_required?: boolean;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      `Unable to reach TechCare AI backend at ${API_BASE_URL}. Ensure the Node.js server is running.`
    );
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg =
      (data && typeof data.message === 'string' && data.message) ||
      `Request failed (${response.status}).`;
    throw new Error(msg);
  }
  return data as T;
}

export const webApi = {
  health() {
    return apiRequest<{
      status: string;
      database: string;
      aiService?: { status: string; chromadb_chunks?: number; gemini_configured?: boolean };
    }>('/api/health');
  },

  register(payload: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
    role?: 'customer' | 'technician' | 'admin';
    adminInviteCode?: string;
    serviceArea?: string;
    applianceExpertise?: string[];
    brandExpertise?: string[];
  }) {
    return apiRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string; rememberMe?: boolean }) {
    return apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me(token: string) {
    return apiRequest<{ user: BackendUser }>('/api/auth/me', {}, token);
  },

  listComplaints(token: string) {
    return apiRequest<{ complaints: ComplaintRecord[] }>('/api/complaints', {}, token);
  },

  getComplaint(token: string, complaintId: number) {
    return apiRequest<{
      complaint: ComplaintRecord;
      latestBooking: {
        id: number;
        bookingCode: string;
        status: string;
        preferredDate: string | null;
        technicianName: string | null;
        serviceArea: string | null;
        technicianNotes: string | null;
      } | null;
    }>(`/api/complaints/${complaintId}`, {}, token);
  },

  submitComplaint(
    token: string,
    payload: {
      applianceType: string;
      brand: string;
      model: string;
      description: string;
      confirmRecurrence?: boolean;
      imageFile?: File | null;
    }
  ) {
    if (payload.imageFile) {
      const form = new FormData();
      form.append('applianceType', payload.applianceType);
      form.append('brand', payload.brand);
      form.append('model', payload.model);
      form.append('description', payload.description);
      if (payload.confirmRecurrence) {
        form.append('confirmRecurrence', 'true');
      }
      form.append('image', payload.imageFile);
      return apiRequest<ComplaintSubmissionResponse & { recurrenceConfirmationNeeded?: boolean; duplicatePrevented?: boolean }>(
        '/api/complaints',
        { method: 'POST', body: form },
        token
      );
    }

    return apiRequest<ComplaintSubmissionResponse & { recurrenceConfirmationNeeded?: boolean; duplicatePrevented?: boolean }>(
      '/api/complaints',
      {
        method: 'POST',
        body: JSON.stringify({
          applianceType: payload.applianceType,
          brand: payload.brand,
          model: payload.model,
          description: payload.description,
          ...(payload.confirmRecurrence ? { confirmRecurrence: true } : {}),
        }),
      },
      token
    );
  },

  analyzeImage(
    token: string,
    payload: {
      applianceType: string;
      applianceName?: string;
      brand?: string;
      model?: string;
      symptoms?: string[];
      otherProblem?: string;
      images: File[];
    }
  ) {
    const form = new FormData();
    form.append('applianceType', payload.applianceType);
    if (payload.applianceName) form.append('applianceName', payload.applianceName);
    if (payload.brand) form.append('brand', payload.brand);
    if (payload.model) form.append('model', payload.model);
    if (payload.symptoms && payload.symptoms.length > 0) {
      form.append('symptoms', JSON.stringify(payload.symptoms));
    }
    if (payload.otherProblem) form.append('otherProblem', payload.otherProblem);
    for (const file of payload.images.slice(0, 3)) {
      form.append('images', file);
    }
    return apiRequest<{
      message: string;
      modelUsed?: string;
      analysis: WebDiagnosisAnalysis;
    }>('/api/diagnosis/analyze', { method: 'POST', body: form }, token);
  },

  askAssistant(
    token: string,
    payload: {
      question: string;
      conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
      applianceType?: string;
      brand?: string;
      imageFile?: File | null;
    }
  ) {
    if (payload.imageFile) {
      const form = new FormData();
      form.append('question', payload.question);
      if (payload.applianceType) form.append('applianceType', payload.applianceType);
      if (payload.brand) form.append('brand', payload.brand);
      if (payload.conversationHistory && payload.conversationHistory.length > 0) {
        form.append('conversationHistory', JSON.stringify(payload.conversationHistory));
      }
      form.append('image', payload.imageFile);
      return apiRequest<{
        answer: string;
        intent: string;
        detectedAppliance?: string;
        detectedBrand?: string | null;
        safetyWarning?: string;
        followUpQuestions?: string[];
        ragSources?: Array<{ title?: string; brand?: string; citationScope?: string }>;
        groundedBy?: string;
        recommendFormalComplaint?: boolean;
      }>('/api/assistant/ask', { method: 'POST', body: form }, token);
    }

    return apiRequest<{
      answer: string;
      intent: string;
      detectedAppliance?: string;
      detectedBrand?: string | null;
      safetyWarning?: string;
      followUpQuestions?: string[];
      ragSources?: Array<{ title?: string; brand?: string; citationScope?: string }>;
      groundedBy?: string;
      recommendFormalComplaint?: boolean;
    }>(
      '/api/assistant/ask',
      {
        method: 'POST',
        body: JSON.stringify({
          question: payload.question,
          conversationHistory: payload.conversationHistory || [],
          applianceType: payload.applianceType || '',
          brand: payload.brand || '',
        }),
      },
      token
    );
  },

  sendComplaintFollowup(
    token: string,
    complaintId: number,
    message: string,
    imageFile?: File | null
  ) {
    if (imageFile) {
      const form = new FormData();
      form.append('message', message);
      form.append('image', imageFile);
      return apiRequest<ComplaintSubmissionResponse>(
        `/api/complaints/${complaintId}/messages`,
        { method: 'POST', body: form },
        token
      );
    }

    return apiRequest<ComplaintSubmissionResponse>(
      `/api/complaints/${complaintId}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ message }),
      },
      token
    );
  },

  confirmResolution(
    token: string,
    complaintId: number,
    resolved: boolean,
    feedback?: string
  ) {
    return apiRequest<{ message: string; complaint: ComplaintRecord }>(
      `/api/complaints/${complaintId}/confirm-resolution`,
      {
        method: 'POST',
        body: JSON.stringify({ resolved, feedback }),
      },
      token
    );
  },

  getAdminOverview(token: string) {
    return apiRequest<{ metrics: AdminDashboardMetrics }>('/api/admin/overview', {}, token);
  },

  listAdminComplaints(
    token: string,
    filters: {
      status?: string;
      priority?: string;
      applianceType?: string;
      repeatedOnly?: boolean;
      overdueOnly?: boolean;
      search?: string;
    } = {}
  ) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.priority) params.set('priority', filters.priority);
    if (filters.applianceType) params.set('applianceType', filters.applianceType);
    if (filters.repeatedOnly) params.set('repeatedOnly', 'true');
    if (filters.overdueOnly) params.set('overdueOnly', 'true');
    if (filters.search) params.set('search', filters.search);
    const qs = params.toString();
    return apiRequest<{ complaints: ComplaintRecord[] }>(
      `/api/admin/complaints${qs ? `?${qs}` : ''}`,
      {},
      token
    );
  },

  updateAdminComplaintStatus(
    token: string,
    complaintId: number,
    status: string,
    note?: string
  ) {
    return apiRequest<{ message: string; complaint: ComplaintRecord }>(
      `/api/admin/complaints/${complaintId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      },
      token
    );
  },

  triggerOverdueScan(token: string) {
    return apiRequest<{
      message: string;
      escalatedCount: number;
      escalatedTickets: Array<{ id: number; ticket_code: string; reason: string }>;
    }>('/api/admin/complaints/escalation-scan', { method: 'POST', body: '{}' }, token);
  },

  listKnowledgeDocs(token: string) {
    return apiRequest<{ documents: KnowledgeDocumentRecord[] }>(
      '/api/admin/knowledge',
      {},
      token
    );
  },

  ingestKnowledgeDoc(
    token: string,
    payload: {
      title: string;
      applianceType: string;
      brand: string;
      model: string;
      category: string;
      sourceAttribution: string;
      content: string;
    }
  ) {
    return apiRequest<{ message: string }>(
      '/api/admin/knowledge/ingest',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    );
  },

  listTechnicians(token: string, applianceType?: string, brand?: string) {
    const params = new URLSearchParams();
    if (applianceType) params.set('applianceType', applianceType);
    if (brand) params.set('brand', brand);
    const qs = params.toString();
    return apiRequest<{ technicians: TechnicianProfileRecord[] }>(
      `/api/technicians${qs ? `?${qs}` : ''}`,
      {},
      token
    );
  },

  getMyTechnicianProfile(token: string) {
    return apiRequest<{ profile: TechnicianProfileRecord | null }>(
      '/api/technicians/me/profile',
      {},
      token
    );
  },

  saveMyTechnicianProfile(
    token: string,
    payload: {
      applianceExpertise: string[];
      brandExpertise: string[];
      serviceArea: string;
      isAvailable: boolean;
      phone?: string;
    }
  ) {
    return apiRequest<{ message: string; profile: TechnicianProfileRecord }>(
      '/api/technicians/me/profile',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      token
    );
  },

  createBooking(
    token: string,
    payload: {
      complaintId: number;
      technicianUserId: number;
      preferredDate?: string;
      customerNotes?: string;
    }
  ) {
    return apiRequest<{ message: string; booking: TechnicianBookingRecord }>(
      '/api/technicians/bookings',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    );
  },

  listBookings(token: string) {
    return apiRequest<{ bookings: TechnicianBookingRecord[] }>(
      '/api/technicians/bookings',
      {},
      token
    );
  },

  updateBookingStatus(
    token: string,
    bookingId: number,
    status: string,
    technicianNotes?: string
  ) {
    return apiRequest<{ message: string; booking: TechnicianBookingRecord }>(
      `/api/technicians/bookings/${bookingId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, technicianNotes }),
      },
      token
    );
  },
};
