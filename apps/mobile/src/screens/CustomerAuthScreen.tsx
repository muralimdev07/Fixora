import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { COLORS } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import { ServerConnectionCard } from '@/components/ServerConnectionCard';
import type { AuthStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<AuthStackParamList, 'CustomerAuth'>;

export function CustomerAuthScreen({ navigation }: Props) {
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
          <View style={styles.heroHeaderRow}>
            <View style={{ flex: 1, gap: 6 }}>
              <View style={styles.badge}>
                <Ionicons name="person-outline" size={14} color={COLORS.primary} />
                <Text style={styles.badgeText}>CUSTOMER PORTAL AUTHENTICATION</Text>
              </View>
              <Text style={styles.title}>TechCare AI for Customers</Text>
            </View>
            <FixoraBotMascot size="sm" showOrbits={false} mood="happy" />
          </View>
          <Text style={styles.subtitle}>
            Sign in with your customer account or create a new customer profile to submit appliance complaints, chat with the AI Assistant, and track support tickets.
          </Text>
        </View>

        <View style={styles.optionsCard}>
          <Pressable
            onPress={() => navigation.navigate('Login')}
            style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.9 }]}
          >
            <Ionicons name="log-in-outline" size={19} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>Customer Sign In</Text>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate('Register')}
            style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="person-add-outline" size={19} color={COLORS.primary} />
            <Text style={styles.secondaryBtnText}>Customer Sign Up</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => setShowServerConfig((prev) => !prev)}
          style={styles.serverToggleBtn}
        >
          <Ionicons name="wifi-outline" size={15} color={COLORS.primary} />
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
  heroCard: { ...UI.card, ...UI.shadow, padding: 20, gap: 10, backgroundColor: '#FFF7ED', borderColor: '#FED7AA' },
  heroHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  badgeText: { fontSize: 10.5, fontWeight: '800', color: COLORS.primary },
  title: { fontSize: 24, fontWeight: '800', color: COLORS.navy },
  subtitle: { fontSize: 13.5, lineHeight: 20, color: COLORS.slate },
  optionsCard: { ...UI.card, ...UI.shadow, padding: 18, gap: 12 },
  primaryBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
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
    borderColor: COLORS.primary,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
  serverToggleBtn: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  serverToggleText: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
});
