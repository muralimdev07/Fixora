import {
  APPLIANCE_IDS,
  APPLIANCE_SPECS,
  getApplianceSpec,
} from '../config/applianceSpecs.js';
import { analyzeApplianceImage } from '../services/geminiVisionService.js';

export const ALLOWED_APPLIANCE_TYPES = APPLIANCE_IDS;
export const ALLOWED_WASHING_MACHINE_SYMPTOMS =
  APPLIANCE_SPECS.washing_machine.symptoms;

const MAX_OTHER_PROBLEM_LENGTH = 300;
const MAX_BRAND_LENGTH = 80;
const MAX_MODEL_LENGTH = 100;
const MAX_APPLIANCE_NAME_LENGTH = 80;
const MAX_FOLLOW_UP_ITEMS = 10;
const MAX_FOLLOW_UP_QUESTION_LENGTH = 300;
const MAX_FOLLOW_UP_ANSWER_LENGTH = 500;
export const MAX_AUDIO_DURATION_SECONDS = 30;
export const MAX_DIAGNOSIS_IMAGES = 3;

function createValidationError(message) {
  const err = new Error(message);
  err.status = 400;
  err.isAppError = true;
  return err;
}

export function parseAndValidateApplianceType(body = {}, defaultType = null) {
  const rawType = body.applianceType;
  if (rawType === undefined || rawType === null || String(rawType).trim() === '') {
    if (defaultType && getApplianceSpec(defaultType)) {
      return defaultType;
    }
    throw createValidationError(
      `Appliance category is required. Supported values: ${APPLIANCE_IDS.join(', ')}.`
    );
  }

  if (typeof rawType !== 'string') {
    throw createValidationError('Appliance category must be text.');
  }

  const normalized = rawType.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!getApplianceSpec(normalized)) {
    throw createValidationError(
      `Unsupported appliance category "${rawType.trim()}". Supported values: ${APPLIANCE_IDS.join(', ')}.`
    );
  }

  return normalized;
}

export function parseAndValidateApplianceDetails(body = {}) {
  const rawBrand = body.brand;
  const rawModel = body.model;

  let brand = '';
  if (rawBrand !== undefined && rawBrand !== null) {
    if (typeof rawBrand !== 'string') {
      throw createValidationError('Appliance brand must be text.');
    }
    brand = rawBrand.trim();
    if (brand.length > MAX_BRAND_LENGTH) {
      throw createValidationError(
        `Appliance brand must be ${MAX_BRAND_LENGTH} characters or fewer.`
      );
    }
  }

  let model = '';
  if (rawModel !== undefined && rawModel !== null) {
    if (typeof rawModel !== 'string') {
      throw createValidationError('Appliance model must be text.');
    }
    model = rawModel.trim();
    if (model.length > MAX_MODEL_LENGTH) {
      throw createValidationError(
        `Appliance model must be ${MAX_MODEL_LENGTH} characters or fewer.`
      );
    }
  }

  return { brand, model };
}

export function parseAndValidateApplianceName(body = {}) {
  const rawName = body.applianceName;
  if (rawName === undefined || rawName === null) {
    return '';
  }
  if (typeof rawName !== 'string') {
    throw createValidationError('Appliance name must be text.');
  }
  const trimmed = rawName.trim();
  if (trimmed.length > MAX_APPLIANCE_NAME_LENGTH) {
    throw createValidationError(
      `Appliance name must be ${MAX_APPLIANCE_NAME_LENGTH} characters or fewer.`
    );
  }
  return trimmed;
}

function clampStringList(rawList, maxItems = 12, maxLen = 300) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const entry of rawList) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    out.push(trimmed.slice(0, maxLen));
    if (out.length >= maxItems) break;
  }
  return out;
}

export function parseAndValidateFollowUpAnswers(body = {}) {
  const raw = body.followUpAnswers;
  if (raw === undefined || raw === null || raw === '') {
    return [];
  }

  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw createValidationError('Invalid follow-up answers JSON payload.');
    }
  }

  if (!Array.isArray(parsed)) {
    throw createValidationError('Follow-up answers must be an array of question/answer entries.');
  }

  if (parsed.length > MAX_FOLLOW_UP_ITEMS) {
    throw createValidationError(
      `At most ${MAX_FOLLOW_UP_ITEMS} follow-up answers can be submitted at once.`
    );
  }

  const normalized = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw createValidationError('Each follow-up answer entry must be an object.');
    }
    if (typeof item.question !== 'string' || !item.question.trim()) {
      throw createValidationError('Each follow-up answer must include the question text.');
    }
    if (item.answer !== undefined && item.answer !== null && typeof item.answer !== 'string') {
      throw createValidationError('Follow-up answer values must be text.');
    }
    const question = item.question.trim();
    const answer = typeof item.answer === 'string' ? item.answer.trim() : '';
    if (question.length > MAX_FOLLOW_UP_QUESTION_LENGTH) {
      throw createValidationError(
        `Follow-up question text must be ${MAX_FOLLOW_UP_QUESTION_LENGTH} characters or fewer.`
      );
    }
    if (answer.length > MAX_FOLLOW_UP_ANSWER_LENGTH) {
      throw createValidationError(
        `Follow-up answer must be ${MAX_FOLLOW_UP_ANSWER_LENGTH} characters or fewer.`
      );
    }
    if (answer.length > 0) {
      normalized.push({ question, answer });
    }
  }

  return normalized;
}

