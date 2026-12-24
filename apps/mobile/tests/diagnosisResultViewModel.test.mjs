import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildDiagnosisResultViewModel,
  buildPreviousDiagnosisContext,
  classifyFollowUpQuestion,
  formatHumanLabel,
  sanitizeFollowUpQuestions,
  validateFollowUpSubmission,
} from '../src/lib/diagnosisResultViewModel.ts';

test('Mixer grinder photo + audio renders clean header, separated evidence, humanized technical details, and deduplicated causes', () => {
  const vm = buildDiagnosisResultViewModel(
    {
      selected_appliance: 'other_appliance',
      appliance_type: 'mixer_grinder',
      condition_classification: 'visible_damage',
      fault_category: 'mechanical_or_motor_obstruction',
      visible_observations: ['Chipped plastic coupler teeth on top of motor housing'],
      visibleObservations: ['Chipped plastic coupler teeth on top of motor housing'],
      audio_observations: ['High-pitched grinding rattle during startup'],
      evidence_sources_used: { image: true, image_count: 2, audio: true },
      identifiedComponents: ['motor_base_unit', 'coupler_drive_gear', 'speed_rotary_knob'],
      possible_faults: ['Possibility: Worn coupler drive socket'],
      possibleVisibleFaults: ['Possibility: Worn coupler drive socket'],
      potentialCauses: ['Worn coupler drive socket', 'Possibility: Jar blade shaft misalignment'],
      reportedSymptoms: ['Unusual noise or vibration'],
      supporting_evidence: [
        {
          fault: 'Worn coupler drive socket',
          visual_evidence: ['Chipped coupler teeth visible'],
          audio_evidence: ['High-pitched grinding rattle'],
          symptom_evidence: ['Unusual noise or vibration'],
          assumptions_and_gaps: ['Confirmed internal motor winding wear cannot be verified externally'],
        },
      ],
      recommended_next_steps: [
        'Unplug before touching coupler teeth.',
        'Check jar base alignment by hand while unplugged.',
      ],
      recommendedChecks: ['Check jar base alignment by hand while unplugged.'],
      safety_risk: {
        level: 'moderate',
        hazards: ['Rotating blade/coupler pinch risk'],
        immediate_actions: ['Unplug before touching coupler teeth.'],
        summary: 'Ensure unit is unplugged before inspecting coupler.',
      },
      repair_priority: { level: 'moderate', reason: 'Inspect coupler before continued use.' },
      safetyWarnings: [
        'Unplug before touching coupler teeth.',
        'Ensure unit is unplugged before inspecting coupler.',
      ],
      professional_help_required: false,
      missing_information: {
        missing_details: ['Jar attachment photo was not uploaded'],
        follow_up_questions: ['Q1?', 'Q2?', 'Q3?', 'Q4 should be capped'],
      },
      verification_status: 'unverified_visual_assessment',
      confidenceAndLimitations: {
        confidenceLevel: 'medium',
        summary: 'Coupler wear is visible externally; internal stator windings remain unverified.',
        limitations: ['Internal armature and carbon brushes cannot be confirmed from photos.'],
      },
    },
    {
      selectedApplianceId: 'other_appliance',
      selectedApplianceTitle: 'Other Appliance',
      selectedPhotoCount: 2,
      hasAudioInput: true,
    }
  );

  assert.equal(vm.detectedApplianceName, 'Mixer Grinder');
  assert.equal(vm.analysisStatusLabel, 'Analysis Completed');
  assert.equal(vm.photosAnalyzedCount, 2);
  assert.equal(vm.audioAnalyzed, true);
  assert.equal(vm.overallStatus.label, 'Visible Damage Observed');

  assert.deepEqual(vm.visualObservations, ['Chipped plastic coupler teeth on top of motor housing']);
  assert.deepEqual(vm.audioObservations, ['High-pitched grinding rattle during startup']);
  assert.deepEqual(vm.reportedSymptoms, ['Unusual noise or vibration']);

  // Deduplicated possible causes, zero "confirmed" claims
  assert.equal(vm.possibleCauses.length, 2);
  assert.ok(!vm.possibleCauses.some((c) => /\bconfirmed\b/i.test(`${c.title} ${c.explanation}`)));

  // Safety warning deduplicated across summary/warnings/nextSteps
  assert.equal(vm.safety.nextSteps.length, 1);
  assert.equal(vm.safety.nextSteps[0], 'Check jar base alignment by hand while unplugged.');

  // Follow-ups capped at 3
  assert.equal(vm.followUpQuestions.length, 3);

  // Raw snake_case technical components humanized
  assert.deepEqual(vm.technicalDetails.identifiedComponents, [
    'Motor Base Unit',
    'Coupler Drive Gear',
    'Speed Rotary Knob',
  ]);
  assert.ok(vm.technicalDetails.hasAnyDetails);
});

