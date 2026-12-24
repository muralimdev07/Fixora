import { useCallback, useState } from 'react';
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
  BRAND,
  COLORS,
  formatCustomerCategoryLabel,
  type ComplaintRecord,
} from '@fixora/shared';
import { ServerConnectionCard } from '@/components/ServerConnectionCard';
import { useAuth } from '@/context/AuthContext';
import { listMobileComplaintsApi } from '@/lib/api';
import type {
  CustomerRootStackParamList,
  CustomerTabParamList,
} from '@/navigation/types';
import { UI } from '@/theme/ui';

type ProfileNavProp = CompositeNavigationProp<
  BottomTabScreenProps<CustomerTabParamList, 'Profile'>['navigation'],
  NativeStackNavigationProp<CustomerRootStackParamList>
>;

type Props = {
  navigation: ProfileNavProp;
};

export function ProfileScreen({ navigation }: Props) {
  const { user, token, logout } = useAuth();
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadProfileHistory = useCallback(
    async (isRefresh = false) => {
      if (!token) return;
      if (isRefresh) setRefreshing(true);
      else setLoadingHistory(true);
      setHistoryError(null);
      try {
        const res = await listMobileComplaintsApi(token);
        setComplaints(res.complaints || []);
      } catch (err) {
        setHistoryError(err instanceof Error ? err.message : 'Unable to load complaint history.');
      } finally {
        setLoadingHistory(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useFocusEffect(
    useCallback(() => {
      loadProfileHistory(false);
    }, [loadProfileHistory])
  );

  const displayName = user?.displayName?.trim() || 'Account User';
  const email = user?.email || 'Not available';
  const providerLabel = user?.providerId === 'password' ? 'Email & Password' : user?.providerId || 'Account';
  const activeCount = complaints.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed').length;
  const resolvedCount = complaints.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.title}>Profile</Text>
        <Text style={styles.subtitle}>{BRAND.name} • Customer Account</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadProfileHistory(true)} />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials || 'U'}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.name}>{displayName}</Text>
            <Text style={styles.email}>{email}</Text>
            <View style={styles.providerPill}>
              <Ionicons name="key-outline" size={12} color={COLORS.primary} />
              <Text style={styles.provider}>{providerLabel}</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Pressable
            onPress={() => navigation.navigate('RaiseComplaint')}
            style={({ pressed }) => [styles.menuRow, pressed && styles.menuPressed]}
          >
            <View style={styles.menuLeft}>
              <View style={[styles.menuIcon, { backgroundColor: COLORS.primaryLight }]}>
                <Ionicons name="add-circle-outline" size={17} color={COLORS.primary} />
              </View>
              <Text style={styles.menuTitle}>Raise a Complaint</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
          </Pressable>

          <View style={styles.divider} />

          <Pressable
            onPress={() => navigation.navigate('History')}
            style={({ pressed }) => [styles.menuRow, pressed && styles.menuPressed]}
          >
            <View style={styles.menuLeft}>
              <View style={[styles.menuIcon, { backgroundColor: COLORS.cyanTint }]}>
                <Ionicons name="ticket-outline" size={17} color={COLORS.cyan} />
              </View>
              <Text style={styles.menuTitle}>My Complaint Tickets</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
          </Pressable>

          <View style={styles.divider} />

          <Pressable
            onPress={() =>
              navigation.navigate('ApplianceInspection', {
                applianceType: 'washing_machine',
              })
            }
            style={({ pressed }) => [styles.menuRow, pressed && styles.menuPressed]}
          >
            <View style={styles.menuLeft}>
              <View style={[styles.menuIcon, { backgroundColor: COLORS.surfaceSubtle }]}>
                <Ionicons name="scan-outline" size={17} color={COLORS.slate} />
              </View>
              <Text style={styles.menuTitle}>AI Image Analyzer (Secondary)</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
          </Pressable>
        </View>

        <View style={styles.historySection}>
          <View style={styles.historyHeader}>
            <Text style={styles.historyHeading}>My Persisted Complaint History</Text>
            <Pressable onPress={() => navigation.navigate('History', { initialFilter: 'ALL' })}>
              <Text style={styles.historySeeAll}>View All ({complaints.length})</Text>
            </Pressable>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{complaints.length}</Text>
              <Text style={styles.statLbl}>Total</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statVal, { color: COLORS.primary }]}>{activeCount}</Text>
              <Text style={styles.statLbl}>Active</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statVal, { color: '#15803D' }]}>{resolvedCount}</Text>
              <Text style={styles.statLbl}>Resolved</Text>
            </View>
          </View>

          {historyError ? <Text style={styles.historyError}>{historyError}</Text> : null}

          {loadingHistory && complaints.length === 0 ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : complaints.length === 0 ? (
            <Text style={styles.emptyHistoryText}>
              No complaints saved under your profile yet.
            </Text>
          ) : (
            complaints.slice(0, 4).map((item) => (
              <Pressable
                key={item.id}
                onPress={() => navigation.navigate('ComplaintDetail', { complaintId: item.id })}
                style={styles.historyItemCard}
              >
                <View style={styles.historyItemTop}>
                  <Text style={styles.historyCode}>{item.ticketCode}</Text>
                  <Text style={styles.historyStatus}>{item.status}</Text>
                </View>
                <Text style={styles.historyAppliance}>
                  {item.brand ? `${item.brand} ` : ''}
                  {item.applianceType.replace(/_/g, ' ')}
                  {item.model ? ` (${item.model})` : ''} •{' '}
                  {formatCustomerCategoryLabel(item.complaintCategory)}
                </Text>
                <Text style={styles.historyDesc} numberOfLines={2}>
                  {item.description || item.issueSummary}
                </Text>
                <Text style={styles.historyMeta}>
                  Filed {new Date(item.createdAt).toLocaleDateString()}
                  {item.resolvedAt
                    ? ` • Resolved ${new Date(item.resolvedAt).toLocaleDateString()}`
                    : ''}
                  {item.repeatCount >= 2 ? ` • Repeat ×${item.repeatCount}` : ''}
                  {item.parentTicketCode ? ` • Parent ${item.parentTicketCode}` : ''}
                </Text>
                {item.agent2Summary?.relationship ? (
                  <Text style={styles.historyAgent2} numberOfLines={1}>
                    Agent 2: {item.agent2Summary.relationship.replace(/_/g, ' ')}
                  </Text>
                ) : null}
                {item.latestBooking?.technicianNotes ? (
                  <Text style={styles.historyTechNote} numberOfLines={1}>
                    Tech Remarks: {item.latestBooking.technicianNotes}
                  </Text>
                ) : null}
              </Pressable>
            ))
          )}
        </View>

        <View style={styles.infoCard}>
          <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.primary} />
          <Text style={styles.infoText}>
            Need assistance? Reach us at {BRAND.supportEmail}.
          </Text>
        </View>

        <ServerConnectionCard />

        <Pressable
          onPress={logout}
          style={({ pressed }) => [styles.logoutBtn, pressed && { opacity: 0.85 }]}
        >
          <Ionicons name="log-out-outline" size={18} color="#B91C1C" />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </ScrollView>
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
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 12.5,
    color: COLORS.muted,
  },
  content: {
    padding: 18,
    gap: 16,
  },
  profileCard: {
    ...UI.card,
    ...UI.shadow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 18,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  name: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.navy,
  },
  email: {
    marginTop: 2,
    fontSize: 13.5,
    color: COLORS.muted,
  },
  providerPill: {
    marginTop: 8,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  provider: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  card: {
    ...UI.card,
    ...UI.shadow,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  menuPressed: {
    backgroundColor: COLORS.background,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  menuIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.navy,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginHorizontal: 16,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  infoText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.slate,
  },
  logoutBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  logoutText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#B91C1C',
  },
  historySection: {
    ...UI.card,
    ...UI.shadow,
    padding: 16,
    gap: 10,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyHeading: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  historySeeAll: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  statVal: { fontSize: 17, fontWeight: '900', color: COLORS.navy },
  statLbl: { fontSize: 10.5, fontWeight: '700', color: COLORS.muted },
  historyError: { fontSize: 12, color: '#B91C1C', fontWeight: '600' },
  emptyHistoryText: { fontSize: 12.5, color: COLORS.muted },
  historyItemCard: {
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 3,
  },
  historyItemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyCode: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  historyStatus: { fontSize: 11, fontWeight: '800', color: COLORS.slate },
  historyAppliance: { fontSize: 12.5, fontWeight: '700', color: COLORS.navy, textTransform: 'capitalize' },
  historyDesc: { fontSize: 12, color: COLORS.slate, lineHeight: 16 },
  historyMeta: { fontSize: 10.5, color: COLORS.muted },
  historyAgent2: { fontSize: 10.5, fontWeight: '700', color: '#0369A1' },
  historyTechNote: { fontSize: 10.5, fontWeight: '600', color: '#0F766E' },
});
