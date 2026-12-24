import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { COLORS } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { ServerConnectionCard } from '@/components/ServerConnectionCard';
import type { AuthStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<AuthStackParamList, 'TechnicianAuth'>;

const TECH_ACCENT = '#0F766E';
const TECH_TINT = '#CCFBF1';

export function TechnicianAuthScreen({ navigation }: Props) {
  const [showServerConfig, setShowServerConfig] = useState(false);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={8}>
            <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
          </Pressable>
          <BrandLogo compact />
          <View style={{ width: 36 }} />
        </View>

        <View style={styles.heroCard}>
          <View style={styles.badge}>
            <Ionicons name="construct-outline" size={14} color={TECH_ACCENT} />
            <Text style={styles.badgeText}>TECHNICIAN PORTAL AUTHENTICATION</Text>
          </View>
          <Text style={styles.title}>TechCare AI for Technicians</Text>
          <Text style={styles.subtitle}>
            Sign in with your technician credentials or register your appliance &amp; brand expertise to receive customer service bookings and manage repair progress.
          </Text>
        </View>

        <View style={styles.optionsCard}>
          <Pressable
            onPress={() => navigation.navigate('TechnicianLogin')}
            style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.9 }]}
          >
            <Ionicons name="log-in-outline" size={19} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>Technician Sign In</Text>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate('TechnicianRegister')}
            style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="person-add-outline" size={19} color={TECH_ACCENT} />
            <Text style={styles.secondaryBtnText}>Technician Sign Up</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => setShowServerConfig((prev) => !prev)}
          style={styles.serverToggleBtn}
        >
          <Ionicons name="wifi-outline" size={15} color={TECH_ACCENT} />
          <Text style={styles.serverToggleText}>
            {showServerConfig ? 'Hide Server Connection' : 'Configure Backend Server URL'}
          </Text>
        </Pressable>

        {showServerConfig ? <ServerConnectionCard compact /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, gap: 18 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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
  heroCard: {
    ...UI.card,
    ...UI.shadow,
    padding: 20,
    gap: 10,
    borderColor: '#99F6E4',
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: TECH_TINT,
  },
  badgeText: { fontSize: 10.5, fontWeight: '800', color: TECH_ACCENT },
  title: { fontSize: 24, fontWeight: '800', color: COLORS.navy },
  subtitle: { fontSize: 13.5, lineHeight: 20, color: COLORS.slate },
  optionsCard: { ...UI.card, ...UI.shadow, padding: 18, gap: 12 },
  primaryBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: TECH_ACCENT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  secondaryBtn: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: TECH_ACCENT,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: { fontSize: 15, fontWeight: '800', color: TECH_ACCENT },
  serverToggleBtn: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  serverToggleText: { fontSize: 12.5, fontWeight: '700', color: TECH_ACCENT },
});
