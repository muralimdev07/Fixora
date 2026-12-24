import { NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  ComplaintMessageItem,
  ComplaintRecord,
  UserRole,
} from '@fixora/shared';
import type { ApplianceId } from '@/config/appliances';

export interface BackendUser {
  id: number | string;
  fullName: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthResponse {
  message: string;
  token: string;
  user: BackendUser;
}

export interface MeResponse {
  user: BackendUser;
}

export interface SupportingEvidenceEntry {
  fault: string;
  visual_evidence: string[];
  audio_evidence?: string[];
  symptom_evidence: string[];
  assumptions_and_gaps: string[];
}

export interface EvidenceSourcesUsed {
  image: boolean;
  image_count?: number;
  new_image_count?: number;
  audio: boolean;
  follow_up_answers_count?: number;
  refinement?: boolean;
}

export interface FollowUpAnswerEntry {
  question: string;
  answer: string;
}

export interface PreviousDiagnosisContextPayload {
  appliance_type?: string;
  condition_classification?: string;
  fault_category?: string;
  verification_status?: string;
  visible_observations: string[];
  audio_observations: string[];
  identified_components: string[];
  possible_faults: string[];
  previous_photo_count: number;
  reuses_original_media?: boolean;
  previous_has_image: boolean;
  previous_has_audio: boolean;
}

export interface SelectedAudioClip {
  uri: string;
  name: string;
  mimeType: string;
  durationSeconds?: number;
  sizeBytes?: number;
}

export interface MissingInformationDetails {
  missing_details: string[];
  follow_up_questions: string[];
}

export interface SafetyRiskAssessment {
  level: 'low' | 'moderate' | 'high' | 'critical';
  hazards: string[];
  immediate_actions: string[];
  summary: string;
}

export interface RepairPriorityAssessment {
  level: 'low' | 'moderate' | 'high' | 'urgent';
  reason: string;
}

export type VerificationStatus =
  | 'unverified_visual_assessment'
  | 'insufficient_evidence'
  | 'no_visible_fault_detected';

export type ConditionClassification =
  | 'visible_damage'
  | 'normal_condition'
  | 'uncertain'
  | 'unrelated_image';

export interface WashingMachineAnalysis {
  selected_appliance?: ApplianceId;
  appliance_type?: string;
  condition_classification?: ConditionClassification;
  fault_category?: string;
  visible_observations?: string[];
  audio_observations?: string[];
  evidence_sources_used?: EvidenceSourcesUsed;
  possible_faults?: string[];
  supporting_evidence?: SupportingEvidenceEntry[];
  missing_information?: MissingInformationDetails;
  verification_status?: VerificationStatus;
  safety_risk?: SafetyRiskAssessment;
  repair_priority?: RepairPriorityAssessment;
  recommended_next_steps?: string[];
  professional_help_required?: boolean;
  refinement_applied?: boolean;
  original_evidence?: {
    visible_observations?: string[];
    audio_observations?: string[];
  };
  newly_received_evidence?: {
    new_visual_observations?: string[];
    new_audio_observations?: string[];
    follow_up_answers?: FollowUpAnswerEntry[];
  };
  visibleObservations: string[];
  identifiedComponents: string[];
  possibleVisibleFaults: string[];
  reportedSymptoms: string[];
  potentialCauses: string[];
  recommendedChecks: string[];
  safetyWarnings: string[];
  confidenceAndLimitations: {
    confidenceLevel: 'low' | 'medium' | 'high';
    summary: string;
    limitations: string[];
  };
}

export type ApplianceAnalysis = WashingMachineAnalysis;

export interface WashingMachineDiagnosisResponse {
  appliance: string;
  applianceType?: ApplianceId;
  analysis: WashingMachineAnalysis;
}

export interface HealthCheckResult {
  ok: boolean;
  database: string;
  url: string;
  latencyMs: number;
}

const API_URL_STORAGE_KEY = 'fixora.api.base_url';
const REQUEST_TIMEOUT_MS = 12000;
const HEALTH_TIMEOUT_MS = 6000;

export function normalizeApiBaseUrl(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export const envApiBaseUrl = normalizeApiBaseUrl(process.env.EXPO_PUBLIC_API_URL || '');
let runtimeApiOverride: string | null = null;

function getBackendPortFromEnv(): string {
  const match = envApiBaseUrl.match(/:(\d+)(?:\/|$)/);
  return match ? match[1] : '5000';
}

export function getDetectedDevServerApiUrl(): string {
  if (typeof __DEV__ === 'undefined' || !__DEV__) {
    return '';
  }
  const scriptUrl = NativeModules?.SourceCode?.scriptURL;
  if (typeof scriptUrl !== 'string' || !scriptUrl) {
    return '';
  }
  const match = scriptUrl.match(/^https?:\/\/([^:/?#]+)(?::\d+)?/i);
  const host = match?.[1];
  if (!host || host === 'localhost' || host === '127.0.0.1') {
    return '';
  }
  return `http://${host}:${getBackendPortFromEnv()}`;
}

export function getActiveApiBaseUrl(): string {
  if (runtimeApiOverride) return runtimeApiOverride;
  if (envApiBaseUrl) return envApiBaseUrl;
  return getDetectedDevServerApiUrl();
}

export async function hydrateRuntimeApiBaseUrl(): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(API_URL_STORAGE_KEY);
    if (stored && stored.trim()) {
      runtimeApiOverride = normalizeApiBaseUrl(stored);
    }
  } catch {
    // Ignore storage read error and fall back to env/dev URL.
  }
  return getActiveApiBaseUrl();
}

export async function setRuntimeApiBaseUrl(nextUrl: string | null): Promise<string> {
  const normalized = nextUrl ? normalizeApiBaseUrl(nextUrl) : '';
  if (!normalized) {
    runtimeApiOverride = null;
    await AsyncStorage.removeItem(API_URL_STORAGE_KEY).catch(() => {});
    return getActiveApiBaseUrl();
  }

  if (!/^https?:\/\/[^/\s]+/i.test(normalized)) {
    throw new ApiError(
      'Enter a valid server URL, such as http://192.168.1.20:5000 or https://api.example.com.',
      400
    );
  }

  runtimeApiOverride = normalized;
  await AsyncStorage.setItem(API_URL_STORAGE_KEY, normalized).catch(() => {});
  return normalized;
}

export const apiBaseUrl = getActiveApiBaseUrl();
export const isApiConfigured = apiBaseUrl.length > 0;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function buildUnreachableMessage(targetUrl: string): string {
  const devHintUrl = getDetectedDevServerApiUrl();
  const mismatchHint =
    devHintUrl && devHintUrl !== targetUrl
      ? ` Detected Metro host URL: ${devHintUrl}.`
      : '';
  return `Unable to reach TechCare AI server at ${targetUrl}. Ensure the backend is running on port 5000, both devices are on the same Wi-Fi without AP isolation, and Windows Firewall allows TCP 5000.${mismatchHint}`;
}

export async function checkBackendHealthApi(
  candidateUrl?: string
): Promise<HealthCheckResult> {
  const targetUrl = candidateUrl ? normalizeApiBaseUrl(candidateUrl) : getActiveApiBaseUrl();
  if (!targetUrl) {
    throw new ApiError(
      'Backend API URL is not configured yet. Enter your backend URL or set EXPO_PUBLIC_API_URL.',
      0
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const response = await fetch(`${targetUrl}/api/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const msg =
        data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
          ? data.message
          : `Health check failed with status ${response.status}.`;
      throw new ApiError(msg, response.status);
    }

    return {
      ok: true,
      database:
        data && typeof data === 'object' && 'database' in data
          ? String(data.database)
          : 'connected',
      url: targetUrl,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
      throw new ApiError(
        `Timed out checking ${targetUrl}/api/health. Verify the backend is running and Windows Firewall allows port 5000.`,
        0
      );
    }
    throw new ApiError(buildUnreachableMessage(targetUrl), 0);
  } finally {
    clearTimeout(timer);
  }
}

async function resolveFallbackDevUrlOnNetworkFailure(failedUrl: string): Promise<string | null> {
  const devUrl = getDetectedDevServerApiUrl();
  if (!devUrl || devUrl === failedUrl || /^https:\/\//i.test(failedUrl)) {
    return null;
  }
  try {
    await checkBackendHealthApi(devUrl);
    await setRuntimeApiBaseUrl(devUrl);
    return devUrl;
  } catch {
    return null;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string } = {}
): Promise<T> {
  const currentUrl = getActiveApiBaseUrl();
  if (!currentUrl) {
    throw new ApiError(
      'Unable to connect right now. Configure your backend Server URL in the app or set EXPO_PUBLIC_API_URL.',
      0
    );
  }

  const execute = async (baseUrl: string): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };

    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    try {
      const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers,
        signal: controller.signal,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const msg =
          data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
            ? data.message
            : `Request failed with status ${response.status}.`;
        throw new ApiError(msg, response.status);
      }

      return data as T;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
        throw new ApiError(
          `Request timed out reaching ${baseUrl}. Verify the backend server is running and port 5000 is open.`,
          0
        );
      }
      throw new ApiError(buildUnreachableMessage(baseUrl), 0);
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await execute(currentUrl);
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      const fallbackUrl = await resolveFallbackDevUrlOnNetworkFailure(currentUrl);
      if (fallbackUrl) {
        return await execute(fallbackUrl);
      }
    }
    throw error;
  }
}

export function registerApi(
  fullName: string,
  email: string,
  password: string
): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      password,
    }),
  });
}

export function customerRegisterApi(payload: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/customer/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: payload.fullName.trim(),
      email: payload.email.trim().toLowerCase(),
      phone: payload.phone.trim(),
      password: payload.password,
    }),
  });
}

export function customerLoginApi(
  email: string,
  password: string,
  rememberMe = true
): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/customer/login', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
      rememberMe,
    }),
  });
}

export function technicianRegisterApi(payload: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  applianceExpertise: string[];
  brandExpertise: string[];
  serviceArea: string;
}): Promise<AuthResponse & { technicianProfile?: Record<string, unknown> }> {
  return apiRequest<AuthResponse & { technicianProfile?: Record<string, unknown> }>(
    '/api/auth/technician/register',
    {
      method: 'POST',
      body: JSON.stringify({
        fullName: payload.fullName.trim(),
        email: payload.email.trim().toLowerCase(),
        phone: payload.phone.trim(),
        password: payload.password,
        applianceExpertise: payload.applianceExpertise,
        brandExpertise: payload.brandExpertise,
        serviceArea: payload.serviceArea.trim(),
      }),
    }
  );
}

export function technicianLoginApi(
  email: string,
  password: string,
  rememberMe = true
): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/technician/login', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
      rememberMe,
    }),
  });
}

export function loginApi(
  email: string,
  password: string,
  rememberMe: boolean
): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
      rememberMe,
    }),
  });
}

export function getCurrentUserApi(token: string): Promise<MeResponse> {
  return apiRequest<MeResponse>('/api/auth/me', {
    method: 'GET',
    token,
  });
}

export interface UploadImageInput {
  uri: string;
  name: string;
  mimeType?: string;
}

export async function analyzeApplianceImageApi(
  token: string,
  imageInput: UploadImageInput | UploadImageInput[] | null,
  options: {
    applianceType: ApplianceId;
    applianceName?: string;
    symptoms?: string[];
    otherProblem?: string;
    brand?: string;
    model?: string;
    audio?: SelectedAudioClip | null;
    followUpAnswers?: FollowUpAnswerEntry[];
    previousDiagnosis?: PreviousDiagnosisContextPayload | null;
  }
): Promise<WashingMachineDiagnosisResponse> {
  const imagesList: UploadImageInput[] = Array.isArray(imageInput)
    ? imageInput.filter((item) => Boolean(item && item.uri))
    : imageInput && imageInput.uri
      ? [imageInput]
      : [];

  const answeredFollowUps = Array.isArray(options.followUpAnswers)
    ? options.followUpAnswers
        .map((entry) => ({
          question: String(entry?.question || '').trim(),
          answer: String(entry?.answer || '').trim(),
        }))
        .filter((entry) => entry.question.length > 0 && entry.answer.length > 0)
    : [];

  const previousPhotoCount = options.previousDiagnosis?.previous_photo_count ?? 0;
  const reusesOriginalMedia = Boolean(options.previousDiagnosis?.reuses_original_media);
  if (
    imagesList.length > 3 ||
    (!reusesOriginalMedia && previousPhotoCount + imagesList.length > 3)
  ) {
    throw new ApiError('You can upload up to 3 images per diagnosis.', 400);
  }

  if (
    imagesList.length === 0 &&
    !options.audio &&
    (!options.previousDiagnosis || answeredFollowUps.length === 0)
  ) {
    throw new ApiError(
      options.previousDiagnosis
        ? 'Please answer at least one follow-up question or attach an additional photo before re-analyzing.'
        : 'Please select 1–3 appliance photos or record/upload an audio clip before analyzing.',
      400
    );
  }

  const currentUrl = getActiveApiBaseUrl();
  if (!currentUrl) {
    throw new ApiError(
      'Unable to connect right now. Configure your backend Server URL in Profile or Login first.',
      0
    );
  }

  const normalizeImgMime = (raw?: string) => {
    const clean = String(raw || '').split(';')[0].trim().toLowerCase();
    return clean === 'image/jpg' || !clean || clean === 'image/*'
      ? 'image/jpeg'
      : clean;
  };

  const rawAudioMime = String(options.audio?.mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const normalizedAudioMime =
    !rawAudioMime || rawAudioMime === 'audio/*' || rawAudioMime === 'audio/x-m4a'
      ? 'audio/m4a'
      : rawAudioMime === 'audio/mp3'
        ? 'audio/mpeg'
        : rawAudioMime;

  const buildForm = () => {
    const formData = new FormData();
    formData.append('applianceType', options.applianceType);

    if (imagesList.length === 1) {
      const single = imagesList[0];
      formData.append('image', {
        uri: single.uri,
        name: single.name || `${options.applianceType}.jpg`,
        type: normalizeImgMime(single.mimeType),
      } as unknown as Blob);
    } else if (imagesList.length > 1) {
      imagesList.forEach((img, index) => {
        formData.append('images', {
          uri: img.uri,
          name: img.name || `${options.applianceType}-${index + 1}.jpg`,
          type: normalizeImgMime(img.mimeType),
        } as unknown as Blob);
      });
    }

    if (options.audio) {
      formData.append('audio', {
        uri: options.audio.uri,
        name: options.audio.name || `${options.applianceType}-audio.m4a`,
        type: normalizedAudioMime,
      } as unknown as Blob);
      if (
        typeof options.audio.durationSeconds === 'number' &&
        Number.isFinite(options.audio.durationSeconds) &&
        options.audio.durationSeconds > 0
      ) {
        formData.append(
          'audioDurationSeconds',
          String(Math.min(30, Math.round(options.audio.durationSeconds * 10) / 10))
        );
      }
    }

    if (options.symptoms && options.symptoms.length > 0) {
      formData.append('symptoms', JSON.stringify(options.symptoms));
    }

    if (options.otherProblem && options.otherProblem.trim().length > 0) {
      formData.append('otherProblem', options.otherProblem.trim());
    }

    if (options.brand && options.brand.trim().length > 0) {
      formData.append('brand', options.brand.trim());
    }

    if (options.model && options.model.trim().length > 0) {
      formData.append('model', options.model.trim());
    }

    if (options.applianceName && options.applianceName.trim().length > 0) {
      formData.append('applianceName', options.applianceName.trim());
    }

    if (options.previousDiagnosis) {
      formData.append('previousDiagnosis', JSON.stringify(options.previousDiagnosis));
    }

    if (answeredFollowUps.length > 0) {
      formData.append('followUpAnswers', JSON.stringify(answeredFollowUps));
    }
    return formData;
  };

  const timeoutMs = imagesList.length > 1 || options.audio ? 85000 : 65000;
  const executeUpload = async (baseUrl: string): Promise<WashingMachineDiagnosisResponse> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: buildForm(),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const msg =
          data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
            ? data.message
            : `Analysis failed with status ${response.status}.`;
        throw new ApiError(msg, response.status);
      }

      return data as WashingMachineDiagnosisResponse;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
        throw new ApiError(
          `Analysis request timed out reaching ${baseUrl}. Ensure the server is running and try again with a clearer/smaller photo.`,
          0
        );
      }
      throw new ApiError(buildUnreachableMessage(baseUrl), 0);
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await executeUpload(currentUrl);
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      const fallbackUrl = await resolveFallbackDevUrlOnNetworkFailure(currentUrl);
      if (fallbackUrl) {
        return await executeUpload(fallbackUrl);
      }
    }
    throw error;
  }
}

export async function analyzeWashingMachineImageApi(
  token: string,
  image: { uri: string; name: string; mimeType?: string },
  options?: {
    symptoms?: string[];
    otherProblem?: string;
    brand?: string;
    model?: string;
  }
): Promise<WashingMachineDiagnosisResponse> {
  return analyzeApplianceImageApi(token, image, {
    applianceType: 'washing_machine',
    symptoms: options?.symptoms,
    otherProblem: options?.otherProblem,
    brand: options?.brand,
    model: options?.model,
  });
}

function normalizeImageUploadMime(raw?: string): string {
  const clean = String(raw || '').split(';')[0].trim().toLowerCase();
  return clean === 'image/jpg' || !clean || clean === 'image/*'
    ? 'image/jpeg'
    : clean;
}

export interface MobileComplaintAiSummary {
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
  ragSources: Array<{
    docSlug: string;
    title: string;
    applianceType: string;
    brand: string;
    model?: string;
    category: string;
    sourceAttribution: string;
    snippet: string;
    relevanceScore?: number;
  }>;
  needsCustomerConfirmation: boolean;
  escalated: boolean;
  escalationReason: string | null;
  followUpStatus: string | null;
  agentTrace: Array<{ agent: string; summary: string; decision?: string }>;
  visionContext?: Record<string, unknown> | null;
}

export interface MobileComplaintSubmissionResponse {
  message: string;
  duplicatePrevented?: boolean;
  recurrenceConfirmationNeeded?: boolean;
  ticket: ComplaintRecord;
  messages: ComplaintMessageItem[];
  aiSummary: MobileComplaintAiSummary;
}

async function resolveMobileApiRequest<T>(
  token: string,
  path: string,
  options: RequestInit = {},
  timeoutMs = 65000
): Promise<T> {
  const currentUrl = getActiveApiBaseUrl();
  if (!currentUrl) {
    throw new ApiError(
      'Backend server URL is not configured. Open Profile → Backend Server Connection to set it.',
      0
    );
  }

  const execute = async (baseUrl: string): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
    };

    try {
      const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const msg =
          data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
            ? data.message
            : `Request failed with status ${response.status}.`;
        throw new ApiError(msg, response.status);
      }
      return data as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
        throw new ApiError(
          `Request timed out reaching ${baseUrl}. Ensure backend and TechCare AI Python service are running.`,
          0
        );
      }
      throw new ApiError(buildUnreachableMessage(baseUrl), 0);
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await execute(currentUrl);
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      const fallbackUrl = await resolveFallbackDevUrlOnNetworkFailure(currentUrl);
      if (fallbackUrl) {
        return await execute(fallbackUrl);
      }
    }
    throw error;
  }
}

export function listMobileComplaintsApi(
  token: string
): Promise<{ complaints: ComplaintRecord[] }> {
  return resolveMobileApiRequest(token, '/api/complaints', { method: 'GET' }, 20000);
}

export function getMobileComplaintApi(
  token: string,
  complaintId: number
): Promise<{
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
}> {
  return resolveMobileApiRequest(token, `/api/complaints/${complaintId}`, { method: 'GET' }, 20000);
}

export function submitMobileComplaintApi(
  token: string,
  payload: {
    applianceType: string;
    brand: string;
    model?: string;
    description: string;
    confirmRecurrence?: boolean;
    image?: { uri: string; name: string; mimeType?: string } | null;
  }
): Promise<MobileComplaintSubmissionResponse> {
  if (payload.image?.uri) {
    const formData = new FormData();
    formData.append('applianceType', payload.applianceType);
    formData.append('brand', payload.brand);
    formData.append('model', payload.model || '');
    formData.append('description', payload.description);
    if (payload.confirmRecurrence) {
      formData.append('confirmRecurrence', 'true');
    }
    formData.append('image', {
      uri: payload.image.uri,
      name: payload.image.name || 'complaint-photo.jpg',
      type: normalizeImageUploadMime(payload.image.mimeType),
    } as unknown as Blob);
    return resolveMobileApiRequest(
      token,
      '/api/complaints',
      { method: 'POST', body: formData },
      65000
    );
  }

  return resolveMobileApiRequest(
    token,
    '/api/complaints',
    {
      method: 'POST',
      body: JSON.stringify({
        applianceType: payload.applianceType,
        brand: payload.brand,
        model: payload.model || '',
        description: payload.description,
        ...(payload.confirmRecurrence ? { confirmRecurrence: true } : {}),
      }),
    },
    65000
  );
}

export function sendMobileComplaintFollowupApi(
  token: string,
  complaintId: number,
  message: string,
  image?: { uri: string; name: string; mimeType?: string } | null
): Promise<MobileComplaintSubmissionResponse> {
  if (image?.uri) {
    const formData = new FormData();
    formData.append('message', message);
    formData.append('image', {
      uri: image.uri,
      name: image.name || 'followup-photo.jpg',
      type: normalizeImageUploadMime(image.mimeType),
    } as unknown as Blob);
    return resolveMobileApiRequest(
      token,
      `/api/complaints/${complaintId}/messages`,
      { method: 'POST', body: formData },
      65000
    );
  }

  return resolveMobileApiRequest(
    token,
    `/api/complaints/${complaintId}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ message }),
    },
    65000
  );
}

export function confirmMobileResolutionApi(
  token: string,
  complaintId: number,
  resolved: boolean,
  feedback?: string
): Promise<{ message: string; complaint: ComplaintRecord }> {
  return resolveMobileApiRequest(
    token,
    `/api/complaints/${complaintId}/confirm-resolution`,
    {
      method: 'POST',
      body: JSON.stringify({ resolved, feedback }),
    },
    25000
  );
}

export interface MobileTechnicianProfile {
  id: number;
  userId: number;
  fullName: string;
  email: string;
  applianceExpertise: string[];
  brandExpertise: string[];
  serviceArea: string;
  isAvailable: boolean;
  phone: string | null;
  exactBrandMatch?: boolean;
}

export interface MobileTechnicianBooking {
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

export function listAvailableTechniciansApi(
  token: string,
  applianceType?: string,
  brand?: string
): Promise<{ technicians: MobileTechnicianProfile[] }> {
  const params = new URLSearchParams();
  if (applianceType) params.set('applianceType', applianceType);
  if (brand) params.set('brand', brand);
  const qs = params.toString();
  return resolveMobileApiRequest(
    token,
    `/api/technicians${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    20000
  );
}

export function createMobileBookingApi(
  token: string,
  payload: {
    complaintId: number;
    technicianUserId: number;
    preferredDate?: string;
    customerNotes?: string;
  }
): Promise<{ message: string; booking: MobileTechnicianBooking }> {
  return resolveMobileApiRequest(
    token,
    '/api/technicians/bookings',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    25000
  );
}

export function listMobileBookingsApi(
  token: string
): Promise<{ bookings: MobileTechnicianBooking[] }> {
  return resolveMobileApiRequest(
    token,
    '/api/technicians/bookings',
    { method: 'GET' },
    20000
  );
}

export function getMyTechnicianProfileApi(
  token: string
): Promise<{ profile: MobileTechnicianProfile | null }> {
  return resolveMobileApiRequest(
    token,
    '/api/technicians/me/profile',
    { method: 'GET' },
    20000
  );
}

export function saveMyTechnicianProfileApi(
  token: string,
  payload: {
    applianceExpertise: string[];
    brandExpertise: string[];
    serviceArea: string;
    isAvailable: boolean;
    phone?: string;
  }
): Promise<{ message: string; profile: MobileTechnicianProfile }> {
  return resolveMobileApiRequest(
    token,
    '/api/technicians/me/profile',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    25000
  );
}

export interface AskAssistantRagSource {
  title?: string;
  brand?: string;
  applianceType?: string;
  citationScope?: string;
  sourceAttribution?: string;
}

export interface AskAssistantResponse {
  answer: string;
  intent: string;
  detectedAppliance?: string;
  detectedBrand?: string | null;
  errorCodes?: string[];
  safetyWarning?: string;
  followUpQuestions?: string[];
  ragSources?: AskAssistantRagSource[];
  groundedBy?: string;
  recommendFormalComplaint?: boolean;
  geminiAvailable?: boolean;
  ragAvailable?: boolean;
}

export function askMobileAssistantApi(
  token: string,
  payload: {
    question: string;
    conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
    applianceType?: string;
    brand?: string;
    image?: UploadImageInput | null;
  }
): Promise<AskAssistantResponse> {
  if (payload.image && payload.image.uri) {
    const form = new FormData();
    form.append('question', payload.question);
    if (payload.applianceType) form.append('applianceType', payload.applianceType);
    if (payload.brand) form.append('brand', payload.brand);
    if (payload.conversationHistory && payload.conversationHistory.length > 0) {
      form.append('conversationHistory', JSON.stringify(payload.conversationHistory));
    }
    form.append('image', {
      uri: payload.image.uri,
      name: payload.image.name || 'assistant-photo.jpg',
      type: payload.image.mimeType || 'image/jpeg',
    } as unknown as Blob);
    return resolveMobileApiRequest(
      token,
      '/api/assistant/ask',
      { method: 'POST', body: form },
      35000
    );
  }

  return resolveMobileApiRequest(
    token,
    '/api/assistant/ask',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: payload.question,
        conversationHistory: payload.conversationHistory || [],
        applianceType: payload.applianceType || '',
        brand: payload.brand || '',
      }),
    },
    30000
  );
}

export function updateTechnicianBookingStatusApi(
  token: string,
  bookingId: number,
  status: string,
  technicianNotes?: string
): Promise<{ message: string; booking: MobileTechnicianBooking }> {
  return resolveMobileApiRequest(
    token,
    `/api/technicians/bookings/${bookingId}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, technicianNotes }),
    },
    25000
  );
}
