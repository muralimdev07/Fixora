import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before } from 'node:test';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-jwt-secret-for-unit-verification-only-32chars';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_USER = 'root';
process.env.DB_NAME = 'fixora_ai_db';

const { default: app } = await import('../src/app.js');
const { APPLIANCE_SPECS } = await import('../src/config/applianceSpecs.js');
const { env } = await import('../src/config/env.js');
const {
  diagnoseAppliance,
  parseAndValidateApplianceDetails,
  parseAndValidateApplianceName,
  parseAndValidateApplianceType,
  parseAndValidateAudioDuration,
  parseAndValidateFollowUpAnswers,
  parseAndValidatePreviousDiagnosis,
  parseAndValidateSymptoms,
} = await import('../src/controllers/diagnosisController.js');
const {
  analyzeApplianceImage,
  analyzeWashingMachineImage,
  normalizeAndGuardAnalysis,
} = await import('../src/services/geminiVisionService.js');

const SAMPLE_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64'
);

let server;
let baseUrl;
let validToken;

before(async () => {
  validToken = jwt.sign(
    { sub: '1', email: 'test@fixora.ai', role: 'customer' },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('parseAndValidateSymptoms handles image-only and combined symptoms', () => {
  assert.deepEqual(parseAndValidateSymptoms({}), []);
  assert.deepEqual(
    parseAndValidateSymptoms({
      symptoms: JSON.stringify(['Water not draining', 'Unusual noise']),
    }),
    ['Water not draining', 'Unusual noise']
  );
  assert.deepEqual(
    parseAndValidateSymptoms({
      symptoms: JSON.stringify(['Water leakage', 'Other problem']),
      otherProblem: '  Door seal smells burnt  ',
    }),
    ['Water leakage', 'Other problem: Door seal smells burnt']
  );
});

test('POST /api/diagnosis/washing-machine auth, file, and symptom validation guards', async () => {
  // 1. Rejects missing Authorization header
  const unauth = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
  });
  assert.equal(unauth.status, 401);

  // 2. Rejects missing image field
  const noFile = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
  });
  assert.equal(noFile.status, 400);

  // 3. Rejects non-image MIME type
  const badMimeForm = new FormData();
  badMimeForm.append(
    'image',
    new Blob(['hello world'], { type: 'text/plain' }),
    'notes.txt'
  );
  const badType = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: badMimeForm,
  });
  assert.equal(badType.status, 400);
  const badBody = await badType.json();
  assert.match(badBody.message, /Only image files/i);

  // 4. Rejects malformed symptoms JSON
  const malformedForm = new FormData();
  malformedForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  malformedForm.append('symptoms', 'not-json');
  const malformedRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: malformedForm,
  });
  assert.equal(malformedRes.status, 400);

  // 5. Rejects unsupported symptom label
  const unsupportedForm = new FormData();
  unsupportedForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  unsupportedForm.append('symptoms', JSON.stringify(['Oven not heating']));
  const unsupportedRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: unsupportedForm,
  });
  assert.equal(unsupportedRes.status, 400);

  // 6. Rejects "Other problem" with missing description
  const missingOtherForm = new FormData();
  missingOtherForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  missingOtherForm.append('symptoms', JSON.stringify(['Other problem']));
  const missingOtherRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: missingOtherForm,
  });
  assert.equal(missingOtherRes.status, 400);

  // 7. Rejects custom otherProblem text when "Other problem" is not selected
  const orphanOtherForm = new FormData();
  orphanOtherForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  orphanOtherForm.append('symptoms', JSON.stringify(['Water leakage']));
  orphanOtherForm.append('otherProblem', 'Extra text without Other selected');
  const orphanOtherRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: orphanOtherForm,
  });
  assert.equal(orphanOtherRes.status, 400);

  // 8. Rejects excessively long brand field
  const longBrandForm = new FormData();
  longBrandForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  longBrandForm.append('brand', 'B'.repeat(85));
  const longBrandRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: longBrandForm,
  });
  assert.equal(longBrandRes.status, 400);
});

test('parseAndValidateApplianceDetails normalizes optional brand and model', () => {
  assert.deepEqual(parseAndValidateApplianceDetails({}), { brand: '', model: '' });
  assert.deepEqual(
    parseAndValidateApplianceDetails({ brand: '  LG ', model: ' WM3400CW  ' }),
    { brand: 'LG', model: 'WM3400CW' }
  );
  assert.throws(
    () => parseAndValidateApplianceDetails({ model: 'M'.repeat(101) }),
    /100 characters or fewer/
  );
});

test('analyzeWashingMachineImage uses configured gemini-3.8-flash and preserves dual schema', async () => {
  let capturedRequest = null;
  const result = await analyzeWashingMachineImage({
    buffer: SAMPLE_PNG_BUFFER,
    mimeType: 'image/png',
    reportedSymptoms: ['Water leakage'],
    brand: 'Samsung',
    model: 'WW80T',
    generateContentFn: async (req) => {
      capturedRequest = req;
      return {
        text: JSON.stringify({
          appliance_type: 'front_load_washing_machine',
          visible_observations: [
            'Wet water streak visible below the closed circular door.',
            'Small puddle observed on the tiled floor beneath the unit.',
          ],
          identified_components: ['front door glass', 'lower cabinet panel'],
          possible_faults: ['Possible external water leakage around door gasket or drain filter'],
          supporting_evidence: [
            {
              fault: 'Possible external water leakage around door gasket or drain filter',
              visual_evidence: ['Wet streak beneath the door and floor puddle'],
              symptom_evidence: ['Water leakage'],
              assumptions_and_gaps: ['Door interior gasket fold and hose rear are not visible'],
            },
          ],
          missing_information: {
            missing_details: ['Close-up of inner rubber door gasket and rear hose'],
            follow_up_questions: ['Does the leak occur during filling, washing, or draining?'],
          },
          verification_status: 'unverified_visual_assessment',
          safety_risk: {
            level: 'moderate',
            hazards: ['Standing water near an electric appliance'],
            immediate_actions: ['Disconnect power and shut off water inlet valve.'],
            summary: 'Moisture around appliance base requires power and water isolation.',
          },
          recommended_next_steps: [
            'Inspect external drain hose and door rim after unplugging power.',
          ],
          professional_help_required: false,
          potential_causes: ['Door seal wear or loose drain filter cap'],
          confidence_and_limitations: {
            confidenceLevel: 'medium',
            summary: 'External puddle aligns with water leakage symptom but internal source is unverified.',
            limitations: ['Internal hoses and pump seals are hidden from exterior photos.'],
          },
        }),
      };
    },
  });

  assert.equal(capturedRequest.model, env.geminiModel);
  assert.match(capturedRequest.contents[0].parts[1].text, /Reported brand: Samsung/);
  assert.match(capturedRequest.contents[0].parts[1].text, /Reported model: WW80T/);

  // New snake_case fields
  assert.equal(result.appliance_type, 'front_load_washing_machine');
  assert.equal(result.visible_observations.length, 2);
  assert.equal(result.possible_faults.length, 1);
  assert.equal(result.supporting_evidence[0].visual_evidence.length, 1);
  assert.equal(result.supporting_evidence[0].assumptions_and_gaps.length, 1);
  assert.equal(result.missing_information.follow_up_questions.length, 1);
  assert.equal(result.verification_status, 'unverified_visual_assessment');
  assert.equal(result.safety_risk.level, 'moderate');
  assert.equal(result.professional_help_required, false);

  // Backward-compatible camelCase fields preserved
  assert.deepEqual(result.visibleObservations, result.visible_observations);
  assert.deepEqual(result.possibleVisibleFaults, result.possible_faults);
  assert.deepEqual(result.reportedSymptoms, ['Water leakage']);
  assert.match(result.potentialCauses[0], /^Possibility:/);
  assert.ok(result.recommendedChecks.length >= 1);
  assert.ok(result.safetyWarnings.length >= 1);
  assert.equal(result.confidenceAndLimitations.confidenceLevel, 'medium');
});

test('normalizeAndGuardAnalysis handles insufficient evidence, uncertainty, and strips unsafe claims', () => {
  const result = normalizeAndGuardAnalysis(
    {
      appliance_type: 'uncertain',
      visible_observations: [],
      identified_components: [],
      possible_faults: ['Confirmed PCB failure inside control unit'],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'confirmed', // must never pass through as confirmed
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: ['Bypass door switch with a jumper wire to test spin cycle'],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: { confidenceLevel: 'high', summary: '', limitations: [] },
    },
    { reportedSymptoms: [], brand: '', model: '' }
  );

  assert.equal(result.verification_status, 'insufficient_evidence');
  assert.equal(result.confidenceAndLimitations.confidenceLevel, 'low');
  assert.equal(result.possible_faults.length, 0);
  assert.ok(result.missing_information.missing_details.some((d) => /brand/i.test(d)));
  assert.ok(result.missing_information.missing_details.some((d) => /model/i.test(d)));
  assert.ok(result.missing_information.follow_up_questions.length >= 1);
  assert.ok(
    !result.recommended_next_steps.some((step) => /bypass|jumper wire/i.test(step)),
    'Unsafe DIY repair step must be filtered'
  );
  assert.ok(
    result.confidenceAndLimitations.limitations.some((l) => /hidden internal/i.test(l))
  );
});