export function parseAndValidatePreviousDiagnosis(body = {}) {
  const raw = body.previousDiagnosis;
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }

  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw createValidationError('Invalid previous diagnosis context JSON payload.');
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw createValidationError('Previous diagnosis context must be a JSON object.');
  }

  const rawPhotoCount = Number(parsed.previous_photo_count);
  const previousPhotoCount = Number.isFinite(rawPhotoCount)
    ? Math.max(0, Math.min(MAX_DIAGNOSIS_IMAGES, Math.floor(rawPhotoCount)))
    : clampStringList(parsed.visible_observations, 1, 50).length > 0
      ? 1
      : 0;

  return {
    appliance_type:
      typeof parsed.appliance_type === 'string'
        ? parsed.appliance_type.trim().slice(0, 80)
        : '',
    condition_classification:
      typeof parsed.condition_classification === 'string'
        ? parsed.condition_classification.trim().slice(0, 50)
        : '',
    fault_category:
      typeof parsed.fault_category === 'string'
        ? parsed.fault_category.trim().slice(0, 80)
        : '',
    verification_status:
      typeof parsed.verification_status === 'string'
        ? parsed.verification_status.trim().slice(0, 60)
        : '',
    visible_observations: clampStringList(parsed.visible_observations),
    audio_observations: clampStringList(parsed.audio_observations),
    identified_components: clampStringList(parsed.identified_components),
    possible_faults: clampStringList(parsed.possible_faults),
    previous_photo_count: previousPhotoCount,
    reuses_original_media: Boolean(parsed.reuses_original_media),
    previous_has_image: Boolean(
      parsed.previous_has_image ?? previousPhotoCount > 0
    ),
    previous_has_audio: Boolean(
      parsed.previous_has_audio ??
        (Array.isArray(parsed.audio_observations) && parsed.audio_observations.length > 0)
    ),
  };
}

export function parseAndValidateAudioDuration(body = {}) {
  const rawDuration = body.audioDurationSeconds;
  if (rawDuration === undefined || rawDuration === null || String(rawDuration).trim() === '') {
    return null;
  }

  const parsed = Number(rawDuration);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw createValidationError('Audio duration must be a positive number of seconds.');
  }
  if (parsed > MAX_AUDIO_DURATION_SECONDS) {
    throw createValidationError(
      `Audio clip duration must be ${MAX_AUDIO_DURATION_SECONDS} seconds or shorter.`
    );
  }
  return Math.round(parsed * 10) / 10;
}

