import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { BRAND, COLORS } from '@fixora/shared';
import { ServerConnectionCard } from '@/components/ServerConnectionCard';
import { useAuth } from '@/context/AuthContext';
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
  const { user, logout } = useAuth();
  const displayName = user?.displayName?.trim() || 'Account User';
  const email = user?.email || 'Not available';
  const providerLabel = user?.providerId === 'password' ? 'Email & Password' : user?.providerId || 'Account';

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
});
