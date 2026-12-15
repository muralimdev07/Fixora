import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifyGeminiOutput,
  stripNegatedClauses,
  stripNegatedSentences,
} from '../scripts/evaluate-preliminary-with-reference.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT_RESULTS_PATH = path.resolve(
  __dirname,
  '../datasets/evaluation/washing_machine_reference_pilot_results_2026-12-15T15-36-38-354Z.json'
);

test('stripNegatedClauses removes negated phrases while preserving positive faults', () => {
  assert.equal(
    stripNegatedClauses(
      'The circular door and rubber seal are intact without visible cracks or tears in this exterior view.'
    ),
    'The circular door and rubber seal are intact'
  );
  assert.equal(
    stripNegatedClauses('Front cabinet intact without visible defects or leaks.'),
    'Front cabinet intact'
  );
  assert.equal(
    stripNegatedClauses('Rubber gasket shows no visible damage or tears.'),
    'Rubber gasket shows'
  );
  assert.equal(
    stripNegatedClauses('Door seal is free of tears, cracks, or holes.'),
    'Door seal is'
  );
  assert.equal(
    stripNegatedClauses('The cabinet does not show any leaks or cracks.'),
    'The cabinet'
  );
  assert.equal(
    stripNegatedClauses(
      'No visible cracks on the door seal, but water is pooling on the floor.'
    ),
    'water is pooling on the floor'
  );
});

test('classifyGeminiOutput classifies normal-condition negation phrases without false positives', () => {
  const normalVariants = [
    [
      'The circular door and rubber seal are intact without visible cracks or tears in this exterior view.',
    ],
    ['Door gasket is clean without visible cracks on the inner rim.'],
    ['Rubber boot looks intact without tears or splits.'],
    ['Exterior cabinet and door seal show no visible damage or leaks.'],
    ['Washing machine door and drum are intact without visible defects.'],
    ['Gasket is free of tears, cracks, or leaks.'],
    ['The lower panel does not show any water leaks or cracks.'],
  ];

  for (const visibleObservations of normalVariants) {
    const res = classifyGeminiOutput({
      visibleObservations,
      identifiedComponents: ['rubber_door_gasket', 'front_panel'],
      possibleVisibleFaults: [
        'No visible external faults, leaks, or physical damages are apparent.',
      ],
      confidenceAndLimitations: { confidenceLevel: 'high' },
    });
    assert.equal(
      res.predicted_category,
      'normal_condition',
      `Failed on observations: ${visibleObservations.join(' ')}`
    );
  }
});

test('classifyGeminiOutput preserves positive door_seal_damage and water_leakage identifications', () => {
  const sealDamage = classifyGeminiOutput({
    visibleObservations: [
      'A clear, jagged tear and opening is visible in the rubber material of the door seal.',
      'No water pooling is visible on the floor.',
    ],
    identifiedComponents: ['rubber_door_gasket', 'stainless_steel_drum'],
    possibleVisibleFaults: [
      'Torn, punctured, or significantly split rubber door gasket.',
    ],
    confidenceAndLimitations: { confidenceLevel: 'high' },
  });
  assert.equal(sealDamage.predicted_category, 'door_seal_damage');

  const sealWithConsequentialLeak = classifyGeminiOutput({
    visibleObservations: [
      'A prominent tear is visible in the lower rubber door gasket.',
    ],
    identifiedComponents: ['rubber_door_gasket'],
    possibleVisibleFaults: [
      'Torn or ruptured rubber door gasket which can lead to water leaks during cycles.',
    ],
    confidenceAndLimitations: { confidenceLevel: 'high' },
  });
  assert.equal(sealWithConsequentialLeak.predicted_category, 'door_seal_damage');

  const waterLeakage = classifyGeminiOutput({
    visibleObservations: [
      'No visible cracks on the door seal, but water is pooling on the floor.',
      'Water droplets and moisture streaks are visible on the lower side panel.',
    ],
    identifiedComponents: ['lower_side_panel', 'leveling_foot'],
    possibleVisibleFaults: [
      'Water leakage pooling onto the floor around the base.',
    ],
    confidenceAndLimitations: { confidenceLevel: 'medium' },
  });
  assert.equal(waterLeakage.predicted_category, 'water_leakage');
});

test('classifyGeminiOutput handles saved pilot raw Gemini responses accurately', async () => {
  const pilotRaw = await fs.readFile(PILOT_RESULTS_PATH, 'utf8');
  const pilotData = JSON.parse(pilotRaw);

  const byId = new Map(
    pilotData.results.map((r) => [r.target_image_id, r.raw_gemini_response])
  );

  assert.equal(
    classifyGeminiOutput(byId.get('wm_dsd_003')).predicted_category,
    'door_seal_damage'
  );
  assert.equal(
    classifyGeminiOutput(byId.get('wm_leak_001')).predicted_category,
    'water_leakage'
  );
  assert.equal(
    classifyGeminiOutput(byId.get('wm_norm_001')).predicted_category,
    'normal_condition'
  );
});

test('stripNegatedSentences filters empty stripped entries and not_classifiable works', () => {
  assert.deepEqual(
    stripNegatedSentences([
      'No visible leaks or damage.',
      'Front panel is clean.',
    ]),
    ['Front panel is clean']
  );

  const nonWasher = classifyGeminiOutput({
    visibleObservations: ['The uploaded image is blank and does not clearly show a washing machine.'],
    identifiedComponents: [],
    possibleVisibleFaults: ['No visible washing machine'],
    confidenceAndLimitations: { confidenceLevel: 'low' },
  });
  assert.equal(nonWasher.predicted_category, 'not_classifiable');
});