export function parseAndValidateSymptoms(body = {}, applianceType = 'washing_machine') {
  const spec = getApplianceSpec(applianceType);
  if (!spec) {
    throw createValidationError(`Unsupported appliance category "${applianceType}".`);
  }

  const allowedSet = new Set(spec.symptoms);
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
    if (!allowedSet.has(label)) {
      throw createValidationError(
        `Unsupported ${spec.displayName.toLowerCase()} symptom: "${label}".`
      );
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

async function handleDiagnosisRequest(req, res, next, defaultApplianceType = null) {
  let imageFiles = [];
  let audioFile = null;
  try {
    if (Array.isArray(req.imageFiles) && req.imageFiles.length > 0) {
      imageFiles = req.imageFiles;
    } else {
      const legacySingle = Array.isArray(req.files?.image)
        ? req.files.image
        : req.file
          ? [req.file]
          : [];
      const multiField = Array.isArray(req.files?.images) ? req.files.images : [];
      imageFiles = [...legacySingle, ...multiField];
    }
    audioFile = req.audioFile || req.files?.audio?.[0] || null;
    const safeBody = req.body && typeof req.body === 'object' ? req.body : {};
    const followUpAnswers = parseAndValidateFollowUpAnswers(safeBody);
    const previousDiagnosis = parseAndValidatePreviousDiagnosis(safeBody);

    if (imageFiles.length === 0 && !audioFile && !previousDiagnosis && followUpAnswers.length === 0) {
      return res.status(400).json({
        message:
          'Please upload 1–3 appliance photos ("images" or "image") or an audio recording ("audio").',
      });
    }

    if (
      (previousDiagnosis || followUpAnswers.length > 0) &&
      imageFiles.length === 0 &&
      !audioFile &&
      followUpAnswers.length === 0
    ) {
      return res.status(400).json({
        message:
          'Please answer at least one follow-up question or attach an additional photo before re-analyzing.',
      });
    }

    if (imageFiles.length > MAX_DIAGNOSIS_IMAGES) {
      return res.status(400).json({
        message: `You can upload up to ${MAX_DIAGNOSIS_IMAGES} images per diagnosis.`,
      });
    }

    if (
      previousDiagnosis &&
      !previousDiagnosis.reuses_original_media &&
      previousDiagnosis.previous_photo_count + imageFiles.length > MAX_DIAGNOSIS_IMAGES
    ) {
      return res.status(400).json({
        message: `Maximum of ${MAX_DIAGNOSIS_IMAGES} total photos per diagnosis reached.`,
      });
    }

    for (const img of imageFiles) {
      if (!img || !img.buffer || img.buffer.length === 0) {
        return res.status(400).json({
          message: 'Uploaded appliance image is empty.',
        });
      }
    }

    if (audioFile && (!audioFile.buffer || audioFile.buffer.length === 0)) {
      return res.status(400).json({
        message: 'Uploaded appliance audio clip is empty.',
      });
    }

    const applianceType = parseAndValidateApplianceType(safeBody, defaultApplianceType);
    const spec = getApplianceSpec(applianceType);
    const reportedSymptoms = parseAndValidateSymptoms(safeBody, applianceType);
    const { brand, model } = parseAndValidateApplianceDetails(safeBody);
    const applianceName = parseAndValidateApplianceName(safeBody);
    const audioDurationSeconds = parseAndValidateAudioDuration(safeBody);

    const analysis = await analyzeApplianceImage({
      images: imageFiles.map((img) => ({
        buffer: img.buffer,
        mimeType: img.mimetype || '',
      })),
      audioBuffer: audioFile?.buffer || null,
      audioMimeType: audioFile?.mimetype || '',
      audioDurationSeconds,
      applianceType,
      applianceName,
      reportedSymptoms,
      brand,
      model,
      followUpAnswers,
      previousDiagnosis,
    });

    return res.status(200).json({
      appliance: spec.displayName,
      applianceType: spec.id,
      analysis,
    });
  } catch (error) {
    if (error && error.isAppError && typeof error.status === 'number') {
      return res.status(error.status).json({
        message: error.message || 'Unable to analyze appliance image.',
      });
    }

    const upstreamStatus =
      error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
    const rawMessage = error instanceof Error ? error.message : String(error || '');
    const causeCode =
      error && typeof error === 'object' && 'cause' in error && error.cause && typeof error.cause === 'object'
        ? String(error.cause.code || '')
        : '';
    console.error('[Gemini Vision Error]', upstreamStatus || '', causeCode || '', rawMessage);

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

    if (
      /fetch failed|network|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR_/i.test(
        `${rawMessage} ${causeCode}`
      )
    ) {
      return res.status(503).json({
        message:
          'Unable to reach Gemini Vision right now due to a network interruption. Please retry.',
      });
    }

    if (upstreamStatus === 400) {
      return res.status(400).json({
        message:
          'Gemini could not process the uploaded media. Please try a clearer photo or standard audio clip.',
      });
    }

    if (upstreamStatus === 404 || upstreamStatus >= 400) {
      return res.status(502).json({
        message: 'Gemini Vision model request failed. Verify GEMINI_MODEL in backend/.env.',
      });
    }

    return res.status(502).json({
      message: 'Unable to complete Gemini Vision analysis right now. Please try again.',
    });
  } finally {
    // Release uploaded media buffers cleanly regardless of outcome.
    for (const img of imageFiles) {
      if (img && typeof img === 'object') {
        img.buffer = null;
      }
    }
    if (Array.isArray(req.imageFiles)) {
      for (const img of req.imageFiles) {
        if (img && typeof img === 'object') {
          img.buffer = null;
        }
      }
    }
    if (audioFile && typeof audioFile === 'object') {
      audioFile.buffer = null;
    }
    if (req.file && typeof req.file === 'object') {
      req.file.buffer = null;
    }
    if (req.audioFile && typeof req.audioFile === 'object') {
      req.audioFile.buffer = null;
    }
  }
}

export async function diagnoseAppliance(req, res, next) {
  return handleDiagnosisRequest(req, res, next, null);
}

export async function diagnoseWashingMachine(req, res, next) {
  return handleDiagnosisRequest(req, res, next, 'washing_machine');
}
