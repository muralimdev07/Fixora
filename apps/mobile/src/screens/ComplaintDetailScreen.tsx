import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  COLORS,
  RESOLVEAI_APPLIANCES,
  formatCompactAgentTrace,
  formatCustomerCategoryLabel,
  formatTicketConversationMessages,
  parseSolutionSummary,
  sanitizeCustomerFacingText,
  type ComplaintRecord,
  type ComplaintStatus,
} from '@fixora/shared';
import { useAuth } from '@/context/AuthContext';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import {
  confirmMobileResolutionApi,
  createMobileBookingApi,
  getMobileComplaintApi,
  listAvailableTechniciansApi,
  sendMobileComplaintFollowupApi,
  type MobileTechnicianProfile,
} from '@/lib/api';
import type { CustomerRootStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<CustomerRootStackParamList, 'ComplaintDetail'>;

const STATUS_STYLE: Record<
  ComplaintStatus,
  { bg: string; text: string; border: string; label: string }
> = {
  Open: { bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE', label: 'Open Ticket' },
  Assigned: { bg: '#EEF2FF', text: '#4338CA', border: '#C7D2FE', label: 'Technician Assigned' },
  'In Progress': { bg: '#ECFEFF', text: '#0E7490', border: '#A5F3FC', label: 'In Progress' },
  'Awaiting Customer Confirmation': {
    bg: '#EFF6FF',
    text: '#0369A1',
    border: '#BAE6FD',
    label: 'Awaiting Confirmation',
  },
  Escalated: {
    bg: '#FFEDD5',
    text: '#C2410C',
    border: '#FDBA74',
    label: 'Escalated for Inspection',
  },
  Resolved: { bg: '#DCFCE7', text: '#15803D', border: '#86EFAC', label: 'Resolved' },
  Closed: { bg: '#F1F5F9', text: '#475569', border: '#CBD5E1', label: 'Closed' },
};

const SAFETY_STYLE: Record<string, { bg: string; text: string; border: string; label: string; iconColor: string }> = {
  low: {
    bg: '#DCFCE7',
    text: '#15803D',
    border: '#86EFAC',
    label: 'Low Risk',
    iconColor: '#16A34A',
  },
  moderate: {
    bg: '#FEF3C7',
    text: '#B45309',
    border: '#FCD34D',
    label: 'Moderate Risk',
    iconColor: '#D97706',
  },
  high: {
    bg: '#FEE2E2',
    text: '#B91C1C',
    border: '#FCA5A5',
    label: 'High Risk',
    iconColor: '#DC2626',
  },
  critical: {
    bg: '#FEE2E2',
    text: '#991B1B',
    border: '#F87171',
    label: 'Critical Risk',
    iconColor: '#B91C1C',
  },
};

const FRIENDLY_AGENT_TITLES: Record<number, string> = {
  1: '1. Understanding Your Complaint',
  2: '2. Checking Previous Complaints',
  3: '3. Finding the Best Solution',
  4: '4. Managing Your Ticket',
  5: '5. Follow-up & Escalation',
};

function getApplianceTitle(type: string): string {
  return (
    RESOLVEAI_APPLIANCES.find((a) => a.id === type)?.label ||
    type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function getApplianceMciIcon(
  type: string
): keyof typeof MaterialCommunityIcons.glyphMap {
  switch (type) {
    case 'refrigerator':
      return 'fridge-outline';
    case 'washing_machine':
      return 'washing-machine';
    case 'air_conditioner':
      return 'air-conditioner';
    case 'microwave':
      return 'microwave';
    case 'dishwasher':
      return 'dishwasher';
    case 'water_purifier':
      return 'water-pump';
    case 'television':
      return 'television';
    default:
      return 'tools';
  }
}

function formatCategoryLabel(category?: string | null): string {
  const cleaned = String(category || 'general_issue')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return cleaned.includes('Issue') || cleaned.includes('Error') ? cleaned : `${cleaned} Issue`;
}

function getTicketStatusSubtext(complaint: ComplaintRecord): string {
  if (complaint.status === 'Escalated') {
    const safetyLow = String(complaint.safetyRisk || 'low').toLowerCase() === 'low';
    if (safetyLow) {
      return complaint.assignedQueue
        ? `Forwarded to ${complaint.assignedQueue} for technical review (no safety hazard detected).`
        : 'Forwarded to a specialist for technical inspection.';
    }
    return complaint.assignedQueue
      ? `Safety priority escalated (${complaint.assignedQueue}).`
      : 'Safety priority escalated to specialist team.';
  }
  if (complaint.status === 'Awaiting Customer Confirmation') {
    return 'Review steps & confirm below.';
  }
  if (complaint.status === 'Assigned' || complaint.latestBooking?.status === 'Accepted') {
    return 'Your technician is booked.';
  }
  if (complaint.status === 'In Progress') {
    return complaint.latestBooking?.status === 'In Service'
      ? 'Your technician is booked and servicing this issue.'
      : 'Active repair in progress.';
  }
  if (complaint.status === 'Resolved' || complaint.status === 'Closed') {
    return 'Issue confirmed resolved.';
  }
  return 'Ticket logged in TechCare AI.';
}

function getJourneyBadgeLabel(statusLabel: string, tone: 'success' | 'repeat' | 'escalated'): string {
  if (tone === 'repeat') return 'Repeat';
  if (tone === 'escalated') return 'Escalated';
  if (statusLabel.includes('FALLBACK')) return 'Fallback';
  return 'Done';
}

export function ComplaintDetailScreen({ navigation, route }: Props) {
  const { complaintId } = route.params;
  const { token } = useAuth();

  const [complaint, setComplaint] = useState<ComplaintRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [showKnowledge, setShowKnowledge] = useState(false);
  const [expandedSourceIdx, setExpandedSourceIdx] = useState<number | null>(null);
  const [expandedAgentIdx, setExpandedAgentIdx] = useState<number | null>(null);
  const [showConversation, setShowConversation] = useState(false);

  const [followup, setFollowup] = useState('');
  const [sendingFollowup, setSendingFollowup] = useState(false);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirming, setConfirming] = useState(false);

  const [latestBooking, setLatestBooking] = useState<{
    bookingCode: string;
    status: string;
    preferredDate: string | null;
    technicianName: string | null;
    serviceArea: string | null;
    technicianNotes: string | null;
  } | null>(null);
  const [showBookingDrawer, setShowBookingDrawer] = useState(false);
  const [loadingTechs, setLoadingTechs] = useState(false);
  const [techFetchError, setTechFetchError] = useState<string | null>(null);
  const [availableTechs, setAvailableTechs] = useState<MobileTechnicianProfile[]>([]);
  const [selectedTechUserId, setSelectedTechUserId] = useState<number | null>(null);
  const [preferredSlot, setPreferredSlot] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const [creatingBooking, setCreatingBooking] = useState(false);

  const loadTicket = useCallback(
    async (isRefresh = false) => {
      if (!token) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await getMobileComplaintApi(token, complaintId);
        setComplaint(res.complaint);
        setLatestBooking(res.latestBooking);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load complaint ticket.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, complaintId]
  );

  useEffect(() => {
    loadTicket(false);
  }, [loadTicket]);

  useFocusEffect(
    useCallback(() => {
      loadTicket(true);
    }, [loadTicket])
  );

  // Auto-refresh while booking request is Pending so customer sees "Your technician is booked" immediately on accept
  useEffect(() => {
    if (!token || latestBooking?.status !== 'Pending') return;
    const timer = setInterval(() => {
      getMobileComplaintApi(token, complaintId)
        .then((res) => {
          setComplaint(res.complaint);
          setLatestBooking(res.latestBooking);
        })
        .catch(() => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [token, complaintId, latestBooking?.status]);

  const handleSendFollowup = async () => {
    if (!token || !complaint || sendingFollowup || followup.trim().length < 3) return;
    setSendingFollowup(true);
    setError(null);
    setBanner(null);
    try {
      const res = await sendMobileComplaintFollowupApi(token, complaint.id, followup.trim());
      setFollowup('');
      setBanner(res.message);
      setComplaint({ ...res.ticket, messages: res.messages });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send follow-up.');
    } finally {
      setSendingFollowup(false);
    }
  };

  const handleConfirm = async (resolved: boolean) => {
    if (!token || !complaint || confirming) return;
    setConfirming(true);
    setError(null);
    setBanner(null);
    try {
      const res = await confirmMobileResolutionApi(
        token,
        complaint.id,
        resolved,
        confirmNote.trim()
      );
      setConfirmNote('');
      setBanner(res.message);
      setComplaint(res.complaint);
      if (resolved) {
        setShowBookingDrawer(false);
        setAvailableTechs([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm ticket status.');
    } finally {
      setConfirming(false);
    }
  };

  const handleToggleBookingDrawer = async () => {
    if (!token || !complaint) return;
    const nextOpen = !showBookingDrawer;
    setShowBookingDrawer(nextOpen);
    if (nextOpen) {
      setLoadingTechs(true);
      setTechFetchError(null);
      try {
        const res = await listAvailableTechniciansApi(
          token,
          complaint.applianceType,
          complaint.brand
        );
        const techs = res.technicians || [];
        setAvailableTechs(techs);
        setSelectedTechUserId(techs.length > 0 ? techs[0].userId : null);
      } catch (err) {
        setAvailableTechs([]);
        setSelectedTechUserId(null);
        setTechFetchError(
          err instanceof Error
            ? err.message
            : 'Unable to load registered technicians for this issue.'
        );
      } finally {
        setLoadingTechs(false);
      }
    }
  };

  const handleBookTechnician = async () => {
    if (!token || !complaint || !selectedTechUserId || creatingBooking) return;
    setCreatingBooking(true);
    setError(null);
    setBanner(null);
    try {
      const res = await createMobileBookingApi(token, {
        complaintId: complaint.id,
        technicianUserId: selectedTechUserId,
        preferredDate: preferredSlot.trim() || undefined,
        customerNotes: bookingNotes.trim() || undefined,
      });
      setBanner(res.message);
      setPreferredSlot('');
      setBookingNotes('');
      setShowBookingDrawer(false);
      await loadTicket(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit booking.');
    } finally {
      setCreatingBooking(false);
    }
  };

  const statusMeta = complaint
    ? STATUS_STYLE[complaint.status] || STATUS_STYLE.Open
    : STATUS_STYLE.Open;
  const safetyKey = String(complaint?.safetyRisk || 'low').toLowerCase();
  const safetyMeta = SAFETY_STYLE[safetyKey] || SAFETY_STYLE.low;
  const isTerminalTicket = complaint?.status === 'Resolved' || complaint?.status === 'Closed';
  const isEscalatedTicket =
    complaint?.status === 'Escalated' || complaint?.escalationStatus === 'escalated';
  const compactAgents = formatCompactAgentTrace(complaint?.agentTrace);
  const parsedSolution = parseSolutionSummary(complaint?.aiSolutionSummary);
  const formattedMessages = formatTicketConversationMessages(
    complaint?.messages,
    complaint?.aiSolutionSummary
  );

  const brandHeading =
    complaint?.brand && !['generic', 'other', 'unspecified'].includes(complaint.brand.toLowerCase())
      ? complaint.brand
      : 'TechCare AI';

  const problemText =
    sanitizeCustomerFacingText(
      parsedSolution.explanation ||
        complaint?.issueSummary ||
        complaint?.description ||
        'AI reviewed your reported appliance complaint.'
    );

  const solutionSteps =
    parsedSolution.steps.length > 0
      ? parsedSolution.steps
      : complaint?.escalatedReason
        ? [sanitizeCustomerFacingText(complaint.escalatedReason)]
        : [];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="arrow-back" size={20} color="#0F172A" />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerBrand}>{brandHeading}</Text>
          <Text style={styles.headerSub}>Service Support</Text>
        </View>
        <Pressable onPress={() => loadTicket(true)} style={styles.bellBtn} hitSlop={8}>
          <Ionicons name="notifications-outline" size={21} color="#0F172A" />
          {!isTerminalTicket ? <View style={styles.bellDot} /> : null}
        </Pressable>
      </View>

      {loading && !complaint ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#EA580C" />
          <Text style={styles.loadingText}>Loading AI Complaint Resolution...</Text>
        </View>
      ) : !complaint ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>{error || 'Complaint not found.'}</Text>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => loadTicket(true)} />
            }
            showsVerticalScrollIndicator={false}
          >
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {banner ? (
              <View style={styles.bannerBox}>
                <Ionicons name="checkmark-circle" size={18} color="#15803D" />
                <Text style={styles.bannerText}>{banner}</Text>
              </View>
            ) : null}

            {/* 1. Hero Banner: AI Complaint Resolution */}
            <View style={styles.heroCard}>
              <FixoraBotMascot size="sm" showOrbits={false} mood="happy" />
              <View style={styles.heroTextCol}>
                <View style={styles.heroTopLine}>
                  <Text style={styles.heroTitle}>AI Complaint Resolution</Text>
                  <View style={styles.completePill}>
                    <Ionicons name="checkmark-circle" size={13} color="#16A34A" />
                    <Text style={styles.completePillText}>Analysis Complete</Text>
                  </View>
                </View>
                <Text style={styles.heroSub}>
                  Your complaint has been analyzed by our AI agents!
                </Text>
              </View>
            </View>

            {/* 2. Complaint ID & Appliance Summary Card */}
            <View style={styles.card}>
              <View style={styles.applianceSummaryRow}>
                <View style={styles.applianceThumbBox}>
                  <MaterialCommunityIcons
                    name={getApplianceMciIcon(complaint.applianceType)}
                    size={40}
                    color="#475569"
                  />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.complaintIdCaption}>Complaint ID</Text>
                  <Text style={styles.ticketCodeHeadline}>{complaint.ticketCode}</Text>
                  <Text style={styles.applianceTitle}>
                    {complaint.brand ? `${complaint.brand} ` : ''}
                    {getApplianceTitle(complaint.applianceType)}
                    {complaint.model ? ` (${complaint.model})` : ''}
                    {' – '}
                    {formatCustomerCategoryLabel(complaint.complaintCategory)}
                  </Text>
                  <Text style={styles.dateMetaText}>
                    Filed: {new Date(complaint.createdAt).toLocaleString()}
                    {complaint.resolvedAt
                      ? ` • Resolved: ${new Date(complaint.resolvedAt).toLocaleString()}`
                      : ''}
                  </Text>
                </View>
              </View>
              {complaint.description ? (
                <Text style={styles.reportedComplaintText}>
                  Reported issue: {complaint.description}
                </Text>
              ) : null}
              {complaint.diagnosisConfidence || complaint.repeatCount >= 2 || complaint.parentTicketCode ? (
                <View style={styles.metaChipRow}>
                  {complaint.diagnosisConfidence ? (
                    <View style={styles.subtleChip}>
                      <Text style={styles.subtleChipText}>
                        Confidence: {complaint.diagnosisConfidence.toUpperCase()}
                      </Text>
                    </View>
                  ) : null}
                  {complaint.repeatCount >= 2 ? (
                    <View style={[styles.subtleChip, styles.repeatChip]}>
                      <Text style={styles.repeatChipText}>
                        Repeat ×{complaint.repeatCount}
                      </Text>
                    </View>
                  ) : null}
                  {complaint.parentTicketCode ? (
                    <View style={[styles.subtleChip, styles.repeatChip]}>
                      <Text style={styles.repeatChipText}>
                        Linked Parent: {complaint.parentTicketCode}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {complaint.agent2Summary?.relationship || complaint.parentSolutionSummary ? (
                <View style={styles.historyLinkBox}>
                  {complaint.agent2Summary?.relationship ? (
                    <Text style={styles.historyLinkTitle}>
                      Agent 2 History Recognition:{' '}
                      {complaint.agent2Summary.relationship.replace(/_/g, ' ')}
                    </Text>
                  ) : null}
                  {complaint.agent2Summary?.explanation ? (
                    <Text style={styles.historyLinkText}>
                      {complaint.agent2Summary.explanation}
                    </Text>
                  ) : null}
                  {complaint.parentTicketCode ? (
                    <Text style={styles.historyLinkText}>
                      Prior Ticket ({complaint.parentTicketCode}):{' '}
                      {complaint.parentSolutionSummary ||
                        complaint.parentIssueSummary ||
                        'No recorded prior solution'}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {complaint.visionAnalysis ? (() => {
                const va = complaint.visionAnalysis;
                const isMismatch =
                  String(va.condition_classification || '') === 'unrelated_image';
                const obs = Array.isArray(va.visible_observations)
                  ? (va.visible_observations as string[]).filter(Boolean)
                  : [];
                const components = Array.isArray(va.identified_components)
                  ? (va.identified_components as string[]).filter(Boolean)
                  : [];
                const faults = Array.isArray(va.possible_faults)
                  ? (va.possible_faults as string[]).filter(Boolean)
                  : [];

                return (
                  <View style={isMismatch ? styles.visionMismatchBox : styles.visionValidBox}>
                    <Text style={isMismatch ? styles.visionMismatchTitle : styles.visionValidTitle}>
                      {isMismatch
                        ? 'Photo Verification: Wrong / Unrelated Image Detected'
                        : `AI Vision Photo Check (${String(
                            va.appliance_type || complaint.applianceType
                          ).replace(/_/g, ' ')})`}
                    </Text>
                    {isMismatch ? (
                      <Text style={styles.visionMetaText}>
                        {String(
                          va.limitations_note ||
                            'Attached photo did not match the selected appliance and was excluded.'
                        )}
                      </Text>
                    ) : (
                      <>
                        <Text style={styles.visionMetaText}>
                          {obs.length > 0
                            ? obs.slice(0, 3).join(' • ')
                            : String(va.limitations_note || 'External photo checked.')}
                        </Text>
                        {components.length > 0 ? (
                          <Text style={styles.visionMetaText}>
                            Components: {components.slice(0, 4).join(', ')}
                          </Text>
                        ) : null}
                        {faults.length > 0 ? (
                          <Text style={styles.visionMetaText}>
                            Possible visual faults: {faults.slice(0, 3).join(' • ')}
                          </Text>
                        ) : null}
                      </>
                    )}
                  </View>
                );
              })() : null}
            </View>

            {/* 3. Problem Identified Card */}
            <View style={styles.card}>
              <View style={styles.problemRow}>
                <View style={styles.problemIconCircle}>
                  <Text style={styles.problemBang}>!</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.cardTitle}>
                    {complaint.diagnosisConfidence === 'low'
                      ? 'Preliminary Triage & Clarification'
                      : 'Problem Identified'}
                  </Text>
                  <Text style={styles.problemBody}>{problemText}</Text>
                </View>
              </View>
            </View>

            {/* 4. AI Suggested Solution / Next Guidance Card */}
            <View style={styles.solutionCard}>
              <View style={styles.solutionHeaderRow}>
                <View style={styles.rowIcon}>
                  <Ionicons name="bulb" size={20} color="#EA580C" />
                  <Text style={styles.cardTitle}>
                    {complaint.diagnosisConfidence === 'low'
                      ? 'Clarification & Next Steps'
                      : 'AI Suggested Solution'}
                  </Text>
                </View>
                <View style={styles.solutionTagPill}>
                  <Text style={styles.solutionTagText}>
                    {complaint.diagnosisConfidence === 'low'
                      ? 'Unconfirmed — Clarification / Escalation'
                      : 'AI Recommended Solution'}
                  </Text>
                </View>
              </View>

              {solutionSteps.length > 0 ? (
                <View style={styles.checkStepsList}>
                  {solutionSteps.map((stepText, idx) => (
                    <View key={idx} style={styles.checkStepRow}>
                      <Ionicons
                        name="checkmark-circle"
                        size={17}
                        color="#EA580C"
                        style={styles.checkIcon}
                      />
                      <Text style={styles.checkStepText}>{stepText}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.problemBody}>
                  {sanitizeCustomerFacingText(complaint.escalatedReason) ||
                    'Your case has been routed to a specialist technician for inspection.'}
                </Text>
              )}

              <View pointerEvents="none" style={styles.solutionWatermark}>
                <MaterialCommunityIcons
                  name={getApplianceMciIcon(complaint.applianceType)}
                  size={68}
                  color="#F97316"
                />
              </View>
            </View>

            {/* 5. Side-by-Side Safety Assessment & Ticket Status Cards */}
            <View style={styles.splitRow}>
              <View style={styles.splitCard}>
                <View style={styles.splitHeader}>
                  <Ionicons
                    name="shield-checkmark"
                    size={18}
                    color={safetyMeta.iconColor}
                  />
                  <Text style={styles.splitCardTitle}>Safety Assessment</Text>
                </View>
                <View
                  style={[
                    styles.splitPill,
                    { backgroundColor: safetyMeta.bg, borderColor: safetyMeta.border },
                  ]}
                >
                  <Text style={[styles.splitPillText, { color: safetyMeta.text }]}>
                    {safetyMeta.label}
                  </Text>
                </View>
                <Text style={styles.splitNote}>
                  {complaint.safetyWarnings?.length
                    ? complaint.safetyWarnings[0]
                    : 'No major safety concern identified.'}
                </Text>
              </View>

              <View style={styles.splitCard}>
                <View style={styles.splitHeader}>
                  <Ionicons name="ticket" size={18} color="#EA580C" />
                  <Text style={styles.splitCardTitle}>Ticket Status</Text>
                </View>
                <View
                  style={[
                    styles.splitPill,
                    { backgroundColor: statusMeta.bg, borderColor: statusMeta.border },
                  ]}
                >
                  <Text style={[styles.splitPillText, { color: statusMeta.text }]}>
                    {statusMeta.label}
                  </Text>
                </View>
                <Text style={styles.splitNote}>{getTicketStatusSubtext(complaint)}</Text>
              </View>
            </View>

            {/* Additional Safety Warnings if > 1 */}
            {complaint.safetyWarnings && complaint.safetyWarnings.length > 1 ? (
              <View style={styles.safetyAlertBox}>
                <View style={styles.rowIcon}>
                  <Ionicons name="warning" size={16} color="#B91C1C" />
                  <Text style={styles.safetyAlertTitle}>Important Safety Guidance</Text>
                </View>
                {complaint.safetyWarnings.map((w, idx) => (
                  <Text key={idx} style={styles.safetyAlertText}>
                    • {w}
                  </Text>
                ))}
              </View>
            ) : null}

            {/* 6. AI Agents Journey (5 / 5 Completed + Expandable Agent Inspector) */}
            {compactAgents.length > 0 ? (
              <View style={styles.card}>
                <View style={styles.journeyHeaderRow}>
                  <View style={styles.rowIcon}>
                    <FixoraBotMascot size="xs" showOrbits={false} mood="focused" />
                    <View style={styles.flex}>
                      <Text style={styles.cardTitle}>AI Agents Journey</Text>
                      <Text style={styles.journeySubLabel}>
                        AI Complaint Analysis – Five Agents
                      </Text>
                    </View>
                  </View>
                  <View style={styles.completePill}>
                    <Text style={styles.completePillText}>
                      {compactAgents.length} / 5 Completed
                    </Text>
                    <Ionicons name="checkmark-circle" size={13} color="#16A34A" />
                  </View>
                </View>

                <View style={styles.pipelineList}>
                  {compactAgents.map((step, idx) => {
                    const isLast = idx === compactAgents.length - 1;
                    const badgeLabel = getJourneyBadgeLabel(step.statusLabel, step.tone);
                    const friendlyTitle =
                      FRIENDLY_AGENT_TITLES[step.stepNumber] || step.title;
                    return (
                      <View key={`${step.title}-${idx}`} style={styles.pipelineRow}>
                        <View style={styles.pipelineTrack}>
                          <View
                            style={[
                              styles.pipelineDot,
                              step.tone === 'escalated'
                                ? styles.pipelineDotEscalated
                                : step.tone === 'repeat'
                                  ? styles.pipelineDotRepeat
                                  : styles.pipelineDotDone,
                            ]}
                          >
                            <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                          </View>
                          {!isLast ? <View style={styles.pipelineConnector} /> : null}
                        </View>
                        <View style={[styles.pipelineContent, isLast && { paddingBottom: 0 }]}>
                          <View style={styles.traceTopRow}>
                            <Text style={styles.traceAgent}>{friendlyTitle}</Text>
                            <View
                              style={[
                                styles.traceStatusPill,
                                step.tone === 'escalated'
                                  ? styles.traceStatusEscalated
                                  : step.tone === 'repeat'
                                    ? styles.traceStatusMatch
                                    : styles.traceStatusDone,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.traceStatusText,
                                  step.tone === 'escalated'
                                    ? { color: '#B45309' }
                                    : step.tone === 'repeat'
                                      ? { color: '#6B21A8' }
                                      : { color: '#15803D' },
                                ]}
                              >
                                {badgeLabel}
                              </Text>
                            </View>
                          </View>
                          <Text style={styles.traceSummary}>{step.explanation}</Text>
                          <Pressable
                            onPress={() =>
                              setExpandedAgentIdx((cur) => (cur === idx ? null : idx))
                            }
                            style={styles.inspectorToggle}
                          >
                            <Text style={styles.inspectorToggleText}>
                              {expandedAgentIdx === idx
                                ? 'Hide Agent Inspector'
                                : 'Inspect Agent Details'}
                            </Text>
                          </Pressable>
                          {expandedAgentIdx === idx ? (
                            <View style={styles.inspectorBox}>
                              <Text style={styles.inspectorLine}>
                                <Text style={styles.inspectorLabel}>Agent: </Text>
                                {step.title}
                              </Text>
                              <Text style={styles.inspectorLine}>
                                <Text style={styles.inspectorLabel}>Responsibility: </Text>
                                {step.responsibility}
                              </Text>
                              <Text style={styles.inspectorLine}>
                                <Text style={styles.inspectorLabel}>Operation: </Text>
                                {step.operation}
                              </Text>
                              <Text style={styles.inspectorLine}>
                                <Text style={styles.inspectorLabel}>Evidence Checked: </Text>
                                {step.evidence}
                              </Text>
                              <Text style={styles.inspectorLine}>
                                <Text style={styles.inspectorLabel}>Decision: </Text>
                                {step.decision}
                              </Text>
                              <Text style={styles.inspectorLine}>
                                <Text style={styles.inspectorLabel}>Passed to Next Agent: </Text>
                                {step.outputToNextAgent}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* 7. Customer Confirmation */}
            {!isTerminalTicket ? (
              <View style={styles.confirmCard}>
                <Text style={styles.cardTitle}>Did this resolve your complaint?</Text>
                <Text style={styles.confirmSub}>
                  {isEscalatedTicket
                    ? 'This complaint is escalated. You can request a suitable registered technician below or mark it resolved if fixed.'
                    : 'Confirm once you have tried the suggested checks or escalate to unlock technician service.'}
                </Text>
                <TextInput
                  value={confirmNote}
                  onChangeText={setConfirmNote}
                  placeholder="Optional feedback note..."
                  placeholderTextColor={COLORS.muted}
                  style={styles.confirmInput}
                />
                <View style={styles.confirmBtnRow}>
                  <Pressable
                    onPress={() => handleConfirm(true)}
                    disabled={confirming}
                    style={[styles.confirmYesBtn, confirming && styles.disabledBtn]}
                  >
                    <Ionicons name="checkmark-circle-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.confirmYesText}>Yes, Resolved</Text>
                  </Pressable>
                  {!isEscalatedTicket ? (
                    <Pressable
                      onPress={() => handleConfirm(false)}
                      disabled={confirming}
                      style={[styles.confirmNoBtn, confirming && styles.disabledBtn]}
                    >
                      <Ionicons name="arrow-up-circle-outline" size={16} color="#B45309" />
                      <Text style={styles.confirmNoText}>Escalate Issue</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* 8. Technician Service — shown ONLY after Escalation (or if a booking exists) */}
            {(!isTerminalTicket && isEscalatedTicket) || Boolean(latestBooking) ? (
              <View style={styles.card}>
                <View style={styles.traceHeader}>
                  <View style={styles.rowIcon}>
                    <Ionicons name="construct-outline" size={17} color="#0F766E" />
                    <Text style={styles.cardTitle}>Technician Service</Text>
                  </View>
                  {!isTerminalTicket && isEscalatedTicket ? (
                    <Pressable onPress={handleToggleBookingDrawer} style={styles.bookToggleBtn}>
                      <Text style={styles.bookToggleText}>
                        {showBookingDrawer ? 'Close' : 'Need Technician'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {latestBooking ? (
                  <View
                    style={[
                      styles.bookingStatusCard,
                      (latestBooking.status === 'Accepted' || latestBooking.status === 'In Service') &&
                        styles.bookingConfirmedCard,
                    ]}
                  >
                    <Text
                      style={[
                        styles.bookingStatusCode,
                        (latestBooking.status === 'Accepted' || latestBooking.status === 'In Service') &&
                          styles.bookingConfirmedTitle,
                      ]}
                    >
                      {latestBooking.status === 'Accepted'
                        ? 'Your technician is booked'
                        : latestBooking.status === 'In Service'
                          ? 'Your technician is booked • In Service'
                          : latestBooking.status === 'Pending'
                            ? 'Booking request sent — awaiting technician acceptance'
                            : latestBooking.status === 'Completed'
                              ? 'Service completed — confirm resolution above'
                              : `${latestBooking.bookingCode} • ${latestBooking.status}`}
                    </Text>
                    <Text style={styles.bookingStatusMeta}>
                      {latestBooking.bookingCode} • {latestBooking.status} • Technician:{' '}
                      {latestBooking.technicianName || 'Assigned'} (
                      {latestBooking.serviceArea || 'Service Area'})
                    </Text>
                    {latestBooking.preferredDate ? (
                      <Text style={styles.bookingStatusMeta}>
                        Slot: {latestBooking.preferredDate}
                      </Text>
                    ) : null}
                    {latestBooking.technicianNotes ? (
                      <Text style={styles.bookingStatusMeta}>
                        Update: {latestBooking.technicianNotes}
                      </Text>
                    ) : null}
                  </View>
                ) : !showBookingDrawer ? (
                  <Text style={styles.metaText}>
                    Tap Need Technician to match available specialists registered in Technician Mode for this{' '}
                    {complaint.brand ? `${complaint.brand} ` : ''}
                    {getApplianceTitle(complaint.applianceType)}.
                  </Text>
                ) : null}

                {showBookingDrawer && !isTerminalTicket && isEscalatedTicket ? (
                  loadingTechs ? (
                    <View style={styles.rowIcon}>
                      <ActivityIndicator size="small" color="#0F766E" />
                      <Text style={styles.metaText}>
                        Matching registered technicians for this issue...
                      </Text>
                    </View>
                  ) : techFetchError ? (
                    <Text style={styles.errorText}>{techFetchError}</Text>
                  ) : availableTechs.length === 0 ? (
                    <Text style={styles.metaText}>
                      No available technicians registered in Technician Mode for this appliance yet.
                    </Text>
                  ) : (
                    <View style={styles.bookingForm}>
                      <Text style={styles.bookingStatusCode}>
                        {availableTechs.length} Suitable Technician
                        {availableTechs.length > 1 ? 's' : ''} Matched
                      </Text>
                      {availableTechs.map((tech) => {
                        const selected = selectedTechUserId === tech.userId;
                        return (
                          <Pressable
                            key={tech.userId}
                            onPress={() => setSelectedTechUserId(tech.userId)}
                            style={[
                              styles.techOptionCard,
                              selected && styles.techOptionSelected,
                            ]}
                          >
                            <Text style={styles.techOptionName}>
                              {tech.fullName}
                              {tech.exactBrandMatch ? ' • Exact Brand Match' : ''}
                            </Text>
                            <Text style={styles.techOptionMeta}>
                              {tech.serviceArea}
                              {tech.phone ? ` • ${tech.phone}` : ''} •{' '}
                              {tech.brandExpertise.join(', ') || 'Multi-brand'}
                            </Text>
                          </Pressable>
                        );
                      })}
                      <TextInput
                        value={preferredSlot}
                        onChangeText={setPreferredSlot}
                        placeholder="Preferred visit slot (e.g. Tomorrow 10 AM)"
                        placeholderTextColor={COLORS.muted}
                        style={styles.confirmInput}
                      />
                      <TextInput
                        value={bookingNotes}
                        onChangeText={setBookingNotes}
                        placeholder="Address or access notes (optional)"
                        placeholderTextColor={COLORS.muted}
                        style={styles.confirmInput}
                      />
                      <Pressable
                        onPress={handleBookTechnician}
                        disabled={creatingBooking || !selectedTechUserId}
                        style={[
                          styles.bookSubmitBtn,
                          (creatingBooking || !selectedTechUserId) && styles.disabledBtn,
                        ]}
                      >
                        <Text style={styles.bookSubmitText}>
                          {creatingBooking ? 'Submitting Booking...' : 'Request Technician Visit'}
                        </Text>
                      </Pressable>
                    </View>
                  )
                ) : null}
              </View>
            ) : null}

            {/* 9. Knowledge Base Sources (Collapsible) */}
            {complaint.ragSources?.length > 0 ? (
              <View style={styles.card}>
                <Pressable
                  onPress={() => setShowKnowledge((prev) => !prev)}
                  style={styles.traceHeader}
                >
                  <View style={styles.rowIcon}>
                    <Ionicons name="book-outline" size={17} color="#EA580C" />
                    <Text style={styles.cardTitle}>
                      Knowledge Base Sources ({complaint.ragSources.length})
                    </Text>
                  </View>
                  <Ionicons
                    name={showKnowledge ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={COLORS.muted}
                  />
                </Pressable>

                {showKnowledge ? (
                  <View style={styles.collapsibleBody}>
                    {complaint.ragSources.map((src, idx) => {
                      const isExpanded = expandedSourceIdx === idx;
                      return (
                        <Pressable
                          key={`${src.docSlug}-${idx}`}
                          onPress={() =>
                            setExpandedSourceIdx((cur) => (cur === idx ? null : idx))
                          }
                          style={styles.sourceItem}
                        >
                          <View style={styles.traceHeader}>
                            <Text style={[styles.sourceTitle, styles.flex]}>{src.title}</Text>
                            <Ionicons
                              name={isExpanded ? 'chevron-up' : 'chevron-down'}
                              size={15}
                              color={COLORS.muted}
                            />
                          </View>
                          <Text style={styles.sourceMeta}>
                            {src.sourceAttribution || src.brand} • {src.category}
                          </Text>
                          {isExpanded ? (
                            <Text style={styles.sourceSnippet}>{src.snippet}</Text>
                          ) : (
                            <Text style={styles.sourceHint}>
                              Tap to view verified manual excerpt
                            </Text>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* 10. Ticket Conversation (Collapsible) */}
            <View style={styles.card}>
              <Pressable
                onPress={() => setShowConversation((prev) => !prev)}
                style={styles.traceHeader}
              >
                <View style={styles.rowIcon}>
                  <Ionicons name="chatbubbles-outline" size={17} color={COLORS.primary} />
                  <Text style={styles.cardTitle}>
                    Ticket Conversation ({formattedMessages.length})
                  </Text>
                </View>
                <Ionicons
                  name={showConversation ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={COLORS.muted}
                />
              </Pressable>

              {showConversation ? (
                <View style={styles.collapsibleBody}>
                  {formattedMessages.map((msg) => (
                    <View
                      key={msg.id}
                      style={[
                        styles.msgBubble,
                        msg.senderType === 'customer'
                          ? styles.msgCustomer
                          : msg.isSolutionReference
                            ? styles.msgReference
                            : styles.msgAgent,
                      ]}
                    >
                      <Text
                        style={[
                          styles.msgSender,
                          msg.senderType === 'customer' && { color: '#DBEAFE' },
                        ]}
                      >
                        {msg.agentName || msg.senderType.toUpperCase()}
                      </Text>
                      <Text
                        style={[
                          styles.msgText,
                          msg.senderType === 'customer' && { color: '#FFFFFF' },
                          msg.isSolutionReference && { fontStyle: 'italic', color: COLORS.slate },
                        ]}
                      >
                        {msg.displayText}
                      </Text>
                    </View>
                  ))}

                  {!isTerminalTicket ? (
                    <View style={styles.replyRow}>
                      <TextInput
                        value={followup}
                        onChangeText={setFollowup}
                        placeholder="Ask a follow-up question or update..."
                        placeholderTextColor={COLORS.muted}
                        style={styles.replyInput}
                      />
                      <Pressable
                        onPress={handleSendFollowup}
                        disabled={sendingFollowup || followup.trim().length < 3}
                        style={[
                          styles.replyBtn,
                          (sendingFollowup || followup.trim().length < 3) && styles.disabledBtn,
                        ]}
                      >
                        {sendingFollowup ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Ionicons name="send" size={16} color="#FFFFFF" />
                        )}
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F8FAFC' },
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: { alignItems: 'center' },
  headerBrand: { fontSize: 19, fontWeight: '900', color: '#0F172A', letterSpacing: -0.3 },
  headerSub: { fontSize: 11, fontWeight: '600', color: '#64748B', marginTop: -1 },
  bellBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 10, fontSize: 13, color: COLORS.muted },
  scrollContent: { padding: 14, paddingBottom: 34, gap: 11 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#B91C1C' },
  bannerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  bannerText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#15803D' },

  /* Hero AI Banner */
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    ...UI.shadow,
  },
  heroMascotWrap: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
  heroMascotAura: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMascotHead: {
    width: 48,
    height: 44,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFEDD5',
  },
  heroMascotVisor: {
    width: 34,
    height: 22,
    borderRadius: 10,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMascotEyesRow: { flexDirection: 'row', gap: 7 },
  heroMascotEye: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#F8FAFC' },
  heroTextCol: { flex: 1, gap: 4 },
  heroTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
  },
  heroTitle: { fontSize: 15.5, fontWeight: '900', color: '#0F172A' },
  heroSub: { fontSize: 12.5, lineHeight: 17, color: '#475569' },
  completePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  completePillText: { fontSize: 11, fontWeight: '800', color: '#15803D' },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 15,
    gap: 8,
    ...UI.shadow,
  },
  applianceSummaryRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  applianceThumbBox: {
    width: 68,
    height: 68,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  complaintIdCaption: { fontSize: 11.5, fontWeight: '600', color: '#64748B' },
  ticketCodeHeadline: { fontSize: 16, fontWeight: '900', color: '#0F172A', marginTop: 1 },
  applianceTitle: { fontSize: 13, fontWeight: '600', color: '#334155', marginTop: 2, lineHeight: 18 },
  metaChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  subtleChip: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
  },
  subtleChipText: { fontSize: 10.5, fontWeight: '700', color: '#475569' },
  dateMetaText: { fontSize: 11, color: '#64748B', marginTop: 3 },
  reportedComplaintText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#334155',
    backgroundColor: '#F8FAFC',
    padding: 9,
    borderRadius: 10,
  },
  historyLinkBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    gap: 3,
  },
  historyLinkTitle: { fontSize: 11.5, fontWeight: '800', color: '#6B21A8', textTransform: 'capitalize' },
  historyLinkText: { fontSize: 11.5, lineHeight: 16, color: '#4C1D95' },
  visionMismatchBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 3,
  },
  visionMismatchTitle: { fontSize: 11.5, fontWeight: '800', color: '#B91C1C' },
  visionValidBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    gap: 3,
  },
  visionValidTitle: { fontSize: 11.5, fontWeight: '800', color: '#C2410C', textTransform: 'capitalize' },
  visionMetaText: { fontSize: 11.5, lineHeight: 16, color: '#334155' },
  repeatChip: { backgroundColor: '#F3E8FF' },
  repeatChipText: { fontSize: 10.5, fontWeight: '800', color: '#6B21A8' },

  /* Problem Identified */
  problemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  problemIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F97316',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  problemBang: { fontSize: 22, fontWeight: '900', color: '#FFFFFF' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', flexShrink: 1 },
  problemBody: { fontSize: 13, lineHeight: 19, color: '#334155', marginTop: 2 },

  /* AI Suggested Solution */
  solutionCard: {
    backgroundColor: '#FFFBF5',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FED7AA',
    padding: 15,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    ...UI.shadow,
  },
  solutionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  solutionTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#FFEDD5',
  },
  solutionTagText: { fontSize: 10, fontWeight: '700', color: '#C2410C' },
  checkStepsList: { gap: 8, paddingRight: 18 },
  checkStepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  checkIcon: { marginTop: 2 },
  checkStepText: { flex: 1, fontSize: 13, lineHeight: 19, color: '#1E293B', fontWeight: '500' },
  solutionWatermark: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    opacity: 0.1,
  },

  /* Side-by-side Safety Assessment & Ticket Status */
  splitRow: { flexDirection: 'row', gap: 10 },
  splitCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
    alignItems: 'center',
    gap: 7,
    ...UI.shadow,
  },
  splitHeader: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  splitCardTitle: { fontSize: 13, fontWeight: '800', color: '#0F172A', textAlign: 'center' },
  splitPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  splitPillText: { fontSize: 11.5, fontWeight: '800', textAlign: 'center' },
  splitNote: { fontSize: 11.5, color: '#475569', textAlign: 'center', lineHeight: 16 },

  safetyAlertBox: {
    backgroundColor: '#FEF2F2',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 13,
    gap: 4,
  },
  safetyAlertTitle: { fontSize: 13, fontWeight: '800', color: '#991B1B' },
  safetyAlertText: { fontSize: 12, lineHeight: 17, color: '#B91C1C' },

  /* AI Agents Journey */
  journeyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
    marginBottom: 4,
  },
  journeyRobotIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  journeySubLabel: { fontSize: 10.5, fontWeight: '600', color: '#64748B' },
  rowIcon: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  pipelineList: { marginTop: 4 },
  pipelineRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  pipelineTrack: { alignItems: 'center', width: 22 },
  pipelineDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipelineDotDone: { backgroundColor: '#16A34A' },
  pipelineDotRepeat: { backgroundColor: '#7C3AED' },
  pipelineDotEscalated: { backgroundColor: '#D97706' },
  pipelineConnector: {
    flex: 1,
    width: 2,
    backgroundColor: '#BBF7D0',
    marginVertical: 2,
  },
  pipelineContent: { flex: 1, paddingBottom: 12, gap: 3 },
  traceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  traceAgent: { fontSize: 13, fontWeight: '800', color: '#0F172A', flex: 1 },
  traceStatusPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  traceStatusDone: { backgroundColor: '#DCFCE7' },
  traceStatusMatch: { backgroundColor: '#F3E8FF' },
  traceStatusEscalated: { backgroundColor: '#FEF3C7' },
  traceStatusText: { fontSize: 10.5, fontWeight: '800' },
  traceSummary: { fontSize: 12, color: '#475569', lineHeight: 17 },
  inspectorToggle: { alignSelf: 'flex-start', paddingVertical: 2 },
  inspectorToggleText: { fontSize: 10.5, fontWeight: '700', color: COLORS.primary },
  inspectorBox: {
    marginTop: 4,
    padding: 9,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 4,
  },
  inspectorLine: { fontSize: 11, lineHeight: 15, color: COLORS.slate },
  inspectorLabel: { fontWeight: '800', color: '#0F172A' },

  /* Remaining interactive cards */
  metaText: { fontSize: 12, color: COLORS.muted },
  collapsibleBody: { gap: 8, marginTop: 4 },
  sourceHint: { fontSize: 11, color: COLORS.muted, fontStyle: 'italic', marginTop: 2 },
  confirmCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 15,
    gap: 8,
    ...UI.shadow,
  },
  confirmSub: { fontSize: 12, color: COLORS.muted },
  confirmInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    color: COLORS.navy,
  },
  confirmBtnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  confirmYesBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#16A34A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmYesText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
  confirmNoBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFEDD5',
    borderWidth: 1,
    borderColor: '#FDBA74',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmNoText: { fontSize: 12.5, fontWeight: '800', color: '#C2410C' },
  traceHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sourceItem: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 3,
  },
  sourceTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  sourceMeta: { fontSize: 11, fontWeight: '700', color: '#EA580C' },
  sourceSnippet: { fontSize: 11.5, lineHeight: 16, color: COLORS.slate },
  msgBubble: { padding: 11, borderRadius: 12, gap: 3 },
  msgCustomer: { backgroundColor: COLORS.primary, marginLeft: 24 },
  msgAgent: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginRight: 16,
  },
  msgReference: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderStyle: 'dashed',
    marginRight: 16,
  },
  msgSender: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
  msgText: { fontSize: 12.5, lineHeight: 18, color: COLORS.navy },
  replyRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  replyInput: {
    flex: 1,
    height: 42,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    fontSize: 12.5,
    color: COLORS.navy,
  },
  replyBtn: {
    width: 44,
    height: 42,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: { opacity: 0.55 },
  bookToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: '#CCFBF1',
  },
  bookToggleText: { fontSize: 11.5, fontWeight: '800', color: '#0F766E' },
  bookingStatusCard: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    gap: 2,
  },
  bookingConfirmedCard: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  bookingStatusCode: { fontSize: 12, fontWeight: '800', color: '#0F766E' },
  bookingConfirmedTitle: { fontSize: 13.5, fontWeight: '900', color: '#047857' },
  bookingStatusMeta: { fontSize: 11.5, color: COLORS.slate },
  bookingForm: { gap: 8, marginTop: 4 },
  techOptionCard: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
  },
  techOptionSelected: { borderColor: '#0F766E', backgroundColor: '#F0FDFA' },
  techOptionName: { fontSize: 13, fontWeight: '800', color: COLORS.navy },
  techOptionMeta: { fontSize: 11.5, color: COLORS.muted, marginTop: 1 },
  bookSubmitBtn: {
    height: 44,
    borderRadius: 12,
    backgroundColor: '#0F766E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookSubmitText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
});
