import { analyzeWashingMachineImage } from '../services/geminiVisionService.js';

export const ALLOWED_WASHING_MACHINE_SYMPTOMS = [
  'Machine not starting',
  'Water not draining',
  'Drum not spinning',
  'Unusual noise',
  'Water leakage',
  'Excessive vibration',
  'Other problem',
];

const ALLOWED_SYMPTOM_SET = new Set(ALLOWED_WASHING_MACHINE_SYMPTOMS);
const MAX_OTHER_PROBLEM_LENGTH = 300;

function createValidationError(message) {
  const err = new Error(message);
  err.status = 400;
  err.isAppError = true;
  return err;
}

export function parseAndValidateSymptoms(body = {}) {
  const rawSymptoms = body.symptoms;
  const rawOther = body.otherProblem;

  let selected = [];

  if (rawSymptoms !== undefined && rawSymptoms !== null && rawSymptoms !== '') {
    if (Array.isArray(rawSymptoms)) {
      selected = rawSymptoms;
    } else if (typeof rawSymptoms === 'string') {
      const trimmed = rawSymptoms.trim();
      if (!trimmed.startsWith('[')) {
        throw createValidationError(
          'Invalid symptoms format. Expected a JSON array of symptom labels.'
        );
      }
      try {
        const parsed = JSON.parse(trimmed);
        if (!Array.isArray(parsed)) {
          throw createValidationError(
            'Invalid symptoms format. Expected an array of symptom labels.'
          );
        }
        selected = parsed;
      } catch (err) {
        if (err && err.isAppError) throw err;
        throw createValidationError('Invalid symptoms JSON payload.');
      }
    } else {
      throw createValidationError('Invalid symptoms format.');
    }
  }

  const normalizedSelected = [];
  const seen = new Set();

  for (const item of selected) {
    if (typeof item !== 'string') {
      throw createValidationError('Each selected symptom must be a text label.');
    }
    const label = item.trim();
    if (!ALLOWED_SYMPTOM_SET.has(label)) {
      throw createValidationError(`Unsupported washing machine symptom: "${label}".`);
    }
    if (!seen.has(label)) {
      seen.add(label);
      normalizedSelected.push(label);
    }
  }

  let otherText = '';
  if (rawOther !== undefined && rawOther !== null) {
    if (typeof rawOther !== 'string') {
      throw createValidationError('Other problem description must be text.');
    }
    otherText = rawOther.trim();
    if (otherText.length > MAX_OTHER_PROBLEM_LENGTH) {
      throw createValidationError(
        `Other problem description must be ${MAX_OTHER_PROBLEM_LENGTH} characters or fewer.`
      );
    }
  }

  const hasOtherSelected = seen.has('Other problem');
  if (hasOtherSelected && !otherText) {
    throw createValidationError(
      'Please describe the issue when "Other problem" is selected.'
    );
  }
  if (!hasOtherSelected && otherText) {
    throw createValidationError(
      'Select "Other problem" when providing a custom problem description.'
    );
  }

  return normalizedSelected.map((label) =>
    label === 'Other problem' ? `Other problem: ${otherText}` : label
  );
}

export async function diagnoseWashingMachine(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        message: 'Please upload a washing machine image using field name "image".',
      });
    }

    const reportedSymptoms = parseAndValidateSymptoms(req.body);

    const analysis = await analyzeWashingMachineImage({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      reportedSymptoms,
    });

    return res.status(200).json({
      appliance: 'Washing Machine',
      analysis,
    });
  } catch (error) {
    if (error && error.isAppError && typeof error.status === 'number') {
      return res.status(error.status).json({
        message: error.message || 'Unable to analyze washing machine image.',
      });
    }

    const upstreamStatus =
      error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
    const rawMessage = error instanceof Error ? error.message : String(error || '');
    console.error('[Gemini Vision Error]', upstreamStatus || '', rawMessage);

    if (
      upstreamStatus === 429 ||
      rawMessage.includes('429') ||
      rawMessage.toLowerCase().includes('quota')
    ) {
      return res.status(429).json({
        message: 'Gemini API rate limit or quota exceeded. Please try again shortly.',
      });
    }

    if (
      upstreamStatus === 401 ||
      upstreamStatus === 403 ||
      rawMessage.includes('401') ||
      rawMessage.includes('403') ||
      rawMessage.toLowerCase().includes('api key')
    ) {
      return res.status(502).json({
        message: 'Gemini API authentication failed on the server. Check backend GEMINI_API_KEY.',
      });
    }

    if (
      upstreamStatus === 503 ||
      rawMessage.includes('503') ||
      rawMessage.includes('UNAVAILABLE')
    ) {
      return res.status(503).json({
        message: 'Gemini Vision is temporarily busy. Please try again in a moment.',
      });
    }

    if (upstreamStatus === 404 || upstreamStatus >= 400) {
      return res.status(502).json({
        message: 'Gemini Vision model request failed. Verify GEMINI_MODEL in backend/.env.',
      });
    }

    return next(error);
  }
}
