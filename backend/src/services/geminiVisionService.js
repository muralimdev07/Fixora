import { GoogleGenAI, Type } from '@google/genai';
import { env } from '../config/env.js';

const WASHING_MACHINE_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    visibleObservations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Objective observations of what is directly visible in the image.',
    },
    identifiedComponents: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Recognizable washing machine parts or components visible in the photo.',
    },
    possibleVisibleFaults: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Visible issues, leaks, damage, wear, error codes, or anomalies seen in the image.',
    },
    reportedSymptoms: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'User-reported washing machine symptoms considered during analysis.',
    },
    potentialCauses: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Potential causes based on visible observations and reported symptoms, explicitly framed as possibilities.',
    },
    recommendedChecks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Safe, non-invasive user-level checks (e.g., power outlet, hose kinks, door latch, filter access after unplugging) or when to call a technician.',
    },
    safetyWarnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Important electrical, water, and mechanical safety warnings before inspection.',
    },
    confidenceAndLimitations: {
      type: Type.OBJECT,
      properties: {
        confidenceLevel: {
          type: Type.STRING,
          enum: ['low', 'medium', 'high'],
        },
        summary: {
          type: Type.STRING,
        },
        limitations: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['confidenceLevel', 'summary', 'limitations'],
    },
  },
  required: [
    'visibleObservations',
    'identifiedComponents',
    'possibleVisibleFaults',
    'reportedSymptoms',
    'potentialCauses',
    'recommendedChecks',
    'safetyWarnings',
    'confidenceAndLimitations',
  ],
};

const SYSTEM_PROMPT = `You are a cautious visual inspection assistant for FIXORA AI specializing ONLY in washing machines.
Analyze the uploaded image AND any user-reported symptoms together, and return structured JSON matching the schema.

Rules you MUST follow:
1. Keep visibleObservations strictly limited to what is visually observable in the photo. Never invent visual damage just because a symptom was reported.
2. Never claim to detect or confirm hidden internal faults (such as concealed motor windings, internal PCB failure, hidden bearing wear, or internal pump blockages) from an external photo alone.
3. Combine visible observations with the user-reported symptoms to list potentialCauses, and explicitly frame every cause as a possibility (for example, prefix with "Possibility: ...").
4. Provide practical, safe recommendedChecks appropriate for a homeowner/customer (for example, checking the wall socket/breaker, confirming water supply valves are open, checking drain hose kinks, verifying door latch closure, or advising a certified technician for internal parts).
5. If no fault is visibly clear or the image does not clearly show a washing machine, state that honestly in visibleObservations, possibleVisibleFaults, and confidenceAndLimitations (with confidenceLevel "low"), while still considering any reported symptoms cautiously.
6. Always include practical safetyWarnings (disconnecting mains power, shutting off water supply valves, avoiding standing water near electrical outlets).
7. In confidenceAndLimitations.limitations, clearly state what cannot be confirmed from an external photograph and symptom description alone.`;

let cachedClient = null;
let cachedApiKey = null;

function getGeminiClient() {
  const apiKey = env.geminiApiKey.trim();
  if (!apiKey) {
    const err = new Error('Gemini API key is not configured on the server.');
    err.status = 503;
    err.isAppError = true;
    throw err;
  }

  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export async function analyzeWashingMachineImage({
  buffer,
  mimeType,
  reportedSymptoms = [],
}) {
  const ai = getGeminiClient();

  const symptomsPromptText =
    reportedSymptoms.length > 0
      ? `User-reported washing machine symptoms:\n${reportedSymptoms
          .map((item, idx) => `${idx + 1}. ${item}`)
          .join('\n')}`
      : 'User-reported symptoms: None provided (image-only inspection).';

  const response = await ai.models.generateContent({
    model: env.geminiModel,
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              data: buffer.toString('base64'),
              mimeType,
            },
          },
          {
            text: `Inspect this washing machine image and consider the reported symptoms below. Return the structured JSON analysis.\n\n${symptomsPromptText}`,
          },
        ],
      },
    ],
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: 'application/json',
      responseSchema: WASHING_MACHINE_ANALYSIS_SCHEMA,
      temperature: 0.2,
    },
  });

  const rawText = response.text;
  if (!rawText) {
    const err = new Error('Gemini Vision returned an empty response.');
    err.status = 502;
    err.isAppError = true;
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const err = new Error('Gemini Vision returned an invalid JSON payload.');
    err.status = 502;
    err.isAppError = true;
    throw err;
  }

  return {
    ...parsed,
    reportedSymptoms,
  };
}