test('Microwave photo with burning smell / damaged cord escalates safety prominently', () => {
  const vm = buildDiagnosisResultViewModel(
    {
      selected_appliance: 'other_appliance',
      appliance_type: 'microwave_oven',
      condition_classification: 'visible_damage',
      fault_category: 'power_cord_or_control_issue',
      visible_observations: ['Scorch mark near mains cord entry and frayed power cord'],
      evidence_sources_used: { image: true, image_count: 1, audio: false },
      identifiedComponents: ['door_latch_assembly', 'mains_power_cord'],
      possible_faults: ['Possibility: Damaged mains cord insulation'],
      possibleVisibleFaults: ['Possibility: Damaged mains cord insulation'],
      reportedSymptoms: ['Sparks, smoke, or burning smell'],
      potentialCauses: ['Possibility: Cord flexing strain near rear grommet'],
      recommendedChecks: ['Keep unit unplugged and contact a certified repair technician.'],
      safetyWarnings: ['Do not plug the microwave back into the wall outlet.'],
      safety_risk: {
        level: 'moderate',
        hazards: ['Burning smell and damaged power cord shock risk'],
        immediate_actions: ['Disconnect power immediately.'],
        summary: 'Potential fire and electrical shock hazard detected.',
      },
      repair_priority: { level: 'urgent', reason: 'Electrical hazard reported.' },
      professional_help_required: true,
      confidenceAndLimitations: {
        confidenceLevel: 'medium',
        summary: 'External cord wear observed.',
        limitations: ['Internal high-voltage capacitor and magnetron cannot be inspected externally.'],
      },
    },
    {
      selectedApplianceId: 'other_appliance',
      selectedApplianceTitle: 'Other Appliance',
      selectedPhotoCount: 1,
      hasAudioInput: false,
    }
  );

  assert.equal(vm.detectedApplianceName, 'Microwave Oven');
  assert.equal(vm.photosAnalyzedCount, 1);
  assert.equal(vm.audioAnalyzed, false);
  assert.equal(vm.safety.escalated, true);
  assert.equal(vm.safety.severity, 'high');
  assert.equal(vm.safety.technicianAdvised, true);
  assert.match(vm.confidence.disclaimer, /not a guarantee/i);
});

test('Refrigerator normal photo distinguishes No Visible External Fault from No Fault', () => {
  const vm = buildDiagnosisResultViewModel(
    {
      selected_appliance: 'refrigerator',
      appliance_type: 'refrigerator',
      condition_classification: 'normal_condition',
      fault_category: 'normal_condition',
      visible_observations: ['Front door panel and rubber gasket appear intact'],
      visibleObservations: ['Front door panel and rubber gasket appear intact'],
      identifiedComponents: ['freezer_door', 'door_gasket'],
      possibleVisibleFaults: [],
      reportedSymptoms: [],
      potentialCauses: [],
      recommendedChecks: ['Verify thermostat dial setting and door closure.'],
      safetyWarnings: ['Keep power unplugged before cleaning rear coils.'],
      verification_status: 'no_visible_fault_detected',
      confidenceAndLimitations: {
        confidenceLevel: 'medium',
        summary: 'Exterior photos look clear.',
        limitations: ['Sealed compressor and refrigerant levels cannot be inspected externally.'],
      },
    },
    {
      selectedApplianceId: 'refrigerator',
      selectedApplianceTitle: 'Refrigerator',
      selectedPhotoCount: 1,
      hasAudioInput: false,
    }
  );

  assert.equal(vm.detectedApplianceName, 'Refrigerator');
  assert.equal(vm.overallStatus.label, 'No Visible External Fault');
  assert.match(vm.overallStatus.summary, /cannot be ruled out/i);
  assert.notEqual(vm.overallStatus.label, 'No Fault');
});

