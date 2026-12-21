import type { ApplianceId } from '../config/appliances';
import type {
  ApplianceAnalysis,
  FollowUpAnswerEntry,
  PreviousDiagnosisContextPayload,
} from './api';

export type SafetySeverity = 'low' | 'moderate' | 'high' | 'critical';
export type RepairUrgency = 'low' | 'moderate' | 'high' | 'urgent';
export type ConfidenceTier = 'Low' | 'Medium' | 'High';
export type StatusTone = 'danger' | 'warning' | 'success' | 'info';

export interface PossibleCauseItem {
  title: string;
  explanation: string;
  basisLabel: string;
}

export interface TechnicalEvidenceItem {
  faultTitle: string;
  visual: string[];
  audio: string[];
  symptoms: string[];
  gaps: string[];
}

export interface DiagnosisResultViewModel {
  detectedApplianceName: string;
  selectedApplianceTitle: string;
  analysisStatusLabel: string;
  photosAnalyzedCount: number;
  audioAnalyzed: boolean;
  isUnrelated: boolean;
  isAudioOnly: boolean;
  overallStatus: {
    label: string;
    tone: StatusTone;
    summary: string;
  };
  mismatchNotice: {
    title: string;
    message: string;
  } | null;
  visualObservations: string[];
  audioObservations: string[];
  reportedSymptoms: string[];
  possibleCauses: PossibleCauseItem[];
  safety: {
    severity: SafetySeverity;
    repairUrgency: RepairUrgency;
    repairUrgencyReason: string;
    escalated: boolean;
    technicianAdvised: boolean;
    summary: string;
    warnings: string[];
    nextSteps: string[];
  };
  confidence: {
    level: ConfidenceTier;
    summary: string;
    disclaimer: string;
    supportingEvidence: string[];
    couldNotVerify: string[];
    additionalInfoNeeded: string[];
  };
  followUpQuestions: string[];
  refinementSummary: {
    isRefined: boolean;
    originalVisualObservations: string[];
    newVisualObservations: string[];
    submittedFollowUpAnswers: FollowUpAnswerEntry[];
  };
  technicalDetails: {
    identifiedComponents: string[];
    evidenceBreakdown: TechnicalEvidenceItem[];
    hasAnyDetails: boolean;
  };
}

export interface FollowUpQuestionInputSpec {
  question: string;
  kind: 'yes_no' | 'timing' | 'error_code' | 'text';
  quickOptions: string[];
  placeholder: string;
}

const PURE_PHOTO_REQUEST_PATTERN =
  /^(?:can you |could you |please )?(?:upload|take|share|provide|send|attach|snap)\b[^?]*\b(?:photo|photos|picture|pictures|image|images|close-up|closeup|angle|view)\b/i;

export function sanitizeFollowUpQuestions(rawQuestions: unknown): string[] {
  const cleanedList = cleanStringList(rawQuestions);
  const result: string[] = [];
  const seen = new Set<string>();

  for (const raw of cleanedList) {
    let q = raw
      .replace(
        /(?:,?\s*(?:and|or)\s+(?:can you |could you |please )?(?:upload|take|share|provide|send|attach)\b[^?]*\b(?:photo|photos|picture|pictures|image|images|close-up|closeup|angle|view)[^?]*)(?=\??$)/i,
        ''
      )
      .replace(
        /\s*(?:Enter its name above or|and)?\s*upload a clearer[^?.]*[?.]?$/i,
        ''
      )
      .trim();

    if (!q || PURE_PHOTO_REQUEST_PATTERN.test(q)) {
      continue;
    }
    if (
      /\b(?:upload|take|attach|send)\b[^?]*\b(?:another\s+)?(?:photo|picture|image)\b/i.test(
        q
      ) &&
      !/\b(?:error code|brand|model|sound|noise|smell|leak|when|what|which|does|is|are)\b/i.test(
        q
      )
    ) {
      continue;
    }
    if (!q.endsWith('?') && !q.endsWith('.')) {
      q = `${q}?`;
    } else if (q.endsWith('.')) {
      q = `${q.slice(0, -1)}?`;
    }

    const key = normalizeDedupeKey(q);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(q);
    if (result.length >= 3) break;
  }

  return result;
}