test('normalizeAndGuardAnalysis escalates electrical/fire hazards to critical and requires technician', () => {
  const result = normalizeAndGuardAnalysis(
    {
      appliance_type: 'washing_machine',
      visible_observations: ['Washing machine exterior panel appears intact.'],
      identified_components: ['outer cabinet'],
      possible_faults: [],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'unverified_visual_assessment',
      safety_risk: {
        level: 'low',
        hazards: [],
        immediate_actions: [],
        summary: '',
      },
      recommended_next_steps: ['Check wall socket'],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: {
        confidenceLevel: 'medium',
        summary: 'Exterior looks intact.',
        limitations: [],
      },
    },
    {
      reportedSymptoms: ['Other problem: Strong burning smell and sparks near rear cord'],
      brand: 'Whirlpool',
      model: 'WFW560',
    }
  );

  assert.equal(result.safety_risk.level, 'critical');
  assert.equal(result.professional_help_required, true);
  assert.ok(
    result.safety_risk.immediate_actions.some((a) => /breaker|power/i.test(a))
  );
  assert.ok(
    result.recommended_next_steps.some((s) => /technician/i.test(s))
  );
});

test('analyzeWashingMachineImage falls back only on transient 503 outage', async () => {
  const modelsTried = [];
  const res = await analyzeWashingMachineImage({
    buffer: SAMPLE_PNG_BUFFER,
    mimeType: 'image/png',
    modelOverride: 'gemini-3.8-flash',
    fallbackModelOverride: 'gemini-3.5-flash',
    generateContentFn: async (req) => {
      modelsTried.push(req.model);
      if (req.model === 'gemini-3.8-flash') {
        const err = new Error('This model is currently experiencing high demand.');
        err.status = 503;
        throw err;
      }
      return {
        text: JSON.stringify({
          appliance_type: 'uncertain',
          visible_observations: [],
          identified_components: [],
          possible_faults: [],
          supporting_evidence: [],
          missing_information: { missing_details: [], follow_up_questions: [] },
          verification_status: 'insufficient_evidence',
          safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
          recommended_next_steps: [],
          professional_help_required: false,
          potential_causes: [],
          confidence_and_limitations: {
            confidenceLevel: 'low',
            summary: 'Insufficient image detail.',
            limitations: [],
          },
        }),
      };
    },
  });

  assert.deepEqual(modelsTried, ['gemini-3.8-flash', 'gemini-3.5-flash']);
  assert.equal(res.verification_status, 'insufficient_evidence');
});

test('normalizeAndGuardAnalysis does not falsely escalate precautionary safety prose to critical', () => {
  const res = normalizeAndGuardAnalysis(
    {
      appliance_type: 'top_load_washing_machine',
      visible_observations: [
        'Exterior casing is intact without visible burning, smoke, or sparks.',
      ],
      identified_components: ['top lid', 'control panel'],
      possible_faults: ['Drive system failure (motor, belt, or coupling)'],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'insufficient_evidence',
      safety_risk: {
        level: 'low',
        hazards: [
          'Risk of electrical shock if attempting to open internal panels while plugged in',
        ],
        immediate_actions: ['Do not disassemble the machine.'],
        summary: 'No immediate external electrical or fire risk visible.',
      },
      recommended_next_steps: ['Contact a qualified technician for inspection.'],
      professional_help_required: true,
      potential_causes: ['Worn drive belt (possibility)'],
      confidence_and_limitations: {
        confidenceLevel: 'low',
        summary: 'External view only.',
        limitations: [],
      },
    },
    {
      reportedSymptoms: ['Drum not spinning', 'Unusual noise'],
      brand: 'IFB',
      model: 'TL-100',
    }
  );

  assert.equal(res.safety_risk.level, 'low');
  assert.match(res.possible_faults[0], /^Possibility:/);
  assert.ok(!/\(possibility\)/i.test(res.potentialCauses[0]));
});

test('POST /api/diagnosis/analyze enforces applianceType and appliance-specific symptoms', async () => {
  // 1. Missing applianceType
  const missingTypeForm = new FormData();
  missingTypeForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'photo.png'
  );
  const missingRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: missingTypeForm,
  });
  assert.equal(missingRes.status, 400);

  // 2. Unsupported applianceType
  const invalidTypeForm = new FormData();
  invalidTypeForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'photo.png'
  );
  invalidTypeForm.append('applianceType', 'dishwasher');
  const invalidRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: invalidTypeForm,
  });
  assert.equal(invalidRes.status, 400);

  // 3. Rejects Television symptom when applianceType is refrigerator
  const mismatchForm = new FormData();
  mismatchForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'fridge.png'
  );
  mismatchForm.append('applianceType', 'refrigerator');
  mismatchForm.append('symptoms', JSON.stringify(['Cracked or shattered screen']));
  const mismatchRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: mismatchForm,
  });
  assert.equal(mismatchRes.status, 400);
});

test('analyzeApplianceImage uses distinct instructions and fault categories for all four appliances', async () => {
  const cases = [
    {
      applianceType: 'washing_machine',
      fault_category: 'door_seal_damage',
      symptom: 'Water leakage',
      expectedFocus: /Washing Machine/,
    },
    {
      applianceType: 'refrigerator',
      fault_category: 'excessive_frost_or_ice_buildup',
      symptom: 'Freezer too icy / frost buildup',
      expectedFocus: /Refrigerator/,
    },
    {
      applianceType: 'air_conditioner',
      fault_category: 'dirty_or_clogged_air_filter',
      symptom: 'Weak airflow',
      expectedFocus: /Air Conditioner/,
    },
    {
      applianceType: 'television',
      fault_category: 'cracked_or_shattered_display_panel',
      symptom: 'Cracked or shattered screen',
      expectedFocus: /Television/,
    },
  ];

  for (const c of cases) {
    assert.equal(parseAndValidateApplianceType({ applianceType: c.applianceType }), c.applianceType);
    const validatedSymptoms = parseAndValidateSymptoms(
      { symptoms: JSON.stringify([c.symptom]) },
      c.applianceType
    );
    assert.deepEqual(validatedSymptoms, [c.symptom]);

    let capturedReq = null;
    const result = await analyzeApplianceImage({
      buffer: SAMPLE_PNG_BUFFER,
      mimeType: 'image/png',
      applianceType: c.applianceType,
      reportedSymptoms: validatedSymptoms,
      brand: 'TestBrand',
      model: 'M-100',
      generateContentFn: async (req) => {
        capturedReq = req;
        return {
          text: JSON.stringify({
            appliance_type: c.applianceType,
            condition_classification: 'visible_damage',
            fault_category: c.fault_category,
            visible_observations: [`Visible external issue on ${c.applianceType}.`],
            identified_components: ['exterior housing'],
            possible_faults: [`Possible ${c.fault_category.replace(/_/g, ' ')}`],
            supporting_evidence: [
              {
                fault: `Possible ${c.fault_category.replace(/_/g, ' ')}`,
                visual_evidence: [`Visible issue on ${c.applianceType}`],
                symptom_evidence: [c.symptom],
                assumptions_and_gaps: ['Internal modules not visible'],
              },
            ],
            missing_information: { missing_details: [], follow_up_questions: [] },
            verification_status: 'unverified_visual_assessment',
            safety_risk: {
              level: 'moderate',
              hazards: [],
              immediate_actions: ['Disconnect power before external inspection.'],
              summary: 'External visual check only.',
            },
            recommended_next_steps: ['Inspect safely or contact technician.'],
            professional_help_required: true,
            potential_causes: ['Observed exterior wear or damage'],
            confidence_and_limitations: {
              confidenceLevel: 'medium',
              summary: 'External view aligns with reported symptom.',
              limitations: [],
            },
          }),
        };
      },
    });

    assert.match(capturedReq.config.systemInstruction, c.expectedFocus);
    for (const cat of APPLIANCE_SPECS[c.applianceType].faultCategories) {
      assert.ok(
        capturedReq.config.systemInstruction.includes(cat),
        `Prompt missing fault category ${cat} for ${c.applianceType}`
      );
    }
    assert.equal(result.selected_appliance, c.applianceType);
    assert.equal(result.fault_category, c.fault_category);
    assert.equal(result.condition_classification, 'visible_damage');
  }
});

test('normalizeAndGuardAnalysis classifies unrelated images safely with follow-up prompt', () => {
  const res = normalizeAndGuardAnalysis(
    {
      appliance_type: 'unrelated_image',
      condition_classification: 'unrelated_image',
      fault_category: 'unrelated_image',
      visible_observations: ['Image shows a wooden desk lamp, not a refrigerator.'],
      identified_components: [],
      possible_faults: ['Should be cleared for unrelated image'],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: [],
      professional_help_required: false,
      potential_causes: ['Unrelated'],
      confidence_and_limitations: {
        confidenceLevel: 'high',
        summary: 'Mismatch',
        limitations: [],
      },
    },
    { applianceType: 'refrigerator', reportedSymptoms: [] }
  );

  assert.equal(res.condition_classification, 'unrelated_image');
  assert.equal(res.fault_category, 'unrelated_image');
  assert.equal(res.verification_status, 'insufficient_evidence');
  assert.equal(res.confidenceAndLimitations.confidenceLevel, 'low');
  assert.equal(res.possible_faults.length, 0);
  assert.ok(
    res.missing_information.follow_up_questions.some((q) => /Refrigerator/i.test(q))
  );
});

test('POST /api/diagnosis/analyze rejects empty image buffer cleanly without 500', async () => {
  const emptyForm = new FormData();
  emptyForm.append('applianceType', 'washing_machine');
  emptyForm.append('image', new Blob([], { type: 'image/jpeg' }), 'empty.jpg');

  const res = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: emptyForm,
  });
  assert.equal(res.status, 400);
});

