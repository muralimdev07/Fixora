import { GoogleGenAI, Type } from '@google/genai';
import { getApplianceSpec } from '../config/applianceSpecs.js';
import { env } from '../config/env.js';

const VALID_VERIFICATION_STATUSES = new Set([
  'unverified_visual_assessment',
  'insufficient_evidence',
  'no_visible_fault_detected',
]);

const VALID_CONDITION_CLASSIFICATIONS = new Set([
  'visible_damage',
  'normal_condition',
  'uncertain',
  'unrelated_image',
]);

const VALID_SAFETY_LEVELS = new Set(['low', 'moderate', 'high', 'critical']);
const VALID_REPAIR_PRIORITIES = new Set(['low', 'moderate', 'high', 'urgent']);
const VALID_CONFIDENCE_LEVELS = new Set(['low', 'medium', 'high']);

const SAFETY_LEVEL_RANK = {
  low: 0,
  moderate: 1,
  high: 2,
  critical: 3,
};

const REPAIR_PRIORITY_RANK = {
  low: 0,
  moderate: 1,
  high: 2,
  urgent: 3,
};

const ELECTRICAL_OR_FIRE_PATTERN =
  /\b(spark|sparks|sparking|smoke|smoking|burn|burning|burnt|fire|flame|charred|melted|melting|exposed wire|exposed wiring|frayed wire|frayed cord|frayed power cord|frayed cable|damaged cord|bare wire|electric shock|shock|tingling|arcing|short circuit|tripped breaker|breaker trips|burning smell|odor of burning)\b/i;

const WATER_HAZARD_PATTERN =
  /\b(water leak|water leakage|leaking|puddle|pooling|pooled|standing water|flood|flooding|dripping|wet floor|wet plug|wet outlet|water streak|wet streak|condensate leak)\b/i;

const TV_GLASS_DAMAGE_PATTERN =
  /\b(crack|cracked|cracking|shatter|shattered|spiderweb|fractured|broken glass|broken screen|impact point)\b/i;

const INTERNAL_CONCEALED_CLAIM_PATTERN =
  /\b(confirmed internal|definitely faulty|confirmed pcb|confirmed bearing|defective control board confirmed|confirmed compressor|confirmed refrigerant|confirmed t-con|confirmed mainboard|confirmed motor|confirmed magnetron|confirmed igbt|confirmed heating element|internal .* (?:has failed|is defective|is faulty|failure confirmed|burnt out))\b/i;

const UNSAFE_DIY_PATTERN =
  /\b(bypass|jump wire|jumper wire|disable.*interlock|disable.*door switch|disable.*lid switch|test live voltage|probe live|open.*live capacitor|discharge capacitor manually|splice.*mains|rewire.*live|puncture.*frost|chisel.*ice|knife.*frost|sharp tool.*ice|open.*rear.*tv|tamper.*refrigerant|cut.*refrigerant|open.*microwave|touch.*magnetron|open.*induction|open.*geyser|bypass.*thermal cutoff)\b/i;

const APPLIANCE_DETECT_PATTERNS = [
  {
    id: 'washing_machine',
    label: 'Washing Machine',
    pattern: /\b(washing[\s_-]*machine|washer|laundry[\s_-]*machine)\b/i,
  },
  {
    id: 'refrigerator',
    label: 'Refrigerator',
    pattern: /\b(refrigerator|fridge|freezer)\b/i,
  },
  {
    id: 'air_conditioner',
    label: 'Air Conditioner',
    pattern: /\b(air[\s_-]*conditioner|split[\s_-]*ac|window[\s_-]*ac|ac[\s_-]*unit|hvac)\b/i,
  },
  {
    id: 'television',
    label: 'Television',
    pattern:
      /\b(television|smart[\s_-]*tv|flat[\s_-]*screen[\s_-]*(?:tv|television)|oled|qled|led[\s_-]*tv|lcd[\s_-]*tv|\btv\b)\b/i,
  },
];

const OTHER_UNSUPPORTED_APPLIANCE_PATTERN =
  /\b(microwave|oven|dishwasher|toaster|coffee[\s_-]*maker|mixer[\s_-]*grinder|blender|water[\s_-]*purifier|induction[\s_-]*(?:stove|cooktop)|geyser|water[\s_-]*heater|vacuum[\s_-]*cleaner|laptop|desktop[\s_-]*monitor|printer)\b/i;

const VALID_DETECTED_APPLIANCE_IDS = new Set([
  'washing_machine',
  'refrigerator',
  'air_conditioner',
  'television',
  'other_appliance',
  'unrelated_image',
]);

