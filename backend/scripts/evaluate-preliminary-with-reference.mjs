/**
 * FIXORA AI – Reference-Context Pilot Evaluation Experiment (3 Images Only)
 *
 * Small pilot test evaluating 3 held-out images (1 per category) from:
 *   backend/datasets/evaluation/washing_machine_preliminary_evaluation.json
 * with the 6 reference images from:
 *   backend/datasets/reference/washing_machine_reference.json
 * provided as visual context in each Gemini Vision request.
 *
 * Preserves all existing baseline scripts, manifests, images, live endpoints, and JSON results.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import { env } from '../src/config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

const LABELS_PATH = path.join(
  REPO_ROOT,
  'backend/datasets/annotations/washing_machine_labels.json'
);
const REFERENCE_PATH = path.join(
  REPO_ROOT,
  'backend/datasets/reference/washing_machine_reference.json'
);
const EVALUATION_MANIFEST_PATH = path.join(
  REPO_ROOT,
  'backend/datasets/evaluation/washing_machine_preliminary_evaluation.json'
);
const BASELINE_RESULTS_PATH = path.join(
  REPO_ROOT,
  'backend/datasets/evaluation/washing_machine_preliminary_evaluation_results_2026-12-15T13-21-24-011Z.json'
);
const EVALUATION_DIR = path.join(REPO_ROOT, 'backend/datasets/evaluation');

const PILOT_TARGET_CATEGORIES = [
  'door_seal_damage',
  'water_leakage',
  'normal_condition',
];
const DELAY_BETWEEN_CALLS_MS = 1500;
const MAX_TRANSIENT_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 240000;

const EXPERIMENT_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    visibleObservations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Objective observations of what is directly visible ONLY in the TARGET IMAGE.',
    },
    identifiedComponents: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Recognizable washing machine components visible in the TARGET IMAGE.',
    },
    possibleVisibleFaults: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Visible issues, leaks, seal damage, or anomalies observed ONLY in the TARGET IMAGE (or explicit statement if none).',
    },
    potentialCauses: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Potential causes explicitly framed as possibilities, not confirmed faults.',
    },
    recommendedChecks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Safe, non-invasive user-level checks appropriate for the target observation.',
    },
    safetyWarnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Electrical, water, and mechanical safety warnings before any inspection.',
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
    'potentialCauses',
    'recommendedChecks',
    'safetyWarnings',
    'confidenceAndLimitations',
  ],
};

const REFERENCE_SYSTEM_PROMPT = `You are a cautious visual inspection assistant for FIXORA AI specializing ONLY in washing machines.
In this prompt, you will first see 6 labeled REFERENCE IMAGES illustrating examples of three visual categories ("water_leakage", "door_seal_damage", and "normal_condition"), followed by one clearly delimited TARGET IMAGE.

Rules you MUST follow:
1. Inspect ONLY the TARGET IMAGE independently. Use the reference images strictly as visual guidance for how each condition looks.
2. Keep visibleObservations, identifiedComponents, and possibleVisibleFaults strictly grounded in what is directly visible in the TARGET IMAGE. Never copy observations or faults from the reference images onto the target image.
3. Never claim to detect or confirm hidden internal faults (such as concealed motor windings, internal PCB failure, or hidden bearing wear) from an external photograph alone.
4. Frame every potential cause explicitly as a possibility (e.g., "Possibility: ...").
5. If no fault is visibly clear in the TARGET IMAGE, state clearly that no visible external faults are apparent and set confidenceLevel appropriately with clear external-photo limitations.
6. Always include practical safetyWarnings (disconnecting mains power, shutting off water valves, avoiding standing water near outlets).`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function isNoFaultPhrase(text) {
  const lower = text.toLowerCase();
  return /\b(no visible|no obvious|no apparent|none detected|no fault|no faults|no damage|no leak|no leaks|no defects|without visible|normal condition|appears normal|in good condition|intact)\b/.test(
    lower
  );
}

const NEGATION_CLAUSE_TRIGGER =
  /\b(?:without|no|none|free\s+(?:of|from)|absence\s+of|(?:does|do|did|is|are|was|were)\s+not)\b[^.;]*/gi;