test('analyzeApplianceImage treats fetch failed network interruption as transient and normalizes image/jpg', async () => {
  const attempts = [];
  const res = await analyzeApplianceImage({
    buffer: SAMPLE_PNG_BUFFER,
    mimeType: 'image/jpg',
    applianceType: 'television',
    modelOverride: 'gemini-3.1-flash-lite',
    fallbackModelOverride: 'gemini-3.5-flash-lite',
    generateContentFn: async (req) => {
      attempts.push({
        model: req.model,
        mime: req.contents[0].parts[0].inlineData.mimeType,
      });
      if (attempts.length === 1) {
        const netErr = new TypeError('fetch failed');
        netErr.cause = { code: 'ECONNRESET' };
        throw netErr;
      }
      return {
        text: JSON.stringify({
          appliance_type: 'television',
          condition_classification: 'visible_damage',
          fault_category: 'cracked_or_shattered_display_panel',
          visible_observations: ['Visible display crack.'],
          identified_components: ['screen'],
          possible_faults: ['Cracked panel'],
          supporting_evidence: [],
          missing_information: { missing_details: [], follow_up_questions: [] },
          verification_status: 'unverified_visual_assessment',
          safety_risk: { level: 'moderate', hazards: [], immediate_actions: [], summary: '' },
          recommended_next_steps: [],
          professional_help_required: true,
          potential_causes: ['Impact damage'],
          confidence_and_limitations: {
            confidenceLevel: 'medium',
            summary: 'Crack seen on screen.',
            limitations: [],
          },
        }),
      };
    },
  });

  assert.deepEqual(attempts, [
    { model: 'gemini-3.1-flash-lite', mime: 'image/jpeg' },
    { model: 'gemini-3.5-flash-lite', mime: 'image/jpeg' },
  ]);
  assert.equal(res.fault_category, 'cracked_or_shattered_display_panel');
});

test('normalizeAndGuardAnalysis enforces deterministic cross-appliance mismatch and clears stale evidence', () => {
  const res = normalizeAndGuardAnalysis(
    {
      appliance_type: 'front_load_washing_machine',
      condition_classification: 'visible_damage',
      fault_category: 'door_gasket_seal_damage',
      visible_observations: ['Front-load washing machine rubber door gasket shows a visible tear.'],
      identified_components: ['rubber door gasket', 'drum'],
      possible_faults: ['Door seal tear'],
      supporting_evidence: [
        {
          fault: 'Door seal tear',
          visual_evidence: ['Torn gasket'],
          symptom_evidence: ['Not cooling properly'],
          assumptions_and_gaps: [],
        },
      ],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'moderate', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: ['Replace door seal'],
      professional_help_required: true,
      potential_causes: ['Worn rubber door seal'],
      confidence_and_limitations: {
        confidenceLevel: 'high',
        summary: 'Torn washer door gasket.',
        limitations: [],
      },
    },
    {
      applianceType: 'refrigerator',
      reportedSymptoms: ['Not cooling properly'],
      brand: 'Samsung',
      model: 'RF28',
    }
  );

  assert.equal(res.selected_appliance, 'refrigerator');
  assert.equal(res.condition_classification, 'unrelated_image');
  assert.equal(res.fault_category, 'unrelated_image');
  assert.equal(res.verification_status, 'insufficient_evidence');
  assert.equal(res.confidenceAndLimitations.confidenceLevel, 'low');
  assert.equal(res.possible_faults.length, 0);
  assert.equal(res.supporting_evidence.length, 0);
  assert.equal(res.potentialCauses.length, 0);
  assert.equal(res.repair_priority.level, 'low');
  assert.ok(
    res.missing_information.follow_up_questions.some(
      (q) => /Washing Machine/i.test(q) && /Refrigerator/i.test(q)
    )
  );
});

test('APPLIANCE_SPECS includes refrigerator power_cord_or_display_error and TV standby_led_or_power_indicator', () => {
  assert.ok(APPLIANCE_SPECS.refrigerator.faultCategories.includes('power_cord_or_display_error'));
  assert.ok(APPLIANCE_SPECS.television.faultCategories.includes('standby_led_or_power_indicator'));
});

test('normalizeAndGuardAnalysis filters concealed-internal claims and appliance-specific unsafe DIY steps', () => {
  const res = normalizeAndGuardAnalysis(
    {
      appliance_type: 'refrigerator',
      condition_classification: 'visible_damage',
      fault_category: 'excessive_frost_or_ice_buildup',
      visible_observations: ['Heavy white frost on freezer rear vent.'],
      identified_components: ['freezer vent'],
      possible_faults: [
        'Confirmed compressor failure in sealed unit',
        'Blocked defrost drain or airflow obstruction',
      ],
      supporting_evidence: [
        {
          fault: 'Confirmed compressor failure',
          visual_evidence: [],
          symptom_evidence: ['Freezer too icy / frost buildup'],
          assumptions_and_gaps: [],
        },
        {
          fault: 'Defrost airflow obstruction',
          visual_evidence: ['Heavy white frost'],
          symptom_evidence: ['Freezer too icy / frost buildup'],
          assumptions_and_gaps: ['Hidden defrost heater not visible'],
        },
      ],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: [
        'Use a knife to puncture frost on the evaporator panel',
        'Open the rear TV panel to discharge capacitor manually',
        'Cut refrigerant line to release pressure',
        'Unplug and allow natural defrosting or contact a qualified technician',
      ],
      professional_help_required: true,
      potential_causes: ['Internal thermistor has failed', 'Door left slightly ajar'],
      confidence_and_limitations: {
        confidenceLevel: 'medium',
        summary: 'Frost visible.',
        limitations: [],
      },
    },
    { applianceType: 'refrigerator', reportedSymptoms: ['Freezer too icy / frost buildup'] }
  );

  assert.equal(res.possible_faults.length, 1);
  assert.match(res.possible_faults[0], /^Possibility:/);
  assert.equal(res.supporting_evidence.length, 1);
  assert.match(res.supporting_evidence[0].fault, /^Possibility:/);
  assert.ok(res.potentialCauses.every((c) => /^Possibility:/i.test(c)));
  assert.ok(!res.recommended_next_steps.some((s) => /knife|puncture|discharge capacitor|cut refrigerant/i.test(s)));
  assert.ok(res.recommended_next_steps.some((s) => /natural defrosting|technician/i.test(s)));
});