function stripContrastiveAndNegatedClauses(text) {
  return String(text || '')
    .replace(
      /\b(?:not\s+a|not|instead\s+of|rather\s+than|unlike|versus|vs\.?)\b[^,.;|)]*/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function detectCrossApplianceMismatch(
  detectedApplianceType,
  selectedId,
  detectedApplianceId = null
) {
  const canonicalId =
    typeof detectedApplianceId === 'string'
      ? detectedApplianceId.trim().toLowerCase()
      : '';

  // In universal "other_appliance" mode, allow Gemini to identify ANY household appliance
  // (including microwave, mixer grinder, dishwasher, water purifier, induction stove, etc.)
  // without falsely marking it as a cross-appliance mismatch. Only genuine non-appliance
  // unrelated media should map to unrelated_image.
  if (selectedId === 'other_appliance') {
    if (canonicalId === 'unrelated_image') {
      return { mismatch: true, detectedLabel: 'unrelated object or scene' };
    }
    if (/unrelated|not_an?_appliance/i.test(String(detectedApplianceType || ''))) {
      return { mismatch: true, detectedLabel: 'unrelated object or scene' };
    }
    return { mismatch: false, detectedLabel: null };
  }

  if (canonicalId && VALID_DETECTED_APPLIANCE_IDS.has(canonicalId)) {
    if (canonicalId !== selectedId) {
      const matchedEntry = APPLIANCE_DETECT_PATTERNS.find((e) => e.id === canonicalId);
      const rawClean = String(detectedApplianceType || '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const rawEntry = APPLIANCE_DETECT_PATTERNS.find((e) => e.pattern.test(rawClean));
      const rawOther = rawClean.match(OTHER_UNSUPPORTED_APPLIANCE_PATTERN);
      const specificLabel =
        matchedEntry?.label ||
        rawEntry?.label ||
        (rawOther ? rawOther[1] : null) ||
        (rawClean && !/^(unrelated|unrelated image|uncertain|unknown|other appliance)$/i.test(rawClean)
          ? rawClean
          : 'different or unrelated object');
      return {
        mismatch: true,
        detectedLabel: specificLabel,
      };
    }
    return { mismatch: false, detectedLabel: null };
  }

  const rawType = String(detectedApplianceType || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rawType) return { mismatch: false, detectedLabel: null };

  const selectedEntry = APPLIANCE_DETECT_PATTERNS.find((e) => e.id === selectedId);
  const explicitNegationPattern =
    selectedEntry &&
    new RegExp(
      `\\bnot(?:\\s+a)?\\s+(?:an?\\s+)?(?:${selectedEntry.pattern.source.slice(2, -2)})`,
      'i'
    );

  // Strip contrastive/negated clauses (e.g., "refrigerator (not a washing machine)")
  const positiveText = stripContrastiveAndNegatedClauses(rawType);

  if (selectedEntry && selectedEntry.pattern.test(positiveText)) {
    return { mismatch: false, detectedLabel: null };
  }

  for (const entry of APPLIANCE_DETECT_PATTERNS) {
    if (entry.id !== selectedId && entry.pattern.test(positiveText)) {
      return { mismatch: true, detectedLabel: entry.label };
    }
  }

  const otherMatch = positiveText.match(OTHER_UNSUPPORTED_APPLIANCE_PATTERN);
  if (otherMatch) {
    return { mismatch: true, detectedLabel: otherMatch[1] };
  }

  if (explicitNegationPattern && explicitNegationPattern.test(rawType)) {
    return { mismatch: true, detectedLabel: 'different or unrelated object' };
  }

  return { mismatch: false, detectedLabel: null };
}

export const APPLIANCE_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    appliance_type: {
      type: Type.STRING,
      description:
        'Identified appliance in the photo (e.g., "front_load_washing_machine", "refrigerator", "split_air_conditioner", "television", "uncertain", or "unrelated_image").',
    },
    detected_appliance_id: {
      type: Type.STRING,
      enum: [
        'washing_machine',
        'refrigerator',
        'air_conditioner',
        'television',
        'other_appliance',
        'uncertain',
        'unrelated_image',
      ],
      description:
        'Canonical category matching what is actually visible in the photo.',
    },
    condition_classification: {
      type: Type.STRING,
      enum: ['visible_damage', 'normal_condition', 'uncertain', 'unrelated_image'],
      description:
        'Overall visual classification of the photo relative to the selected appliance.',
    },
    fault_category: {
      type: Type.STRING,
      description:
        'Single primary fault category from the allowed list for the selected appliance (or "normal_condition", "uncertain", or "unrelated_image").',
    },
    visible_observations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Strictly factual observations directly visible in the image (empty array if no photo was provided).',
    },
    audio_observations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Strictly factual sound cues heard in the optional audio clip (empty array if no audio was provided).',
    },
    identified_components: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Recognizable appliance parts visible in the image.',
    },
    possible_faults: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Candidate faults framed strictly as unverified possibilities (empty if normal condition, uncertain, or unrelated media without symptoms).',
    },
    supporting_evidence: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          fault: { type: Type.STRING },
          visual_evidence: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          audio_evidence: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          symptom_evidence: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          assumptions_and_gaps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'fault',
          'visual_evidence',
          'symptom_evidence',
          'assumptions_and_gaps',
        ],
      },
    },
    missing_information: {
      type: Type.OBJECT,
      properties: {
        missing_details: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        follow_up_questions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['missing_details', 'follow_up_questions'],
    },
    verification_status: {
      type: Type.STRING,
      enum: [
        'unverified_visual_assessment',
        'insufficient_evidence',
        'no_visible_fault_detected',
      ],
    },
    safety_risk: {
      type: Type.OBJECT,
      properties: {
        level: {
          type: Type.STRING,
          enum: ['low', 'moderate', 'high', 'critical'],
        },
        hazards: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        immediate_actions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        summary: { type: Type.STRING },
      },
      required: ['level', 'hazards', 'immediate_actions', 'summary'],
    },
    repair_priority: {
      type: Type.OBJECT,
      properties: {
        level: {
          type: Type.STRING,
          enum: ['low', 'moderate', 'high', 'urgent'],
        },
        reason: { type: Type.STRING },
      },
      required: ['level', 'reason'],
      description:
        'Repair urgency distinct from physical safety risk (low for normal/unrelated, moderate for minor wear/clogging, high for functional/panel damage, urgent for safety hazards).',
    },
    recommended_next_steps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    professional_help_required: {
      type: Type.BOOLEAN,
    },
    potential_causes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    confidence_and_limitations: {
      type: Type.OBJECT,
      properties: {
        confidenceLevel: {
          type: Type.STRING,
          enum: ['low', 'medium', 'high'],
        },
        summary: { type: Type.STRING },
        limitations: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['confidenceLevel', 'summary', 'limitations'],
    },
  },
  required: [
    'appliance_type',
    'condition_classification',
    'fault_category',
    'visible_observations',
    'identified_components',
    'possible_faults',
    'supporting_evidence',
    'missing_information',
    'verification_status',
    'safety_risk',
    'repair_priority',
    'recommended_next_steps',
    'professional_help_required',
    'potential_causes',
    'confidence_and_limitations',
  ],
};

export const WASHING_MACHINE_ANALYSIS_SCHEMA = APPLIANCE_ANALYSIS_SCHEMA;

export const MAX_ANALYSIS_IMAGES = 3;

