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
  formatCustomerCategoryLabel,
  type ComplaintRecord,
  type ComplaintStatus,
} from '@fixora/shared';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { useAuth } from '@/context/AuthContext';
import { listMobileComplaintsApi } from '@/lib/api';
import type {
  CustomerRootStackParamList,
  CustomerTabParamList,
} from '@/navigation/types';
import { UI } from '@/theme/ui';

type HistoryNavProp = CompositeNavigationProp<
  BottomTabScreenProps<CustomerTabParamList, 'History'>['navigation'],
  NativeStackNavigationProp<CustomerRootStackParamList>
>;

type Props = {
  navigation: HistoryNavProp;
  route: BottomTabScreenProps<CustomerTabParamList, 'History'>['route'];
};

type TicketFilter = 'ALL' | 'ACTIVE' | 'ESCALATED' | 'RESOLVED';

const STATUS_STYLE: Record<ComplaintStatus, { bg: string; text: string }> = {
  Open: { bg: '#DBEAFE', text: '#1D4ED8' },
  Assigned: { bg: '#E0E7FF', text: '#4338CA' },
  'In Progress': { bg: '#CFFAFE', text: '#0E7490' },
  'Awaiting Customer Confirmation': { bg: '#F0F9FF', text: '#0369A1' },
  Escalated: { bg: '#FEF3C7', text: '#B45309' },
  Resolved: { bg: '#D1FAE5', text: '#047857' },
  Closed: { bg: '#F1F5F9', text: '#475569' },
};

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getApplianceName(type: string): string {
  return (
    RESOLVEAI_APPLIANCES.find((a) => a.id === type)?.label ||
    type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function HistoryScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const [filter, setFilter] = useState<TicketFilter>(
    route.params?.initialFilter || 'ALL'
  );
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (route.params?.initialFilter) {
      setFilter(route.params.initialFilter);
    }
  }, [route.params?.initialFilter]);

  const loadTickets = useCallback(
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
        setError(err instanceof Error ? err.message : 'Unable to fetch tickets.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useFocusEffect(
    useCallback(() => {
      loadTickets(false);
    }, [loadTickets])
  );

  const filtered = complaints.filter((c) => {
    if (filter === 'ACTIVE') return c.status !== 'Resolved' && c.status !== 'Closed';
    if (filter === 'ESCALATED') return c.status === 'Escalated';
    if (filter === 'RESOLVED') return c.status === 'Resolved' || c.status === 'Closed';
    return true;
  });

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>My Complaint Tickets</Text>
          <Text style={styles.subtitle}>
            Track open, escalated, and confirmed resolved support requests
          </Text>
        </View>
        <Pressable
          onPress={() => navigation.navigate('RaiseComplaint')}
          style={styles.raiseBtn}
        >
          <Ionicons name="add" size={16} color="#FFFFFF" />
          <Text style={styles.raiseBtnText}>New</Text>
        </Pressable>
      </View>

      <View style={styles.filterBar}>
        {(
          [
            { id: 'ALL', label: 'All' },
            { id: 'ACTIVE', label: 'Active & Pending' },
            { id: 'ESCALATED', label: 'Escalated' },
            { id: 'RESOLVED', label: 'Resolved' },
          ] as const
        ).map((item) => {
          const active = filter === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setFilter(item.id)}
              style={[styles.filterChip, active && styles.filterChipActive]}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadTickets(true)} />
        }
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {loading && complaints.length === 0 ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.loadingText}>Loading your complaint tickets...</Text>
          </View>
        ) : filtered.length === 0 ? (
          <EmptyStateCard
            icon="ticket-outline"
            title="No tickets in this view"
            description="Submit an appliance complaint or support query to track troubleshooting steps, RAG sources, and ticket resolution status."
            actionLabel="Raise a Complaint"
            onAction={() => navigation.navigate('RaiseComplaint')}
          />
        ) : (
          <View style={styles.list}>
            {filtered.map((ticket) => {
              const badge = STATUS_STYLE[ticket.status] || STATUS_STYLE.Open;
              return (
                <Pressable
                  key={ticket.id}
                  onPress={() =>
                    navigation.navigate('ComplaintDetail', { complaintId: ticket.id })
                  }
                  style={({ pressed }) => [styles.ticketCard, pressed && { opacity: 0.88 }]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.ticketCode}>{ticket.ticketCode}</Text>
                    <View style={styles.badgesRow}>
                      {ticket.repeatCount >= 2 ? (
                        <View style={styles.repeatChip}>
                          <Text style={styles.repeatText}>Repeat ×{ticket.repeatCount}</Text>
                        </View>
                      ) : null}
                      <View style={[styles.statusChip, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.statusText, { color: badge.text }]}>
                          {ticket.status}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <Text style={styles.applianceText}>
                    {ticket.brand ? `${ticket.brand} ` : ''}
                    {getApplianceName(ticket.applianceType)}
                    {ticket.model ? ` (${ticket.model})` : ''}
                  </Text>
                  <Text style={styles.summaryText} numberOfLines={2}>
                    {ticket.description || ticket.issueSummary}
                  </Text>
                  <Text style={styles.metaText}>
                    Filed: {formatShortDate(ticket.createdAt)}
                    {ticket.resolvedAt ? ` • Resolved: ${formatShortDate(ticket.resolvedAt)}` : ''}
                    {` • Category: ${formatCustomerCategoryLabel(ticket.complaintCategory)} • Priority: ${ticket.priority}`}
                  </Text>

                  {ticket.parentTicketCode ? (
                    <Text style={styles.parentRefText}>
                      Linked Prior Ticket: {ticket.parentTicketCode}
                    </Text>
                  ) : null}

                  {ticket.agent2Summary?.relationship ? (
                    <Text style={styles.agent2Text} numberOfLines={2}>
                      History Check: {ticket.agent2Summary.relationship.replace(/_/g, ' ')} —{' '}
                      {ticket.agent2Summary.explanation}
                    </Text>
                  ) : null}

                  {ticket.aiSolutionSummary ? (
                    <Text style={styles.solutionPreviewText} numberOfLines={2}>
                      Solution: {ticket.aiSolutionSummary.split('\n')[0]}
                    </Text>
                  ) : null}

                  {ticket.latestBooking?.technicianNotes ? (
                    <Text style={styles.techRemarkText} numberOfLines={2}>
                      Technician ({ticket.latestBooking.status}): {ticket.latestBooking.technicianNotes}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { fontSize: 19, fontWeight: '800', color: COLORS.navy },
  subtitle: { marginTop: 2, fontSize: 12, color: COLORS.muted },
  raiseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
  },
  raiseBtnText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
  filterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
  },
  filterChipActive: { backgroundColor: COLORS.primary },
  filterText: { fontSize: 11.5, fontWeight: '700', color: COLORS.slate },
  filterTextActive: { color: '#FFFFFF' },
  content: { flexGrow: 1, padding: 16 },
  errorBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    marginBottom: 12,
  },
  errorText: { fontSize: 12.5, fontWeight: '600', color: '#B91C1C' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 40 },
  loadingText: { marginTop: 10, fontSize: 13, color: COLORS.muted },
  list: { gap: 10 },
  ticketCard: { ...UI.card, ...UI.shadow, padding: 15, gap: 6 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ticketCode: { fontSize: 12.5, fontWeight: '800', color: COLORS.primary },
  badgesRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  repeatChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#F3E8FF',
  },
  repeatText: { fontSize: 10, fontWeight: '800', color: '#6B21A8' },
  statusChip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 10.5, fontWeight: '800' },
  applianceText: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  summaryText: { fontSize: 12.5, lineHeight: 18, color: COLORS.slate },
  metaText: { fontSize: 11, color: COLORS.muted },
  parentRefText: { fontSize: 11, fontWeight: '700', color: '#7E22CE' },
  agent2Text: { fontSize: 11, color: '#0369A1', lineHeight: 15 },
  solutionPreviewText: { fontSize: 11, color: '#047857', lineHeight: 15 },
  techRemarkText: { fontSize: 11, fontWeight: '600', color: '#0F766E', lineHeight: 15 },
});
