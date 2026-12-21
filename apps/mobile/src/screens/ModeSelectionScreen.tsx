import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { COLORS } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import type { AuthStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<AuthStackParamList, 'ModeSelection'>;

const CUSTOMER_FEATURES = [
  'Submit appliance complaints',
  'Ask the AI Assistant',
  'Get troubleshooting solutions',
  'Track complaint tickets',
  'Book technicians',
];

const TECHNICIAN_FEATURES = [
  'Register as a service technician',
  'Manage customer service requests',
  'Accept or reject bookings',
  'Update repair and service progress',
  'Manage technician profile and availability',
];

export function ModeSelectionScreen({ navigation }: Props) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => navigation.goBack()}
            style={styles.backBtn}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
          </Pressable>
          <BrandLogo compact />
          <View style={{ width: 36 }} />
        </View>

        <View style={styles.introBlock}>
          <Text style={styles.kicker}>SELECT ACCOUNT MODE</Text>
          <Text style={styles.title}>How would you like to continue?</Text>
          <Text style={styles.subtitle}>
            Customer and Technician portals have separate sign-in flows and role-protected dashboards.
          </Text>
        </View>

        {/* Customer Mode Card */}
        <View style={[styles.modeCard, styles.customerCard]}>
          <View style={styles.modeHeader}>
            <View style={styles.customerIcon}>
              <Ionicons name="person-outline" size={24} color={COLORS.primary} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.modeTitle}>Customer Mode</Text>
              <Text style={styles.modeTag}>Appliance Owners &amp; Households</Text>
            </View>
          </View>

          <View style={styles.bulletList}>
            {CUSTOMER_FEATURES.map((item) => (
              <View key={item} style={styles.bulletRow}>
                <Ionicons name="checkmark-circle" size={16} color={COLORS.primary} />
                <Text style={styles.bulletText}>{item}</Text>
              </View>
            ))}
          </View>

          <Pressable
            onPress={() => navigation.navigate('CustomerAuth')}
            style={({ pressed }) => [styles.customerBtn, pressed && { opacity: 0.9 }]}
          >
            <Text style={styles.customerBtnText}>Continue as Customer</Text>
            <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* Technician Mode Card */}
        <View style={[styles.modeCard, styles.techCard]}>
          <View style={styles.modeHeader}>
            <View style={styles.techIcon}>
              <Ionicons name="construct-outline" size={24} color="#0F766E" />
            </View>
            <View style={styles.flex}>
              <Text style={styles.modeTitle}>Technician Mode</Text>
              <Text style={[styles.modeTag, { color: '#0F766E' }]}>
                Certified Appliance Technicians
              </Text>
            </View>
          </View>

          <View style={styles.bulletList}>
            {TECHNICIAN_FEATURES.map((item) => (
              <View key={item} style={styles.bulletRow}>
                <Ionicons name="checkmark-circle" size={16} color="#0F766E" />
                <Text style={styles.bulletText}>{item}</Text>
              </View>
            ))}
          </View>

          <Pressable
            onPress={() => navigation.navigate('TechnicianAuth')}
            style={({ pressed }) => [styles.techBtn, pressed && { opacity: 0.9 }]}
          >
            <Text style={styles.techBtnText}>Continue as Technician</Text>
            <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  scrollContent: { padding: 20, paddingBottom: 32, gap: 16 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  introBlock: { marginTop: 4 },
  kicker: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
    letterSpacing: 0.8,
  },
  title: {
    marginTop: 4,
    fontSize: 23,
    fontWeight: '800',
    color: COLORS.navy,
    letterSpacing: -0.3,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.muted,
  },
  modeCard: {
    ...UI.card,
    ...UI.shadow,
    padding: 18,
    gap: 14,
  },
  customerCard: {
    borderColor: COLORS.primaryBorder,
  },
  techCard: {
    borderColor: '#99F6E4',
  },
  modeHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  customerIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  techIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#CCFBF1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy },
  modeTag: { fontSize: 12, fontWeight: '700', color: COLORS.primary, marginTop: 2 },
  bulletList: { gap: 8 },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bulletText: { fontSize: 13, fontWeight: '600', color: COLORS.slate, flex: 1 },
  customerBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  customerBtnText: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF' },
  techBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: '#0F766E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  techBtnText: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF' },
});