test('Unrelated image clears causes/technical details and shows clear mismatch banner', () => {
  const vm = buildDiagnosisResultViewModel(
    {
      selected_appliance: 'washing_machine',
      appliance_type: 'unrelated_image',
      condition_classification: 'unrelated_image',
      fault_category: 'unrelated_image',
      visibleObservations: ['Outdoor landscape visible; no washing machine in frame.'],
      identifiedComponents: [],
      possibleVisibleFaults: [],
      reportedSymptoms: ['Water leakage'],
      potentialCauses: [],
      recommendedChecks: [],
      safetyWarnings: [],
      verification_status: 'insufficient_evidence',
      confidenceAndLimitations: {
        confidenceLevel: 'low',
        summary: 'Unrelated image submitted.',
        limitations: ['No appliance was visible in the uploaded photo.'],
      },
    },
    {
      selectedApplianceId: 'washing_machine',
      selectedApplianceTitle: 'Washing Machine',
      selectedPhotoCount: 1,
      hasAudioInput: false,
    }
  );

  assert.equal(vm.isUnrelated, true);
  assert.equal(vm.detectedApplianceName, 'Non-Appliance Image');
  assert.equal(vm.overallStatus.label, 'Unrelated Image Detected');
  assert.ok(vm.mismatchNotice);
  assert.equal(vm.possibleCauses.length, 0);
  assert.equal(vm.technicalDetails.hasAnyDetails, false);
});

test('Uncertain blurry photo and audio-only input never claim Visible Damage', () => {
  const blurryVm = buildDiagnosisResultViewModel(
    {
      selected_appliance: 'other_appliance',
      appliance_type: 'uncertain',
      condition_classification: 'visible_damage', // noisy label with empty visuals
      visibleObservations: [],
      identifiedComponents: [],
      possibleVisibleFaults: [],
      reportedSymptoms: [],
      potentialCauses: [],
      recommendedChecks: [],
      safetyWarnings: [],
      verification_status: 'insufficient_evidence',
      confidenceAndLimitations: {
        confidenceLevel: 'low',
        summary: 'Photo is too blurry to identify appliance or defects.',
        limitations: ['Blurry lighting prevents exterior inspection.'],
      },
    },
    {
      selectedApplianceId: 'other_appliance',
      selectedApplianceTitle: 'Other Appliance',
      selectedPhotoCount: 1,
      hasAudioInput: false,
    }
  );

  assert.equal(blurryVm.detectedApplianceName, 'Unidentified Appliance');
  assert.notEqual(blurryVm.overallStatus.label, 'Visible Damage Observed');
  assert.equal(blurryVm.overallStatus.label, 'Uncertain — More Information Needed');
  assert.equal(blurryVm.confidence.level, 'Low');

  const audioOnlyVm = buildDiagnosisResultViewModel(
    {
      selected_appliance: 'washing_machine',
      appliance_type: 'washing_machine',
      condition_classification: 'uncertain',
      evidence_sources_used: { image: false, image_count: 0, audio: true },
      visibleObservations: [],
      audio_observations: ['Repetitive thumping rhythm during spin'],
      identifiedComponents: ['should_stay_hidden_without_photo'],
      possibleVisibleFaults: ['Possibility: Unbalanced drum load or suspension wear'],
      reportedSymptoms: ['Excessive vibration'],
      potentialCauses: [],
      recommendedChecks: ['Redistribute wet laundry evenly.'],
      safetyWarnings: ['Pause spin cycle if cabinet moves across floor.'],
      verification_status: 'insufficient_evidence',
      confidenceAndLimitations: {
        confidenceLevel: 'low',
        summary: 'Audio-only assessment.',
        limitations: ['No photo uploaded.'],
      },
    },
    {
      selectedApplianceId: 'washing_machine',
      selectedApplianceTitle: 'Washing Machine',
      selectedPhotoCount: 0,
      hasAudioInput: true,
    }
  );

  assert.equal(audioOnlyVm.isAudioOnly, true);
  assert.equal(audioOnlyVm.photosAnalyzedCount, 0);
  assert.equal(audioOnlyVm.visualObservations.length, 0);
  assert.deepEqual(audioOnlyVm.audioObservations, ['Repetitive thumping rhythm during spin']);
  assert.equal(audioOnlyVm.technicalDetails.identifiedComponents.length, 0);
  assert.equal(formatHumanLabel('motor_base_unit'), 'Motor Base Unit');
});