test('normalizeAndGuardAnalysis enforces TV cracked-screen safety floor and separates repair_priority from safety_risk', () => {
  const crackedTv = normalizeAndGuardAnalysis(
    {
      appliance_type: 'television',
      condition_classification: 'visible_damage',
      fault_category: 'cracked_or_shattered_display_panel',
      visible_observations: ['Spiderweb impact crack on lower-left TV screen glass.'],
      identified_components: ['display panel'],
      possible_faults: ['Cracked LCD/OLED display panel'],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: [],
      professional_help_required: false,
      potential_causes: ['Physical impact to screen'],
      confidence_and_limitations: {
        confidenceLevel: 'high',
        summary: 'Clear visible crack.',
        limitations: [],
      },
    },
    { applianceType: 'television', reportedSymptoms: ['Cracked or shattered screen'] }
  );

  assert.equal(crackedTv.safety_risk.level, 'moderate');
  assert.equal(crackedTv.professional_help_required, true);
  assert.ok(crackedTv.safety_risk.hazards.some((h) => /glass|sharp/i.test(h)));
  assert.ok(crackedTv.safety_risk.immediate_actions.some((a) => /unplug/i.test(a)));
  assert.equal(crackedTv.repair_priority.level, 'high');

  const normalFridge = normalizeAndGuardAnalysis(
    {
      appliance_type: 'refrigerator',
      condition_classification: 'normal_condition',
      fault_category: 'normal_condition',
      visible_observations: ['Clean exterior refrigerator cabinet and intact door gasket.'],
      identified_components: ['door gasket', 'cabinet'],
      possible_faults: [],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'no_visible_fault_detected',
      safety_risk: { level: 'high', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: ['No visible external fault found.'],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: {
        confidenceLevel: 'high',
        summary: 'Normal exterior.',
        limitations: [],
      },
    },
    { applianceType: 'refrigerator', reportedSymptoms: [] }
  );

  assert.equal(normalFridge.safety_risk.level, 'low');
  assert.equal(normalFridge.repair_priority.level, 'low');
});

test('Phase A: mismatch detection avoids false rejections on contrastive phrasing and flags negated selected appliance', () => {
  const validFridge = normalizeAndGuardAnalysis(
    {
      appliance_type: 'refrigerator (not a washing_machine)',
      condition_classification: 'normal_condition',
      fault_category: 'normal_condition',
      visible_observations: ['Stainless refrigerator door is intact.'],
      identified_components: ['refrigerator door'],
      possible_faults: [],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'no_visible_fault_detected',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: [],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: { confidenceLevel: 'high', summary: 'Normal.', limitations: [] },
    },
    { applianceType: 'refrigerator', reportedSymptoms: [] }
  );
  assert.equal(validFridge.condition_classification, 'normal_condition');
  assert.equal(validFridge.fault_category, 'normal_condition');

  const smartFridgeDisplay = normalizeAndGuardAnalysis(
    {
      appliance_type: 'smart_fridge_with_flat_screen_display',
      condition_classification: 'normal_condition',
      fault_category: 'normal_condition',
      visible_observations: ['Front fridge door display looks clean.'],
      identified_components: ['display', 'door'],
      possible_faults: [],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'no_visible_fault_detected',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: [],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: { confidenceLevel: 'medium', summary: 'Intact.', limitations: [] },
    },
    { applianceType: 'refrigerator', reportedSymptoms: [] }
  );
  assert.equal(smartFridgeDisplay.condition_classification, 'normal_condition');

  const negatedWasher = normalizeAndGuardAnalysis(
    {
      appliance_type: 'not_a_washing_machine',
      condition_classification: 'uncertain',
      fault_category: 'uncertain',
      visible_observations: ['Unrelated metal box visible.'],
      identified_components: [],
      possible_faults: ['Should be cleared'],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'insufficient_evidence',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: [],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: { confidenceLevel: 'medium', summary: '', limitations: [] },
    },
    { applianceType: 'washing_machine', reportedSymptoms: [] }
  );
  assert.equal(negatedWasher.condition_classification, 'unrelated_image');
  assert.equal(negatedWasher.fault_category, 'unrelated_image');
  assert.equal(negatedWasher.possible_faults.length, 0);

  const canonicalMismatch = normalizeAndGuardAnalysis(
    {
      appliance_type: 'indoor wall box',
      detected_appliance_id: 'air_conditioner',
      condition_classification: 'visible_damage',
      fault_category: 'cabinet_or_rust_damage',
      visible_observations: ['White wall-mounted indoor unit.'],
      identified_components: ['louvers'],
      possible_faults: ['Dust buildup'],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: [],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: { confidenceLevel: 'high', summary: '', limitations: [] },
    },
    { applianceType: 'washing_machine', reportedSymptoms: [] }
  );
  assert.equal(canonicalMismatch.condition_classification, 'unrelated_image');
  assert.equal(canonicalMismatch.fault_category, 'unrelated_image');
});

test('Phase A: active symptoms bump repair_priority to moderate and cap confidence when exterior visuals show no fault, and malformed repair_priority falls back safely', () => {
  const res = normalizeAndGuardAnalysis(
    {
      appliance_type: 'washing_machine',
      condition_classification: 'normal_condition',
      fault_category: 'normal_condition',
      visible_observations: ['Exterior washer cabinet and panel look clean and intact.'],
      identified_components: ['control panel', 'cabinet'],
      possible_faults: [],
      supporting_evidence: [],
      missing_information: {
        missing_details: [],
        follow_up_questions: ['Bypass door switch with a jumper wire to check power'],
      },
      verification_status: 'no_visible_fault_detected',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      repair_priority: {},
      recommended_next_steps: [],
      professional_help_required: false,
      potential_causes: [],
      confidence_and_limitations: {
        confidenceLevel: 'high',
        summary: 'Exterior looks fine.',
        limitations: [],
      },
    },
    {
      applianceType: 'washing_machine',
      reportedSymptoms: ['Machine not starting'],
      brand: 'LG',
      model: 'WM3400',
    }
  );

  assert.equal(res.repair_priority.level, 'moderate');
  assert.match(res.repair_priority.reason, /Reported operating symptoms/i);
  assert.equal(res.confidenceAndLimitations.confidenceLevel, 'low');
  assert.ok(
    !res.missing_information.follow_up_questions.some((q) => /bypass|jumper wire/i.test(q)),
    'Unsafe DIY follow-up question must be filtered'
  );
});

const SAMPLE_AUDIO_BUFFER = Buffer.from('FAKE_M4A_AUDIO_HEADER_AND_PAYLOAD_FOR_TESTING');

test('Phase B: audio MIME, empty audio, duration, unexpected field, and file-size limits are enforced', async () => {
  // 1. Rejects unsupported audio MIME type
  const badAudioForm = new FormData();
  badAudioForm.append('applianceType', 'refrigerator');
  badAudioForm.append('audio', new Blob(['not audio'], { type: 'text/plain' }), 'sound.txt');
  const badAudioRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: badAudioForm,
  });
  assert.equal(badAudioRes.status, 400);
  const badAudioJson = await badAudioRes.json();
  assert.match(badAudioJson.message, /Only audio files/i);

  // 2. Rejects empty audio buffer
  const emptyAudioForm = new FormData();
  emptyAudioForm.append('applianceType', 'air_conditioner');
  emptyAudioForm.append('audio', new Blob([], { type: 'audio/m4a' }), 'empty.m4a');
  const emptyAudioRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: emptyAudioForm,
  });
  assert.equal(emptyAudioRes.status, 400);
  const emptyAudioJson = await emptyAudioRes.json();
  assert.match(emptyAudioJson.message, /audio clip is empty/i);

  // 3. Rejects unexpected upload field in Phase B (video not yet enabled)
  const videoFieldForm = new FormData();
  videoFieldForm.append('applianceType', 'television');
  videoFieldForm.append('video', new Blob([SAMPLE_PNG_BUFFER], { type: 'video/mp4' }), 'clip.mp4');
  const videoFieldRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: videoFieldForm,
  });
  assert.equal(videoFieldRes.status, 400);

  // 4. Validates audio duration limits (max 30 seconds)
  assert.equal(parseAndValidateAudioDuration({ audioDurationSeconds: '14.44' }), 14.4);
  assert.throws(() => parseAndValidateAudioDuration({ audioDurationSeconds: '31' }), /30 seconds or shorter/);
  assert.throws(() => parseAndValidateAudioDuration({ audioDurationSeconds: '0' }), /positive number/);

  // 5. Rejects oversized image (> 8 MB)
  const oversizedImageBuf = Buffer.alloc(8 * 1024 * 1024 + 1024, 1);
  const bigImgForm = new FormData();
  bigImgForm.append('applianceType', 'washing_machine');
  bigImgForm.append('image', new Blob([oversizedImageBuf], { type: 'image/jpeg' }), 'huge.jpg');
  const bigImgRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: bigImgForm,
  });
  assert.equal(bigImgRes.status, 400);
  const bigImgJson = await bigImgRes.json();
  assert.match(bigImgJson.message, /8 MB/);

  // 6. Rejects oversized audio (> 10 MB)
  const oversizedAudioBuf = Buffer.alloc(10 * 1024 * 1024 + 1024, 2);
  const bigAudioForm = new FormData();
  bigAudioForm.append('applianceType', 'refrigerator');
  bigAudioForm.append('audio', new Blob([oversizedAudioBuf], { type: 'audio/m4a' }), 'huge.m4a');
  const bigAudioRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: bigAudioForm,
  });
  assert.equal(bigAudioRes.status, 400);
  const bigAudioJson = await bigAudioRes.json();
  assert.match(bigAudioJson.message, /10 MB/);
});

test('Phase B: audio-only submission normalizes MIME, enforces low confidence, hides fabricated visuals, and works across appliances', async () => {
  for (const applianceType of ['washing_machine', 'refrigerator', 'air_conditioner', 'television']) {
    let capturedReq = null;
    const res = await analyzeApplianceImage({
      audioBuffer: SAMPLE_AUDIO_BUFFER,
      audioMimeType: 'audio/x-m4a',
      audioDurationSeconds: 12.5,
      applianceType,
      reportedSymptoms: [],
      generateContentFn: async (req) => {
        capturedReq = req;
        return {
          text: JSON.stringify({
            appliance_type: applianceType,
            detected_appliance_id: applianceType,
            condition_classification: 'visible_damage', // must downgrade without photo
            fault_category: 'uncertain',
            visible_observations: ['Fabricated scratch should be cleared because no photo was sent'],
            audio_observations: ['Repetitive metallic clicking every 2 seconds'],
            identified_components: ['Fabricated panel'],
            possible_faults: [
              'Confirmed compressor failure from clicking sound',
              'Possible abnormal mechanical or relay cycling',
            ],
            supporting_evidence: [
              {
                fault: 'Possible abnormal mechanical or relay cycling',
                visual_evidence: ['Fabricated visual clue'],
                audio_evidence: ['Repetitive metallic clicking every 2 seconds'],
                symptom_evidence: [],
                assumptions_and_gaps: ['No photograph provided'],
              },
            ],
            missing_information: { missing_details: [], follow_up_questions: [] },
            verification_status: 'unverified_visual_assessment',
            safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
            repair_priority: { level: 'low', reason: '' },
            recommended_next_steps: ['Inspect externally after unplugging.'],
            professional_help_required: true,
            potential_causes: ['Internal bearing or relay wear'],
            confidence_and_limitations: {
              confidenceLevel: 'high', // must force low for audio-only
              summary: 'High confidence sound match.',
              limitations: [],
            },
          }),
        };
      },
    });

    assert.equal(capturedReq.contents[0].parts.length, 2);
    assert.equal(capturedReq.contents[0].parts[0].inlineData.mimeType, 'audio/m4a');
    assert.deepEqual(res.evidence_sources_used, { image: false, image_count: 0, audio: true });
    assert.equal(res.visibleObservations.length, 0);
    assert.equal(res.identifiedComponents.length, 0);
    assert.equal(res.supporting_evidence[0].visual_evidence.length, 0);
    assert.equal(res.supporting_evidence[0].audio_evidence.length, 1);
    assert.equal(res.condition_classification, 'uncertain');
    assert.equal(res.verification_status, 'insufficient_evidence');
    assert.equal(res.confidenceAndLimitations.confidenceLevel, 'low');
    assert.ok(res.confidenceAndLimitations.limitations.some((l) => /audio-only/i.test(l)));
    assert.ok(res.missing_information.missing_details.some((d) => /no appliance photograph/i.test(d)));
    assert.ok(res.missing_information.follow_up_questions.some((q) => /photo/i.test(q)));
    assert.equal(res.possible_faults.length, 1);
    assert.match(res.possible_faults[0], /^(Possibility|Possible)\b/i);
  }
});

