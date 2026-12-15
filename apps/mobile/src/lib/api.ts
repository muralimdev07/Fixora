export interface BackendUser {
  id: number | string;
  fullName: string;
  email: string;
  role: 'customer' | 'shop_owner' | 'admin';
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

export interface WashingMachineAnalysis {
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

export interface WashingMachineDiagnosisResponse {
  appliance: string;
  analysis: WashingMachineAnalysis;
}

const rawApiUrl = (process.env.EXPO_PUBLIC_API_URL || '').trim();
export const apiBaseUrl = rawApiUrl.replace(/\/+$/, '');
export const isApiConfigured = apiBaseUrl.length > 0;

const REQUEST_TIMEOUT_MS = 12000;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string } = {}
): Promise<T> {
  if (!isApiConfigured) {
    throw new ApiError(
      'Backend API URL is not configured. Set EXPO_PUBLIC_API_URL in apps/mobile/.env.',
      0
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  try {
    const response = await fetch(`${apiBaseUrl}${path}`, {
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
        `Request timed out reaching ${apiBaseUrl}. Verify the backend server is running.`,
        0
      );
    }
    throw new ApiError(
      `Unable to reach FIXORA AI server at ${apiBaseUrl}. Ensure the backend is running and your device is on the same Wi-Fi network.`,
      0
    );
  } finally {
    clearTimeout(timer);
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

export async function analyzeWashingMachineImageApi(
  token: string,
  image: { uri: string; name: string; mimeType?: string },
  options?: { symptoms?: string[]; otherProblem?: string }
): Promise<WashingMachineDiagnosisResponse> {
  if (!isApiConfigured) {
    throw new ApiError(
      'Backend API URL is not configured. Set EXPO_PUBLIC_API_URL in apps/mobile/.env.',
      0
    );
  }

  const formData = new FormData();
  formData.append('image', {
    uri: image.uri,
    name: image.name || 'washing-machine.jpg',
    type: image.mimeType || 'image/jpeg',
  } as unknown as Blob);

  if (options?.symptoms && options.symptoms.length > 0) {
    formData.append('symptoms', JSON.stringify(options.symptoms));
  }

  if (options?.otherProblem && options.otherProblem.trim().length > 0) {
    formData.append('otherProblem', options.otherProblem.trim());
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);

  try {
    const response = await fetch(`${apiBaseUrl}/api/diagnosis/washing-machine`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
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
        'Analysis request timed out. Please try again with a smaller or clearer photo.',
        0
      );
    }
    throw new ApiError(
      `Unable to reach FIXORA AI server at ${apiBaseUrl}. Ensure the backend is running and your device is on the same Wi-Fi network.`,
      0
    );
  } finally {
    clearTimeout(timer);
  }
}
