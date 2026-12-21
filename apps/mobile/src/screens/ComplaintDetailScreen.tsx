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
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  COLORS,
  RESOLVEAI_APPLIANCES,
  type ComplaintMessageItem,
  type ComplaintRecord,
  type ComplaintStatus,
} from '@fixora/shared';
import { useAuth } from '@/context/AuthContext';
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

const STATUS_STYLE: Record<ComplaintStatus, { bg: string; text: string; border: string }> = {
  Open: { bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  'In Progress': { bg: '#ECFEFF', text: '#0E7490', border: '#A5F3FC' },
  Escalated: { bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  Resolved: { bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' },
};

function getApplianceTitle(type: string): string {
  return (
    RESOLVEAI_APPLIANCES.find((a) => a.id === type)?.label ||
    type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function ComplaintDetailScreen({ navigation, route }: Props) {
  const { complaintId } = route.params;
  const { token } = useAuth();

  const [complaint, setComplaint] = useState<ComplaintRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [showTrace, setShowTrace] = useState(true);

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
      try {
        const res = await listAvailableTechniciansApi(
          token,
          complaint.applianceType,
          complaint.brand
        );
        setAvailableTechs(res.technicians);
        if (res.technicians.length > 0) {
          setSelectedTechUserId(res.technicians[0].userId);
        }
      } catch {
        setAvailableTechs([]);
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

  const pill = complaint
    ? STATUS_STYLE[complaint.status] || STATUS_STYLE.Open
    : STATUS_STYLE.Open;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
        </Pressable>
        <View style={styles.flex}>
          <Text style={styles.headerTitle}>
            {complaint ? complaint.ticketCode : 'Complaint Ticket'}
          </Text>
          <Text style={styles.headerSub}>ResolveAI Ticket Tracking &amp; Resolution</Text>
        </View>
        <Pressable onPress={() => loadTicket(true)} hitSlop={8}>
          <Ionicons name="refresh" size={20} color={COLORS.primary} />
        </Pressable>
      </View>

      {loading && !complaint ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading complaint ticket...</Text>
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
                <Ionicons name="checkmark-circle" size={18} color="#047857" />
                <Text style={styles.bannerText}>{banner}</Text>
              </View>
            ) : null}

            {/* Summary Header Card */}
            <View style={styles.card}>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: pill.bg, borderColor: pill.border },
                  ]}
                >
                  <Text style={[styles.statusText, { color: pill.text }]}>
                    {complaint.status}
                  </Text>
                </View>

                <View style={styles.priorityPill}>
                  <Text style={styles.priorityText}>
                    {complaint.priority.toUpperCase()} PRIORITY
                  </Text>
                </View>

                {complaint.repeatCount >= 2 ? (
                  <View style={styles.repeatPill}>
                    <Text style={styles.repeatText}>Repeat ×{complaint.repeatCount}</Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.applianceHeading}>
                {complaint.brand ? `${complaint.brand} ` : ''}
                {getApplianceTitle(complaint.applianceType)}
                {complaint.model ? ` (${complaint.model})` : ''}
              </Text>
              <Text style={styles.issueText}>{complaint.issueSummary}</Text>
              <Text style={styles.metaText}>
                Category: {complaint.complaintCategory}
              </Text>
            </View>

            {/* Safety Warnings */}
            {complaint.safetyWarnings?.length > 0 ? (
              <View style={styles.safetyCard}>
                <View style={styles.rowIcon}>
                  <Ionicons name="warning" size={18} color="#B91C1C" />
                  <Text style={styles.safetyTitle}>
                    Safety Advisory ({complaint.safetyRisk.toUpperCase()} Risk)
                  </Text>
                </View>
                {complaint.safetyWarnings.map((w, idx) => (
                  <Text key={idx} style={styles.safetyBody}>
                    • {w}
                  </Text>
                ))}
              </View>
            ) : null}

            {/* Escalation Notice */}
            {complaint.status === 'Escalated' && complaint.escalatedReason ? (
              <View style={styles.escalationCard}>
                <Text style={styles.escalationTitle}>Escalated to Support Operations</Text>
                <Text style={styles.escalationBody}>{complaint.escalatedReason}</Text>
              </View>
            ) : null}

            {/* AI Solution */}
            {complaint.aiSolutionSummary ? (
              <View style={styles.card}>
                <View style={styles.rowIcon}>
                  <Ionicons name="sparkles" size={17} color={COLORS.primary} />
                  <Text style={styles.sectionHeading}>ResolveAI Suggested Solution</Text>
                </View>
                <Text style={styles.solutionBody}>{complaint.aiSolutionSummary}</Text>
              </View>
            ) : null}

            {/* Customer Resolution Confirmation */}
            {complaint.status !== 'Resolved' ? (
              <View style={styles.confirmCard}>
                <Text style={styles.sectionHeading}>Did this resolve your complaint?</Text>
                <Text style={styles.confirmSub}>
                  Tickets are marked Resolved only after you confirm the problem is fixed.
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
                  <Pressable
                    onPress={() => handleConfirm(false)}
                    disabled={confirming}
                    style={[styles.confirmNoBtn, confirming && styles.disabledBtn]}
                  >
                    <Ionicons name="arrow-up-circle-outline" size={16} color="#B45309" />
                    <Text style={styles.confirmNoText}>Escalate Issue</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Technician Booking Section */}
            {complaint.status !== 'Resolved' ? (
              <View style={styles.card}>
                <View style={styles.traceHeader}>
                  <View style={styles.rowIcon}>
                    <Ionicons name="construct-outline" size={17} color="#0F766E" />
                    <Text style={styles.sectionHeading}>Technician Service</Text>
                  </View>
                  <Pressable onPress={handleToggleBookingDrawer} style={styles.bookToggleBtn}>
                    <Text style={styles.bookToggleText}>
                      {showBookingDrawer ? 'Close' : 'Book Technician'}
                    </Text>
                  </Pressable>
                </View>

                {latestBooking ? (
                  <View style={styles.bookingStatusCard}>
                    <Text style={styles.bookingStatusCode}>
                      {latestBooking.bookingCode} • {latestBooking.status}
                    </Text>
                    <Text style={styles.bookingStatusMeta}>
                      Technician: {latestBooking.technicianName || 'Assigned'} (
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
                ) : null}

                {showBookingDrawer ? (
                  availableTechs.length === 0 ? (
                    <Text style={styles.metaText}>
                      No available technicians registered for this appliance yet.
                    </Text>
                  ) : (
                    <View style={styles.bookingForm}>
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
                            <Text style={styles.techOptionName}>{tech.fullName}</Text>
                            <Text style={styles.techOptionMeta}>
                              {tech.serviceArea} • {tech.brandExpertise.join(', ') || 'Multi-brand'}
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

            {/* Retrieved Manual Citations */}
            {complaint.ragSources?.length > 0 ? (
              <View style={styles.card}>
                <View style={styles.rowIcon}>
                  <Ionicons name="book-outline" size={17} color={COLORS.primary} />
                  <Text style={styles.sectionHeading}>Knowledge Base Sources Used</Text>
                </View>
                {complaint.ragSources.map((src, idx) => (
                  <View key={`${src.docSlug}-${idx}`} style={styles.sourceItem}>
                    <Text style={styles.sourceTitle}>{src.title}</Text>
                    <Text style={styles.sourceMeta}>
                      {src.brand} • {src.category}
                    </Text>
                    <Text style={styles.sourceSnippet}>{src.snippet}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* LangGraph 5-Agent Trace */}
            {complaint.agentTrace?.length > 0 ? (
              <View style={styles.card}>
                <Pressable
                  onPress={() => setShowTrace((p) => !p)}
                  style={styles.traceHeader}
                >
                  <View style={styles.rowIcon}>
                    <Ionicons name="git-branch-outline" size={17} color={COLORS.primary} />
                    <Text style={styles.sectionHeading}>5-Agent LangGraph Workflow Trace</Text>
                  </View>
                  <Ionicons
                    name={showTrace ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={COLORS.muted}
                  />
                </Pressable>
                {showTrace
                  ? complaint.agentTrace.map((t, i) => (
                      <View key={i} style={styles.traceStep}>
                        <Text style={styles.traceAgent}>{t.agent}</Text>
                        <Text style={styles.traceSummary}>{t.summary}</Text>
                      </View>
                    ))
                  : null}
              </View>
            ) : null}

            {/* Conversation History & Follow-up */}
            <View style={styles.card}>
              <View style={styles.rowIcon}>
                <Ionicons name="chatbubbles-outline" size={17} color={COLORS.primary} />
                <Text style={styles.sectionHeading}>Ticket Conversation</Text>
              </View>

              {(complaint.messages || []).map((msg: ComplaintMessageItem) => (
                <View
                  key={msg.id}
                  style={[
                    styles.msgBubble,
                    msg.senderType === 'customer' ? styles.msgCustomer : styles.msgAgent,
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
                    ]}
                  >
                    {msg.messageText}
                  </Text>
                </View>
              ))}

              {complaint.status !== 'Resolved' ? (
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
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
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
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: COLORS.navy },
  headerSub: { fontSize: 11.5, color: COLORS.muted },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 10, fontSize: 13, color: COLORS.muted },
  scrollContent: { padding: 16, paddingBottom: 34, gap: 12 },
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
  bannerText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#047857' },
  card: { ...UI.card, ...UI.shadow, padding: 16, gap: 8 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusText: { fontSize: 11.5, fontWeight: '800' },
  priorityPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
  },
  priorityText: { fontSize: 10.5, fontWeight: '700', color: COLORS.slate },
  repeatPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#F3E8FF',
  },
  repeatText: { fontSize: 10.5, fontWeight: '800', color: '#6B21A8' },
  applianceHeading: { fontSize: 17, fontWeight: '800', color: COLORS.navy, marginTop: 2 },
  issueText: { fontSize: 13.5, lineHeight: 19, color: COLORS.slate, fontWeight: '600' },
  metaText: { fontSize: 12, color: COLORS.muted },
  rowIcon: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionHeading: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  safetyCard: {
    borderRadius: 14,
    padding: 14,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 6,
  },
  safetyTitle: { fontSize: 13.5, fontWeight: '800', color: '#991B1B' },
  safetyBody: { fontSize: 12.5, lineHeight: 18, color: '#B91C1C' },
  escalationCard: {
    borderRadius: 14,
    padding: 14,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: 4,
  },
  escalationTitle: { fontSize: 13, fontWeight: '800', color: '#92400E' },
  escalationBody: { fontSize: 12.5, color: '#B45309' },
  solutionBody: { fontSize: 13, lineHeight: 20, color: COLORS.navy },
  confirmCard: {
    ...UI.card,
    ...UI.shadow,
    padding: 16,
    gap: 8,
    backgroundColor: '#F8FAFC',
  },
  confirmSub: { fontSize: 12, color: COLORS.muted },
  confirmInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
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
    backgroundColor: '#059669',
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
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmNoText: { fontSize: 12.5, fontWeight: '800', color: '#B45309' },
  sourceItem: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 3,
  },
  sourceTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  sourceMeta: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  sourceSnippet: { fontSize: 11.5, lineHeight: 16, color: COLORS.slate },
  traceHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  traceStep: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.primaryLight,
    paddingLeft: 10,
    paddingVertical: 3,
  },
  traceAgent: { fontSize: 12, fontWeight: '800', color: COLORS.navy },
  traceSummary: { fontSize: 11.5, color: COLORS.slate, marginTop: 1 },
  msgBubble: { padding: 11, borderRadius: 12, gap: 3 },
  msgCustomer: { backgroundColor: COLORS.primary, marginLeft: 24 },
  msgAgent: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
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
    backgroundColor: COLORS.background,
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
  bookingStatusCode: { fontSize: 12, fontWeight: '800', color: '#0F766E' },
  bookingStatusMeta: { fontSize: 11.5, color: COLORS.slate },
  bookingForm: { gap: 8, marginTop: 4 },
  techOptionCard: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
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
