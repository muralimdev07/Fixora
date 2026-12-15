/**
 * FIXORA AI – Washing Machine Preliminary Gemini Vision Evaluation
 *
 * Evaluates the 9 held-out AI-generated images from:
 *   backend/datasets/evaluation/washing_machine_preliminary_evaluation.json
 * while verifying zero overlap with the 6 reference images in:
 *   backend/datasets/reference/washing_machine_reference.json
 *
 * Reuses the existing backend Gemini Vision service and env configuration
 * without modifying any application code, manifests, or images.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../src/config/env.js';
import { analyzeWashingMachineImage } from '../src/services/geminiVisionService.js';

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
const EVALUATION_DIR = path.join(REPO_ROOT, 'backend/datasets/evaluation');

const DELAY_BETWEEN_CALLS_MS = 1500;
const MAX_TRANSIENT_RETRIES = 4;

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
  return /\b(no visible|no obvious|no apparent|none detected|no fault|no damage|no leak|no leaks|no defects|normal condition|appears normal|in good condition|intact)\b/.test(
    lower
  );
}

/**
 * Conservatively maps Gemini Vision's structured output to one of:
 *   'door_seal_damage' | 'water_leakage' | 'normal_condition' | 'uncertain' | 'not_classifiable'
 * Never forces a prediction if evidence is missing, contradictory, or unclassifiable.
 */