export function stripNegatedClauses(text) {
  if (typeof text !== 'string' || text.trim() === '') return '';

  // Split on sentence boundaries and contrast conjunctions so a positive fault
  // following "but"/"however" is preserved while negated clauses are removed.
  const clauses = text.split(/[.;]+|\b(?:but|however|although|yet)\b/i);
  return clauses
    .map((clause) =>
      clause
        .replace(NEGATION_CLAUSE_TRIGGER, '')
        .replace(/^[\s,]+|[\s,]+$/g, '')
    )
    .filter(Boolean)
    .join(' ');
}

export function stripNegatedSentences(items) {
  if (!Array.isArray(items)) return [];
  return items.map((sentence) => stripNegatedClauses(sentence)).filter(Boolean);
}

/**
 * Deterministic mapper from Gemini Vision structured output to dataset categories.
 */
export function classifyGeminiOutput(analysis) {
  const observations = Array.isArray(analysis.visibleObservations)
    ? analysis.visibleObservations
    : [];
  const components = Array.isArray(analysis.identifiedComponents)
    ? analysis.identifiedComponents
    : [];
  const faults = Array.isArray(analysis.possibleVisibleFaults)
    ? analysis.possibleVisibleFaults
    : [];
  const confidenceLevel = analysis.confidenceAndLimitations?.confidenceLevel || null;

  const faultsText = faults.join(' | ').toLowerCase();
  const obsText = observations.join(' | ').toLowerCase();
  const combinedText = `${faultsText} | ${obsText}`;

  const notWashingMachine =
    /\b(not a washing machine|does not clearly show a washing machine|blank|unidentifiable)\b/.test(
      obsText
    ) && components.length === 0;

  if (notWashingMachine) {
    return {
      predicted_category: 'not_classifiable',
      reason: 'Model output did not recognize a washing machine in the image.',
    };
  }

  const sealKeyword =
    /(gasket|door seal|rubber seal|rubber boot|door boot|bellows|seal ring)/i;
  const sealDamageKeyword =
    /(tear|torn|rip|ripped|crack|cracked|cracking|split|hole|puncture|fray|frayed|fissure|deteriorat|ruptured|damaged)/i;

  const leakKeyword =
    /(water leak|leakage|leaking|puddle|pooling|pooled|water on the floor|dripping|water streak|wet streak|overflow|water spill|standing water|water around|water beneath)/i;
  const consequentialLeakClause =
    /\b(can lead to|could lead to|may cause|can cause|risk of)\s+water\s+leaks?\b/i;

  const activeFaults = faults
    .filter((f) => !isNoFaultPhrase(f))
    .map((f) => stripNegatedClauses(f))
    .filter(Boolean);
  const activeObs = stripNegatedSentences(observations);
  const activeObsText = activeObs.join(' | ').toLowerCase();

  const hasSealFaultInFaults = activeFaults.some(
    (f) => sealKeyword.test(f) && sealDamageKeyword.test(f)
  );
  const hasSealFaultInObs =
    sealKeyword.test(activeObsText) && sealDamageKeyword.test(activeObsText);

  const hasLeakInFaults = activeFaults.some((f) => {
    const cleaned = f.replace(consequentialLeakClause, '');
    return leakKeyword.test(cleaned);
  });
  const hasLeakInObs = leakKeyword.test(activeObsText);

  const sealSignal = hasSealFaultInFaults || hasSealFaultInObs;
  const leakSignal = hasLeakInFaults || hasLeakInObs;

  if (sealSignal && !leakSignal) {
    return {
      predicted_category: 'door_seal_damage',
      reason: 'Visible observations/faults identify rubber door seal or gasket damage.',
    };
  }

  if (leakSignal && !sealSignal) {
    return {
      predicted_category: 'water_leakage',
      reason: 'Visible observations/faults identify external water leakage, streaks, or floor pooling.',
    };
  }

  if (sealSignal && leakSignal) {
    if (hasSealFaultInFaults && !hasLeakInFaults) {
      return {
        predicted_category: 'door_seal_damage',
        reason: 'Primary visible fault identifies door seal/gasket damage.',
      };
    }
    if (hasLeakInFaults && !hasSealFaultInFaults) {
      return {
        predicted_category: 'water_leakage',
        reason: 'Primary visible fault identifies external water leakage.',
      };
    }
    return {
      predicted_category: 'uncertain',
      reason:
        'Model output reported signals matching both door seal damage and water leakage.',
    };
  }

  const faultsIndicateNone = activeFaults.length === 0;
  const obsHasDamageCue = /(leak|puddle|tear|crack|split|broken|rust|burn|damage)/i.test(
    activeObsText
  );

  if (faultsIndicateNone && !obsHasDamageCue) {
    return {
      predicted_category: 'normal_condition',
      reason: 'Model reported no visible faults or external damage.',
    };
  }

  if (confidenceLevel === 'low') {
    return {
      predicted_category: 'uncertain',
      reason: `Model confidence was low and output did not map cleanly (${combinedText.slice(0, 120)}).`,
    };
  }

  return {
    predicted_category: 'not_classifiable',
    reason: 'Model output did not cleanly match the three target evaluation categories.',
  };
}