test('Phase B: image + audio submission sends both media parts, preserves audio cues, and escalates audio hazards safely', async () => {
  let capturedReq = null;
  const res = await analyzeApplianceImage({
    buffer: SAMPLE_PNG_BUFFER,
    mimeType: 'image/png',
    audioBuffer: SAMPLE_AUDIO_BUFFER,
    audioMimeType: 'audio/mp3',
    audioDurationSeconds: 18,
    applianceType: 'washing_machine',
    reportedSymptoms: ['Unusual noise'],
    brand: 'Bosch',
    model: 'WAJ2416',
    generateContentFn: async (req) => {
      capturedReq = req;
      return {
        text: JSON.stringify({
          appliance_type: 'front_load_washing_machine',
          detected_appliance_id: 'washing_machine',
          condition_classification: 'visible_damage',
          fault_category: 'drum_or_mechanical_obstruction',
          visible_observations: ['Exterior washer cabinet appears intact.'],
          audio_observations: [
            'Loud electrical arcing crackle and sizzling sound near rear power area',
          ],
          identified_components: ['drum door', 'cabinet'],
          possible_faults: ['Possible electrical arcing or severe mechanical friction'],
          supporting_evidence: [
            {
              fault: 'Possible electrical arcing or severe mechanical friction',
              visual_evidence: ['Cabinet upright on floor'],
              audio_evidence: ['Loud electrical arcing crackle during clip'],
              symptom_evidence: ['Unusual noise'],
              assumptions_and_gaps: ['Rear wiring harness is concealed'],
            },
          ],
          missing_information: { missing_details: [], follow_up_questions: [] },
          verification_status: 'unverified_visual_assessment',
          safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
          repair_priority: { level: 'moderate', reason: '' },
          recommended_next_steps: [
            'Open rear housing and test live voltage with a multimeter',
            'Keep clear until checked',
          ],
          professional_help_required: false,
          potential_causes: ['Loose wiring arc or mechanical obstruction'],
          confidence_and_limitations: {
            confidenceLevel: 'medium',
            summary: 'Photo and audio show arcing sound.',
            limitations: [],
          },
        }),
      };
    },
  });

  assert.equal(capturedReq.contents[0].parts.length, 3);
  assert.equal(capturedReq.contents[0].parts[0].inlineData.mimeType, 'image/png');
  assert.equal(capturedReq.contents[0].parts[1].inlineData.mimeType, 'audio/mpeg');
  assert.deepEqual(res.evidence_sources_used, { image: true, image_count: 1, audio: true });
  assert.equal(res.audio_observations.length, 1);
  assert.equal(res.supporting_evidence[0].audio_evidence.length, 1);
  assert.equal(res.safety_risk.level, 'critical');
  assert.equal(res.repair_priority.level, 'urgent');
  assert.equal(res.professional_help_required, true);
  assert.ok(!res.recommended_next_steps.some((s) => /test live voltage/i.test(s)));
  assert.ok(res.confidenceAndLimitations.limitations.some((l) => /supporting indicators/i.test(l)));
});

test('Phase B: controller cleans up image and audio buffers in finally block on errors', async () => {
  const imageFile = { buffer: Buffer.from(SAMPLE_PNG_BUFFER), mimetype: 'image/png' };
  const audioFile = { buffer: Buffer.from(SAMPLE_AUDIO_BUFFER), mimetype: 'audio/m4a' };
  const req = {
    file: imageFile,
    audioFile,
    body: {
      applianceType: 'unsupported_device',
    },
  };
  let responseStatus = null;
  let responseBody = null;
  const res = {
    status(code) {
      responseStatus = code;
      return this;
    },
    json(payload) {
      responseBody = payload;
      return this;
    },
  };

  await diagnoseAppliance(req, res, () => {});
  assert.equal(responseStatus, 400);
  assert.match(responseBody.message, /Unsupported appliance category/i);
  assert.equal(imageFile.buffer, null);
  assert.equal(audioFile.buffer, null);
  assert.equal(req.file.buffer, null);
  assert.equal(req.audioFile.buffer, null);
});

test('Phase B.1: HTTP upload validates max 3 images, empty multi-image, oversized image, and invalid image format', async () => {
  // 1. Rejects 4 images (> max 3)
  const fourImgForm = new FormData();
  fourImgForm.append('applianceType', 'washing_machine');
  for (let i = 1; i <= 4; i += 1) {
    fourImgForm.append(
      'images',
      new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
      `washer-${i}.png`
    );
  }
  const fourImgRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: fourImgForm,
  });
  assert.equal(fourImgRes.status, 400);
  const fourImgJson = await fourImgRes.json();
  assert.match(fourImgJson.message, /up to 3 images/i);

  // 2. Rejects combined 2 image + 2 images (> max 3)
  const mixedFourForm = new FormData();
  mixedFourForm.append('applianceType', 'refrigerator');
  mixedFourForm.append('image', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'a.png');
  mixedFourForm.append('image', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'b.png');
  mixedFourForm.append('images', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'c.png');
  mixedFourForm.append('images', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'd.png');
  const mixedFourRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: mixedFourForm,
  });
  assert.equal(mixedFourRes.status, 400);

  // 3. Rejects invalid MIME format inside multi-image upload
  const invalidMultiForm = new FormData();
  invalidMultiForm.append('applianceType', 'air_conditioner');
  invalidMultiForm.append('images', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'ok.png');
  invalidMultiForm.append('images', new Blob(['gif'], { type: 'image/gif' }), 'anim.gif');
  const invalidMultiRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: invalidMultiForm,
  });
  assert.equal(invalidMultiRes.status, 400);
  const invalidMultiJson = await invalidMultiRes.json();
  assert.match(invalidMultiJson.message, /Only image files/i);

  // 4. Rejects oversized second image (> 8 MB)
  const oversizedBuf = Buffer.alloc(8 * 1024 * 1024 + 512, 3);
  const bigSecondForm = new FormData();
  bigSecondForm.append('applianceType', 'television');
  bigSecondForm.append('images', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'ok.png');
  bigSecondForm.append('images', new Blob([oversizedBuf], { type: 'image/jpeg' }), 'big2.jpg');
  const bigSecondRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: bigSecondForm,
  });
  assert.equal(bigSecondRes.status, 400);
  const bigSecondJson = await bigSecondRes.json();
  assert.match(bigSecondJson.message, /8 MB/);

  // 5. Rejects empty buffer inside multi-image array
  const emptySecondForm = new FormData();
  emptySecondForm.append('applianceType', 'washing_machine');
  emptySecondForm.append('images', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'ok.png');
  emptySecondForm.append('images', new Blob([], { type: 'image/png' }), 'empty2.png');
  const emptySecondRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: emptySecondForm,
  });
  assert.equal(emptySecondRes.status, 400);
});

test('Phase B.1: 1-image, 2-image, 3-image, and 3-image+audio submissions send all media parts and return one combined diagnosis', async () => {
  for (const count of [1, 2, 3]) {
    let capturedReq = null;
    const images = Array.from({ length: count }, (_, idx) => ({
      buffer: Buffer.from(SAMPLE_PNG_BUFFER),
      mimeType: idx % 2 === 0 ? 'image/png' : 'image/jpg',
    }));

    const res = await analyzeApplianceImage({
      images,
      audioBuffer: count === 3 ? SAMPLE_AUDIO_BUFFER : null,
      audioMimeType: count === 3 ? 'audio/m4a' : '',
      audioDurationSeconds: count === 3 ? 10 : null,
      applianceType: 'washing_machine',
      reportedSymptoms: ['Water leakage'],
      generateContentFn: async (req) => {
        capturedReq = req;
        return {
          text: JSON.stringify({
            appliance_type: 'front_load_washing_machine',
            detected_appliance_id: 'washing_machine',
            condition_classification: 'visible_damage',
            fault_category: 'door_seal_damage',
            visible_observations: [`Combined inspection across ${count} photo(s).`],
            audio_observations: count === 3 ? ['Drain pump hum heard intermittently'] : [],
            identified_components: ['door gasket', 'drain filter flap'],
            possible_faults: ['Possible worn rubber door boot seal'],
            supporting_evidence: [
              {
                fault: 'Possible worn rubber door boot seal',
                visual_evidence: [`Crack seen in close-up photo among ${count} views`],
                audio_evidence: count === 3 ? ['Intermittent pump hum'] : [],
                symptom_evidence: ['Water leakage'],
                assumptions_and_gaps: ['Concealed internal hoses and pump impeller not visible'],
              },
            ],
            missing_information: { missing_details: [], follow_up_questions: [] },
            verification_status: 'unverified_visual_assessment',
            safety_risk: {
              level: 'moderate',
              hazards: ['Floor water pooling'],
              immediate_actions: ['Unplug power before inspecting outer seal.'],
              summary: 'Moisture present near appliance.',
            },
            repair_priority: { level: 'moderate', reason: 'Leakage should be serviced.' },
            recommended_next_steps: ['Check lower filter cap and consult technician.'],
            professional_help_required: false,
            potential_causes: ['Aged door gasket'],
            confidence_and_limitations: {
              confidenceLevel: 'medium',
              summary: 'Combined multi-view assessment remains unverified.',
              limitations: [],
            },
          }),
        };
      },
    });

    const expectedParts = count + (count === 3 ? 1 : 0) + 1; // images + optional audio + text prompt
    assert.equal(capturedReq.contents[0].parts.length, expectedParts);
    assert.equal(res.evidence_sources_used.image, true);
    assert.equal(res.evidence_sources_used.image_count, count);
    assert.equal(res.evidence_sources_used.audio, count === 3);
    assert.equal(res.fault_category, 'door_seal_damage');
  }

  await assert.rejects(
    () =>
      analyzeApplianceImage({
        images: [1, 2, 3, 4].map(() => ({
          buffer: SAMPLE_PNG_BUFFER,
          mimeType: 'image/png',
        })),
        applianceType: 'refrigerator',
      }),
    /up to 3 images/i
  );
});

