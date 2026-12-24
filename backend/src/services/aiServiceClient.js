import { env } from '../config/env.js';

const AI_TIMEOUT_MS = 90000;

async function callAiService(path, options = {}) {
  const baseUrl = String(env.aiServiceUrl || 'http://127.0.0.1:8001').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail =
        (data && (data.detail || data.message)) ||
        `AI service returned HTTP ${response.status}.`;
      const err = new Error(detail);
      err.status = response.status >= 500 ? 502 : response.status;
      err.isAppError = true;
      throw err;
    }

    return data;
  } catch (error) {
    if (error && error.isAppError) {
      throw error;
    }
    const err = new Error(
      `Unable to reach TechCare AI Python LangGraph service at ${baseUrl}. Ensure the AI service is running.`
    );
    err.status = 503;
    err.isAppError = true;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const aiServiceClient = {
  checkHealth() {
    return callAiService('/ai/health', { method: 'GET' });
  },

  resolveComplaint(payload) {
    return callAiService('/ai/resolve-complaint', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  askAssistant(payload) {
    return callAiService('/ai/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  searchKnowledge({ q, applianceType = '', brand = '', topK = 4 }) {
    const params = new URLSearchParams({
      q: String(q || ''),
      appliance_type: String(applianceType || ''),
      brand: String(brand || ''),
      top_k: String(topK),
    });
    return callAiService(`/ai/knowledge/search?${params.toString()}`, {
      method: 'GET',
    });
  },

  ingestDocuments(documents) {
    return callAiService('/ai/ingest', {
      method: 'POST',
      body: JSON.stringify({ documents }),
    });
  },

  runEscalationScan() {
    return callAiService('/ai/escalation-scan', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};
