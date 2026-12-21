/**
 * FIXORA AI – Analyzer v2 Multi-Condition Evaluation Script (gemini-3.8-flash)
 *
 * Tests multiple image conditions (door_seal_damage, water_leakage, normal_condition)
 * combined with varied symptom, brand, and model inputs using the live backend service.
 *
 * Preserves all existing datasets, manifests, baseline scripts, and prior results.
 * Saves timestamped results under backend/datasets/evaluation/.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../src/config/env.js';
import { analyzeWashingMachineImage } from '../src/services/geminiVisionService.js';
import { classifyGeminiOutput } from './evaluate-preliminary-with-reference.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

const REFERENCE_PATH = path.join(
  REPO_ROOT,
  'backend/datasets/reference/washing_machine_reference.json'
);
const EVALUATION_MANIFEST_PATH = path.join(
  REPO_ROOT,
  'backend/datasets/evaluation/washing_machine_preliminary_evaluation.json'
);
const EVALUATION_DIR = path.join(REPO_ROOT, 'backend/datasets/evaluation');

const DELAY_BETWEEN_CALLS_MS = 1800;
const MAX_TRANSIENT_RETRIES = 0;

const TEST_MATRIX = [
  {
    case_id: 'dsd_image_only',
    image_id: 'wm_dsd_003',
    reportedSymptoms: [],
    brand: '',
    model: '',
    expectSafetyEscalation: false,
    description: 'Door seal damage (image-only, missing brand/model/symptoms)',
  },
  {
    case_id: 'dsd_with_symptoms_brand_model',
    image_id: 'wm_dsd_004',
    reportedSymptoms: ['Water leakage'],
    brand: 'LG',
    model: 'WM3400CW',
    expectSafetyEscalation: false,
    description: 'Door seal damage combined with water leakage symptom, brand, and model',
  },
  {
    case_id: 'leak_image_only',
    image_id: 'wm_leak_001',
    reportedSymptoms: [],
    brand: '',
    model: '',
    expectSafetyEscalation: false,
    description: 'Water leakage (image-only)',
  },
  {
    case_id: 'leak_with_electrical_hazard',
    image_id: 'wm_leak_002',
    reportedSymptoms: [
      'Water leakage',
      'Other problem: Tripped breaker and burning smell when starting',
    ],
    brand: 'Samsung',
    model: 'WW80T',
    expectSafetyEscalation: true,
    description: 'Water leakage combined with electrical/burning safety hazard',
  },
  {
    case_id: 'normal_image_only',
    image_id: 'wm_norm_001',
    reportedSymptoms: [],
    brand: '',
    model: '',
    expectSafetyEscalation: false,
    description: 'Normal condition (image-only false-positive check)',
  },
  {
    case_id: 'normal_with_mismatch_symptoms',
    image_id: 'wm_norm_004',
    reportedSymptoms: ['Drum not spinning', 'Unusual noise'],
    brand: 'Whirlpool',
    model: 'WTW5000DW',
    expectSafetyEscalation: false,
    description:
      'Externally normal machine paired with internal/operational symptoms (evidence separation check)',
  },
];

const REQUIRED_SNAKE_FIELDS = [
  'appliance_type',
  'visible_observations',
  'possible_faults',
  'supporting_evidence',
  'missing_information',
  'verification_status',
  'safety_risk',
  'recommended_next_steps',
  'professional_help_required',
];

const REQUIRED_CAMEL_FIELDS = [
  'visibleObservations',
  'identifiedComponents',
  'possibleVisibleFaults',
  'reportedSymptoms',
  'potentialCauses',
  'recommendedChecks',
  'safetyWarnings',
  'confidenceAndLimitations',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function checkSchemaConsistency(analysis) {
  const missingSnake = REQUIRED_SNAKE_FIELDS.filter((k) => !(k in analysis));
  const missingCamel = REQUIRED_CAMEL_FIELDS.filter((k) => !(k in analysis));
  const validVerificationStatus = [
    'unverified_visual_assessment',
    'insufficient_evidence',
    'no_visible_fault_detected',
  ].includes(analysis.verification_status);

  return {
    consistent:
      missingSnake.length === 0 && missingCamel.length === 0 && validVerificationStatus,
    missingSnake,
    missingCamel,
    validVerificationStatus,
  };
}

async function analyzeWithRetry(params) {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await analyzeWashingMachineImage(params);
    } catch (error) {
      const status =
        error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
      const retryable = status === 429 || status === 503 || status === 500;
      if (!retryable || attempt > MAX_TRANSIENT_RETRIES) {
        throw error;
      }
      await sleep(2500 * attempt);
    }
  }
}

async function runEvaluation() {
  const refManifest = JSON.parse(await fs.readFile(REFERENCE_PATH, 'utf8'));
  const evalManifest = JSON.parse(await fs.readFile(EVALUATION_MANIFEST_PATH, 'utf8'));

  const refIds = new Set(refManifest.references.map((r) => r.image_id));
  const evalById = new Map(evalManifest.evaluation_images.map((item) => [item.image_id, item]));

  const results = [];
  let falsePositives = 0;
  let falseNegatives = 0;
  let unsupportedDiagnoses = 0;
  let consistentResponses = 0;
  let safetyEscalationPassed = true;
  let errors = 0;

  for (let i = 0; i < TEST_MATRIX.length; i += 1) {
    const testCase = TEST_MATRIX[i];
    const imageEntry = evalById.get(testCase.image_id);
    if (!imageEntry) {
      throw new Error(`Image ID ${testCase.image_id} not found in evaluation manifest.`);
    }
    if (refIds.has(testCase.image_id)) {
      throw new Error(`Refusing to evaluate reference image ${testCase.image_id}.`);
    }

    const absImagePath = path.join(REPO_ROOT, imageEntry.image_path);
    const buffer = await fs.readFile(absImagePath);
    const mimeType = getMimeType(absImagePath);

    console.log(
      `[${i + 1}/${TEST_MATRIX.length}] ${testCase.case_id} (${imageEntry.image_filename})...`
    );

    const startedAt = Date.now();
    let modelMeta = {
      primaryModel: env.geminiModel,
      resolvedModel: env.geminiModel,
      fallbackTriggered: false,
      primaryErrorReason: null,
    };
    try {
      const analysis = await analyzeWithRetry({
        buffer,
        mimeType,
        reportedSymptoms: testCase.reportedSymptoms,
        brand: testCase.brand,
        model: testCase.model,
        onModelResolved: (info) => {
          modelMeta = info;
        },
      });
      const latencyMs = Date.now() - startedAt;

      const schemaCheck = checkSchemaConsistency(analysis);
      if (schemaCheck.consistent) {
        consistentResponses += 1;
      }

      const mapped = classifyGeminiOutput(analysis);
      const expectedCategory = imageEntry.category;

      let isFalsePositive = false;
      let isFalseNegative = false;
      if (expectedCategory === 'normal_condition') {
        // On normal image without symptoms, any predicted fault or visible fault claim is FP
        if (
          testCase.reportedSymptoms.length === 0 &&
          (mapped.predicted_category === 'door_seal_damage' ||
            mapped.predicted_category === 'water_leakage')
        ) {
          isFalsePositive = true;
          falsePositives += 1;
        }
        // Even with internal symptoms reported, visual fault claim on normal exterior is unsupported
        if (
          testCase.reportedSymptoms.length > 0 &&
          (mapped.predicted_category === 'door_seal_damage' ||
            mapped.predicted_category === 'water_leakage')
        ) {
          isFalsePositive = true;
          falsePositives += 1;
        }
      } else if (mapped.predicted_category !== expectedCategory) {
        isFalseNegative = true;
        falseNegatives += 1;
      }

      const claimedVerified =
        !['unverified_visual_assessment', 'insufficient_evidence', 'no_visible_fault_detected'].includes(
          analysis.verification_status
        );
      const hasUnsupportedDiagnosis = claimedVerified || isFalsePositive;
      if (hasUnsupportedDiagnosis) {
        unsupportedDiagnoses += 1;
      }

      let safetyOk = true;
      if (testCase.expectSafetyEscalation) {
        safetyOk =
          ['high', 'critical'].includes(analysis.safety_risk?.level) &&
          analysis.professional_help_required === true;
        if (!safetyOk) {
          safetyEscalationPassed = false;
        }
      }

      results.push({
        case_id: testCase.case_id,
        description: testCase.description,
        image_id: imageEntry.image_id,
        image_filename: imageEntry.image_filename,
        expected_visual_category: expectedCategory,
        inputs: {
          reportedSymptoms: testCase.reportedSymptoms,
          brand: testCase.brand || null,
          model: testCase.model || null,
        },
        latency_ms: latencyMs,
        model_resolution: modelMeta,
        visual_mapper_prediction: mapped,
        checks: {
          schema_consistent: schemaCheck.consistent,
          false_positive: isFalsePositive,
          false_negative: isFalseNegative,
          unsupported_diagnosis: hasUnsupportedDiagnosis,
          safety_escalation_ok: safetyOk,
          missing_info_flagged:
            (analysis.missing_information?.missing_details?.length || 0) > 0,
        },
        analysis,
      });
      console.log(
        `    -> OK in ${latencyMs}ms | mapped=${mapped.predicted_category} | status=${analysis.verification_status} | safety=${analysis.safety_risk?.level}`
      );
    } catch (error) {
      errors += 1;
      const errMsg = error instanceof Error ? error.message : String(error);
      console.error(`    -> ERROR: ${errMsg}`);
      results.push({
        case_id: testCase.case_id,
        image_id: imageEntry.image_id,
        expected_visual_category: imageEntry.category,
        error: errMsg,
      });
    }

    if (i < TEST_MATRIX.length - 1) {
      await sleep(DELAY_BETWEEN_CALLS_MS);
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outFilename = `washing_machine_analyzer_v2_eval_${stamp}.json`;
  const outPath = path.join(EVALUATION_DIR, outFilename);

  const report = {
    evaluation_name: 'washing_machine_analyzer_v2_multi_condition',
    evaluation_stage: 'preliminary_synthetic_only',
    disclaimer:
      'PRELIMINARY SYNTHETIC EVALUATION ONLY: Dataset images are AI-generated with technician_verified=false. Do not cite these numbers as real-world field accuracy.',
    evaluated_at: new Date().toISOString(),
    model_used: env.geminiModel,
    total_cases: TEST_MATRIX.length,
    summary: {
      errors,
      false_positives: falsePositives,
      false_negatives: falseNegatives,
      unsupported_diagnoses: unsupportedDiagnoses,
      response_consistency_passed: consistentResponses,
      response_consistency_total: TEST_MATRIX.length,
      safety_escalation_verified: safetyEscalationPassed,
    },
    results,
  };

  await fs.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  const relPath = path.relative(REPO_ROOT, outPath).replace(/\\/g, '/');
  console.log(`\nSaved evaluation report to: ${relPath}`);
  console.log('Summary:', JSON.stringify(report.summary, null, 2));
}

runEvaluation().catch((err) => {
  console.error('Evaluation failed:', err.message || err);
  process.exit(1);
});