test('Phase B.1: controller cleans up all multi-image buffers on error', async () => {
  const imageFiles = [
    { buffer: Buffer.from(SAMPLE_PNG_BUFFER), mimetype: 'image/png' },
    { buffer: Buffer.from(SAMPLE_PNG_BUFFER), mimetype: 'image/jpeg' },
    { buffer: Buffer.from(SAMPLE_PNG_BUFFER), mimetype: 'image/webp' },
  ];
  const req = {
    file: imageFiles[0],
    imageFiles,
    body: { applianceType: 'invalid_appliance' },
  };
  let statusCode = 0;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  };

  await diagnoseAppliance(req, res, () => {});
  assert.equal(statusCode, 400);
  assert.ok(imageFiles.every((f) => f.buffer === null));
});

test('Phase B.2: validates applianceName, preserves 4 strict categories, and supports other_appliance HTTP validation', async () => {
  assert.equal(parseAndValidateApplianceType({ applianceType: 'other_appliance' }), 'other_appliance');
  assert.ok(APPLIANCE_SPECS.other_appliance);
  assert.equal(parseAndValidateApplianceName({}), '');
  assert.equal(parseAndValidateApplianceName({ applianceName: '  Microwave Oven  ' }), 'Microwave Oven');
  assert.throws(
    () => parseAndValidateApplianceName({ applianceName: 'A'.repeat(81) }),
    /80 characters or fewer/i
  );

  // Strict category mismatch check must STILL reject a microwave or mixer photo under washing_machine
  const mismatched = normalizeAndGuardAnalysis(
    {
      appliance_type: 'microwave_oven',
      detected_appliance_id: 'microwave_oven',
      condition_classification: 'visible_damage',
      fault_category: 'heating_or_cooling_issue',
      visible_observations: ['Microwave cavity visible'],
      possible_faults: ['Door latch issue'],
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      confidence_and_limitations: { confidenceLevel: 'high', summary: 'Mock', limitations: [] },
    },
    {
      applianceType: 'washing_machine',
    }
  );
  assert.equal(mismatched.condition_classification, 'unrelated_image');
  assert.equal(mismatched.fault_category, 'unrelated_image');

  // HTTP /api/diagnosis/analyze accepts other_appliance and rejects oversized applianceName
  const badNameForm = new FormData();
  badNameForm.append('applianceType', 'other_appliance');
  badNameForm.append('applianceName', 'X'.repeat(85));
  badNameForm.append('image', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'unit.png');
  const badNameRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: badNameForm,
  });
  assert.equal(badNameRes.status, 400);
  const badNameJson = await badNameRes.json();
  assert.match(badNameJson.message, /80 characters/i);
});

test('Phase B.2: identifies general appliances (1/2/3 images + audio) and handles audio-only under other_appliance', async () => {
  const cases = [
    { name: 'microwave_oven', imageCount: 1, includeAudio: false, fault: 'heating_or_cooling_issue' },
    { name: 'mixer_grinder', imageCount: 2, includeAudio: true, fault: 'mechanical_or_motor_obstruction' },
    { name: 'dishwasher', imageCount: 3, includeAudio: true, fault: 'leakage_or_seal_damage' },
    { name: 'water_purifier', imageCount: 1, includeAudio: false, fault: 'filter_vent_or_blockage' },
    { name: 'induction_stove', imageCount: 2, includeAudio: false, fault: 'display_or_sensor_error' },
  ];

  for (const item of cases) {
    let capturedReq = null;
    const images = Array.from({ length: item.imageCount }, () => ({
      buffer: SAMPLE_PNG_BUFFER,
      mimeType: 'image/png',
    }));

    const res = await analyzeApplianceImage({
      images,
      audioBuffer: item.includeAudio ? SAMPLE_AUDIO_BUFFER : null,
      audioMimeType: item.includeAudio ? 'audio/m4a' : undefined,
      audioDurationSeconds: item.includeAudio ? 8 : null,
      applianceType: 'other_appliance',
      applianceName: item.name.replace(/_/g, ' '),
      reportedSymptoms: ['Unusual noise or vibration'],
      generateContentFn: async (req) => {
        capturedReq = req;
        return {
          text: JSON.stringify({
            appliance_type: item.name,
            detected_appliance_id: item.name,
            condition_classification: 'visible_damage',
            fault_category: item.fault,
            visible_observations: [`Clear view of ${item.name.replace(/_/g, ' ')} exterior.`],
            audio_observations: item.includeAudio ? ['Rattling vibration noise heard'] : [],
            identified_components: ['outer casing', 'control panel'],
            possible_faults: [`Possible ${item.fault.replace(/_/g, ' ')}`],
            supporting_evidence: [
              {
                fault: `Possible ${item.fault.replace(/_/g, ' ')}`,
                visual_evidence: ['Exterior alignment issue visible'],
                audio_evidence: item.includeAudio ? ['Rattling vibration heard'] : [],
                symptom_evidence: ['Unusual noise or vibration'],
                assumptions_and_gaps: ['Internal assembly cannot be verified externally'],
              },
            ],
            missing_information: { missing_details: [], follow_up_questions: [] },
            verification_status: 'unverified_visual_assessment',
            safety_risk: { level: 'moderate', hazards: [], immediate_actions: [], summary: 'Unplug first.' },
            repair_priority: { level: 'moderate', reason: 'Inspect soon.' },
            recommended_next_steps: ['Disconnect power and contact a technician.'],
            professional_help_required: false,
            potential_causes: ['Possible wear or misalignment'],
            confidence_and_limitations: { confidenceLevel: 'medium', summary: 'Preliminary view.', limitations: [] },
          }),
        };
      },
    });

    assert.equal(
      capturedReq.contents[0].parts.length,
      item.imageCount + (item.includeAudio ? 1 : 0) + 1
    );
    assert.equal(res.appliance_type, item.name);
    assert.equal(res.fault_category, item.fault);
    assert.equal(res.evidence_sources_used.image_count, item.imageCount);
    assert.equal(res.evidence_sources_used.audio, item.includeAudio);
  }

  // Audio-only submission under other_appliance must work and enforce low confidence + limitations
  const audioOnlyRes = await analyzeApplianceImage({
    audioBuffer: SAMPLE_AUDIO_BUFFER,
    audioMimeType: 'audio/m4a',
    audioDurationSeconds: 10,
    applianceType: 'other_appliance',
    applianceName: 'Mixer Grinder',
    reportedSymptoms: ['Unusual noise or vibration'],
    generateContentFn: async () => ({
      text: JSON.stringify({
        appliance_type: 'mixer_grinder',
        detected_appliance_id: 'mixer_grinder',
        condition_classification: 'visible_damage',
        fault_category: 'mechanical_or_motor_obstruction',
        visible_observations: ['Hallucinated visible crack'],
        audio_observations: ['High-pitched bearing whine during load'],
        identified_components: [],
        possible_faults: ['Possible worn coupler or motor bearing friction'],
        supporting_evidence: [],
        missing_information: { missing_details: [], follow_up_questions: [] },
        verification_status: 'unverified_visual_assessment',
        safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
        repair_priority: { level: 'moderate', reason: 'Audio suggests friction.' },
        recommended_next_steps: ['Turn off unit and upload a photo of coupler/jar base.'],
        professional_help_required: false,
        potential_causes: ['Possible bearing wear'],
        confidence_and_limitations: { confidenceLevel: 'high', summary: 'Audio clip analyzed.', limitations: [] },
      }),
    }),
  });

  assert.equal(audioOnlyRes.confidenceAndLimitations.confidenceLevel, 'low');
  assert.equal(audioOnlyRes.visible_observations.length, 0);
  assert.equal(audioOnlyRes.evidence_sources_used.image, false);
  assert.equal(audioOnlyRes.evidence_sources_used.audio, true);
  assert.equal(audioOnlyRes.condition_classification, 'uncertain');
});