function classifyGeminiOutput(analysis) {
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

  const stripNegatedSentences = (items) =>
    items.filter((sentence) => !/^\s*no\b/i.test(sentence) && !/\bno\s+(?:visible|obvious|apparent|external)\b/i.test(sentence));

  const activeFaults = faults.filter((f) => !isNoFaultPhrase(f));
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

  // Check for normal condition: no fault signals in active faults or non-negated observations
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

async function analyzeWithRetry(params) {
  let attempt = 0;
  while (true) {
    try {
      return await analyzeWashingMachineImage(params);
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
      await sleep(2000 * attempt);
    }
  }
}

async function resolveNonOverwritingOutputPath() {
  const basePath = path.join(
    EVALUATION_DIR,
    'washing_machine_preliminary_evaluation_results.json'
  );
  try {
    await fs.access(basePath);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(
      EVALUATION_DIR,
      `washing_machine_preliminary_evaluation_results_${stamp}.json`
    );
  } catch {
    return basePath;
  }
}

async function runEvaluation() {
  if (!env.geminiApiKey || !env.geminiApiKey.trim()) {
    throw new Error('GEMINI_API_KEY is missing in backend/.env.');
  }

  const [labelsRaw, refRaw, evalRaw] = await Promise.all([
    fs.readFile(LABELS_PATH, 'utf8'),
    fs.readFile(REFERENCE_PATH, 'utf8'),
    fs.readFile(EVALUATION_MANIFEST_PATH, 'utf8'),
  ]);

  const labels = JSON.parse(labelsRaw);
  const refManifest = JSON.parse(refRaw);
  const evalManifest = JSON.parse(evalRaw);

  const refIds = new Set(refManifest.references.map((r) => r.image_id));
  const refFiles = new Set(refManifest.references.map((r) => r.image_filename));
  const labelById = new Map(labels.annotations.map((a) => [a.image_id, a]));

  const evalItems = evalManifest.evaluation_images || [];
  if (evalItems.length !== 9) {
    throw new Error(`Expected 9 evaluation images, found ${evalItems.length}`);
  }

  // Pre-flight verification: ensure zero reference overlap and every path exists
  for (const item of evalItems) {
    if (refIds.has(item.image_id) || refFiles.has(item.image_filename)) {
      throw new Error(
        `Safety check failed: reference image ${item.image_id} (${item.image_filename}) appeared in evaluation manifest.`
      );
    }
    if (!labelById.has(item.image_id)) {
      throw new Error(
        `Annotation missing in washing_machine_labels.json for ${item.image_id}`
      );
    }
    const absImgPath = path.join(REPO_ROOT, item.image_path);
    await fs.access(absImgPath);
  }

  console.log(
    `Starting preliminary Gemini Vision evaluation (${evalItems.length} images, model: ${env.geminiModel})...`
  );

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

  for (let i = 0; i < evalItems.length; i += 1) {
    const item = evalItems[i];
    const absImgPath = path.join(REPO_ROOT, item.image_path);
    const expectedCategory = item.category;
    const catBucket = categoryStats[expectedCategory];
    if (catBucket) catBucket.total += 1;

    console.log(
      `[${i + 1}/${evalItems.length}] Evaluating ${item.image_id} (${item.image_filename}) [expected: ${expectedCategory}]...`
    );

    try {
      const buffer = await fs.readFile(absImgPath);
      const analysis = await analyzeWithRetry({
        buffer,
        mimeType: getMimeType(absImgPath),
        reportedSymptoms: [],
      });

      const classification = classifyGeminiOutput(analysis);
      const predictedCategory = classification.predicted_category;
      const geminiConfidence =
        analysis.confidenceAndLimitations?.confidenceLevel ?? null;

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
        mismatchOrUncertainty = `Expected "${expectedCategory}", but Gemini output mapped to "${predictedCategory}": ${classification.reason}`;
      }

      results.push({
        image_id: item.image_id,
        image_filename: item.image_filename,
        image_path: item.image_path,
        source: item.source,
        technician_verified: item.technician_verified,
        expected_category: expectedCategory,
        expected_possible_fault: item.possible_fault,
        predicted_category: predictedCategory,
        matches_expected: matchesExpected,
        false_positive_on_normal: falsePositiveOnNormal,
        mismatch_or_uncertainty: mismatchOrUncertainty,
        gemini_confidence: geminiConfidence,
        gemini_confidence_summary:
          analysis.confidenceAndLimitations?.summary ?? null,
        visible_observations: analysis.visibleObservations || [],
        identified_components: analysis.identifiedComponents || [],
        possible_visible_faults: analysis.possibleVisibleFaults || [],
        status: 'evaluated',
        error: null,
      });
    } catch (error) {
      errorCount += 1;
      if (catBucket) catBucket.errors += 1;
      const errMsg = error instanceof Error ? error.message : String(error || 'Unknown error');
      console.error(`  -> Error evaluating ${item.image_filename}:`, errMsg);

      results.push({
        image_id: item.image_id,
        image_filename: item.image_filename,
        image_path: item.image_path,
        source: item.source,
        technician_verified: item.technician_verified,
        expected_category: expectedCategory,
        expected_possible_fault: item.possible_fault,
        predicted_category: 'error',
        matches_expected: false,
        false_positive_on_normal: false,
        mismatch_or_uncertainty: `Evaluation request failed: ${errMsg}`,
        gemini_confidence: null,
        gemini_confidence_summary: null,
        visible_observations: [],
        identified_components: [],
        possible_visible_faults: [],
        status: 'error',
        error: errMsg,
      });
    }

    if (i < evalItems.length - 1) {
      await sleep(DELAY_BETWEEN_CALLS_MS);
    }
  }

  const outputPayload = {
    evaluation_stage: 'preliminary_only',
    disclaimer:
      'PRELIMINARY EVALUATION ONLY: All 15 dataset images (6 reference + 9 evaluated) come from the same AI-generated batch and have technician_verified=false. Results do not represent real-world diagnostic accuracy.',
    evaluated_at: new Date().toISOString(),
    model_used: env.geminiModel,
    manifests_used: {
      annotations: 'backend/datasets/annotations/washing_machine_labels.json',
      reference: 'backend/datasets/reference/washing_machine_reference.json',
      evaluation:
        'backend/datasets/evaluation/washing_machine_preliminary_evaluation.json',
    },
    reference_context_summary: refManifest.references.map((r) => ({
      image_id: r.image_id,
      image_filename: r.image_filename,
      category: r.category,
      component: r.component,
    })),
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
    limitations_and_observations: [
      'Preliminary evaluation only: all 9 evaluation images and 6 reference images are AI-generated from the same synthetic batch.',
      'All images remain unverified by a technician (technician_verified: false, verified_fault: null).',
      'Evaluated using image-only intake (no user-reported symptoms) through the existing analyzeWashingMachineImage service.',
      'External visual inspection cannot confirm hidden internal mechanical or electrical faults.',
    ],
    results,
  };

  const outPath = await resolveNonOverwritingOutputPath();
  await fs.writeFile(outPath, `${JSON.stringify(outputPayload, null, 2)}\n`, 'utf8');

  const relOutPath = path.relative(REPO_ROOT, outPath).replace(/\\/g, '/');
  console.log(`\nSaved preliminary evaluation results to: ${relOutPath}`);
  console.log('Summary:', JSON.stringify(outputPayload.summary));
  console.log('Category summary:', JSON.stringify(outputPayload.category_summary));
}

runEvaluation().catch((error) => {
  console.error('Preliminary evaluation failed:', error.message || error);
  process.exit(1);
});