export function classifyFollowUpQuestion(question: string): FollowUpQuestionInputSpec {
  const q = String(question || '').trim();

  if (/\b(error code|blinking|blink|indicator|light pattern|display)\b/i.test(q)) {
    return {
      question: q,
      kind: 'error_code',
      quickOptions: ['Error code shown', 'Blinking light', 'No lights on', 'Not sure'],
      placeholder: 'Enter error code or light behavior (optional)',
    };
  }

  if (/\b(when does|how often|which cycle|during which|occur)\b/i.test(q)) {
    return {
      question: q,
      kind: 'timing',
      quickOptions: ['At startup', 'During operation', 'Intermittently', 'Constantly'],
      placeholder: 'Add timing or cycle details (optional)',
    };
  }

  if (
    /^(?:is|are|does|do|did|has|have|was|were|can)\b/i.test(q) &&
    !/\b(what|which brand|model number|describe)\b/i.test(q)
  ) {
    return {
      question: q,
      kind: 'yes_no',
      quickOptions: ['Yes', 'No', 'Not sure'],
      placeholder: 'Add extra detail if needed (optional)',
    };
  }

  return {
    question: q,
    kind: 'text',
    quickOptions: [],
    placeholder: 'Type your answer here (optional)',
  };
}

export function buildPreviousDiagnosisContext(
  analysis: ApplianceAnalysis,
  fallback: { photoCount: number; hasAudio: boolean; reusesOriginalMedia?: boolean }
): PreviousDiagnosisContextPayload {
  const visible = cleanStringList(
    analysis.visible_observations ?? analysis.visibleObservations
  );
  const audio = cleanStringList(analysis.audio_observations);
  const prevCount =
    typeof analysis.evidence_sources_used?.image_count === 'number'
      ? Math.max(0, Math.min(3, analysis.evidence_sources_used.image_count))
      : Math.max(0, Math.min(3, fallback.photoCount));

  return {
    appliance_type: analysis.appliance_type || undefined,
    condition_classification: analysis.condition_classification || undefined,
    fault_category: analysis.fault_category || undefined,
    verification_status: analysis.verification_status || undefined,
    visible_observations: visible,
    audio_observations: audio,
    identified_components: cleanStringList(analysis.identifiedComponents),
    possible_faults: cleanStringList(
      analysis.possible_faults ?? analysis.possibleVisibleFaults
    ),
    previous_photo_count: prevCount,
    reuses_original_media: Boolean(fallback.reusesOriginalMedia),
    previous_has_image: Boolean(
      analysis.evidence_sources_used?.image ?? prevCount > 0
    ),
    previous_has_audio: Boolean(
      analysis.evidence_sources_used?.audio ?? (fallback.hasAudio || audio.length > 0)
    ),
  };
}

export function validateFollowUpSubmission(params: {
  questions: string[];
  answersByQuestion: Record<string, string>;
}): {
  valid: boolean;
  answeredEntries: FollowUpAnswerEntry[];
  errorMessage: string | null;
} {
  const answeredEntries: FollowUpAnswerEntry[] = [];
  for (const question of params.questions) {
    const raw = params.answersByQuestion[question];
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (trimmed.length > 500) {
      return {
        valid: false,
        answeredEntries: [],
        errorMessage: 'Each follow-up answer must be 500 characters or fewer.',
      };
    }
    if (trimmed.length > 0) {
      answeredEntries.push({ question, answer: trimmed });
    }
  }

  if (answeredEntries.length === 0) {
    return {
      valid: false,
      answeredEntries: [],
      errorMessage: 'Please answer at least one follow-up question before submitting.',
    };
  }

  return {
    valid: true,
    answeredEntries,
    errorMessage: null,
  };
}

const UPPERCASE_TOKENS = new Set([
  'ac',
  'tv',
  'pcb',
  'led',
  'lcd',
  'oled',
  'qled',
  'hdmi',
  'usb',
  'psu',
  'igbt',
  'ro',
  'uv',
  'ai',
]);