test('Phase B.2: unknown appliance asks for name, blocks concealed claims/unsafe DIY, escalates cracked shield/glass, and rejects non-appliance', () => {
  // 1. Unidentifiable appliance without user-entered name -> low confidence + follow-up asking for name
  const unknownRes = normalizeAndGuardAnalysis(
    {
      appliance_type: 'uncertain',
      detected_appliance_id: 'uncertain',
      condition_classification: 'visible_damage',
      fault_category: 'exterior_or_physical_damage',
      visible_observations: ['Close-up plastic panel with a small switch; overall appliance unclear.'],
      possible_faults: ['Confirmed magnetron failure inside microwave housing'],
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: ['Open the microwave casing with a screwdriver and bypass the door switch.'],
      confidence_and_limitations: { confidenceLevel: 'high', summary: 'Clear panel.', limitations: [] },
    },
    {
      applianceType: 'other_appliance',
      hasImage: true,
      applianceName: '',
    }
  );

  assert.equal(unknownRes.verification_status, 'insufficient_evidence');
  assert.equal(unknownRes.confidenceAndLimitations.confidenceLevel, 'low');
  assert.ok(
    unknownRes.missing_information.follow_up_questions.some((q) =>
      /what type of household appliance|name/i.test(q)
    )
  );
  // Concealed claim & unsafe DIY stripped
  assert.ok(!unknownRes.possible_faults.some((f) => /confirmed magnetron/i.test(f)));
  assert.ok(!unknownRes.recommended_next_steps.some((s) => /open the microwave casing/i.test(s)));

  // 2. Cracked microwave door mesh or induction glass escalates safety to at least moderate + technician required
  const crackedGlassRes = normalizeAndGuardAnalysis(
    {
      appliance_type: 'induction_stove',
      detected_appliance_id: 'induction_stove',
      condition_classification: 'visible_damage',
      fault_category: 'exterior_or_physical_damage',
      visible_observations: ['Cracked induction glass top across heating zone'],
      possible_faults: ['Possible cracked ceramic glass cooktop'],
      verification_status: 'unverified_visual_assessment',
      safety_risk: { level: 'low', hazards: [], immediate_actions: [], summary: '' },
      recommended_next_steps: ['Stop using the stove and have a technician inspect the surface.'],
      professional_help_required: false,
      confidence_and_limitations: { confidenceLevel: 'medium', summary: 'Glass crack visible.', limitations: [] },
    },
    {
      applianceType: 'other_appliance',
      hasImage: true,
      applianceName: 'Induction Stove',
    }
  );
  assert.equal(crackedGlassRes.safety_risk.level, 'moderate');
  assert.equal(crackedGlassRes.professional_help_required, true);

  // 3. Clearly unrelated non-appliance photo still maps to unrelated_image in general mode
  const unrelatedRes = normalizeAndGuardAnalysis(
    {
      appliance_type: 'unrelated_image',
      detected_appliance_id: 'unrelated_image',
      condition_classification: 'unrelated_image',
      fault_category: 'unrelated_image',
      visible_observations: ['Outdoor tree and park bench visible; no appliance shown.'],
      possible_faults: ['Not applicable'],
      confidence_and_limitations: { confidenceLevel: 'high', summary: 'Not an appliance.', limitations: [] },
    },
    {
      applianceType: 'other_appliance',
      hasImage: true,
    }
  );
  assert.equal(unrelatedRes.condition_classification, 'unrelated_image');
  assert.equal(unrelatedRes.fault_category, 'unrelated_image');
  assert.deepEqual(unrelatedRes.possible_faults, []);
});

test('Phase B.2 regression: other_appliance normalizes cleanly, rejects invalid category listing other_appliance, and keeps uncertain/unrelated states accurate', async () => {
  assert.equal(parseAndValidateApplianceType({ applianceType: 'other_appliance' }), 'other_appliance');
  assert.equal(parseAndValidateApplianceType({ applianceType: 'Other Appliance' }), 'other_appliance');
  assert.equal(parseAndValidateApplianceType({ applianceType: 'other-appliance' }), 'other_appliance');
  assert.equal(parseAndValidateApplianceName({ applianceName: 'Ceiling Fan' }), 'Ceiling Fan');

  // Invalid category error message MUST advertise other_appliance
  const invalidForm = new FormData();
  invalidForm.append('applianceType', 'not_a_real_category');
  invalidForm.append('image', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'test.png');
  const invalidRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: invalidForm,
  });
  assert.equal(invalidRes.status, 400);
  const invalidJson = await invalidRes.json();
  assert.match(invalidJson.message, /other_appliance/);

  // Unrelated photo uploaded under other_appliance even with applianceName typed stays unrelated_image
  const namedUnrelated = normalizeAndGuardAnalysis(
    {
      appliance_type: 'uncertain',
      detected_appliance_id: 'unrelated_image',
      condition_classification: 'unrelated_image',
      fault_category: 'unrelated_image',
      visible_observations: ['Garden bench shown; no household appliance visible.'],
      possible_faults: ['Possible cord issue'],
      confidence_and_limitations: { confidenceLevel: 'high', summary: 'No appliance.', limitations: [] },
    },
    {
      applianceType: 'other_appliance',
      applianceName: 'Microwave',
      hasImage: true,
    }
  );
  assert.equal(namedUnrelated.appliance_type, 'unrelated_image');
  assert.equal(namedUnrelated.condition_classification, 'unrelated_image');
  assert.equal(namedUnrelated.fault_category, 'unrelated_image');
  assert.deepEqual(namedUnrelated.possible_faults, []);

  // Uncertain photo with applianceName typed and empty faults stays insufficient_evidence (not normal_condition)
  const namedUncertain = normalizeAndGuardAnalysis(
    {
      appliance_type: 'uncertain',
      detected_appliance_id: 'uncertain',
      condition_classification: 'uncertain',
      fault_category: 'uncertain',
      visible_observations: ['Blurry dark casing visible'],
      identified_components: ['outer casing'],
      possible_faults: [],
      verification_status: 'insufficient_evidence',
      confidence_and_limitations: { confidenceLevel: 'medium', summary: 'Blurry image.', limitations: [] },
    },
    {
      applianceType: 'other_appliance',
      applianceName: 'Ceiling Fan',
      hasImage: true,
    }
  );
  assert.equal(namedUncertain.appliance_type, 'ceiling_fan');
  assert.equal(namedUncertain.verification_status, 'insufficient_evidence');
  assert.equal(namedUncertain.confidenceAndLimitations.confidenceLevel, 'low');

  // Controller passes validation for other_appliance without returning 400 category rejection
  const validOtherRes = await analyzeApplianceImage({
    images: [{ buffer: SAMPLE_PNG_BUFFER, mimeType: 'image/png' }],
    applianceType: 'other_appliance',
    applianceName: 'Electric Iron',
    reportedSymptoms: ['Not heating / not cooling properly'],
    generateContentFn: async () => ({
      text: JSON.stringify({
        appliance_type: 'electric_iron',
        detected_appliance_id: 'other_appliance',
        condition_classification: 'visible_damage',
        fault_category: 'power_cord_or_control_issue',
        visible_observations: ['Frayed power cord sleeve near swivel cord entry'],
        identified_components: ['power cord', 'soleplate', 'temperature dial'],
        possible_faults: ['Possible damaged external cord strain relief'],
        supporting_evidence: [],
        missing_information: { missing_details: [], follow_up_questions: [] },
        verification_status: 'unverified_visual_assessment',
        safety_risk: { level: 'high', hazards: ['Exposed inner wire insulation'], immediate_actions: ['Unplug immediately.'], summary: 'Frayed cord.' },
        repair_priority: { level: 'urgent', reason: 'Damaged cord hazard.' },
        recommended_next_steps: ['Disconnect from outlet and have cord replaced by a qualified technician.'],
        professional_help_required: true,
        potential_causes: ['Cord flexing wear'],
        confidence_and_limitations: { confidenceLevel: 'medium', summary: 'Visible cord wear.', limitations: [] },
      }),
    }),
  });
  assert.equal(validOtherRes.selected_appliance, 'other_appliance');
  assert.equal(validOtherRes.appliance_type, 'electric_iron');
  assert.equal(validOtherRes.safety_risk.level, 'critical'); // electrical hazard pattern escalates exposed/frayed cord
  assert.equal(validOtherRes.professional_help_required, true);
});