async function analyzeTargetWithReferenceContext(ai, referenceEntries, targetPart) {
  const parts = [
    {
      text: '--- BEGIN REFERENCE EXAMPLES (VISUAL GUIDANCE ONLY — DO NOT COPY ONTO TARGET) ---',
    },
  ];

  for (let idx = 0; idx < referenceEntries.length; idx += 1) {
    const ref = referenceEntries[idx];
    parts.push({
      text: `Reference Example ${idx + 1} | ID: ${ref.image_id} | Category: ${ref.category} | Component: ${ref.component} | Visual Evidence: ${ref.visible_evidence}`,
    });
    parts.push(
      ref.fileUri
        ? {
            fileData: {
              fileUri: ref.fileUri,
              mimeType: ref.mimeType,
            },
          }
        : {
            inlineData: {
              data: ref.base64,
              mimeType: ref.mimeType,
            },
          }
    );
  }

  parts.push({
    text: '--- END REFERENCE EXAMPLES ---\n\n--- TARGET IMAGE TO INSPECT INDEPENDENTLY ---\nInspect ONLY the following TARGET IMAGE and return the structured JSON visual fault analysis. Never assume hidden internal faults or copy text from the reference examples.',
  });
  parts.push(targetPart);

  let attempt = 0;
  while (true) {
    try {
      const response = await ai.models.generateContent({
        model: env.geminiModel,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: REFERENCE_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: EXPERIMENT_ANALYSIS_SCHEMA,
          temperature: 0.2,
        },
      });

      const rawText = response.text;
      if (!rawText) {
        const err = new Error('Gemini Vision returned an empty response.');
        err.status = 502;
        throw err;
      }

      return JSON.parse(rawText);
    } catch (error) {
      attempt += 1;
      const status =
        error && typeof error === 'object' && 'status' in error
          ? Number(error.status)
          : 0;
      const msg = error instanceof Error ? error.message : String(error || '');
      const isTransient =
        status === 503 ||
        status === 429 ||
        msg.includes('503') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE');

      if (!isTransient || attempt > MAX_TRANSIENT_RETRIES) {
        throw error;
      }
      console.log(`  -> Transient error (${status || 'retryable'}), retrying (${attempt}/${MAX_TRANSIENT_RETRIES})...`);
      await sleep(2500 * attempt);
    }
  }
}