test('Responsive layout & dedicated results navigation: InspectionResultsScreen wraps badges, exposes Back to Dashboard, upload screen uses ResolveAI branding, and Dashboard prioritizes complaints', () => {
  const resultsScreenPath = path.resolve(
    import.meta.dirname,
    '../src/screens/InspectionResultsScreen.tsx'
  );
  const uploadScreenPath = path.resolve(
    import.meta.dirname,
    '../src/screens/WashingMachineUploadScreen.tsx'
  );
  const assistantScreenPath = path.resolve(
    import.meta.dirname,
    '../src/screens/AssistantScreen.tsx'
  );
  const dashboardScreenPath = path.resolve(
    import.meta.dirname,
    '../src/screens/DashboardScreen.tsx'
  );

  const resultsSrc = fs.readFileSync(resultsScreenPath, 'utf8');
  const uploadSrc = fs.readFileSync(uploadScreenPath, 'utf8');
  const assistantSrc = fs.readFileSync(assistantScreenPath, 'utf8');
  const dashboardSrc = fs.readFileSync(dashboardScreenPath, 'utf8');

  // Safety risk & priority badges render in their own wrapping metaPillsRow below the Safety Recommendations heading
  const safetySectionMatch = resultsSrc.match(
    /\{\/\* 4\. Safety Recommendations & Repair Priority \*\/\}[\s\S]*?\{\/\* 5\. AI Confidence & Limitations \*\/\}/
  );
  assert.ok(safetySectionMatch);
  const safetySection = safetySectionMatch[0];
  assert.ok(!safetySection.includes('<View style={styles.confidenceHeaderRow}>'));
  assert.ok(safetySection.includes('<View style={styles.metaPillsRow}>'));

  // Key layout styles must wrap and bound width safely for 320dp–420dp+ viewports
  assert.match(resultsSrc, /confidenceHeaderRow:\s*\{[\s\S]*?flexWrap:\s*'wrap'[\s\S]*?width:\s*'100%'/);
  assert.match(resultsSrc, /metaPillsRow:\s*\{[\s\S]*?flexWrap:\s*'wrap'[\s\S]*?width:\s*'100%'/);
  assert.match(resultsSrc, /safetyCard:\s*\{[\s\S]*?width:\s*'100%'[\s\S]*?minWidth:\s*0/);
  assert.match(resultsSrc, /resultCard:\s*\{[\s\S]*?width:\s*'100%'[\s\S]*?minWidth:\s*0/);
  assert.match(resultsSrc, /expandHeaderBtn:\s*\{[\s\S]*?width:\s*'100%'[\s\S]*?minWidth:\s*0/);

  // Results screen must include Back to Dashboard, Submit Answers & Re-analyze, BackHandler protection, and ZERO photo upload UI
  assert.ok(resultsSrc.includes('Back to Dashboard'));
  assert.ok(resultsSrc.includes('Submit Answers & Re-analyze'));
  assert.ok(resultsSrc.includes('BackHandler.addEventListener'));
  assert.ok(resultsSrc.includes('beforeRemove'));
  assert.ok(!/ImagePicker|Take Photo|Add Photo|Additional Photos/i.test(resultsSrc));

  // Upload screen must use TechCare AI branding, View Diagnosis Report navigation, and no Gemini UI branding
  assert.ok(uploadSrc.includes('Analyze with TechCare AI Vision'));
  assert.ok(uploadSrc.includes('TechCare AI is analyzing your appliance...'));
  assert.ok(uploadSrc.includes('View Diagnosis Report'));
  assert.ok(uploadSrc.includes("navigation.navigate('InspectionResults'"));
  assert.ok(!/Gemini/i.test(uploadSrc));
  assert.ok(!/Gemini/i.test(assistantSrc));
  assert.ok(!/Gemini/i.test(dashboardSrc));

  // Dashboard must prioritize complaint submission/tickets and keep AI Image Analyzer secondary
  assert.ok(dashboardSrc.includes('Raise a Complaint'));
  assert.ok(dashboardSrc.includes('Ask a Query'));
  assert.ok(dashboardSrc.includes('AI Image Analyzer'));
  assert.ok(assistantSrc.includes('askMobileAssistantApi'));
  assert.ok(!assistantSrc.includes('submitMobileComplaintApi'));
  assert.ok(assistantSrc.includes('Raise Formal Complaint'));
});

test('Follow-up interaction helpers: 3 Q&A-only follow-up questions, photo request stripping, optional answers, and refined evidence', () => {
  const yesNo = classifyFollowUpQuestion('Does the leak happen only during spinning?');
  assert.equal(yesNo.kind, 'yes_no');
  assert.deepEqual(yesNo.quickOptions, ['Yes', 'No', 'Not sure']);

  const codeQ = classifyFollowUpQuestion('Are any error codes or blinking LEDs displayed?');
  assert.equal(codeQ.kind, 'error_code');
  assert.ok(codeQ.quickOptions.includes('Error code shown'));

  const timingQ = classifyFollowUpQuestion('When does the loud humming sound occur?');
  assert.equal(timingQ.kind, 'timing');
  assert.ok(timingQ.quickOptions.includes('At startup'));

  // Photo upload prompts from Gemini must be stripped/excluded from Q&A follow-ups
  const sanitized = sanitizeFollowUpQuestions([
    'Can you upload a closer photo of the door latch and model label?',
    'When does the problem occur during operation, and can you share a closer, well-lit photo of the unit?',
    'Does the appliance emit a burning smell?',
    'What is the brand or model number?',
    'Extra 4th question should be capped',
  ]);
  assert.deepEqual(sanitized, [
    'When does the problem occur during operation?',
    'Does the appliance emit a burning smell?',
    'What is the brand or model number?',
  ]);
  assert.equal(sanitized.length, 3);

  // Empty optional answers -> clear validation error
  const emptyCheck = validateFollowUpSubmission({
    questions: sanitized,
    answersByQuestion: {
      [sanitized[0]]: '   ',
      [sanitized[1]]: '',
      [sanitized[2]]: '',
    },
  });
  assert.equal(emptyCheck.valid, false);
  assert.match(emptyCheck.errorMessage || '', /answer at least one follow-up/i);

  // Submitting answers for all 3 follow-up questions without any new image -> valid
  const threeAnswersCheck = validateFollowUpSubmission({
    questions: sanitized,
    answersByQuestion: {
      [sanitized[0]]: 'At startup',
      [sanitized[1]]: 'No',
      [sanitized[2]]: 'Bosch Serie 6',
    },
  });
  assert.equal(threeAnswersCheck.valid, true);
  assert.equal(threeAnswersCheck.answeredEntries.length, 3);

  // Partial optional answers (1 answered, 2 unanswered) -> valid
  const partialCheck = validateFollowUpSubmission({
    questions: sanitized,
    answersByQuestion: { [sanitized[0]]: 'During operation' },
  });
  assert.equal(partialCheck.valid, true);
  assert.deepEqual(partialCheck.answeredEntries, [
    { question: sanitized[0], answer: 'During operation' },
  ]);

  // Refined diagnosis preserves original vs new answers separately in view model
  const refinedVm = buildDiagnosisResultViewModel(
    {
      appliance_type: 'mixer_grinder',
      condition_classification: 'visible_damage',
      visibleObservations: ['Dark motor base visible'],
      identifiedComponents: ['motor_base_unit', 'coupler_drive_gear'],
      possibleVisibleFaults: ['Possibility: Damaged jar coupler socket'],
      reportedSymptoms: ['Unusual noise or vibration'],
      potentialCauses: ['Possibility: Worn coupler teeth'],
      recommendedChecks: ['Unplug before checking jar alignment.'],
      safetyWarnings: ['Do not operate with cracked coupler.'],
      refinement_applied: true,
      evidence_sources_used: {
        image: true,
        image_count: 2,
        new_image_count: 0,
        audio: false,
        follow_up_answers_count: 3,
        refinement: true,
      },
      original_evidence: {
        visible_observations: ['Dark motor base visible'],
      },
      newly_received_evidence: {
        new_visual_observations: [],
        follow_up_answers: threeAnswersCheck.answeredEntries,
      },
      confidenceAndLimitations: {
        confidenceLevel: 'medium',
        summary: 'Updated with user follow-up answers and original photos.',
        limitations: ['Internal motor windings remain unverified.'],
      },
    },
    {
      selectedApplianceId: 'other_appliance',
      selectedApplianceTitle: 'Other Appliance',
      selectedPhotoCount: 2,
      hasAudioInput: false,
    }
  );

  assert.equal(refinedVm.refinementSummary.isRefined, true);
  assert.deepEqual(refinedVm.refinementSummary.originalVisualObservations, [
    'Dark motor base visible',
  ]);
  assert.equal(refinedVm.refinementSummary.submittedFollowUpAnswers.length, 3);

  const prevPayload = buildPreviousDiagnosisContext(
    {
      appliance_type: 'mixer_grinder',
      visibleObservations: ['Dark motor base visible'],
      identifiedComponents: ['motor_base_unit'],
      possibleVisibleFaults: ['Possibility: Worn coupler'],
      reportedSymptoms: [],
      potentialCauses: [],
      recommendedChecks: [],
      safetyWarnings: [],
      confidenceAndLimitations: { confidenceLevel: 'low', summary: '', limitations: [] },
    },
    { photoCount: 1, hasAudio: false, reusesOriginalMedia: true }
  );
  assert.equal(prevPayload.previous_photo_count, 1);
  assert.equal(prevPayload.reuses_original_media, true);
  assert.deepEqual(prevPayload.visible_observations, ['Dark motor base visible']);
});