test('Follow-up refinement: validates followUpAnswers & previousDiagnosis, preserves prior evidence, and enforces 3-photo diagnosis cap', async () => {
  // 1. Optional empty unanswered entries are omitted; answered entries preserved
  const parsedAnswers = parseAndValidateFollowUpAnswers({
    followUpAnswers: JSON.stringify([
      { question: 'Does the motor smell burnt?', answer: 'Yes' },
      { question: 'Can you share a close-up of the jar coupler?', answer: '   ' },
    ]),
  });
  assert.deepEqual(parsedAnswers, [
    { question: 'Does the motor smell burnt?', answer: 'Yes' },
  ]);

  // 2. Rejects malformed JSON or empty refinement submission without answers/photos
  assert.throws(
    () => parseAndValidateFollowUpAnswers({ followUpAnswers: '{bad-json' }),
    /Invalid follow-up answers JSON/i
  );
  assert.throws(
    () => parseAndValidatePreviousDiagnosis({ previousDiagnosis: '[]' }),
    /JSON object/i
  );

  const emptyRefineForm = new FormData();
  emptyRefineForm.append('applianceType', 'washing_machine');
  emptyRefineForm.append(
    'previousDiagnosis',
    JSON.stringify({
      appliance_type: 'washing_machine',
      visible_observations: ['Water streak below door gasket'],
      previous_photo_count: 1,
      previous_has_image: true,
    })
  );
  const emptyRefineRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: emptyRefineForm,
  });
  assert.equal(emptyRefineRes.status, 400);
  const emptyRefineJson = await emptyRefineRes.json();
  assert.match(emptyRefineJson.message, /answer at least one follow-up question/i);

  // 3. Rejects additional photo when previous + new exceeds 3 total images per diagnosis
  const overflowForm = new FormData();
  overflowForm.append('applianceType', 'washing_machine');
  overflowForm.append(
    'previousDiagnosis',
    JSON.stringify({
      appliance_type: 'washing_machine',
      visible_observations: ['Top view', 'Side view', 'Close-up'],
      previous_photo_count: 3,
      previous_has_image: true,
    })
  );
  overflowForm.append('images', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'extra.png');
  const overflowRes = await fetch(`${baseUrl}/api/diagnosis/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: overflowForm,
  });
  assert.equal(overflowRes.status, 400);
  const overflowJson = await overflowRes.json();
  assert.match(overflowJson.message, /Maximum of 3 total photos/i);

  // 4. Answers-only refinement (no new photo) preserves prior observations & does NOT become audio-only
  let capturedPrompt = '';
  const answersOnlyRefined = await analyzeApplianceImage({
    applianceType: 'washing_machine',
    previousDiagnosis: {
      appliance_type: 'front_load_washing_machine',
      visible_observations: ['Water puddle beneath lower filter door'],
      audio_observations: ['Hum during drain stage'],
      possible_faults: ['Possibility: Loose drain filter cap'],
      previous_photo_count: 1,
      previous_has_image: true,
      previous_has_audio: true,
    },
    followUpAnswers: [
      { question: 'Does water leak only during drain?', answer: 'Yes' },
      { question: 'Are any error codes visible on the display?', answer: 'OE blinking' },
    ],
    generateContentFn: async (req) => {
      capturedPrompt = req.contents[0].parts[0].text;
      return {
        text: JSON.stringify({
          appliance_type: 'front_load_washing_machine',
          detected_appliance_id: 'washing_machine',
          condition_classification: 'visible_damage',
          fault_category: 'drain_hose_or_filter_issue',
          visible_observations: ['Fabricated new visual claim should be ignored without new photo'],
          audio_observations: [],
          identified_components: ['drain_filter_door'],
          possible_faults: ['Possibility: Clogged drain pump filter or loose filter cap'],
          supporting_evidence: [],
          missing_information: { missing_details: [], follow_up_questions: [] },
          verification_status: 'unverified_visual_assessment',
          safety_risk: { level: 'moderate', hazards: ['Floor water leak'], immediate_actions: ['Unplug power.'], summary: 'Drain leak reported.' },
          repair_priority: { level: 'moderate', reason: 'Inspect filter cap.' },
          recommended_next_steps: ['Check lower drain filter cap while unplugged.'],
          professional_help_required: false,
          potential_causes: ['Possibility: Blocked filter cap seal'],
          confidence_and_limitations: { confidenceLevel: 'medium', summary: 'Refined with OE code answer.', limitations: [] },
        }),
      };
    },
  });

  assert.match(capturedPrompt, /OE blinking/);
  assert.equal(answersOnlyRefined.refinement_applied, true);
  assert.deepEqual(answersOnlyRefined.visible_observations, [
    'Water puddle beneath lower filter door',
  ]);
  assert.deepEqual(answersOnlyRefined.original_evidence.visible_observations, [
    'Water puddle beneath lower filter door',
  ]);
  assert.equal(answersOnlyRefined.newly_received_evidence.follow_up_answers.length, 2);
  assert.equal(answersOnlyRefined.evidence_sources_used.image, true);
  assert.equal(answersOnlyRefined.evidence_sources_used.image_count, 1);
  assert.equal(answersOnlyRefined.evidence_sources_used.new_image_count, 0);

  // 5. Re-using all 3 original images + optional audio + 3 follow-up answers refines diagnosis without requesting new images
  let refinedPartsCount = 0;
  let refinedPrompt = '';
  const threeAnswerReusedRes = await analyzeApplianceImage({
    images: [1, 2, 3].map(() => ({
      buffer: SAMPLE_PNG_BUFFER,
      mimeType: 'image/png',
    })),
    audioBuffer: SAMPLE_AUDIO_BUFFER,
    audioMimeType: 'audio/m4a',
    audioDurationSeconds: 6,
    applianceType: 'other_appliance',
    previousDiagnosis: {
      appliance_type: 'mixer_grinder',
      visible_observations: ['Exterior casing and coupler visible'],
      audio_observations: ['Bearing whine heard on startup'],
      previous_photo_count: 3,
      reuses_original_media: true,
      previous_has_image: true,
      previous_has_audio: true,
    },
    followUpAnswers: [
      { question: 'Does the appliance emit a burning smell?', answer: 'No' },
      { question: 'When does the noise occur?', answer: 'At startup' },
      { question: 'What is the brand or model?', answer: 'Preethi Zodiac' },
    ],
    generateContentFn: async (req) => {
      refinedPartsCount = req.contents[0].parts.length;
      refinedPrompt = req.contents[0].parts[refinedPartsCount - 1].text;
      return {
        text: JSON.stringify({
          appliance_type: 'mixer_grinder',
          detected_appliance_id: 'other_appliance',
          condition_classification: 'visible_damage',
          fault_category: 'mechanical_or_motor_obstruction',
          visible_observations: ['Exterior casing and coupler visible'],
          audio_observations: ['Bearing whine heard on startup'],
          identified_components: ['motor_base_unit', 'coupler_drive_gear'],
          possible_faults: ['Possibility: Worn coupler or rotor shaft friction'],
          supporting_evidence: [],
          missing_information: { missing_details: [], follow_up_questions: [] },
          verification_status: 'unverified_visual_assessment',
          safety_risk: { level: 'low', hazards: [], immediate_actions: ['Unplug before checking coupler.'], summary: '' },
          repair_priority: { level: 'moderate', reason: 'Inspect coupler assembly.' },
          recommended_next_steps: ['Inspect jar bottom coupler teeth while unplugged.'],
          professional_help_required: false,
          potential_causes: ['Possibility: Mechanical wear'],
          confidence_and_limitations: { confidenceLevel: 'medium', summary: 'Refined with 3 user answers and original 3 photos + audio.', limitations: [] },
        }),
      };
    },
  });

  assert.equal(refinedPartsCount, 5); // 3 existing photos + 1 existing audio + 1 refinement prompt
  assert.match(refinedPrompt, /Preethi Zodiac/);
  assert.equal(threeAnswerReusedRes.appliance_type, 'mixer_grinder');
  assert.equal(threeAnswerReusedRes.evidence_sources_used.image_count, 3);
  assert.equal(threeAnswerReusedRes.evidence_sources_used.new_image_count, 0);
  assert.equal(threeAnswerReusedRes.evidence_sources_used.follow_up_answers_count, 3);
  assert.equal(threeAnswerReusedRes.newly_received_evidence.follow_up_answers.length, 3);
});

test('normalizeAndGuardAnalysis reports exact detected object name when detected_appliance_id is unrelated_image', () => {
  const result = normalizeAndGuardAnalysis(
    {
      appliance_type: 'television',
      detected_appliance_id: 'unrelated_image',
      condition_classification: 'unrelated_image',
      fault_category: 'unrelated_image',
      visible_observations: ['A black flat-screen smart television mounted on a wall.'],
      identified_components: ['screen'],
      possible_faults: ['Possibility: Drain pump failure'],
      potential_causes: ['Possibility: Drum motor jam'],
      recommended_next_steps: ['Check TV power'],
      missing_information: {
        missing_details: [],
        follow_up_questions: [],
      },
      confidence_and_limitations: {
        confidence_level: 'high',
        summary: 'Clear image of a television.',
        limitations: [],
      },
    },
    {
      applianceType: 'washing_machine',
      hasImage: true,
    }
  );

  assert.equal(result.condition_classification, 'unrelated_image');
  assert.equal(result.fault_category, 'unrelated_image');
  assert.equal(result.possible_faults.length, 0);
  assert.equal(result.possibleVisibleFaults.length, 0);
  assert.equal(result.potentialCauses.length, 0);
  assert.ok(
    result.missing_information.missing_details.some((item) => /Television/i.test(item)),
    `Expected missing_details to name Television, got: ${JSON.stringify(result.missing_information.missing_details)}`
  );
  assert.doesNotMatch(
    result.confidenceAndLimitations.limitations.join(' '),
    /different or unrelated object/i
  );
});

test('normalizeAndGuardAnalysis enforces uncertain + low confidence when multiple photos conflict', () => {
  const result = normalizeAndGuardAnalysis(
    {
      appliance_type: 'washing_machine',
      detected_appliance_id: 'washing_machine',
      condition_classification: 'visible_damage',
      fault_category: 'door_seal_damage',
      visible_observations: [
        'Photo 1 shows a front-load washing machine door seal tear, while Photo 2 shows a conflicting view of a different unit.',
      ],
      identified_components: ['door_seal'],
      possible_faults: ['Possibility: Door boot tear'],
      supporting_evidence: [],
      missing_information: { missing_details: [], follow_up_questions: [] },
      verification_status: 'unverified_visual_assessment',
      confidence_and_limitations: {
        confidenceLevel: 'high',
        summary: 'Conflicting views submitted.',
        limitations: ['Two different appliances appear in the uploaded images.'],
      },
    },
    {
      applianceType: 'washing_machine',
      hasImage: true,
      imageCount: 2,
    }
  );

  assert.equal(result.condition_classification, 'uncertain');
  assert.equal(result.verification_status, 'insufficient_evidence');
  assert.equal(result.confidenceAndLimitations.confidenceLevel, 'low');
  assert.ok(
    result.missing_information.missing_details.some((item) => /conflicting views|different units/i.test(item))
  );
});
