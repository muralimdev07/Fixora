import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { CommonActions } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { COLORS } from '@fixora/shared';
import { useAuth } from '@/context/AuthContext';
import { useDiagnosisSession } from '@/context/DiagnosisSessionContext';
import { analyzeApplianceImageApi } from '@/lib/api';
import {
  buildDiagnosisResultViewModel,
  buildPreviousDiagnosisContext,
  classifyFollowUpQuestion,
  validateFollowUpSubmission,
  type StatusTone,
} from '@/lib/diagnosisResultViewModel';
import type { CustomerRootStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<CustomerRootStackParamList, 'InspectionResults'>;

function ResultBulletSection({
  title,
  subtitle,
  icon,
  iconColor,
  items,
  emptyLabel,
}: {
  title: string;
  subtitle?: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  items: string[];
  emptyLabel: string;
}) {
  return (
    <View style={styles.resultCard}>
      <View style={styles.resultHeader}>
        <View style={[styles.resultIconWrap, { backgroundColor: `${iconColor}14` }]}>
          <Ionicons name={icon} size={17} color={iconColor} />
        </View>
        <View style={styles.headerTextCol}>
          <Text style={styles.resultTitle}>{title}</Text>
          {subtitle ? <Text style={styles.resultSubtitle}>{subtitle}</Text> : null}
        </View>
      </View>
      {items.length > 0 ? (
        <View style={styles.bulletList}>
          {items.map((item, idx) => (
            <View key={`${title}-${idx}`} style={styles.bulletRow}>
              <View style={styles.bulletDot} />
              <Text style={styles.bulletText}>{item}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.emptySectionText}>{emptyLabel}</Text>
      )}
    </View>
  );
}

function getToneColors(tone: StatusTone) {
  switch (tone) {
    case 'danger':
      return {
        bg: COLORS.dangerTint,
        border: '#FECACA',
        text: '#991B1B',
        icon: 'close-circle-outline' as const,
      };
    case 'warning':
      return {
        bg: COLORS.warningTint,
        border: '#FDE68A',
        text: '#92400E',
        icon: 'alert-circle-outline' as const,
      };
    case 'success':
      return {
        bg: '#ECFDF5',
        border: '#A7F3D0',
        text: '#065F46',
        icon: 'checkmark-circle-outline' as const,
      };
    default:
      return {
        bg: COLORS.primaryLight,
        border: COLORS.primaryBorder,
        text: COLORS.primary,
        icon: 'help-circle-outline' as const,
      };
  }
}

export function InspectionResultsScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const { activeSession, updateDiagnosisSession, clearDiagnosisSession } =
    useDiagnosisSession();

  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);
  const [submittingFollowUp, setSubmittingFollowUp] = useState(false);

  const requestedSessionId = route.params?.sessionId;
  const sessionMatches = Boolean(
    activeSession &&
      (!requestedSessionId || activeSession.sessionId === requestedSessionId)
  );
  const session = sessionMatches ? activeSession : null;

  const navigateToDashboard = useCallback(() => {
    if (submittingFollowUp) {
      Alert.alert(
        'Re-analysis in Progress',
        'TechCare AI is updating your diagnosis. Please wait a moment before leaving.'
      );
      return;
    }

    clearDiagnosisSession();
    navigation.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [
          {
            name: 'CustomerTabs',
            params: { screen: 'Dashboard' } as never,
          },
        ],
      })
    );
  }, [clearDiagnosisSession, navigation, submittingFollowUp]);

  // Prevent accidental loss of an in-progress follow-up submission on hardware back or stack pop
  useEffect(() => {
    const unsubscribeBeforeRemove = navigation.addListener('beforeRemove', (e) => {
      if (!submittingFollowUp) return;
      e.preventDefault();
      Alert.alert(
        'Re-analysis in Progress',
        'TechCare AI is updating your diagnosis. Please wait until submission finishes so your answers are not lost.'
      );
    });

    const hardwareSub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (submittingFollowUp) {
        Alert.alert(
          'Re-analysis in Progress',
          'TechCare AI is updating your diagnosis. Please wait until submission finishes.'
        );
        return true;
      }
      return false;
    });

    return () => {
      unsubscribeBeforeRemove();
      hardwareSub.remove();
    };
  }, [navigation, submittingFollowUp]);

  if (!session) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style="dark" />
        <View style={styles.topBar}>
          <Pressable
            onPress={() => navigation.goBack()}
            hitSlop={10}
            style={styles.backBtn}
          >
            <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
          </Pressable>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle}>Diagnosis Report</Text>
            <Text style={styles.headerSub}>TechCare AI Secondary Vision Assessment</Text>
          </View>
        </View>
        <View style={styles.emptyReportContainer}>
          <View style={styles.resultCard}>
            <View style={styles.resultHeader}>
              <View style={[styles.resultIconWrap, { backgroundColor: COLORS.primaryLight }]}>
                <Ionicons name="document-text-outline" size={18} color={COLORS.primary} />
              </View>
              <View style={styles.headerTextCol}>
                <Text style={styles.resultTitle}>No Active Diagnosis Report</Text>
                <Text style={styles.resultSubtitle}>
                  Start a new appliance inspection from the dashboard to view a report.
                </Text>
              </View>
            </View>
            <Pressable
              onPress={navigateToDashboard}
              style={({ pressed }) => [styles.analyzeBtn, pressed && { opacity: 0.9 }]}
            >
              <Ionicons name="grid-outline" size={18} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Back to Dashboard</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const resultVm = buildDiagnosisResultViewModel(session.analysisResult, {
    selectedApplianceId: session.selectedAppliance,
    selectedApplianceTitle: session.applianceTitle,
    selectedPhotoCount: session.selectedPhotoCount,
    hasAudioInput: session.hasAudioInput,
  });

  const basePhotoCount = Math.max(session.selectedPhotoCount, resultVm.photosAnalyzedCount);

  const handleSelectQuickOption = (question: string, option: string) => {
    if (submittingFollowUp) return;
    updateDiagnosisSession((prev) => {
      const current = (prev.followUpAnswers[question] || '').trim();
      const nextAnswers = { ...prev.followUpAnswers };
      if (current === option) {
        delete nextAnswers[question];
      } else {
        nextAnswers[question] = option;
      }
      return {
        ...prev,
        followUpAnswers: nextAnswers,
        followUpStatusMessage: null,
      };
    });
  };

  const handleChangeAnswerText = (question: string, value: string) => {
    updateDiagnosisSession((prev) => ({
      ...prev,
      followUpAnswers: { ...prev.followUpAnswers, [question]: value },
      followUpStatusMessage: null,
    }));
  };

  const handleSubmitFollowUp = async () => {
    if (submittingFollowUp) return;
    if (!token) {
      updateDiagnosisSession((prev) => ({
        ...prev,
        followUpStatusMessage: {
          tone: 'error',
          text: 'Your session token is missing. Please sign in again.',
        },
      }));
      return;
    }

    const check = validateFollowUpSubmission({
      questions: resultVm.followUpQuestions,
      answersByQuestion: session.followUpAnswers,
    });

    if (!check.valid) {
      updateDiagnosisSession((prev) => ({
        ...prev,
        followUpStatusMessage: {
          tone: 'error',
          text:
            check.errorMessage ||
            'Please answer at least one follow-up question before submitting.',
        },
      }));
      return;
    }

    const hasExistingImages = session.uploadedPhotos.length > 0;
    const prevContext = buildPreviousDiagnosisContext(session.analysisResult, {
      photoCount: basePhotoCount,
      hasAudio: session.hasAudioInput || resultVm.audioAnalyzed,
      reusesOriginalMedia: hasExistingImages,
    });

    setSubmittingFollowUp(true);
    updateDiagnosisSession((prev) => ({
      ...prev,
      followUpStatusMessage: null,
    }));

    try {
      const response = await analyzeApplianceImageApi(token, session.uploadedPhotos, {
        applianceType: session.selectedAppliance,
        applianceName:
          session.selectedAppliance === 'other_appliance'
            ? session.applianceName.trim() || undefined
            : undefined,
        symptoms: session.symptoms,
        otherProblem: session.otherProblem.trim() || undefined,
        brand: session.brand.trim() || undefined,
        model: session.model.trim() || undefined,
        audio: session.uploadedAudio,
        previousDiagnosis: prevContext,
        followUpAnswers: check.answeredEntries,
      });

      setShowTechnicalDetails(false);
      updateDiagnosisSession((prev) => ({
        ...prev,
        analysisResult: response.analysis,
        followUpAnswers: {},
        followUpStatusMessage: {
          tone: 'success',
          text: 'Diagnosis refined using your follow-up answers.',
        },
      }));
    } catch (error) {
      updateDiagnosisSession((prev) => ({
        ...prev,
        followUpStatusMessage: {
          tone: 'error',
          text:
            error instanceof Error
              ? error.message
              : 'Unable to update diagnosis right now. Your answers are preserved—please retry.',
        },
      }));
    } finally {
      setSubmittingFollowUp(false);
    }
  };

  const toneStyle = getToneColors(resultVm.overallStatus.tone);

  const openRaiseComplaintFromAnalysis = () => {
    navigation.navigate('RaiseComplaint', {
      initialApplianceType: session.selectedAppliance,
      initialBrand: session.brand.trim() || undefined,
      initialModel: session.model.trim() || undefined,
      initialDescription: [
        resultVm.visualObservations[0],
        ...session.symptoms,
        session.otherProblem.trim(),
      ]
        .filter(Boolean)
        .join('. '),
      initialImage: session.uploadedPhotos[0]
        ? {
            id: `photo-${session.sessionId}-0`,
            uri: session.uploadedPhotos[0].uri,
            name: session.uploadedPhotos[0].name,
          }
        : undefined,
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <Pressable
          onPress={() => {
            if (submittingFollowUp) {
              Alert.alert(
                'Re-analysis in Progress',
                'TechCare AI is updating your diagnosis. Please wait until submission finishes.'
              );
              return;
            }
            navigation.goBack();
          }}
          hitSlop={10}
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Diagnosis Report
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {resultVm.detectedApplianceName} • TechCare AI Image Analyzer
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.resultsStack}>
            {/* 1. Result Summary Header */}
            <View style={styles.resultSummaryCard}>
              <View style={styles.confidenceHeaderRow}>
                <View style={styles.completedPill}>
                  <Ionicons name="checkmark-circle" size={14} color="#047857" />
                  <Text style={styles.completedPillText}>
                    {resultVm.analysisStatusLabel}
                  </Text>
                </View>
                {resultVm.refinementSummary.isRefined ? (
                  <View style={styles.refinedPill}>
                    <Ionicons name="sparkles-outline" size={13} color={COLORS.primary} />
                    <Text style={styles.refinedPillText}>REFINED DIAGNOSIS</Text>
                  </View>
                ) : null}
                {resultVm.safety.technicianAdvised ? (
                  <View style={styles.techBadge}>
                    <Text style={styles.techBadgeText}>TECHNICIAN ADVISED</Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.detectedTitle}>{resultVm.detectedApplianceName}</Text>

              <View style={styles.metaPillsRow}>
                <View style={styles.metaPill}>
                  <Text style={styles.metaPillText}>
                    {resultVm.photosAnalyzedCount > 0
                      ? `${resultVm.photosAnalyzedCount} ${resultVm.photosAnalyzedCount === 1 ? 'Photo' : 'Photos'} Analyzed`
                      : 'No Photos Attached'}
                  </Text>
                </View>
                <View style={styles.metaPill}>
                  <Text style={styles.metaPillText}>
                    {resultVm.audioAnalyzed ? 'Audio Analyzed' : 'No Audio Attached'}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.overallStatusBox,
                  {
                    backgroundColor: toneStyle.bg,
                    borderColor: toneStyle.border,
                  },
                ]}
              >
                <View style={styles.resultHeader}>
                  <Ionicons name={toneStyle.icon} size={18} color={toneStyle.text} />
                  <Text style={[styles.overallStatusTitle, { color: toneStyle.text }]}>
                    {resultVm.overallStatus.label}
                  </Text>
                </View>
                <Text style={[styles.overallStatusSummary, { color: toneStyle.text }]}>
                  {resultVm.overallStatus.summary}
                </Text>
              </View>

              {!resultVm.isUnrelated ? (
                <Pressable
                  onPress={openRaiseComplaintFromAnalysis}
                  disabled={submittingFollowUp}
                  style={({ pressed }) => [
                    styles.analyzeBtn,
                    { marginTop: 4 },
                    submittingFollowUp && styles.disabledBtn,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <Ionicons name="ticket-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>Send to 5 AI Agents &amp; Raise Ticket</Text>
                </Pressable>
              ) : null}
            </View>

            {session.followUpStatusMessage?.tone === 'success' ? (
              <View style={styles.followUpSuccessBanner}>
                <Ionicons name="checkmark-circle" size={18} color="#047857" />
                <Text style={styles.followUpSuccessText}>
                  {session.followUpStatusMessage.text}
                </Text>
              </View>
            ) : null}

            {resultVm.refinementSummary.isRefined ? (
              <View style={styles.resultCard}>
                <View style={styles.resultHeader}>
                  <View style={[styles.resultIconWrap, { backgroundColor: COLORS.primaryLight }]}>
                    <Ionicons name="git-compare-outline" size={17} color={COLORS.primary} />
                  </View>
                  <View style={styles.headerTextCol}>
                    <Text style={styles.resultTitle}>Refined Evidence Summary</Text>
                    <Text style={styles.resultSubtitle}>
                      Original observations preserved alongside your new evidence
                    </Text>
                  </View>
                </View>
                {resultVm.refinementSummary.originalVisualObservations.length > 0 ? (
                  <View style={styles.confidenceBlock}>
                    <Text style={styles.subGroupHeading}>Original Photo Observations</Text>
                    {resultVm.refinementSummary.originalVisualObservations.map((item, idx) => (
                      <View key={`orig-${idx}`} style={styles.bulletRow}>
                        <View style={[styles.bulletDot, { backgroundColor: COLORS.muted }]} />
                        <Text style={styles.limitationText}>{item}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {resultVm.refinementSummary.newVisualObservations.length > 0 ? (
                  <View style={styles.confidenceBlock}>
                    <Text style={styles.subGroupHeading}>New Photo Observations</Text>
                    {resultVm.refinementSummary.newVisualObservations.map((item, idx) => (
                      <View key={`newv-${idx}`} style={styles.bulletRow}>
                        <View style={[styles.bulletDot, { backgroundColor: COLORS.primary }]} />
                        <Text style={styles.bulletText}>{item}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {resultVm.refinementSummary.submittedFollowUpAnswers.length > 0 ? (
                  <View style={styles.confidenceBlock}>
                    <Text style={styles.subGroupHeading}>Your Follow-Up Answers Used</Text>
                    {resultVm.refinementSummary.submittedFollowUpAnswers.map((item, idx) => (
                      <View key={`ans-${idx}`} style={styles.causeItemCard}>
                        <Text style={styles.evidenceGapText}>{item.question}</Text>
                        <Text style={styles.bulletText}>{item.answer}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {resultVm.mismatchNotice ? (
              <View style={styles.mismatchCard}>
                <View style={styles.resultHeader}>
                  <View style={[styles.resultIconWrap, { backgroundColor: '#FEE2E2' }]}>
                    <Ionicons name="swap-horizontal-outline" size={18} color="#B91C1C" />
                  </View>
                  <Text style={styles.mismatchTitle}>{resultVm.mismatchNotice.title}</Text>
                </View>
                <Text style={styles.mismatchText}>{resultVm.mismatchNotice.message}</Text>
              </View>
            ) : null}

            {/* 2. Evidence Sections */}
            {resultVm.photosAnalyzedCount > 0 ? (
              <ResultBulletSection
                title="Visual Observations"
                subtitle="Directly observed from uploaded photos"
                icon="eye-outline"
                iconColor={COLORS.primary}
                items={resultVm.visualObservations}
                emptyLabel="No distinct exterior defects observed in the uploaded photos."
              />
            ) : null}

            {resultVm.audioAnalyzed ? (
              <ResultBulletSection
                title="Audio Observations"
                subtitle="Sound characteristics detected in audio clip"
                icon="volume-high-outline"
                iconColor={COLORS.cyan}
                items={resultVm.audioObservations}
                emptyLabel="No abnormal appliance sound patterns isolated from the audio clip."
              />
            ) : null}

            {!resultVm.isUnrelated ? (
              <>
                <ResultBulletSection
                  title="Reported Symptoms"
                  subtitle="User-provided operating symptoms"
                  icon="list-outline"
                  iconColor={COLORS.slate}
                  items={resultVm.reportedSymptoms}
                  emptyLabel="No symptoms reported by user."
                />

                {/* 3. Possible Causes */}
                <View style={styles.resultCard}>
                  <View style={styles.confidenceHeaderRow}>
                    <View style={styles.resultHeader}>
                      <View
                        style={[styles.resultIconWrap, { backgroundColor: COLORS.warningTint }]}
                      >
                        <Ionicons name="help-circle-outline" size={17} color="#B45309" />
                      </View>
                      <View style={styles.headerTextCol}>
                        <Text style={styles.resultTitle}>Possible Causes</Text>
                        <Text style={styles.resultSubtitle}>
                          Unverified possibilities — requires physical verification
                        </Text>
                      </View>
                    </View>
                  </View>

                  {resultVm.possibleCauses.length > 0 ? (
                    <View style={styles.causesStack}>
                      {resultVm.possibleCauses.map((cause, idx) => (
                        <View key={`cause-${idx}`} style={styles.causeItemCard}>
                          <Text style={styles.causeTitle}>{cause.title}</Text>
                          <View style={styles.basisBadge}>
                            <Text style={styles.basisBadgeText}>{cause.basisLabel}</Text>
                          </View>
                          <Text style={styles.causeExplanation}>{cause.explanation}</Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.emptySectionText}>
                      No specific candidate cause could be narrowed without additional views or inspection.
                    </Text>
                  )}
                </View>
              </>
            ) : null}

            {/* 4. Safety Recommendations & Repair Priority */}
            <View
              style={[
                styles.safetyCard,
                resultVm.safety.escalated && styles.safetyCardCritical,
              ]}
            >
              <View style={styles.resultHeader}>
                <View
                  style={[
                    styles.resultIconWrap,
                    {
                      backgroundColor: resultVm.safety.escalated ? '#FEE2E2' : '#FEF3C7',
                    },
                  ]}
                >
                  <Ionicons
                    name={resultVm.safety.escalated ? 'flash-outline' : 'warning-outline'}
                    size={17}
                    color={resultVm.safety.escalated ? '#B91C1C' : '#B45309'}
                  />
                </View>
                <Text
                  style={[
                    styles.safetyTitle,
                    resultVm.safety.escalated && { color: '#991B1B' },
                  ]}
                >
                  Safety Recommendations
                </Text>
              </View>

              <View style={styles.metaPillsRow}>
                <View style={[styles.metaPill, resultVm.safety.escalated && styles.riskHighPill]}>
                  <Text
                    style={[
                      styles.metaPillText,
                      resultVm.safety.escalated && styles.riskHighPillText,
                    ]}
                  >
                    {resultVm.safety.severity.toUpperCase()} RISK
                  </Text>
                </View>
                {!resultVm.isUnrelated ? (
                  <View
                    style={[
                      styles.metaPill,
                      (resultVm.safety.repairUrgency === 'urgent' ||
                        resultVm.safety.repairUrgency === 'high') &&
                        styles.priorityHighPill,
                    ]}
                  >
                    <Text
                      style={[
                        styles.metaPillText,
                        (resultVm.safety.repairUrgency === 'urgent' ||
                          resultVm.safety.repairUrgency === 'high') &&
                          styles.priorityHighPillText,
                      ]}
                    >
                      {resultVm.safety.repairUrgency.toUpperCase()} PRIORITY
                    </Text>
                  </View>
                ) : null}
              </View>

              {resultVm.safety.escalated ? (
                <View style={styles.escalationCallout}>
                  <Text style={styles.escalationCalloutText}>
                    Safety Escalation: Unplug or switch off power at the breaker if safe and do not operate the appliance until inspected by a qualified technician.
                  </Text>
                </View>
              ) : null}

              {resultVm.safety.summary ? (
                <Text
                  style={[
                    styles.safetyText,
                    resultVm.safety.escalated && { color: '#7F1D1D' },
                  ]}
                >
                  {resultVm.safety.summary}
                </Text>
              ) : null}

              {resultVm.safety.warnings.length > 0 ? (
                <View style={styles.bulletList}>
                  {resultVm.safety.warnings.map((warning, idx) => (
                    <View key={`warn-${idx}`} style={styles.bulletRow}>
                      <View
                        style={[
                          styles.bulletDot,
                          {
                            backgroundColor: resultVm.safety.escalated ? '#B91C1C' : '#B45309',
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.safetyText,
                          resultVm.safety.escalated && { color: '#7F1D1D' },
                        ]}
                      >
                        {warning}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {resultVm.safety.nextSteps.length > 0 ? (
                <View style={styles.nextStepsBox}>
                  <Text style={styles.subGroupHeading}>Recommended Next Steps</Text>
                  <View style={styles.bulletList}>
                    {resultVm.safety.nextSteps.map((step, idx) => (
                      <View key={`step-${idx}`} style={styles.bulletRow}>
                        <Ionicons
                          name="checkmark-done-outline"
                          size={15}
                          color="#047857"
                          style={{ marginTop: 2 }}
                        />
                        <Text style={styles.bulletText}>{step}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>

            {/* 5. AI Confidence & Limitations */}
            <View style={styles.resultCard}>
              <View style={styles.confidenceHeaderRow}>
                <View style={styles.resultHeader}>
                  <View style={[styles.resultIconWrap, { backgroundColor: COLORS.surfaceSubtle }]}>
                    <Ionicons name="shield-checkmark-outline" size={17} color={COLORS.slate} />
                  </View>
                  <Text style={styles.resultTitle}>AI Confidence &amp; Limitations</Text>
                </View>
                <View style={styles.confidenceBadge}>
                  <Text style={styles.confidenceBadgeText}>
                    {resultVm.confidence.level.toUpperCase()} CONFIDENCE
                  </Text>
                </View>
              </View>

              <Text style={styles.bulletText}>{resultVm.confidence.summary}</Text>
              <Text style={styles.disclaimerNote}>{resultVm.confidence.disclaimer}</Text>

              <View style={styles.confidenceBlock}>
                <Text style={styles.subGroupHeading}>Evidence Supporting Assessment</Text>
                {resultVm.confidence.supportingEvidence.map((item, idx) => (
                  <View key={`sup-${idx}`} style={styles.bulletRow}>
                    <View style={[styles.bulletDot, { backgroundColor: '#059669' }]} />
                    <Text style={styles.bulletText}>{item}</Text>
                  </View>
                ))}
              </View>

              {resultVm.confidence.couldNotVerify.length > 0 ? (
                <View style={styles.confidenceBlock}>
                  <Text style={styles.subGroupHeading}>What Could Not Be Verified</Text>
                  {resultVm.confidence.couldNotVerify.map((limitation, idx) => (
                    <View key={`lim-${idx}`} style={styles.bulletRow}>
                      <View style={[styles.bulletDot, { backgroundColor: COLORS.muted }]} />
                      <Text style={styles.limitationText}>{limitation}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {resultVm.confidence.additionalInfoNeeded.length > 0 ? (
                <View style={styles.confidenceBlock}>
                  <Text style={styles.subGroupHeading}>Additional Information Needed</Text>
                  {resultVm.confidence.additionalInfoNeeded.map((detail, idx) => (
                    <View key={`need-${idx}`} style={styles.bulletRow}>
                      <View style={[styles.bulletDot, { backgroundColor: COLORS.cyan }]} />
                      <Text style={styles.limitationText}>{detail}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            {/* 6. Interactive Additional Information Needed (Q&A Only) */}
            {resultVm.followUpQuestions.length > 0 ? (
              <View style={styles.resultCard}>
                <View style={styles.resultHeader}>
                  <View style={[styles.resultIconWrap, { backgroundColor: COLORS.cyanTint }]}>
                    <Ionicons name="chatbox-ellipses-outline" size={17} color={COLORS.cyan} />
                  </View>
                  <View style={styles.headerTextCol}>
                    <Text style={styles.resultTitle}>Additional Information Needed</Text>
                    <Text style={styles.resultSubtitle}>
                      Optional • Answer the questions below to refine your diagnosis
                    </Text>
                  </View>
                </View>

                <View style={styles.causesStack}>
                  {resultVm.followUpQuestions.map((q, idx) => {
                    const qSpec = classifyFollowUpQuestion(q);
                    const currentAnswer = session.followUpAnswers[q] || '';
                    return (
                      <View key={`fq-${idx}`} style={styles.followUpItemCard}>
                        <View style={styles.bulletRow}>
                          <Text style={styles.questionNum}>{idx + 1}.</Text>
                          <Text style={styles.followUpQuestionText}>{q}</Text>
                        </View>

                        {qSpec.quickOptions.length > 0 ? (
                          <View style={styles.metaPillsRow}>
                            {qSpec.quickOptions.map((option) => {
                              const selected = currentAnswer.trim() === option;
                              return (
                                <Pressable
                                  key={`${idx}-${option}`}
                                  onPress={() => handleSelectQuickOption(q, option)}
                                  disabled={submittingFollowUp}
                                  style={[
                                    styles.quickOptionChip,
                                    selected && styles.quickOptionChipSelected,
                                  ]}
                                >
                                  <Ionicons
                                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                                    size={14}
                                    color={selected ? '#FFFFFF' : COLORS.slate}
                                  />
                                  <Text
                                    style={[
                                      styles.quickOptionText,
                                      selected && styles.quickOptionTextSelected,
                                    ]}
                                  >
                                    {option}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        ) : null}

                        <TextInput
                          value={currentAnswer}
                          onChangeText={(val) => handleChangeAnswerText(q, val)}
                          placeholder={qSpec.placeholder}
                          placeholderTextColor="#94A3B8"
                          multiline
                          maxLength={500}
                          editable={!submittingFollowUp}
                          style={styles.followUpInput}
                        />
                      </View>
                    );
                  })}
                </View>

                {session.followUpStatusMessage?.tone === 'error' ? (
                  <View style={styles.errorCard}>
                    <View style={styles.errorBoxRow}>
                      <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                      <Text style={styles.errorText}>{session.followUpStatusMessage.text}</Text>
                    </View>
                  </View>
                ) : null}

                <Pressable
                  onPress={() => void handleSubmitFollowUp()}
                  disabled={submittingFollowUp}
                  style={({ pressed }) => [
                    styles.analyzeBtn,
                    submittingFollowUp && styles.disabledBtn,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  {submittingFollowUp ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="send-outline" size={18} color="#FFFFFF" />
                  )}
                  <Text style={styles.primaryBtnText}>
                    {submittingFollowUp
                      ? 'TechCare AI is updating diagnosis...'
                      : 'Submit Answers & Re-analyze'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {/* 7. Optional Expandable Technical Details */}
            {resultVm.technicalDetails.hasAnyDetails ? (
              <View style={styles.resultCard}>
                <Pressable
                  onPress={() => setShowTechnicalDetails((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.expandHeaderBtn,
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <View style={[styles.resultHeader, styles.headerTextCol]}>
                    <View style={[styles.resultIconWrap, { backgroundColor: COLORS.primaryLight }]}>
                      <Ionicons name="layers-outline" size={17} color={COLORS.primary} />
                    </View>
                    <View style={styles.headerTextCol}>
                      <Text style={styles.resultTitle}>Technical Details</Text>
                      <Text style={styles.resultSubtitle}>
                        Optional • Recognized components &amp; evidence mapping
                      </Text>
                    </View>
                  </View>
                  <Ionicons
                    name={showTechnicalDetails ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={COLORS.slate}
                  />
                </Pressable>

                {showTechnicalDetails ? (
                  <View style={styles.expandBody}>
                    {resultVm.technicalDetails.identifiedComponents.length > 0 ? (
                      <View style={styles.confidenceBlock}>
                        <Text style={styles.subGroupHeading}>Recognized Components</Text>
                        <View style={styles.metaPillsRow}>
                          {resultVm.technicalDetails.identifiedComponents.map((comp, idx) => (
                            <View key={`comp-${idx}`} style={styles.metaPill}>
                              <Text style={styles.metaPillText}>{comp}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ) : null}

                    {resultVm.technicalDetails.evidenceBreakdown.length > 0 ? (
                      <View style={styles.confidenceBlock}>
                        <Text style={styles.subGroupHeading}>Evidence vs. Gaps Mapping</Text>
                        {resultVm.technicalDetails.evidenceBreakdown.map((entry, idx) => (
                          <View key={`ev-${idx}`} style={styles.evidenceBox}>
                            <Text style={styles.evidenceFaultTitle}>{entry.faultTitle}</Text>
                            {entry.visual.length > 0 ? (
                              <Text style={styles.evidenceSubText}>
                                Visual: {entry.visual.join('; ')}
                              </Text>
                            ) : null}
                            {entry.audio.length > 0 ? (
                              <Text style={styles.evidenceSubText}>
                                Audio: {entry.audio.join('; ')}
                              </Text>
                            ) : null}
                            {entry.symptoms.length > 0 ? (
                              <Text style={styles.evidenceSubText}>
                                Symptoms: {entry.symptoms.join('; ')}
                              </Text>
                            ) : null}
                            {entry.gaps.length > 0 ? (
                              <Text style={styles.evidenceGapText}>
                                Unverified gaps: {entry.gaps.join('; ')}
                              </Text>
                            ) : null}
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* 8. Raise Ticket + Back to Dashboard CTA */}
            {!resultVm.isUnrelated ? (
              <Pressable
                onPress={openRaiseComplaintFromAnalysis}
                disabled={submittingFollowUp}
                style={({ pressed }) => [
                  styles.analyzeBtn,
                  submittingFollowUp && styles.disabledBtn,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Ionicons name="ticket-outline" size={18} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Raise Complaint Ticket from Analysis</Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={navigateToDashboard}
              disabled={submittingFollowUp}
              style={({ pressed }) => [
                styles.dashboardBtn,
                submittingFollowUp && styles.disabledBtn,
                pressed && { opacity: 0.9 },
              ]}
            >
              <Ionicons name="grid-outline" size={18} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Back to Dashboard</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.navy,
  },
  headerSub: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  emptyReportContainer: {
    flex: 1,
    padding: 16,
    justifyContent: 'center',
  },
  resultsStack: {
    width: '100%',
    minWidth: 0,
    gap: 12,
  },
  resultSummaryCard: {
    ...UI.card,
    ...UI.shadow,
    width: '100%',
    minWidth: 0,
    padding: 16,
    gap: 10,
    borderColor: COLORS.primaryBorder,
  },
  resultCard: {
    ...UI.card,
    ...UI.shadow,
    width: '100%',
    minWidth: 0,
    padding: 16,
    gap: 10,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
    minWidth: 0,
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  resultIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  resultTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.navy,
    flexShrink: 1,
  },
  resultSubtitle: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 1,
    flexShrink: 1,
  },
  completedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    maxWidth: '100%',
    flexShrink: 1,
  },
  completedPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#047857',
    flexShrink: 1,
  },
  refinedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    maxWidth: '100%',
    flexShrink: 1,
  },
  refinedPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.primary,
    flexShrink: 1,
  },
  techBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
    maxWidth: '100%',
    flexShrink: 1,
  },
  techBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B91C1C',
    flexShrink: 1,
  },
  detectedTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
    width: '100%',
    flexShrink: 1,
  },
  confidenceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    width: '100%',
    minWidth: 0,
  },
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    minWidth: 0,
  },
  metaPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
    maxWidth: '100%',
    flexShrink: 1,
  },
  metaPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.slate,
    textTransform: 'capitalize',
    flexShrink: 1,
  },
  overallStatusBox: {
    width: '100%',
    minWidth: 0,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  overallStatusTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '800',
  },
  overallStatusSummary: {
    fontSize: 13,
    lineHeight: 18.5,
    fontWeight: '500',
  },
  followUpSuccessBanner: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  followUpSuccessText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: '#065F46',
  },
  mismatchCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 18,
    padding: 16,
    gap: 8,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  mismatchTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '800',
    color: '#991B1B',
  },
  mismatchText: {
    fontSize: 13.5,
    lineHeight: 19,
    color: '#7F1D1D',
    fontWeight: '500',
  },
  bulletList: {
    gap: 7,
    width: '100%',
    minWidth: 0,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    width: '100%',
    minWidth: 0,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
    marginTop: 6,
    flexShrink: 0,
  },
  bulletText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.slate,
  },
  emptySectionText: {
    fontSize: 13,
    color: COLORS.muted,
    fontStyle: 'italic',
  },
  causesStack: {
    gap: 9,
    width: '100%',
    minWidth: 0,
  },
  causeItemCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 6,
  },
  causeTitle: {
    width: '100%',
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.navy,
    flexShrink: 1,
  },
  basisBadge: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  basisBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.primary,
    flexShrink: 1,
  },
  causeExplanation: {
    fontSize: 13,
    lineHeight: 18.5,
    color: COLORS.slate,
  },
  safetyCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 18,
    padding: 16,
    gap: 10,
    backgroundColor: COLORS.warningTint,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  safetyCardCritical: {
    backgroundColor: COLORS.dangerTint,
    borderColor: '#FECACA',
  },
  safetyTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#92400E',
    flexShrink: 1,
  },
  safetyText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 19,
    color: '#78350F',
    fontWeight: '500',
  },
  riskHighPill: {
    backgroundColor: COLORS.dangerTint,
  },
  riskHighPillText: {
    color: '#B91C1C',
  },
  priorityHighPill: {
    backgroundColor: COLORS.warningTint,
  },
  priorityHighPillText: {
    color: '#B45309',
  },
  escalationCallout: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 10,
  },
  escalationCalloutText: {
    fontSize: 13,
    lineHeight: 18.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  nextStepsBox: {
    width: '100%',
    minWidth: 0,
    borderTopWidth: 1,
    borderTopColor: 'rgba(180, 83, 9, 0.16)',
    paddingTop: 10,
    gap: 7,
  },
  subGroupHeading: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.navy,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  confidenceBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
    maxWidth: '100%',
    flexShrink: 1,
  },
  confidenceBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
    flexShrink: 1,
  },
  disclaimerNote: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.muted,
    fontStyle: 'italic',
  },
  confidenceBlock: {
    width: '100%',
    minWidth: 0,
    gap: 6,
    paddingTop: 4,
  },
  limitationText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.muted,
  },
  questionNum: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.primary,
    width: 18,
    flexShrink: 0,
  },
  followUpQuestionText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.navy,
    fontWeight: '600',
  },
  followUpItemCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
  },
  quickOptionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: '100%',
  },
  quickOptionChipSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  quickOptionText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slate,
  },
  quickOptionTextSelected: {
    color: '#FFFFFF',
  },
  followUpInput: {
    width: '100%',
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 13,
    color: COLORS.navy,
  },
  followUpPhotoBox: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
  },
  followUpPhotoPreviewRow: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 8,
  },
  followUpPhotoThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: UI.midnightBg,
    flexShrink: 0,
  },
  multiPhotoName: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.navy,
  },
  photoRemoveIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.dangerTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioButtonsRow: {
    marginTop: 4,
    flexDirection: 'row',
    gap: 10,
  },
  audioActionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  audioActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
  },
  errorCard: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorBoxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: '#991B1B',
    fontWeight: '600',
  },
  analyzeBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: UI.midnightBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dashboardBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  expandHeaderBtn: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  expandBody: {
    width: '100%',
    minWidth: 0,
    gap: 12,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  evidenceBox: {
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 4,
  },
  evidenceFaultTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.navy,
  },
  evidenceSubText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.slate,
  },
  evidenceGapText: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.muted,
    fontStyle: 'italic',
  },
});