export function buildSystemPrompt(
  applianceType = 'washing_machine',
  options = {}
) {
  const spec = getApplianceSpec(applianceType) || getApplianceSpec('washing_machine');
  const isGeneralMode = Boolean(spec.isGeneralMode);
  const allowedCategories = spec.faultCategories.join(', ');
  const hasImage = options.hasImage !== undefined ? Boolean(options.hasImage) : true;
  const imageCount =
    typeof options.imageCount === 'number' ? options.imageCount : hasImage ? 1 : 0;
  const hasAudio = Boolean(options.hasAudio);
  const isRefinement = Boolean(options.isRefinement);
  const followUpCount =
    typeof options.followUpCount === 'number' ? options.followUpCount : 0;

  const multiImageClause =
    imageCount > 1
      ? `${imageCount} photographs of the inspection are attached. Examine all ${imageCount} images together as complementary views (e.g., wide exterior, close-up defect, model/display label) and produce ONE combined diagnosis. If any photo is blurry/dark or if the photos show conflicting information (such as two different appliances or contradictory damage states), explicitly explain the conflict, set condition_classification = "uncertain", set verification_status = "insufficient_evidence", set confidenceLevel = "low", and ask a clarifying question.`
      : '';

  const refinementClause = isRefinement
    ? ` This is a FOLLOW-UP REFINEMENT of an earlier inspection: preserve valid prior observations from the earlier pass, combine the earlier visual/audio evidence${followUpCount > 0 ? ` with the ${followUpCount} user follow-up answer(s)` : ''}, update possible faults/confidence/safety accordingly, and never invent unseen visual details.`
    : '';

  const modalityNote = hasImage && hasAudio
    ? `${imageCount > 1 ? `Multiple photographs (${imageCount}) and an optional audio clip were uploaded.` : 'Both a photograph and an optional audio clip were uploaded.'} Correlate visual observations across all photos, acoustic cues, reported symptoms, brand, and model carefully.${multiImageClause ? ` ${multiImageClause}` : ''}${refinementClause}`
    : !hasImage && hasAudio
      ? `ONLY an audio clip was uploaded (NO photograph is available). Keep visible_observations = [], identified_components = [], and visual_evidence = []. Set verification_status = "insufficient_evidence", confidenceLevel = "low", and ask the customer to upload a clear photograph for visual verification.${refinementClause}`
      : isRefinement && !hasImage
        ? `Refine the previous inspection using the customer's follow-up answers alongside the preserved prior observations. Do NOT invent new visual observations beyond the earlier pass.${refinementClause}`
        : imageCount > 1
          ? `Analyze all ${imageCount} uploaded photographs together alongside any user-reported symptoms, brand, and model details, and return ONE combined structured JSON diagnosis matching the schema. ${multiImageClause}${refinementClause}`
          : `Analyze the uploaded image alongside any user-reported symptoms, brand, and model details, and return structured JSON matching the schema.${refinementClause}`;

  const audioRulesBlock = hasAudio
    ? `\n${spec.audioGuidance || ''}\nAudio Evidence Rules:\n- Record objective sounds heard (such as clicking, humming, grinding, knocking, buzzing, or rattling) in audio_observations and supporting_evidence[].audio_evidence.\n- Treat audio strictly as supporting evidence—NEVER claim hidden internal faults are confirmed from sound alone.\n- If the audio contains only unrelated speech, music, or background noise unrelated to an appliance, set condition_classification = "unrelated_image", fault_category = "unrelated_image", verification_status = "insufficient_evidence", and confidenceLevel = "low".`
    : '';

  const rule1 = !hasImage && !isRefinement
    ? `Without a photograph, set detected_appliance_id to "uncertain" unless audio is unmistakably unrelated (e.g., music or speech unrelated to an appliance, in which case set "unrelated_image").${isGeneralMode ? ' If no appliance name was provided either, ask the user for the appliance name.' : ''} Never invent visual observations when no photo was supplied.`
    : isGeneralMode
      ? `First identify what household appliance is shown in the ${imageCount > 1 ? 'photos' : 'photo'} (for example: microwave_oven, mixer_grinder, dishwasher, water_purifier, induction_stove, electric_iron, ceiling_fan, water_heater, vacuum_cleaner, or another household appliance) and set appliance_type to that specific name and detected_appliance_id to "other_appliance" (or the matching core ID if it is a washing machine, refrigerator, AC, or TV). Treat any user-provided appliance name as supporting context only—still verify the appliance from the media and never treat the name as proof of any fault. If the appliance cannot be identified reliably, set appliance_type = "uncertain", detected_appliance_id = "uncertain", condition_classification = "uncertain", verification_status = "insufficient_evidence", confidenceLevel = "low", and ask the user what appliance it is. Only use "unrelated_image" when the media clearly shows something unrelated to any household appliance.`
      : `First verify whether the ${imageCount > 1 ? 'photos actually show' : 'photo actually shows'} a ${spec.displayName}, and set detected_appliance_id to the canonical appliance actually shown (for example "television", "refrigerator", "washing_machine", "air_conditioner", "other_appliance", or "unrelated_image" for non-appliances such as people, animals, landscapes, vehicles, laptops, or blank walls). If the image(s) clearly show an unrelated object or a different appliance altogether, set condition_classification = "unrelated_image", fault_category = "unrelated_image", verification_status = "insufficient_evidence", confidenceLevel = "low", and note the mismatch clearly.`;

  return `You are a cautious, evidence-based multimodal inspection assistant for TechCare AI evaluating a customer-selected "${spec.displayName}".
${modalityNote}

${spec.promptGuidance}${audioRulesBlock}

Allowed fault_category values for ${spec.displayName} (choose exactly one):
${allowedCategories}

Strict Evidence & Safety Rules:
1. ${rule1}
2. Keep visible_observations strictly grounded in what is directly visible in the ${imageCount > 1 ? 'photographs' : 'photograph'} (${!hasImage ? 'must remain [] because no photo was provided' : 'never fabricate visual damage from reported symptoms or audio alone'}).
3. In supporting_evidence, separate direct visual_evidence, audio_evidence, user symptom_evidence, and assumptions_and_gaps.
4. Never claim to confirm hidden internal component failures from external photos or audio clips alone. Frame every possible fault and potential cause strictly as an unverified possibility.
5. Never mark verification_status as confirmed, and never use the word "confirmed" in safety_risk.summary or fault descriptions. Use "no_visible_fault_detected" when the exterior looks intact and no external defects are seen.
6. Set condition_classification to "visible_damage", "normal_condition", "uncertain", or "unrelated_image". Use "uncertain" and verification_status = "insufficient_evidence" with confidenceLevel = "low" when no photo is attached, when photos are too blurry, dark, or incomplete to inspect safely, or when multiple photos conflict.
7. In missing_information, state what visual details, error codes, brand/model specs, or operating symptoms are missing, and include concise question-and-answer follow_up_questions (answerable via text or options—do not ask the user to upload additional photos) when evidence is insufficient.
8. Escalate electrical hazards (sparks, smoke, burning smell, arcing crackle, exposed wiring, tripped breakers), fire risks, or water near live outlets to safety_risk.level = "high" or "critical" and professional_help_required = true.
9. Never give dangerous DIY electrical, sealed-refrigerant, or internal disassembly repair instructions.
10. Never invent, guess, or assume a brand name or model number from exterior appearance alone—only mention a brand or model if supplied by the user or clearly legible on a label/badge in the image.`;
}

export const SYSTEM_PROMPT = buildSystemPrompt('washing_machine');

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

function toCleanStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

function ensurePrefixPossibility(text) {
  const cleaned = text
    .replace(/\s*\(possibility\)\s*$/i, '')
    .replace(/\bconfirmed\b/gi, 'suspected')
    .trim();
  if (/^(possibility|possible|potential|may indicate|could be|suspected)\b/i.test(cleaned)) {
    return cleaned;
  }
  return `Possibility: ${cleaned}`;
}

function stripNegatedSafetyPhrases(text) {
  return text.replace(
    /\b(?:no|not|without|never|free of|neither)\b[^.;|]*?(?=,?\s+\b(?:but|however|yet|though)\b|[.;|]|$)/gi,
    ' '
  );
}

function normalizeGeminiMimeType(mimeType) {
  const clean = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!clean || clean === 'image/jpg') return 'image/jpeg';
  return clean;
}

function normalizeAudioMimeType(mimeType) {
  const clean = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!clean || clean === 'audio/x-m4a') return 'audio/m4a';
  if (clean === 'audio/mp3') return 'audio/mpeg';
  if (clean === 'audio/wave' || clean === 'audio/x-wav') return 'audio/wav';
  return clean;
}

function isNetworkFailure(err) {
  const msg = err instanceof Error ? err.message : String(err || '');
  const causeCode =
    err && typeof err === 'object' && 'cause' in err && err.cause && typeof err.cause === 'object'
      ? String(err.cause.code || '')
      : '';
  return (
    /fetch failed|network|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR_/i.test(
      msg
    ) ||
    /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR_/i.test(causeCode)
  );
}

function isTransientModelError(err) {
  const status = err && typeof err === 'object' && 'status' in err ? Number(err.status) : 0;
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    status === 500 ||
    status === 503 ||
    status === 504 ||
    status === 429 ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('timed out') ||
    isNetworkFailure(err)
  );
}