const APPLIANCE_LABEL_MAP: Record<string, string> = {
  washing_machine: 'Washing Machine',
  front_load_washing_machine: 'Front-Load Washing Machine',
  top_load_washing_machine: 'Top-Load Washing Machine',
  refrigerator: 'Refrigerator',
  air_conditioner: 'Air Conditioner',
  split_air_conditioner: 'Split Air Conditioner',
  window_air_conditioner: 'Window Air Conditioner',
  television: 'Television',
  other_appliance: 'Household Appliance',
  microwave_oven: 'Microwave Oven',
  mixer_grinder: 'Mixer Grinder',
  water_purifier: 'Water Purifier',
  induction_stove: 'Induction Stove',
  induction_cooktop: 'Induction Cooktop',
  electric_iron: 'Electric Iron',
  ceiling_fan: 'Ceiling Fan',
  water_heater: 'Water Heater',
  vacuum_cleaner: 'Vacuum Cleaner',
  dishwasher: 'Dishwasher',
  uncertain: 'Unidentified Appliance',
  unknown: 'Unidentified Appliance',
  unrelated_image: 'Unrelated Media',
};

const SAFETY_ESCALATION_PATTERN =
  /\b(burning smell|odor of burning|smoke|smoking|spark|sparks|sparking|fire|flame|charred|melted|exposed wire|exposed wiring|frayed wire|frayed cord|frayed power cord|frayed cable|damaged cord|damaged electrical cord|bare wire|electric shock|arcing|short circuit|tripped breaker)\b/i;

const NEGATED_ESCALATION_PATTERN =
  /\b(no|not|without|absent)\s+(?:any\s+)?(?:visible\s+)?(burning smell|smoke|sparks?|fire|exposed wir(?:e|ing)|frayed (?:wire|cord|cable)|damaged (?:cord|wire))\b/i;

