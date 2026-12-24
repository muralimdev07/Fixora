import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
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
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RESOLVEAI_APPLIANCES } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { useAuth } from '@/context/AuthContext';
import {
  getMyTechnicianProfileApi,
  listMobileBookingsApi,
  updateTechnicianBookingStatusApi,
  type MobileTechnicianBooking,
  type MobileTechnicianProfile,
} from '@/lib/api';
import { UI } from '@/theme/ui';

const TECH_ACCENT = '#0F766E';
const TECH_DARK = '#0F172A';

function applianceTitle(type?: string): string {
  if (!type) return 'Appliance';
  return (
    RESOLVEAI_APPLIANCES.find((a) => a.id === type)?.label ||
    type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function TechnicianDashboardScreen() {
  const { user, token, logout } = useAuth();
  const [profile, setProfile] = useState<MobileTechnicianProfile | null>(null);
  const [bookings, setBookings] = useState<MobileTechnicianBooking[]>([]);
  const [notesByBooking, setNotesByBooking] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (!token) {
        setLoading(false);
        return;
      }
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [profRes, bookRes] = await Promise.all([
          getMyTechnicianProfileApi(token),
          listMobileBookingsApi(token),
        ]);
        setProfile(profRes.profile);
        setBookings(bookRes.bookings || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load technician jobs.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData])
  );

  const handleStatusChange = async (bookingId: number, status: string) => {
    if (!token || updatingId) return;
    setUpdatingId(bookingId);
    setError(null);
    setBanner(null);
    try {
      const res = await updateTechnicianBookingStatusApi(
        token,
        bookingId,
        status,
        notesByBooking[bookingId]?.trim() || undefined
      );
      setBanner(res.message);
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update booking status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const pendingCount = bookings.filter((b) => b.status === 'Pending').length;
  const activeCount = bookings.filter(
    (b) => b.status === 'Accepted' || b.status === 'In Service'
  ).length;
  const completedCount = bookings.filter((b) => b.status === 'Completed').length;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <BrandLogo compact showTagline />
        <Pressable onPress={logout} hitSlop={8} style={styles.logoutBtn}>
          <Ionicons name="log-out-outline" size={16} color={COLORS.slate} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />
        }
      >
        <View style={styles.heroCard}>
          <View style={styles.heroBadge}>
            <Ionicons name="construct-outline" size={13} color="#5EEAD4" />
            <Text style={styles.heroBadgeText}>TECHCARE AI TECHNICIAN PORTAL</Text>
          </View>
          <Text style={styles.welcomeTitle}>
            Hello, {user?.displayName || 'Technician'}
          </Text>
          <Text style={styles.welcomeSub}>
            {profile
              ? `Service Area: ${profile.serviceArea} • Status: ${
                  profile.isAvailable ? 'Available for Bookings' : 'Offline'
                }`
              : 'Configure your service profile and manage incoming customer bookings.'}
          </Text>
        </View>

        <View style={styles.metricsRow}>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{pendingCount}</Text>
            <Text style={styles.metricLabel}>Pending Requests</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={[styles.metricValue, { color: TECH_ACCENT }]}>{activeCount}</Text>
            <Text style={styles.metricLabel}>Active / In Service</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={[styles.metricValue, { color: '#047857' }]}>{completedCount}</Text>
            <Text style={styles.metricLabel}>Completed</Text>
          </View>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={17} color="#B91C1C" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {banner ? (
          <View style={styles.bannerBox}>
            <Ionicons name="checkmark-circle" size={17} color="#047857" />
            <Text style={styles.bannerText}>{banner}</Text>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Customer Booking Requests ({bookings.length})</Text>

        {loading && bookings.length === 0 ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="small" color={TECH_ACCENT} />
            <Text style={styles.loadingText}>Loading booking queue...</Text>
          </View>
        ) : bookings.length === 0 ? (
          <EmptyStateCard
            compact
            icon="calendar-outline"
            title="No customer service requests yet"
            description="When a customer books you for an escalated or unresolved appliance complaint, the booking request will appear here."
          />
        ) : (
          <View style={styles.bookingList}>
            {bookings.map((b) => (
              <View key={b.id} style={styles.bookingCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.bookingCode}>
                    {b.bookingCode} • {b.ticketCode}
                  </Text>
                  <View style={styles.statusChip}>
                    <Text style={styles.statusText}>{b.status}</Text>
                  </View>
                </View>

                <Text style={styles.applianceHeading}>
                  {b.brand ? `${b.brand} ` : ''}
                  {applianceTitle(b.applianceType)}
                  {b.model ? ` (${b.model})` : ''}
                </Text>
                <Text style={styles.customerMeta}>
                  Customer: {b.customerName} ({b.customerEmail})
                </Text>
                {b.issueSummary ? (
                  <Text style={styles.issueSummary}>{b.issueSummary}</Text>
                ) : null}
                {b.preferredDate ? (
                  <Text style={styles.slotText}>Preferred Slot: {b.preferredDate}</Text>
                ) : null}
                {b.customerNotes ? (
                  <Text style={styles.slotText}>Customer Notes: {b.customerNotes}</Text>
                ) : null}

                <TextInput
                  value={notesByBooking[b.id] || ''}
                  onChangeText={(txt) =>
                    setNotesByBooking((prev) => ({ ...prev, [b.id]: txt }))
                  }
                  placeholder="Optional technician progress / visit note..."
                  placeholderTextColor={COLORS.muted}
                  style={styles.noteInput}
                />

                <View style={styles.actionRow}>
                  <Pressable
                    disabled={updatingId === b.id}
                    onPress={() => handleStatusChange(b.id, 'Accepted')}
                    style={styles.acceptBtn}
                  >
                    <Text style={styles.actionBtnText}>Accept</Text>
                  </Pressable>
                  <Pressable
                    disabled={updatingId === b.id}
                    onPress={() => handleStatusChange(b.id, 'In Service')}
                    style={styles.serviceBtn}
                  >
                    <Text style={styles.actionBtnText}>In Service</Text>
                  </Pressable>
                  <Pressable
                    disabled={updatingId === b.id}
                    onPress={() => handleStatusChange(b.id, 'Completed')}
                    style={styles.completeBtn}
                  >
                    <Text style={styles.actionBtnText}>Complete</Text>
                  </Pressable>
                  <Pressable
                    disabled={updatingId === b.id}
                    onPress={() => handleStatusChange(b.id, 'Rejected')}
                    style={styles.rejectBtn}
                  >
                    <Text style={styles.rejectBtnText}>Reject</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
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
  scrollContent: { padding: 18, paddingBottom: 30, gap: 14 },
  heroCard: {
    backgroundColor: TECH_DARK,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#134E4A',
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
    backgroundColor: 'rgba(20, 184, 166, 0.16)',
  },
  heroBadgeText: { fontSize: 10, fontWeight: '800', color: '#5EEAD4', letterSpacing: 0.7 },
  welcomeTitle: { marginTop: 12, fontSize: 22, fontWeight: '800', color: '#F8FAFC' },
  welcomeSub: { marginTop: 6, fontSize: 13, lineHeight: 19, color: '#94A3B8' },
  metricsRow: { flexDirection: 'row', gap: 10 },
  metricCard: {
    flex: 1,
    ...UI.card,
    ...UI.shadow,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  metricValue: { fontSize: 20, fontWeight: '900', color: COLORS.navy },
  metricLabel: { marginTop: 2, fontSize: 11, fontWeight: '700', color: COLORS.muted, textAlign: 'center' },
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
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.navy },
  loadingCard: {
    ...UI.card,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: { fontSize: 13, color: COLORS.muted },
  bookingList: { gap: 12 },
  bookingCard: { ...UI.card, ...UI.shadow, padding: 16, gap: 6 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bookingCode: { fontSize: 12.5, fontWeight: '800', color: TECH_ACCENT },
  statusChip: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#CCFBF1',
  },
  statusText: { fontSize: 10.5, fontWeight: '800', color: TECH_ACCENT },
  applianceHeading: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  customerMeta: { fontSize: 12, fontWeight: '600', color: COLORS.slate },
  issueSummary: { fontSize: 12.5, lineHeight: 18, color: COLORS.navy },
  slotText: { fontSize: 11.5, color: COLORS.muted },
  noteInput: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    backgroundColor: COLORS.background,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    color: COLORS.navy,
  },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  acceptBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: TECH_ACCENT,
  },
  serviceBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
  },
  completeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#059669',
  },
  rejectBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  actionBtnText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  rejectBtnText: { fontSize: 12, fontWeight: '800', color: '#B91C1C' },
});