export function normalizeAndGuardAnalysis(rawInput = {}, context = {}) {
  const raw = rawInput && typeof rawInput === 'object' ? rawInput : {};
  const applianceType = context.applianceType || 'washing_machine';
  const spec = getApplianceSpec(applianceType) || getApplianceSpec('washing_machine');
  const allowedCategorySet = new Set(spec.faultCategories);

  const reportedSymptoms = toCleanStringArray(context.reportedSymptoms);
  const brand = typeof context.brand === 'string' ? context.brand.trim() : '';
  const model = typeof context.model === 'string' ? context.model.trim() : '';
  const applianceName =
    typeof context.applianceName === 'string' ? context.applianceName.trim() : '';
  const hasImage = context.hasImage !== undefined ? Boolean(context.hasImage) : true;
  const imageCount =
    typeof context.imageCount === 'number'
      ? Math.max(0, context.imageCount)
      : hasImage
        ? 1
        : 0;
  const hasAudio = Boolean(context.hasAudio);
  const previousDiagnosis =
    context.previousDiagnosis && typeof context.previousDiagnosis === 'object'
      ? context.previousDiagnosis
      : null;
  const isRefinement = Boolean(previousDiagnosis);
  const followUpAnswers = Array.isArray(context.followUpAnswers)
    ? context.followUpAnswers
        .filter(
          (entry) =>
            entry &&
            typeof entry.question === 'string' &&
            typeof entry.answer === 'string' &&
            entry.question.trim() &&
            entry.answer.trim()
        )
        .map((entry) => ({
          question: entry.question.trim(),
          answer: entry.answer.trim(),
        }))
    : [];

  const prevVis = toCleanStringArray(previousDiagnosis?.visible_observations);
  const prevAudio = toCleanStringArray(previousDiagnosis?.audio_observations);
  const prevComponents = toCleanStringArray(previousDiagnosis?.identified_components);
  const prevPhotoCount =
    typeof previousDiagnosis?.previous_photo_count === 'number' &&
    Number.isFinite(previousDiagnosis.previous_photo_count)
      ? Math.max(0, previousDiagnosis.previous_photo_count)
      : prevVis.length > 0
        ? 1
        : 0;

  const hasEffectiveImage =
    hasImage || Boolean(previousDiagnosis?.previous_has_image) || prevPhotoCount > 0 || prevVis.length > 0;
  const hasEffectiveAudio =
    hasAudio || Boolean(previousDiagnosis?.previous_has_audio) || prevAudio.length > 0;

  const rawModelApplianceType =
    typeof raw.appliance_type === 'string' && raw.appliance_type.trim()
      ? raw.appliance_type.trim()
      : '';
  const answeredApplianceName =
    followUpAnswers.find((entry) =>
      /what household appliance|what.*appliance|appliance name|type of.*appliance/i.test(
        entry.question
      )
    )?.answer || '';
  const effectiveApplianceHint = applianceName || answeredApplianceName;
  let appliance_type =
    rawModelApplianceType && !/^(uncertain|unknown)$/i.test(rawModelApplianceType)
      ? rawModelApplianceType
      : spec.isGeneralMode && effectiveApplianceHint
        ? effectiveApplianceHint.toLowerCase().replace(/\s+/g, '_')
        : rawModelApplianceType ||
          (isRefinement && previousDiagnosis?.appliance_type
            ? previousDiagnosis.appliance_type
            : 'uncertain');

  const reusesOriginalMedia = Boolean(previousDiagnosis?.reuses_original_media);
  const modelVisibleObservations = hasImage
    ? toCleanStringArray(raw.visible_observations ?? raw.visibleObservations)
    : [];
  const prevVisKeySet = new Set(prevVis.map((item) => item.toLowerCase()));
  const newVisualObservations =
    isRefinement && !reusesOriginalMedia
      ? modelVisibleObservations.filter((item) => !prevVisKeySet.has(item.toLowerCase()))
      : [];
  const visible_observations = isRefinement
    ? hasImage
      ? reusesOriginalMedia
        ? Array.from(new Set([...prevVis, ...modelVisibleObservations]))
        : Array.from(new Set([...prevVis, ...newVisualObservations]))
      : prevVis
    : modelVisibleObservations;

  const modelAudioObservations = hasAudio
    ? toCleanStringArray(raw.audio_observations ?? raw.audioObservations).map((obs) =>
        obs.replace(/\bconfirmed\b/gi, 'suspected')
      )
    : [];
  const audio_observations = isRefinement && !hasAudio
    ? prevAudio
    : isRefinement && hasAudio
      ? Array.from(new Set([...prevAudio, ...modelAudioObservations]))
      : modelAudioObservations;

  const modelComponents = hasImage
    ? toCleanStringArray(raw.identified_components ?? raw.identifiedComponents)
    : [];
  const identified_components = isRefinement
    ? hasImage
      ? Array.from(new Set([...prevComponents, ...modelComponents]))
      : prevComponents
    : modelComponents;

  let condition_classification = VALID_CONDITION_CLASSIFICATIONS.has(
    raw.condition_classification
  )
    ? raw.condition_classification
    : null;

  const mismatchCheck =
    hasImage || (isRefinement && hasEffectiveImage)
      ? detectCrossApplianceMismatch(
          appliance_type,
          spec.id,
          raw.detected_appliance_id
        )
      : { mismatch: false, detectedLabel: null };
  if (
    mismatchCheck.mismatch ||
    raw.detected_appliance_id === 'unrelated_image' ||
    /unrelated/i.test(appliance_type) ||
    raw.fault_category === 'unrelated_image'
  ) {
    condition_classification = 'unrelated_image';
    if (spec.isGeneralMode) {
      appliance_type = 'unrelated_image';
    }
  } else if (!hasEffectiveImage && condition_classification === 'visible_damage') {
    condition_classification = 'uncertain';
  }

  let fault_category =
    typeof raw.fault_category === 'string' && allowedCategorySet.has(raw.fault_category.trim())
      ? raw.fault_category.trim()
      : null;

  const rawPossibleFaults = toCleanStringArray(
    raw.possible_faults ?? raw.possibleVisibleFaults
  )
    .filter((item) => !INTERNAL_CONCEALED_CLAIM_PATTERN.test(item))
    .map(ensurePrefixPossibility);
  const possible_faults =
    condition_classification === 'unrelated_image' ? [] : rawPossibleFaults;

  const rawCauses =
    condition_classification === 'unrelated_image'
      ? []
      : toCleanStringArray(raw.potential_causes ?? raw.potentialCauses)
          .filter((item) => !INTERNAL_CONCEALED_CLAIM_PATTERN.test(item))
          .map(ensurePrefixPossibility);

  const supporting_evidence =
    condition_classification === 'unrelated_image'
      ? []
      : Array.isArray(raw.supporting_evidence)
        ? raw.supporting_evidence
            .filter((entry) => entry && typeof entry === 'object')
            .filter(
              (entry) =>
                typeof entry.fault !== 'string' ||
                !INTERNAL_CONCEALED_CLAIM_PATTERN.test(entry.fault)
            )
            .map((entry) => ({
              fault:
                typeof entry.fault === 'string' && entry.fault.trim()
                  ? ensurePrefixPossibility(entry.fault.trim())
                  : 'Possibility: Unverified candidate fault',
              visual_evidence: hasEffectiveImage ? toCleanStringArray(entry.visual_evidence) : [],
              audio_evidence: hasEffectiveAudio ? toCleanStringArray(entry.audio_evidence) : [],
              symptom_evidence: toCleanStringArray(entry.symptom_evidence),
              assumptions_and_gaps: toCleanStringArray(entry.assumptions_and_gaps),
            }))
        : [];

  const missingDetails = toCleanStringArray(
    raw.missing_information?.missing_details
  );
  const followUpQuestions = toCleanStringArray(
    raw.missing_information?.follow_up_questions
  ).filter((q) => !UNSAFE_DIY_PATTERN.test(q));

  if (
    !hasEffectiveImage &&
    hasEffectiveAudio &&
    !missingDetails.some((d) => /no appliance photograph|without a photo|audio-only/i.test(d))
  ) {
    missingDetails.unshift(
      'No appliance photograph was provided; assessment relies only on the audio clip and reported symptoms.'
    );
  }
  const isUnidentifiedGeneralAppliance =
    Boolean(spec.isGeneralMode) &&
    !effectiveApplianceHint &&
    (raw.detected_appliance_id === 'uncertain' ||
      /uncertain|unknown|unidentified|unrecognized/i.test(appliance_type));
  if (
    isUnidentifiedGeneralAppliance &&
    !missingDetails.some((d) => /appliance name|identify the appliance/i.test(d))
  ) {
    missingDetails.unshift(
      'Could not reliably identify the appliance type from the uploaded media; enter the appliance name (e.g., Microwave, Mixer Grinder, Dishwasher, Water Purifier, Induction Stove).'
    );
  }
  if (!brand && !missingDetails.some((d) => /\bbrand\b/i.test(d))) {
    missingDetails.push('Appliance brand was not provided.');
  }
  if (!model && !missingDetails.some((d) => /\bmodel\b/i.test(d))) {
    missingDetails.push('Appliance model number was not provided.');
  }
  if (reportedSymptoms.length === 0 && !missingDetails.some((d) => /\bsymptom/i.test(d))) {
    missingDetails.push('No user-reported operating symptoms or error codes were supplied.');
  }

  let verification_status = VALID_VERIFICATION_STATUSES.has(raw.verification_status)
    ? raw.verification_status
    : 'unverified_visual_assessment';

  const isAudioOnly = !hasEffectiveImage && hasEffectiveAudio;
  const conflictCorpus = [
    ...visible_observations,
    ...missingDetails,
    ...toCleanStringArray(raw.confidence_and_limitations?.limitations ?? raw.confidenceAndLimitations?.limitations),
    typeof (raw.confidence_and_limitations?.summary ?? raw.confidenceAndLimitations?.summary) === 'string'
      ? (raw.confidence_and_limitations?.summary ?? raw.confidenceAndLimitations?.summary)
      : '',
  ].join(' | ');
  const hasConflictingImages =
    imageCount > 1 &&
    /\b(?:conflict(?:ing)?|contradict(?:ory|ing)?|two different appliances|different appliances|mixed appliances|not the same (?:appliance|unit|machine)|inconsistent views)\b/i.test(
      conflictCorpus
    );
  if (hasConflictingImages && condition_classification !== 'unrelated_image') {
    condition_classification = 'uncertain';
    if (!missingDetails.some((d) => /conflict|inconsistent|different appliance/i.test(d))) {
      missingDetails.unshift(
        'Uploaded photographs appear to show conflicting views or different units; please clarify which unit is experiencing the issue.'
      );
    }
  }
  const isUncertainOrUnrelated =
    condition_classification === 'unrelated_image' ||
    isAudioOnly ||
    hasConflictingImages ||
    isUnidentifiedGeneralAppliance ||
    condition_classification === 'uncertain' ||
    (raw.verification_status === 'insufficient_evidence' &&
      condition_classification !== 'normal_condition') ||
    (hasEffectiveImage &&
      (/uncertain|unknown|unrelated|not_a_/i.test(appliance_type) ||
        (visible_observations.length === 0 && identified_components.length === 0)));

  if (condition_classification === 'unrelated_image') {
    verification_status = 'insufficient_evidence';
    fault_category = 'unrelated_image';
    const mismatchQuestion = !hasImage && hasAudio
      ? `The uploaded audio clip does not appear to capture a ${spec.displayName} operating sound. Please record clear audio near your ${spec.displayName} or upload a clear photo.`
      : mismatchCheck.mismatch
        ? spec.isGeneralMode
          ? 'The uploaded photo does not appear to show a household appliance. Please upload 1–3 clear photos of the appliance or its affected area.'
          : `The uploaded photo appears to show a ${mismatchCheck.detectedLabel}, not a ${spec.displayName}. Please upload a clear photo of your ${spec.displayName} or select the matching appliance category.`
        : `The uploaded photo does not appear to clearly show a ${spec.displayName}. Please upload a clear photo of your ${spec.displayName} or its affected area.`;

    if (!followUpQuestions.some((q) => /upload|record|clear photo|not a /i.test(q))) {
      followUpQuestions.unshift(mismatchQuestion);
    }
    if (mismatchCheck.mismatch) {
      missingDetails.unshift(
        spec.isGeneralMode
          ? 'Uploaded photo did not clearly show a household appliance.'
          : `Uploaded photo matched "${mismatchCheck.detectedLabel}" instead of selected "${spec.displayName}".`
      );
    }
  } else if (isUncertainOrUnrelated) {
    verification_status = 'insufficient_evidence';
    condition_classification = condition_classification || 'uncertain';
    fault_category = fault_category || 'uncertain';
    if (
      isUnidentifiedGeneralAppliance &&
      !followUpQuestions.some((q) => /appliance name|what.*appliance|type of.*appliance/i.test(q))
    ) {
      followUpQuestions.unshift(
        'What is the name or type of this household appliance (for example: microwave, mixer grinder, dishwasher, water purifier, or induction stove)?'
      );
    }
    if (
      isAudioOnly &&
      !followUpQuestions.some((q) => /photo|picture|image/i.test(q))
    ) {
      followUpQuestions.unshift(
        `Upload a clear photo of your ${applianceName || spec.displayName} so visual condition, seals, displays, and external leaks can be checked alongside the audio.`
      );
    }
  } else if (possible_faults.length === 0 && reportedSymptoms.length === 0) {
    verification_status = 'no_visible_fault_detected';
    condition_classification = condition_classification || 'normal_condition';
    fault_category = fault_category || 'normal_condition';
  } else {
    condition_classification =
      condition_classification ||
      (possible_faults.length > 0 ? 'visible_damage' : 'uncertain');
    fault_category = fault_category || 'uncertain';
  }

  if (
    (verification_status === 'insufficient_evidence' || possible_faults.length === 0) &&
    followUpQuestions.length === 0
  ) {
    followUpQuestions.push(
      `Can you share the ${spec.displayName.toLowerCase()} brand, model number, and any error code or indicator pattern?`,
      'When does the problem occur during normal operation, and can you share a closer, well-lit photo of the affected area?'
    );
  }

  const safeNextStepsRaw = toCleanStringArray(
    raw.recommended_next_steps ?? raw.recommendedChecks
  ).filter((step) => !UNSAFE_DIY_PATTERN.test(step));

  const rawSafetyLevel = VALID_SAFETY_LEVELS.has(raw.safety_risk?.level)
    ? raw.safety_risk.level
    : 'low';
  let safetyLevel = rawSafetyLevel;

  const safetyHazards = toCleanStringArray(raw.safety_risk?.hazards);
  const immediateActions = toCleanStringArray(raw.safety_risk?.immediate_actions);

  const combinedSafetyCorpus = [
    ...visible_observations,
    ...audio_observations,
    ...possible_faults,
    ...reportedSymptoms,
  ]
    .map(stripNegatedSafetyPhrases)
    .join(' | ');

  const hasElectricalOrFireHazard = ELECTRICAL_OR_FIRE_PATTERN.test(combinedSafetyCorpus);
  const hasWaterHazard = WATER_HAZARD_PATTERN.test(combinedSafetyCorpus);
  const hasCrackedTvGlass =
    spec.id === 'television' &&
    condition_classification !== 'unrelated_image' &&
    (fault_category === 'cracked_or_shattered_display_panel' ||
      TV_GLASS_DAMAGE_PATTERN.test(combinedSafetyCorpus));
  const hasGeneralShieldOrGlassHazard =
    Boolean(spec.isGeneralMode) &&
    condition_classification !== 'unrelated_image' &&
    /(?:microwave.*door.*(?:crack|damag|bent|gap)|induction.*(?:crack|shatter)|cracked.*cooktop)/i.test(
      combinedSafetyCorpus
    );

  let professional_help_required =
    condition_classification === 'unrelated_image'
      ? false
      : Boolean(raw.professional_help_required);

  if (hasElectricalOrFireHazard) {
    if (SAFETY_LEVEL_RANK[safetyLevel] < SAFETY_LEVEL_RANK.critical) {
      safetyLevel = 'critical';
    }
    professional_help_required = true;
    if (!safetyHazards.some((h) => ELECTRICAL_OR_FIRE_PATTERN.test(h))) {
      safetyHazards.unshift(
        'Potential electrical or fire hazard (burning odor, smoke, sparks, shock, or wiring risk).'
      );
    }
    const urgentElectricalAction =
      'Stop using the appliance immediately and switch off power at the wall breaker/circuit panel if safe to do so—do not touch wet plugs or exposed wires.';
    if (!immediateActions.some((a) => /breaker|power|unplug|disconnect/i.test(a))) {
      immediateActions.unshift(urgentElectricalAction);
    }
  } else if (hasWaterHazard) {
    if (SAFETY_LEVEL_RANK[safetyLevel] < SAFETY_LEVEL_RANK.moderate) {
      safetyLevel = 'moderate';
    }
    if (!safetyHazards.some((h) => WATER_HAZARD_PATTERN.test(h))) {
      safetyHazards.push('Standing water or leakage near an electrical appliance.');
    }
    if (!immediateActions.some((a) => /power|water|valve|unplug|disconnect/i.test(a))) {
      immediateActions.push(
        'Disconnect mains power safely and keep floor outlets and power cords dry before inspecting externally.'
      );
    }
  } else if (hasCrackedTvGlass || hasGeneralShieldOrGlassHazard) {
    if (SAFETY_LEVEL_RANK[safetyLevel] < SAFETY_LEVEL_RANK.moderate) {
      safetyLevel = 'moderate';
    }
    professional_help_required = true;
    if (hasCrackedTvGlass) {
      if (!safetyHazards.some((h) => /glass|sharp|panel/i.test(h))) {
        safetyHazards.push(
          'Cracked or shattered display glass poses a sharp-edge cut risk and internal high-voltage panel components may be exposed.'
        );
      }
      if (!immediateActions.some((a) => /unplug|power|glass|touch/i.test(a))) {
        immediateActions.unshift(
          'Unplug the television from the wall outlet before touching or moving it, and avoid pressing on cracked screen glass.'
        );
      }
    } else {
      if (!safetyHazards.some((h) => /door|glass|shield|cooktop/i.test(h))) {
        safetyHazards.push(
          'Damaged microwave door shielding or cracked induction glass can pose electrical, burn, or radiation-leakage hazards.'
        );
      }
      if (!immediateActions.some((a) => /unplug|power|stop using/i.test(a))) {
        immediateActions.unshift(
          'Stop operating the appliance and unplug it from the wall outlet until inspected by a qualified technician.'
        );
      }
    }
  } else if (
    (condition_classification === 'normal_condition' ||
      condition_classification === 'unrelated_image') &&
    reportedSymptoms.length === 0
  ) {
    // Do not over-escalate harmless or unrelated conditions
    safetyLevel = 'low';
  }

  if (immediateActions.length === 0) {
    immediateActions.push(
      'Disconnect mains power before inspecting external panels, vents, seals, or cables.'
    );
  }

  if (
    professional_help_required &&
    !safeNextStepsRaw.some((s) => /technician|qualified|certified|professional/i.test(s))
  ) {
    safeNextStepsRaw.push(
      `Contact a qualified ${spec.displayName.toLowerCase()} technician for safe internal diagnosis and repair.`
    );
  }

  if (safeNextStepsRaw.length === 0) {
    safeNextStepsRaw.push(
      `Capture clear, well-lit photos of the ${spec.displayName.toLowerCase()} and model label, or consult a qualified technician.`
    );
  }

  const safetySummary =
    typeof raw.safety_risk?.summary === 'string' && raw.safety_risk.summary.trim()
      ? raw.safety_risk.summary.trim().replace(/\bconfirmed\b/gi, 'observed')
      : hasElectricalOrFireHazard
        ? 'High-priority electrical/fire safety risk detected. Do not operate the appliance; arrange qualified technician inspection.'
        : hasWaterHazard
          ? 'Moisture or water leakage risk present. Isolate power before any external check.'
          : 'Disconnect mains power before any external inspection and avoid opening internal housings.';

  const safety_risk = {
    level: safetyLevel,
    hazards: safetyHazards,
    immediate_actions: immediateActions,
    summary: safetySummary,
  };

  let repairPriorityLevel = VALID_REPAIR_PRIORITIES.has(raw.repair_priority?.level)
    ? raw.repair_priority.level
    : 'low';

  if (
    condition_classification === 'unrelated_image' ||
    (condition_classification === 'normal_condition' && reportedSymptoms.length === 0)
  ) {
    repairPriorityLevel = 'low';
  } else if (safetyLevel === 'critical' || safetyLevel === 'high') {
    repairPriorityLevel = 'urgent';
  } else if (hasCrackedTvGlass) {
    if (REPAIR_PRIORITY_RANK[repairPriorityLevel] < REPAIR_PRIORITY_RANK.high) {
      repairPriorityLevel = 'high';
    }
  } else if (
    (possible_faults.length > 0 || reportedSymptoms.length > 0 || audio_observations.length > 0) &&
    REPAIR_PRIORITY_RANK[repairPriorityLevel] < REPAIR_PRIORITY_RANK.moderate
  ) {
    repairPriorityLevel = 'moderate';
  }

  const repairPriorityReason =
    typeof raw.repair_priority?.reason === 'string' && raw.repair_priority.reason.trim()
      ? raw.repair_priority.reason.trim()
      : repairPriorityLevel === 'urgent'
        ? 'Immediate safety or active leakage hazard requires prompt technician attention.'
        : repairPriorityLevel === 'high'
          ? 'Significant visible damage or functional impairment likely requires professional repair.'
          : repairPriorityLevel === 'moderate'
            ? possible_faults.length === 0 && reportedSymptoms.length > 0
              ? 'Reported operating symptoms warrant closer external checks or professional inspection even though exterior photos appear intact.'
              : isAudioOnly
                ? 'Abnormal operating sounds warrant visual verification or professional inspection because audio alone cannot isolate internal wear.'
                : 'Visible wear, clogging, frost, or minor leakage should be serviced before worsening.'
            : condition_classification === 'unrelated_image'
              ? isAudioOnly
                ? 'Record or upload clear audio or a photo of the selected appliance to evaluate repair priority.'
                : 'Upload a clear photo of the selected appliance to evaluate repair priority.'
              : 'No urgent visible external fault detected.';

  const repair_priority = {
    level: repairPriorityLevel,
    reason: repairPriorityReason,
  };

  const rawConfidenceLevel = VALID_CONFIDENCE_LEVELS.has(
    raw.confidence_and_limitations?.confidenceLevel ??
      raw.confidenceAndLimitations?.confidenceLevel
  )
    ? (raw.confidence_and_limitations?.confidenceLevel ??
      raw.confidenceAndLimitations?.confidenceLevel)
    : 'low';

  const confidenceLevel =
    isAudioOnly ||
    verification_status === 'insufficient_evidence' ||
    (possible_faults.length === 0 &&
      reportedSymptoms.length > 0 &&
      condition_classification !== 'visible_damage')
      ? 'low'
      : rawConfidenceLevel;

  const limitations = toCleanStringArray(
    raw.confidence_and_limitations?.limitations ??
      raw.confidenceAndLimitations?.limitations
  );
  const externalPhotoLimitation =
    'External photographs alone cannot confirm hidden internal faults (such as concealed motors, control boards, sealed refrigerant lines, or internal power supplies).';
  if (hasEffectiveImage && !limitations.some((l) => /external photo|hidden internal/i.test(l))) {
    limitations.push(externalPhotoLimitation);
  }
  if (isAudioOnly) {
    const audioOnlyLimitation =
      'Audio-only submission without a photograph limits inspection to acoustic cues; physical wear, leaks, error displays, and concealed internal parts cannot be visually inspected or confirmed.';
    if (!limitations.some((l) => /audio-only|without a photo/i.test(l))) {
      limitations.unshift(audioOnlyLimitation);
    }
  } else if (
    hasEffectiveAudio &&
    !limitations.some((l) => /audio.*supporting|sound alone/i.test(l))
  ) {
    limitations.push(
      'Audio cues are supporting indicators only and cannot confirm concealed internal faults without physical inspection.'
    );
  }

  const confidenceSummary = isAudioOnly
    ? 'Audio-only assessment relies on acoustic cues and reported symptoms without a photograph; confidence is low and internal components remain unconfirmed until visually or physically inspected.'
    : typeof (raw.confidence_and_limitations?.summary ?? raw.confidenceAndLimitations?.summary) ===
          'string' &&
        (raw.confidence_and_limitations?.summary ?? raw.confidenceAndLimitations?.summary).trim()
      ? (raw.confidence_and_limitations?.summary ?? raw.confidenceAndLimitations?.summary).trim()
      : verification_status === 'insufficient_evidence'
        ? 'Evidence is limited, unclear, or does not match the selected appliance; treat all possibilities as unverified.'
        : hasEffectiveAudio
          ? 'Assessment combines external visual evidence, optional audio cues, and reported symptoms, and remains unverified until physically inspected.'
          : 'Assessment reflects external visual evidence combined with reported symptoms and remains unverified until physically inspected.';

  const confidenceAndLimitations = {
    confidenceLevel,
    summary: confidenceSummary,
    limitations,
  };

  const safetyWarnings = Array.from(
    new Set([
      ...immediateActions,
      ...safetyHazards,
      'Do not open internal electrical housings or perform live electrical or sealed-system repairs yourself.',
    ])
  );

  return {
    // New four-appliance structured fields
    selected_appliance: spec.id,
    appliance_type,
    condition_classification,
    fault_category,
    visible_observations,
    audio_observations,
    evidence_sources_used: {
      image: hasEffectiveImage,
      image_count: Math.min(
        MAX_ANALYSIS_IMAGES,
        reusesOriginalMedia ? Math.max(prevPhotoCount, imageCount) : prevPhotoCount + imageCount
      ),
      audio: hasEffectiveAudio,
      ...(isRefinement
        ? {
            new_image_count: reusesOriginalMedia ? 0 : imageCount,
            follow_up_answers_count: followUpAnswers.length,
            refinement: true,
          }
        : {}),
    },
    ...(isRefinement
      ? {
          refinement_applied: true,
          original_evidence: {
            visible_observations: prevVis,
            audio_observations: prevAudio,
          },
          newly_received_evidence: {
            new_visual_observations: hasImage && !reusesOriginalMedia ? newVisualObservations : [],
            new_audio_observations:
              hasAudio && !reusesOriginalMedia ? modelAudioObservations : [],
            follow_up_answers: followUpAnswers,
          },
        }
      : {}),
    possible_faults,
    supporting_evidence,
    missing_information: {
      missing_details: missingDetails,
      follow_up_questions: followUpQuestions,
    },
    verification_status,
    safety_risk,
    repair_priority,
    recommended_next_steps: safeNextStepsRaw,
    professional_help_required,

    // Backward-compatible camelCase fields preserved for existing mobile UI
    visibleObservations: visible_observations,
    identifiedComponents: identified_components,
    possibleVisibleFaults: possible_faults,
    reportedSymptoms,
    potentialCauses:
      condition_classification === 'unrelated_image'
        ? []
        : rawCauses.length > 0
          ? rawCauses
          : possible_faults.map((f) => ensurePrefixPossibility(f)),
    recommendedChecks: safeNextStepsRaw,
    safetyWarnings,
    confidenceAndLimitations,
  };
}