function normalizeDedupeKey(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/^(?:possibility|possible|suspected|potential)\s*:\s*/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanStringList(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim();
    if (!cleaned) continue;
    const key = normalizeDedupeKey(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

function stripCertaintyLanguage(text: string): string {
  return String(text || '')
    .trim()
    .replace(/\bconfirmed\b/gi, 'suspected')
    .replace(/\bdefinitely\b/gi, 'possibly');
}

function ensureSuspectedTitle(text: string): string {
  const cleaned = stripCertaintyLanguage(text);
  if (!cleaned) return 'Unverified candidate fault';
  if (/^(?:possible|suspected|potential|may|might|could)\b/i.test(cleaned)) {
    return cleaned.replace(/^(?:possibility)\s*:\s*/i, '');
  }
  return cleaned.replace(/^(?:possibility)\s*:\s*/i, '');
}

export function formatHumanLabel(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const canonicalKey = trimmed.toLowerCase().replace(/[\s-]+/g, '_');
  if (APPLIANCE_LABEL_MAP[canonicalKey]) {
    return APPLIANCE_LABEL_MAP[canonicalKey];
  }

  return trimmed
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => {
      const lower = word.toLowerCase();
      if (UPPERCASE_TOKENS.has(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function buildDiagnosisResultViewModel(
  analysis: ApplianceAnalysis,
  context: {
    selectedApplianceId: ApplianceId;
    selectedApplianceTitle: string;
    selectedPhotoCount: number;
    hasAudioInput: boolean;
  }
): DiagnosisResultViewModel {
  const photosAnalyzedCount =
    typeof analysis.evidence_sources_used?.image_count === 'number'
      ? Math.max(0, analysis.evidence_sources_used.image_count)
      : analysis.evidence_sources_used?.image === false
        ? 0
        : Math.max(0, context.selectedPhotoCount);

  const audioAnalyzed = Boolean(
    analysis.evidence_sources_used?.audio ??
      (context.hasAudioInput ||
        (Array.isArray(analysis.audio_observations) && analysis.audio_observations.length > 0))
  );
  const isAudioOnly = photosAnalyzedCount === 0 && audioAnalyzed;

  const isUnrelated = Boolean(
    analysis.condition_classification === 'unrelated_image' ||
      analysis.fault_category === 'unrelated_image'
  );

  const rawDetectedType = String(analysis.appliance_type || '').trim();
  const isUncertainAppliance =
    !rawDetectedType ||
    /^(uncertain|unknown|unidentified|unrecognized|other_appliance)$/i.test(rawDetectedType);

  const detectedApplianceName = isUnrelated
    ? isAudioOnly
      ? 'Unrelated Audio Clip'
      : 'Non-Appliance Image'
    : isUncertainAppliance
      ? context.selectedApplianceId === 'other_appliance'
        ? 'Unidentified Appliance'
        : context.selectedApplianceTitle
      : formatHumanLabel(rawDetectedType);

  const visualObservations =
    photosAnalyzedCount > 0
      ? cleanStringList(analysis.visible_observations ?? analysis.visibleObservations)
      : [];

  const audioObservations = audioAnalyzed
    ? cleanStringList(analysis.audio_observations)
    : [];

  const reportedSymptoms = cleanStringList(analysis.reportedSymptoms);

  const rawFaultCandidates = cleanStringList([
    ...(analysis.possible_faults || []),
    ...(analysis.possibleVisibleFaults || []),
  ]);

  const rawCondition = analysis.condition_classification;
  const rawVerification = analysis.verification_status;

  // Consistency rule: only show "Visible Damage" when photo evidence actually supports damage
  const hasSupportedVisualDamage =
    !isUnrelated &&
    photosAnalyzedCount > 0 &&
    rawCondition === 'visible_damage' &&
    (visualObservations.length > 0 || rawFaultCandidates.length > 0);

  let overallStatus: DiagnosisResultViewModel['overallStatus'];
  if (isUnrelated) {
    overallStatus = {
      label: isAudioOnly ? 'Unrelated Audio Clip' : 'Unrelated Image Detected',
      tone: 'danger',
      summary:
        context.selectedApplianceId === 'other_appliance'
          ? 'The uploaded media does not appear to match a household appliance.'
          : `The uploaded media does not match ${context.selectedApplianceTitle}.`,
    };
  } else if (hasSupportedVisualDamage) {
    overallStatus = {
      label: 'Visible Damage Observed',
      tone: 'warning',
      summary:
        'Visible external signs were detected in the uploaded photos; physical inspection is still required to confirm root cause.',
    };
  } else if (
    !isAudioOnly &&
    photosAnalyzedCount > 0 &&
    (rawCondition === 'normal_condition' || rawVerification === 'no_visible_fault_detected') &&
    rawFaultCandidates.length === 0
  ) {
    overallStatus = {
      label: 'No Visible External Fault',
      tone: 'success',
      summary:
        'No external damage or leakage was spotted in the photos; concealed internal or intermittent faults cannot be ruled out.',
    };
  } else if (isAudioOnly) {
    overallStatus = {
      label: 'Audio-Only Assessment (Inconclusive)',
      tone: 'info',
      summary:
        'Based on sound cues and symptoms without photos. Upload photos for visual verification.',
    };
  } else {
    overallStatus = {
      label: 'Uncertain — More Information Needed',
      tone: 'info',
      summary:
        'Available evidence is not enough to narrow a clear external fault without additional angles or context.',
    };
  }

  let mismatchNotice: DiagnosisResultViewModel['mismatchNotice'] = null;
  if (isUnrelated) {
    const rawOtherName =
      rawDetectedType && !/unrelated/i.test(rawDetectedType)
        ? formatHumanLabel(rawDetectedType)
        : '';
    mismatchNotice = {
      title:
        context.selectedApplianceId === 'other_appliance'
          ? isAudioOnly
            ? 'Audio Does Not Match a Household Appliance'
            : 'Image Does Not Show a Household Appliance'
          : isAudioOnly
            ? `Audio Does Not Match ${context.selectedApplianceTitle}`
            : `Image Does Not Match ${context.selectedApplianceTitle}`,
      message: `${
        rawOtherName
          ? `Detected "${rawOtherName}" instead of ${context.selectedApplianceTitle}. `
          : ''
      }${
        context.selectedApplianceId === 'other_appliance'
          ? isAudioOnly
            ? 'Please record operating sounds near the appliance or attach 1–3 photos.'
            : 'Please upload clear photos of a household appliance (such as microwave, mixer grinder, dishwasher, purifier, or induction stove).'
          : isAudioOnly
            ? `Please record clear audio near your ${context.selectedApplianceTitle.toLowerCase()} or upload a photo of it.`
            : `Please upload a clear photo of your ${context.selectedApplianceTitle.toLowerCase()} or switch to the matching appliance category above.`
      }`,
    };
  }

  // Deduplicated Possible Causes with short explanations (never labeled confirmed)
  const possibleCauses: PossibleCauseItem[] = [];
  const seenCauseKeys = new Set<string>();
  const evidenceEntries = Array.isArray(analysis.supporting_evidence)
    ? analysis.supporting_evidence
    : [];

  if (!isUnrelated) {
    for (const entry of evidenceEntries) {
      if (!entry || typeof entry.fault !== 'string' || !entry.fault.trim()) continue;
      const cleanTitle = ensureSuspectedTitle(entry.fault);
      const key = normalizeDedupeKey(cleanTitle);
      if (!key || seenCauseKeys.has(key)) continue;
      seenCauseKeys.add(key);

      const basisLabels: string[] = [];
      const parts: string[] = [];
      if (photosAnalyzedCount > 0 && Array.isArray(entry.visual_evidence) && entry.visual_evidence.length > 0) {
        basisLabels.push('Photo evidence');
        parts.push(`Observed: ${entry.visual_evidence[0]}`);
      }
      if (audioAnalyzed && Array.isArray(entry.audio_evidence) && entry.audio_evidence.length > 0) {
        basisLabels.push('Audio cue');
        parts.push(`Sound cue: ${entry.audio_evidence[0]}`);
      }
      if (Array.isArray(entry.symptom_evidence) && entry.symptom_evidence.length > 0) {
        basisLabels.push('Reported symptom');
        if (parts.length === 0) {
          parts.push(`Matches reported symptom (${entry.symptom_evidence[0]}).`);
        }
      }
      const gapNote =
        Array.isArray(entry.assumptions_and_gaps) && entry.assumptions_and_gaps.length > 0
          ? stripCertaintyLanguage(entry.assumptions_and_gaps[0])
          : 'Unverified externally — physical inspection is required to confirm.';
      if (parts.length === 0) {
        parts.push(gapNote);
      } else {
        parts.push(gapNote);
      }

      possibleCauses.push({
        title: cleanTitle,
        explanation: parts.join(' '),
        basisLabel: basisLabels.length > 0 ? basisLabels.join(' + ') : 'Preliminary clue',
      });
    }

    const combinedFlatCandidates = cleanStringList([
      ...rawFaultCandidates,
      ...(analysis.potentialCauses || []),
    ]);

    for (const candidate of combinedFlatCandidates) {
      const cleanTitle = ensureSuspectedTitle(candidate);
      const key = normalizeDedupeKey(cleanTitle);
      if (!key || seenCauseKeys.has(key)) continue;
      // Avoid near-identical duplicate where one string already contains the core phrase
      const alreadyCovered = Array.from(seenCauseKeys).some(
        (existingKey) =>
          existingKey.length > 8 &&
          (key.includes(existingKey) || existingKey.includes(key))
      );
      if (alreadyCovered) continue;

      seenCauseKeys.add(key);
      const basisParts: string[] = [];
      if (visualObservations.length > 0) basisParts.push('Photo observation');
      if (audioObservations.length > 0) basisParts.push('Audio cue');
      if (reportedSymptoms.length > 0) basisParts.push('Reported symptom');

      possibleCauses.push({
        title: cleanTitle,
        explanation:
          basisParts.length > 0
            ? `Suspected possibility aligned with ${basisParts.join(', ').toLowerCase()}; cannot be verified from exterior media alone.`
            : 'Suspected possibility only; physical technician testing is required to verify.',
        basisLabel: basisParts.length > 0 ? basisParts.join(' + ') : 'Unverified possibility',
      });
    }
  }

  // Safety assessment & deduplicated warnings / next steps
  const rawSafetyLevel = String(analysis.safety_risk?.level || 'low').toLowerCase();
  let severity: SafetySeverity =
    rawSafetyLevel === 'critical' ||
    rawSafetyLevel === 'high' ||
    rawSafetyLevel === 'moderate' ||
    rawSafetyLevel === 'low'
      ? rawSafetyLevel
      : 'low';

  const safetyCorpus = [
    ...visualObservations,
    ...audioObservations,
    ...reportedSymptoms,
    ...rawFaultCandidates,
    String(analysis.safety_risk?.summary || ''),
    ...(analysis.safetyWarnings || []),
  ]
    .filter((line) => !NEGATED_ESCALATION_PATTERN.test(line))
    .join(' | ');

  const hazardEscalationTriggered = SAFETY_ESCALATION_PATTERN.test(safetyCorpus);
  if (hazardEscalationTriggered && (severity === 'low' || severity === 'moderate')) {
    severity = 'high';
  }
  const escalated = severity === 'high' || severity === 'critical';

  const rawPriority = String(analysis.repair_priority?.level || 'low').toLowerCase();
  const repairUrgency: RepairUrgency =
    rawPriority === 'urgent' ||
    rawPriority === 'high' ||
    rawPriority === 'moderate' ||
    rawPriority === 'low'
      ? rawPriority
      : escalated
        ? 'urgent'
        : 'low';

  const safetySummary = stripCertaintyLanguage(String(analysis.safety_risk?.summary || ''));
  const seenSafetyKeys = new Set<string>();
  if (safetySummary) {
    seenSafetyKeys.add(normalizeDedupeKey(safetySummary));
  }

  const warnings: string[] = [];
  const rawWarnings = cleanStringList([
    ...(analysis.safety_risk?.immediate_actions || []),
    ...(analysis.safety_risk?.hazards || []),
    ...(analysis.safetyWarnings || []),
  ]);

  for (const w of rawWarnings) {
    const cleaned = stripCertaintyLanguage(w);
    const key = normalizeDedupeKey(cleaned);
    if (!key || seenSafetyKeys.has(key)) continue;
    const isNearDuplicate = Array.from(seenSafetyKeys).some(
      (k) => k.length > 16 && (k.includes(key) || key.includes(k))
    );
    if (isNearDuplicate) continue;
    seenSafetyKeys.add(key);
    warnings.push(cleaned);
  }

  const nextSteps: string[] = [];
  const rawNextSteps = cleanStringList(
    analysis.recommended_next_steps ?? analysis.recommendedChecks
  );
  for (const step of rawNextSteps) {
    const cleaned = stripCertaintyLanguage(step);
    const key = normalizeDedupeKey(cleaned);
    if (!key || seenSafetyKeys.has(key)) continue;
    const isDuplicateOfWarning = Array.from(seenSafetyKeys).some(
      (k) => k.length > 16 && (k.includes(key) || key.includes(k))
    );
    if (isDuplicateOfWarning) continue;
    seenSafetyKeys.add(key);
    nextSteps.push(cleaned);
  }

  // Confidence & structured limitations
  const rawConfidence = String(
    analysis.confidenceAndLimitations?.confidenceLevel || 'low'
  ).toLowerCase();
  const level: ConfidenceTier =
    rawConfidence === 'high'
      ? 'High'
      : rawConfidence === 'medium'
        ? 'Medium'
        : 'Low';

  const supportingEvidenceSummary: string[] = [];
  if (photosAnalyzedCount > 0) {
    supportingEvidenceSummary.push(
      `${photosAnalyzedCount} ${photosAnalyzedCount === 1 ? 'photo' : 'photos'} analyzed`
    );
  }
  if (audioAnalyzed) {
    supportingEvidenceSummary.push('Audio clip analyzed (supporting cues)');
  }
  if (reportedSymptoms.length > 0) {
    supportingEvidenceSummary.push(
      `${reportedSymptoms.length} user-reported ${reportedSymptoms.length === 1 ? 'symptom' : 'symptoms'}`
    );
  }
  if (supportingEvidenceSummary.length === 0) {
    supportingEvidenceSummary.push('Limited media evidence submitted');
  }

  const allGapItems = evidenceEntries.flatMap((e) =>
    Array.isArray(e?.assumptions_and_gaps) ? e.assumptions_and_gaps : []
  );
  const couldNotVerify = cleanStringList([
    ...(analysis.confidenceAndLimitations?.limitations || []),
    ...allGapItems,
  ]).map(stripCertaintyLanguage);

  const additionalInfoNeeded = cleanStringList(
    analysis.missing_information?.missing_details || []
  );

  // Max 3 follow-up questions, limited strictly to Q&A (no photo-upload prompts)
  const followUpQuestions = sanitizeFollowUpQuestions(
    analysis.missing_information?.follow_up_questions || []
  );

  const isRefined = Boolean(
    analysis.refinement_applied || analysis.evidence_sources_used?.refinement
  );
  const originalVisualObservations = cleanStringList(
    analysis.original_evidence?.visible_observations
  );
  const newVisualObservations = cleanStringList(
    analysis.newly_received_evidence?.new_visual_observations
  );
  const submittedFollowUpAnswers: FollowUpAnswerEntry[] = Array.isArray(
    analysis.newly_received_evidence?.follow_up_answers
  )
    ? analysis.newly_received_evidence.follow_up_answers.filter(
        (entry) =>
          entry &&
          typeof entry.question === 'string' &&
          typeof entry.answer === 'string' &&
          entry.question.trim().length > 0 &&
          entry.answer.trim().length > 0
      )
    : [];

  // Expandable technical details with sanitized, human-readable component labels
  const identifiedComponents =
    photosAnalyzedCount > 0
      ? cleanStringList((analysis.identifiedComponents || []).map((c) => formatHumanLabel(c)))
      : [];

  const evidenceBreakdown: TechnicalEvidenceItem[] = isUnrelated
    ? []
    : evidenceEntries
        .filter((e) => e && typeof e.fault === 'string' && e.fault.trim())
        .map((e) => ({
          faultTitle: ensureSuspectedTitle(e.fault),
          visual: photosAnalyzedCount > 0 ? cleanStringList(e.visual_evidence) : [],
          audio: audioAnalyzed ? cleanStringList(e.audio_evidence) : [],
          symptoms: cleanStringList(e.symptom_evidence),
          gaps: cleanStringList(e.assumptions_and_gaps).map(stripCertaintyLanguage),
        }));

  return {
    detectedApplianceName,
    selectedApplianceTitle: context.selectedApplianceTitle,
    analysisStatusLabel: 'Analysis Completed',
    photosAnalyzedCount,
    audioAnalyzed,
    isUnrelated,
    isAudioOnly,
    overallStatus,
    mismatchNotice,
    visualObservations,
    audioObservations,
    reportedSymptoms,
    possibleCauses: possibleCauses.slice(0, 6),
    safety: {
      severity,
      repairUrgency,
      repairUrgencyReason: String(analysis.repair_priority?.reason || '').trim(),
      escalated,
      technicianAdvised: Boolean(analysis.professional_help_required || escalated),
      summary: safetySummary,
      warnings: warnings.slice(0, 5),
      nextSteps: nextSteps.slice(0, 5),
    },
    confidence: {
      level,
      summary:
        stripCertaintyLanguage(String(analysis.confidenceAndLimitations?.summary || '')) ||
        'Confidence reflects visual and audio clarity only and cannot confirm internal faults.',
      disclaimer:
        'AI confidence reflects the clarity of submitted media—it is not a guarantee of diagnostic accuracy.',
      supportingEvidence: supportingEvidenceSummary,
      couldNotVerify: couldNotVerify.slice(0, 4),
      additionalInfoNeeded: additionalInfoNeeded.slice(0, 4),
    },
    followUpQuestions,
    refinementSummary: {
      isRefined,
      originalVisualObservations,
      newVisualObservations,
      submittedFollowUpAnswers,
    },
    technicalDetails: {
      identifiedComponents,
      evidenceBreakdown,
      hasAnyDetails:
        !isUnrelated &&
        (identifiedComponents.length > 0 || evidenceBreakdown.length > 0),
    },
  };
}
