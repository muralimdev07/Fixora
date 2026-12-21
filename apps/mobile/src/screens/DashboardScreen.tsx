import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  COLORS,
  RESOLVEAI_APPLIANCES,
  type ComplaintRecord,
  type ComplaintStatus,
} from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { useAuth } from '@/context/AuthContext';
import { listMobileComplaintsApi } from '@/lib/api';
import type {
  CustomerRootStackParamList,
  CustomerTabParamList,
} from '@/navigation/types';
import { UI } from '@/theme/ui';

type DashboardNavProp = CompositeNavigationProp<
  BottomTabScreenProps<CustomerTabParamList, 'Dashboard'>['navigation'],
  NativeStackNavigationProp<CustomerRootStackParamList>
>;

type Props = {
  navigation: DashboardNavProp;
};

const STATUS_BADGE: Record<ComplaintStatus, { bg: string; text: string }> = {
  Open: { bg: '#DBEAFE', text: '#1D4ED8' },
  'In Progress': { bg: '#CFFAFE', text: '#0E7490' },
  Escalated: { bg: '#FEF3C7', text: '#B45309' },
  Resolved: { bg: '#D1FAE5', text: '#047857' },
};

function applianceLabel(type: string): string {
  return (
    RESOLVEAI_APPLIANCES.find((a) => a.id === type)?.label ||
    type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function DashboardScreen({ navigation }: Props) {
  const { user, token, logout } = useAuth();
  const customerName = user?.displayName?.trim() || user?.email?.split('@')[0] || 'there';

  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadComplaints = useCallback(
    async (isRefresh = false) => {
      if (!token) {
        setLoading(false);
        return;
      }
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await listMobileComplaintsApi(token);
        setComplaints(res.complaints || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load complaints.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadComplaints(false);
  }, [loadComplaints]);

  useFocusEffect(
    useCallback(() => {
      loadComplaints(false);
    }, [loadComplaints])
  );

  const activeTickets = complaints.filter((c) => c.status !== 'Resolved');
  const escalatedTickets = complaints.filter((c) => c.status === 'Escalated');
  const resolvedTickets = complaints.filter((c) => c.status === 'Resolved');
  const recentUpdates = complaints.slice(0, 4);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <BrandLogo compact showTagline />
        <Pressable
          onPress={logout}
          hitSlop={8}
          style={({ pressed }) => [styles.logoutBtn, pressed && { opacity: 0.75 }]}
        >
          <Ionicons name="log-out-outline" size={16} color={COLORS.slate} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadComplaints(true)} />
        }
      >
        {/* Welcome & Complaint Support Hero */}
        <View style={styles.heroCard}>
          <View style={styles.heroBadge}>
            <Ionicons name="headset-outline" size={13} color={UI.midnightGlow} />
            <Text style={styles.heroBadgeText}>RESOLVEAI CUSTOMER SUPPORT</Text>
          </View>
          <Text style={styles.welcomeTitle}>Welcome, {customerName}</Text>
          <Text style={styles.welcomeSub}>
            Submit appliance queries and complaints, receive manual-backed AI troubleshooting, and track support tickets through resolution.
          </Text>

          <View style={styles.heroButtons}>
            <Pressable
              onPress={() => navigation.navigate('RaiseComplaint')}
              style={({ pressed }) => [
                styles.heroPrimaryBtn,
                pressed && { opacity: 0.9 },
              ]}
            >
              <Ionicons name="add-circle-outline" size={19} color="#FFFFFF" />
              <Text style={styles.heroPrimaryText}>Raise a Complaint</Text>
            </Pressable>

            <Pressable
              onPress={() => navigation.navigate('Assistant', { startFresh: Date.now() })}
              style={({ pressed }) => [
                styles.heroSecondaryBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={18} color="#E2E8F0" />
              <Text style={styles.heroSecondaryText}>Ask a Query</Text>
            </Pressable>
          </View>
        </View>

        {/* My Complaints / Tickets Overview Counts */}
        <View style={styles.metricsRow}>
          <Pressable
            onPress={() => navigation.navigate('History', { initialFilter: 'ALL' })}
            style={styles.metricCard}
          >
            <Text style={styles.metricValue}>{complaints.length}</Text>
            <Text style={styles.metricLabel}>My Complaints</Text>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate('History', { initialFilter: 'ACTIVE' })}
            style={styles.metricCard}
          >
            <Text style={[styles.metricValue, { color: COLORS.primary }]}>
              {activeTickets.length}
            </Text>
            <Text style={styles.metricLabel}>Active &amp; Pending</Text>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate('History', { initialFilter: 'RESOLVED' })}
            style={styles.metricCard}
          >
            <Text style={[styles.metricValue, { color: '#047857' }]}>
              {resolvedTickets.length}
            </Text>
            <Text style={styles.metricLabel}>Resolved</Text>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={16} color="#B91C1C" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* Active & Pending Tickets + Recent Complaint Updates */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Recent Complaint Updates</Text>
            <Pressable onPress={() => navigation.navigate('History', { initialFilter: 'ALL' })}>
              <Text style={styles.sectionLink}>View All ({complaints.length})</Text>
            </Pressable>
          </View>

          {loading && complaints.length === 0 ? (
            <View style={styles.loadingCard}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.loadingLabel}>Loading your support tickets...</Text>
            </View>
          ) : recentUpdates.length === 0 ? (
            <EmptyStateCard
              compact
              icon="ticket-outline"
              title="No active complaints or queries yet"
              description="Submit a washing machine, refrigerator, AC, microwave, dishwasher, or purifier issue to receive AI-guided solutions and a tracked support ticket."
              actionLabel="Raise a Complaint"
              onAction={() => navigation.navigate('RaiseComplaint')}
            />
          ) : (
            <View style={styles.ticketList}>
              {recentUpdates.map((ticket) => {
                const badge = STATUS_BADGE[ticket.status] || STATUS_BADGE.Open;
                return (
                  <Pressable
                    key={ticket.id}
                    onPress={() =>
                      navigation.navigate('ComplaintDetail', { complaintId: ticket.id })
                    }
                    style={({ pressed }) => [styles.ticketCard, pressed && { opacity: 0.88 }]}
                  >
                    <View style={styles.ticketTopRow}>
                      <Text style={styles.ticketCode}>{ticket.ticketCode}</Text>
                      <View style={styles.ticketBadges}>
                        {ticket.repeatCount >= 2 ? (
                          <View style={styles.repeatChip}>
                            <Text style={styles.repeatChipText}>Repeat ×{ticket.repeatCount}</Text>
                          </View>
                        ) : null}
                        <View style={[styles.statusChip, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.statusChipText, { color: badge.text }]}>
                            {ticket.status}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <Text style={styles.ticketAppliance}>
                      {ticket.brand ? `${ticket.brand} ` : ''}
                      {applianceLabel(ticket.applianceType)}
                      {ticket.model ? ` (${ticket.model})` : ''}
                    </Text>
                    <Text style={styles.ticketSummary} numberOfLines={2}>
                      {ticket.issueSummary}
                    </Text>

                    {ticket.aiSolutionSummary ? (
                      <View style={styles.aiPreviewRow}>
                        <Ionicons name="sparkles" size={13} color={COLORS.primary} />
                        <Text style={styles.aiPreviewText} numberOfLines={1}>
                          AI Guidance Ready • Tap to view &amp; confirm
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* Escalated / Resolved Quick Status Callout */}
        {escalatedTickets.length > 0 ? (
          <Pressable
            onPress={() => navigation.navigate('History', { initialFilter: 'ESCALATED' })}
            style={styles.escalationNotice}
          >
            <Ionicons name="arrow-up-circle" size={20} color="#B45309" />
            <View style={styles.flex}>
              <Text style={styles.escalationNoticeTitle}>
                {escalatedTickets.length} Escalated Ticket
                {escalatedTickets.length > 1 ? 's' : ''} Pending Support Review
              </Text>
              <Text style={styles.escalationNoticeSub}>
                Tap to inspect escalated complaints or share updates.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#B45309" />
          </Pressable>
        ) : null}

        {/* Secondary Feature: ResolveAI Vision Image Analyzer */}
        <View style={styles.secondaryCard}>
          <View style={styles.secondaryBadge}>
            <Ionicons name="camera-outline" size={13} color={COLORS.primary} />
            <Text style={styles.secondaryBadgeText}>SECONDARY TOOL</Text>
          </View>
          <Text style={styles.secondaryTitle}>AI Image Analyzer</Text>
          <Text style={styles.secondarySub}>
            Need a quick visual check for visible error codes or exterior appliance damage? Use the secondary ResolveAI Vision analyzer without replacing your main complaint flow.
          </Text>
          <Pressable
            onPress={() =>
              navigation.navigate('ApplianceInspection', {
                applianceType: 'washing_machine',
              })
            }
            style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.86 }]}
          >
            <Ionicons name="scan-outline" size={17} color={COLORS.primary} />
            <Text style={styles.secondaryBtnText}>Open AI Image Analyzer</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
  },
  logoutText: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  scrollContent: { padding: 18, paddingBottom: 30, gap: 16 },
  heroCard: {
    backgroundColor: UI.midnightBg,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: UI.midnightBorder,
    ...UI.shadow,
  },
  heroBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 211, 238, 0.12)',
  },
  heroBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: UI.midnightGlow,
    letterSpacing: 0.7,
  },
  welcomeTitle: {
    marginTop: 12,
    fontSize: 22,
    fontWeight: '800',
    color: '#F8FAFC',
    letterSpacing: -0.3,
  },
  welcomeSub: {
    marginTop: 6,
    fontSize: 13.5,
    lineHeight: 20,
    color: UI.midnightTextMuted,
  },
  heroButtons: {
    marginTop: 16,
    flexDirection: 'row',
    gap: 10,
  },
  heroPrimaryBtn: {
    flex: 1.25,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  heroPrimaryText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  heroSecondaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: UI.midnightSurface,
    borderWidth: 1,
    borderColor: UI.midnightBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  heroSecondaryText: { fontSize: 13.5, fontWeight: '700', color: '#E2E8F0' },
  metricsRow: { flexDirection: 'row', gap: 10 },
  metricCard: {
    flex: 1,
    ...UI.card,
    ...UI.shadow,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  metricValue: { fontSize: 20, fontWeight: '900', color: COLORS.navy },
  metricLabel: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.muted,
    textAlign: 'center',
  },
  errorBanner: {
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
  sectionBlock: { gap: 10 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionHeading: { fontSize: 16, fontWeight: '800', color: COLORS.navy },
  sectionLink: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  loadingCard: {
    ...UI.card,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingLabel: { fontSize: 13, color: COLORS.muted, fontWeight: '600' },
  ticketList: { gap: 10 },
  ticketCard: { ...UI.card, ...UI.shadow, padding: 15, gap: 6 },
  ticketTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ticketCode: { fontSize: 12.5, fontWeight: '800', color: COLORS.primary },
  ticketBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  repeatChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#F3E8FF',
  },
  repeatChipText: { fontSize: 10, fontWeight: '800', color: '#6B21A8' },
  statusChip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  statusChipText: { fontSize: 10.5, fontWeight: '800' },
  ticketAppliance: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  ticketSummary: { fontSize: 12.5, lineHeight: 18, color: COLORS.slate },
  aiPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  aiPreviewText: { fontSize: 11.5, fontWeight: '700', color: COLORS.primary },
  escalationNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  escalationNoticeTitle: { fontSize: 13, fontWeight: '800', color: '#92400E' },
  escalationNoticeSub: { fontSize: 11.5, color: '#B45309', marginTop: 1 },
  secondaryCard: {
    ...UI.card,
    padding: 16,
    borderStyle: 'dashed',
    backgroundColor: '#F8FAFC',
    gap: 8,
  },
  secondaryBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  secondaryBadgeText: { fontSize: 10, fontWeight: '800', color: COLORS.primary },
  secondaryTitle: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  secondarySub: { fontSize: 12.5, lineHeight: 18, color: COLORS.muted },
  secondaryBtn: {
    marginTop: 4,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
});