async function invokeModel({
  targetModel,
  systemInstruction,
  images = [],
  audioBuffer = null,
  audioMimeType = '',
  userPrompt,
  timeoutMs,
  generateContentFn,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const requestConfig = {
    systemInstruction,
    responseMimeType: 'application/json',
    responseSchema: APPLIANCE_ANALYSIS_SCHEMA,
    temperature: 0.2,
    abortSignal: controller.signal,
  };

  if (/^gemini-3/i.test(targetModel) && !/flash-lite/i.test(targetModel)) {
    requestConfig.thinkingConfig = {
      thinkingLevel: 'low',
    };
  }

  const parts = [];
  for (const img of images) {
    if (img?.buffer && Buffer.isBuffer(img.buffer) && img.buffer.length > 0) {
      parts.push({
        inlineData: {
          data: img.buffer.toString('base64'),
          mimeType: normalizeGeminiMimeType(img.mimeType),
        },
      });
    }
  }
  if (audioBuffer && Buffer.isBuffer(audioBuffer) && audioBuffer.length > 0) {
    parts.push({
      inlineData: {
        data: audioBuffer.toString('base64'),
        mimeType: normalizeAudioMimeType(audioMimeType),
      },
    });
  }
  parts.push({
    text: userPrompt,
  });

  const requestPayload = {
    model: targetModel,
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    config: requestConfig,
  };

  try {
    if (typeof generateContentFn === 'function') {
      return await generateContentFn(requestPayload);
    }
    const ai = getGeminiClient();
    return await ai.models.generateContent(requestPayload);
  } catch (err) {
    if (controller.signal.aborted) {
      const timeoutErr = new Error(
        `Gemini Vision request timed out after ${timeoutMs}ms.`
      );
      timeoutErr.status = 504;
      timeoutErr.isAppError = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeApplianceImage({
  buffer = null,
  mimeType = '',
  images = null,
  audioBuffer = null,
  audioMimeType = '',
  audioDurationSeconds = null,
  applianceType = 'washing_machine',
  applianceName = '',
  reportedSymptoms = [],
  brand = '',
  model = '',
  followUpAnswers = [],
  previousDiagnosis = null,
  modelOverride,
  fallbackModelOverride,
  generateContentFn,
  onModelResolved,
}) {
  let normalizedImages = [];
  if (Array.isArray(images)) {
    if (images.length > MAX_ANALYSIS_IMAGES) {
      const err = new Error(
        `You can upload up to ${MAX_ANALYSIS_IMAGES} images per diagnosis.`
      );
      err.status = 400;
      err.isAppError = true;
      throw err;
    }
    for (const item of images) {
      if (!item || !item.buffer || !Buffer.isBuffer(item.buffer) || item.buffer.length === 0) {
        const err = new Error('Uploaded appliance image is empty.');
        err.status = 400;
        err.isAppError = true;
        throw err;
      }
      normalizedImages.push({
        buffer: item.buffer,
        mimeType: item.mimeType || '',
      });
    }
  } else if (buffer && Buffer.isBuffer(buffer) && buffer.length > 0) {
    normalizedImages = [{ buffer, mimeType }];
  }

  const imageCount = normalizedImages.length;
  const hasImage = imageCount > 0;
  const hasAudio = Boolean(
    audioBuffer && Buffer.isBuffer(audioBuffer) && audioBuffer.length > 0
  );
  const cleanFollowUpAnswers = Array.isArray(followUpAnswers)
    ? followUpAnswers
        .filter(
          (entry) =>
            entry &&
            typeof entry.question === 'string' &&
            typeof entry.answer === 'string' &&
            entry.question.trim() &&
            entry.answer.trim()
        )
        .map((entry) => ({
          question: entry.question.trim(),
          answer: entry.answer.trim(),
        }))
    : [];
  const hasPreviousContext = Boolean(
    previousDiagnosis && typeof previousDiagnosis === 'object'
  );

  if (!hasImage && !hasAudio && (!hasPreviousContext || cleanFollowUpAnswers.length === 0)) {
    const err = new Error('Uploaded appliance media is empty.');
    err.status = 400;
    err.isAppError = true;
    throw err;
  }

  const spec = getApplianceSpec(applianceType);
  if (!spec) {
    const err = new Error(`Unsupported appliance category: "${applianceType}".`);
    err.status = 400;
    err.isAppError = true;
    throw err;
  }

  const systemInstruction = buildSystemPrompt(spec.id, {
    hasImage,
    imageCount,
    hasAudio,
    isRefinement: hasPreviousContext,
    followUpCount: cleanFollowUpAnswers.length,
  });
  const symptomsPromptText =
    reportedSymptoms.length > 0
      ? `User-reported ${spec.displayName.toLowerCase()} symptoms:\n${reportedSymptoms
          .map((item, idx) => `${idx + 1}. ${item}`)
          .join('\n')}`
      : hasImage && hasAudio
        ? 'User-reported symptoms: None provided (photo + audio inspection).'
        : hasAudio
          ? 'User-reported symptoms: None provided (audio-only inspection).'
          : 'User-reported symptoms: None provided (image-only inspection).';

  const cleanApplianceName =
    typeof applianceName === 'string' ? applianceName.trim() : '';
  const mediaLines = [
    `Selected appliance category: ${spec.displayName}`,
    ...(spec.isGeneralMode
      ? [
          cleanApplianceName
            ? `User-specified appliance name (supporting context only—never treat as proof of a fault and verify visually): ${cleanApplianceName}`
            : 'User-specified appliance name: Not provided (auto-identify from media if clear)',
        ]
      : []),
    `Photos attached: ${imageCount}`,
    hasAudio
      ? `Audio clip attached: Yes (${audioDurationSeconds ? `${audioDurationSeconds}s` : 'optional clip'})`
      : 'Audio clip attached: No',
    brand ? `Reported brand: ${brand}` : 'Reported brand: Not provided',
    model ? `Reported model: ${model}` : 'Reported model: Not provided',
  ].join('\n');

  const refinementSection = hasPreviousContext
    ? [
        'Previous inspection context (preserve valid prior findings while integrating new evidence):',
        previousDiagnosis.appliance_type
          ? `- Previously detected appliance: ${previousDiagnosis.appliance_type}`
          : null,
        Array.isArray(previousDiagnosis.visible_observations) &&
        previousDiagnosis.visible_observations.length > 0
          ? `- Previous visual observations: ${previousDiagnosis.visible_observations.join('; ')}`
          : '- Previous visual observations: None',
        Array.isArray(previousDiagnosis.audio_observations) &&
        previousDiagnosis.audio_observations.length > 0
          ? `- Previous audio observations: ${previousDiagnosis.audio_observations.join('; ')}`
          : null,
        Array.isArray(previousDiagnosis.possible_faults) &&
        previousDiagnosis.possible_faults.length > 0
          ? `- Previous candidate faults: ${previousDiagnosis.possible_faults.join('; ')}`
          : null,
        cleanFollowUpAnswers.length > 0
          ? `New user follow-up answers:\n${cleanFollowUpAnswers
              .map((entry, idx) => `${idx + 1}. Q: ${entry.question}\n   A: ${entry.answer}`)
              .join('\n')}`
          : 'New user follow-up answers: None provided (relying on newly uploaded photo(s)).',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const userPrompt = hasPreviousContext
    ? `Refine the previous diagnosis using the earlier inspection context${imageCount > 0 ? ' and attached media' : ''}${cleanFollowUpAnswers.length > 0 ? ' alongside the customer follow-up answers below' : ''}. Preserve valid earlier observations and update the diagnosis using the customer's answers without inventing unseen visual details. Return the updated structured JSON analysis.\n\n${mediaLines}\n\n${symptomsPromptText}\n\n${refinementSection}`
    : hasImage && hasAudio
      ? `Inspect ${imageCount > 1 ? `all ${imageCount} uploaded photos` : 'the uploaded photo'} and listen to the optional audio clip for the selected appliance. Combine visual observations across all photos, acoustic cues, and user context below into ONE diagnosis. Treat sound as supporting evidence only. Return the structured JSON analysis.\n\n${mediaLines}\n\n${symptomsPromptText}`
      : !hasImage && hasAudio
        ? `Listen to this audio clip for the selected appliance. NO photograph was attached, so leave visible_observations and identified_components empty, set low confidence, and explain visual limitations while using audio strictly as supporting evidence. Return the structured JSON analysis.\n\n${mediaLines}\n\n${symptomsPromptText}`
        : `Inspect ${imageCount > 1 ? `all ${imageCount} uploaded photos together` : 'this uploaded photo'} for the selected appliance and combine your visual observations with the user context below into ONE structured JSON diagnosis.\n\n${mediaLines}\n\n${symptomsPromptText}`;

  const timeoutMs = Number(process.env.GEMINI_TIMEOUT_MS || 45000);
  const fallbackTimeoutMs = Number(process.env.GEMINI_FALLBACK_TIMEOUT_MS || 60000);
  const primaryModel = modelOverride || env.geminiModel;
  const fallbackModel =
    fallbackModelOverride !== undefined
      ? fallbackModelOverride
      : modelOverride
        ? ''
        : env.geminiFallbackModel;

  let resolvedModel = primaryModel;
  let fallbackTriggered = false;
  let primaryErrorReason = null;
  let response;

  try {
    response = await invokeModel({
      targetModel: primaryModel,
      systemInstruction,
      images: normalizedImages,
      audioBuffer,
      audioMimeType,
      userPrompt,
      timeoutMs,
      generateContentFn,
    });
  } catch (primaryErr) {
    if (
      fallbackModel &&
      fallbackModel !== primaryModel &&
      isTransientModelError(primaryErr)
    ) {
      fallbackTriggered = true;
      primaryErrorReason =
        primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      resolvedModel = fallbackModel;
      console.warn(
        `[Gemini Vision] Primary model ${primaryModel} unavailable; falling back to ${fallbackModel}.`
      );
      response = await invokeModel({
        targetModel: fallbackModel,
        systemInstruction,
        images: normalizedImages,
        audioBuffer,
        audioMimeType,
        userPrompt,
        timeoutMs: fallbackTimeoutMs,
        generateContentFn,
      });
    } else {
      throw primaryErr;
    }
  }

  if (typeof onModelResolved === 'function') {
    onModelResolved({
      primaryModel,
      resolvedModel,
      fallbackTriggered,
      primaryErrorReason,
    });
  }

  const rawText = response?.text;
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

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const err = new Error('Gemini Vision returned an unexpected JSON structure.');
    err.status = 502;
    err.isAppError = true;
    throw err;
  }

  return normalizeAndGuardAnalysis(parsed, {
    applianceType: spec.id,
    applianceName: cleanApplianceName,
    reportedSymptoms,
    brand,
    model,
    hasImage,
    imageCount,
    hasAudio,
    audioDurationSeconds,
    followUpAnswers: cleanFollowUpAnswers,
    previousDiagnosis,
  });
}

export async function analyzeWashingMachineImage(options = {}) {
  return analyzeApplianceImage({
    ...options,
    applianceType: 'washing_machine',
  });
}