async function uploadOrInlinePart(ai, absPath, uploadedFileNames) {
  const mimeType = getMimeType(absPath);

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const uploaded = await ai.files.upload({
        file: absPath,
        config: { mimeType },
      });
      if (uploaded?.uri) {
        if (uploaded.name) uploadedFileNames.push(uploaded.name);
        return {
          mode: 'fileData',
          part: { fileData: { fileUri: uploaded.uri, mimeType } },
          fileUri: uploaded.uri,
          mimeType,
          base64: null,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      console.log(`  -> Files API attempt ${attempt}/3 failed (${msg.slice(0, 80)})`);
      if (attempt < 3) {
        await sleep(2000 * attempt);
      }
    }
  }

  console.log('  -> Falling back to inlineData');
  const buf = await fs.readFile(absPath);
  const base64 = buf.toString('base64');
  return {
    mode: 'inlineData',
    part: { inlineData: { data: base64, mimeType } },
    fileUri: null,
    mimeType,
    base64,
  };
}

async function runPilotExperiment() {
  const apiKey = env.geminiApiKey.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in backend/.env.');
  }

  const [labelsRaw, refRaw, evalRaw, baselineRaw] = await Promise.all([
    fs.readFile(LABELS_PATH, 'utf8'),
    fs.readFile(REFERENCE_PATH, 'utf8'),
    fs.readFile(EVALUATION_MANIFEST_PATH, 'utf8'),
    fs.readFile(BASELINE_RESULTS_PATH, 'utf8').catch(() => null),
  ]);

  const labels = JSON.parse(labelsRaw);
  const refManifest = JSON.parse(refRaw);
  const evalManifest = JSON.parse(evalRaw);
  const baselineResults = baselineRaw ? JSON.parse(baselineRaw) : null;

  const refItems = refManifest.references || [];
  const allEvalItems = evalManifest.evaluation_images || [];

  if (refItems.length !== 6) {
    throw new Error(`Expected 6 reference images, found ${refItems.length}`);
  }

  // Select strictly 3 pilot images: 1 per category
  const pilotItems = [];
  for (const cat of PILOT_TARGET_CATEGORIES) {
    const match = allEvalItems.find((item) => item.category === cat);
    if (!match) {
      throw new Error(`Missing evaluation image for pilot category: ${cat}`);
    }
    pilotItems.push(match);
  }

  const refIds = new Set(refItems.map((r) => r.image_id));
  const refFiles = new Set(refItems.map((r) => r.image_filename));
  const labelIds = new Set(labels.annotations.map((a) => a.image_id));

  for (const item of pilotItems) {
    if (refIds.has(item.image_id) || refFiles.has(item.image_filename)) {
      throw new Error(
        `Overlap error: reference image ${item.image_id} found in pilot set.`
      );
    }
    if (!labelIds.has(item.image_id)) {
      throw new Error(`Missing annotation for ${item.image_id}`);
    }
    await fs.access(path.join(REPO_ROOT, item.image_path));
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: REQUEST_TIMEOUT_MS },
  });

  const uploadedFileNames = [];
  const loadedReferences = [];

  console.log(
    `Preparing 6 reference images for pilot experiment (model: ${env.geminiModel})...`
  );

  try {
    for (let rIdx = 0; rIdx < refItems.length; rIdx += 1) {
      const ref = refItems[rIdx];
      const absRefPath = path.join(REPO_ROOT, ref.image_path);
      const prepared = await uploadOrInlinePart(ai, absRefPath, uploadedFileNames);
      console.log(
        `  [Ref ${rIdx + 1}/6] ${ref.image_id} (${ref.image_filename}) ready via ${prepared.mode}`
      );
      loadedReferences.push({
        ...ref,
        mimeType: prepared.mimeType,
        fileUri: prepared.fileUri,
        base64: prepared.base64,
      });
    }

    const referenceImageIds = loadedReferences.map((r) => r.image_id);
    const results = [];
    const categoryStats = {
      door_seal_damage: { total: 0, correct: 0, incorrect: 0, uncertain: 0, not_classifiable: 0, errors: 0 },
      water_leakage: { total: 0, correct: 0, incorrect: 0, uncertain: 0, not_classifiable: 0, errors: 0 },
      normal_condition: {
        total: 0,
        correct: 0,
        incorrect: 0,
        uncertain: 0,
        not_classifiable: 0,
        errors: 0,
        false_positives: 0,
      },
    };

    let correctCount = 0;
    let incorrectCount = 0;
    let uncertainCount = 0;
    let notClassifiableCount = 0;
    let errorCount = 0;
    let normalFalsePositives = 0;

    console.log(`\nRunning 3-image pilot evaluation...`);

    for (let i = 0; i < pilotItems.length; i += 1) {
      const item = pilotItems[i];
      const absTargetPath = path.join(REPO_ROOT, item.image_path);
      const expectedCategory = item.category;
      const catBucket = categoryStats[expectedCategory];
      if (catBucket) catBucket.total += 1;

      console.log(
        `[${i + 1}/${pilotItems.length}] Evaluating target ${item.image_id} (${item.image_filename}) [expected: ${expectedCategory}]...`
      );

      try {
        const preparedTarget = await uploadOrInlinePart(
          ai,
          absTargetPath,
          uploadedFileNames
        );
        const rawGeminiResponse = await analyzeTargetWithReferenceContext(
          ai,
          loadedReferences,
          preparedTarget.part
        );

        const classification = classifyGeminiOutput(rawGeminiResponse);
        const predictedCategory = classification.predicted_category;
        const geminiConfidence =
          rawGeminiResponse.confidenceAndLimitations?.confidenceLevel ?? null;

        let matchesExpected = false;
        let falsePositiveOnNormal = false;
        let mismatchOrUncertainty = null;

        if (predictedCategory === 'uncertain') {
          uncertainCount += 1;
          if (catBucket) catBucket.uncertain += 1;
          mismatchOrUncertainty = classification.reason;
        } else if (predictedCategory === 'not_classifiable') {
          notClassifiableCount += 1;
          if (catBucket) catBucket.not_classifiable += 1;
          mismatchOrUncertainty = classification.reason;
        } else if (predictedCategory === expectedCategory) {
          matchesExpected = true;
          correctCount += 1;
          if (catBucket) catBucket.correct += 1;
        } else {
          incorrectCount += 1;
          if (catBucket) catBucket.incorrect += 1;
          if (expectedCategory === 'normal_condition') {
            falsePositiveOnNormal = true;
            normalFalsePositives += 1;
            if (catBucket) catBucket.false_positives += 1;
          }
          mismatchOrUncertainty = `Expected "${expectedCategory}", but mapped to "${predictedCategory}": ${classification.reason}`;
        }

        console.log(
          `  -> predicted: ${predictedCategory} | matches: ${matchesExpected} | confidence: ${geminiConfidence}`
        );

        results.push({
          target_image_id: item.image_id,
          target_image_filename: item.image_filename,
          target_image_path: item.image_path,
          source: item.source,
          technician_verified: item.technician_verified,
          reference_image_ids: referenceImageIds,
          expected_category: expectedCategory,
          expected_possible_fault: item.possible_fault,
          raw_gemini_response: rawGeminiResponse,
          classification: {
            predicted_category: predictedCategory,
            mapper_reason: classification.reason,
            matches_expected: matchesExpected,
            false_positive_on_normal: falsePositiveOnNormal,
            mismatch_or_uncertainty: mismatchOrUncertainty,
          },
          gemini_confidence: geminiConfidence,
          status: 'evaluated',
          error: null,
        });
      } catch (error) {
        errorCount += 1;
        if (catBucket) catBucket.errors += 1;
        const errMsg = error instanceof Error ? error.message : String(error || 'Unknown error');
        console.error(`  -> Error evaluating ${item.image_filename}:`, errMsg);

        results.push({
          target_image_id: item.image_id,
          target_image_filename: item.image_filename,
          target_image_path: item.image_path,
          source: item.source,
          technician_verified: item.technician_verified,
          reference_image_ids: referenceImageIds,
          expected_category: expectedCategory,
          expected_possible_fault: item.possible_fault,
          raw_gemini_response: null,
          classification: {
            predicted_category: 'error',
            mapper_reason: null,
            matches_expected: false,
            false_positive_on_normal: false,
            mismatch_or_uncertainty: `Evaluation request failed: ${errMsg}`,
          },
          gemini_confidence: null,
          status: 'error',
          error: errMsg,
        });
      }

      if (i < pilotItems.length - 1) {
        await sleep(DELAY_BETWEEN_CALLS_MS);
      }
    }

    let baselineComparison = null;
    if (baselineResults && Array.isArray(baselineResults.results)) {
      const baselineById = new Map(
        baselineResults.results.map((r) => [r.image_id, r])
      );
      const perImageComparison = results.map((expItem) => {
        const baseItem = baselineById.get(expItem.target_image_id);
        return {
          image_id: expItem.target_image_id,
          image_filename: expItem.target_image_filename,
          expected_category: expItem.expected_category,
          baseline_predicted: baseItem?.predicted_category ?? null,
          pilot_predicted: expItem.classification.predicted_category,
          baseline_confidence: baseItem?.gemini_confidence ?? null,
          pilot_confidence: expItem.gemini_confidence,
          confidence_changed:
            (baseItem?.gemini_confidence ?? null) !== expItem.gemini_confidence,
        };
      });

      baselineComparison = {
        baseline_file:
          'backend/datasets/evaluation/washing_machine_preliminary_evaluation_results_2026-12-15T13-21-24-011Z.json',
        per_image_comparison: perImageComparison,
      };
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outFilename = `washing_machine_reference_pilot_results_${stamp}.json`;
    const outPath = path.join(EVALUATION_DIR, outFilename);

    const payload = {
      experiment_name: 'washing_machine_reference_context_pilot_3_images',
      evaluation_stage: 'preliminary_pilot_only',
      disclaimer:
        'PRELIMINARY SYNTHETIC-DATA PILOT EXPERIMENT ONLY (3 target images): All dataset images come from the same AI-generated batch with technician_verified=false. Results do not represent real-world diagnostic accuracy.',
      evaluated_at: new Date().toISOString(),
      model_used: env.geminiModel,
      reference_manifest_used: 'backend/datasets/reference/washing_machine_reference.json',
      evaluation_manifest_used:
        'backend/datasets/evaluation/washing_machine_preliminary_evaluation.json',
      reference_image_ids: referenceImageIds,
      total_images_evaluated: results.length,
      summary: {
        correct: correctCount,
        incorrect: incorrectCount,
        uncertain: uncertainCount,
        not_classifiable: notClassifiableCount,
        errors: errorCount,
        normal_false_positives: normalFalsePositives,
      },
      category_summary: categoryStats,
      baseline_comparison: baselineComparison,
      results,
    };

    await fs.writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    const relOutPath = path.relative(REPO_ROOT, outPath).replace(/\\/g, '/');
    console.log(`\nSaved 3-image pilot results to: ${relOutPath}`);
    console.log('Pilot Summary:', JSON.stringify(payload.summary));
  } finally {
    for (const fileName of uploadedFileNames) {
      await ai.files.delete({ name: fileName }).catch(() => {});
    }
  }
}

const isMainEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  runPilotExperiment().catch((error) => {
    console.error('Pilot experiment failed:', error.message || error);
    process.exit(1);
  });
}
