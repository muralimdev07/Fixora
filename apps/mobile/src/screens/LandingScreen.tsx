import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { BRAND, COLORS } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import type { AuthStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = {
  navigation: NativeStackNavigationProp<AuthStackParamList, 'Landing'>;
};

export function LandingScreen({ navigation }: Props) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <BrandLogo compact inverted />
          <View style={styles.platformBadge}>
            <Ionicons name="shield-checkmark-outline" size={13} color={UI.midnightGlow} />
            <Text style={styles.platformBadgeText}>Customer Support Platform</Text>
          </View>
        </View>

        <View style={styles.centerHero}>
          <FixoraBotMascot size="lg" showOrbits mood="happy" />

          <Text style={styles.welcomePrefix}>Welcome to</Text>
          <Text style={styles.brandHero}>{BRAND.name}</Text>
          <Text style={styles.tagline}>Smart Support. Faster Resolution.</Text>
          <Text style={styles.welcomeBody}>
            Submit appliance queries and complaints, receive manual-backed AI troubleshooting,
            track support tickets, and coordinate certified technician service.
          </Text>
        </View>

        <View style={styles.highlightsRow}>
          <View style={styles.highlightChip}>
            <Ionicons name="ticket-outline" size={14} color={UI.midnightGlow} />
            <Text style={styles.highlightText}>Ticket Tracking</Text>
          </View>
          <View style={styles.highlightChip}>
            <Ionicons name="sparkles-outline" size={14} color={UI.midnightGlow} />
            <Text style={styles.highlightText}>AI Troubleshooting</Text>
          </View>
          <View style={styles.highlightChip}>
            <Ionicons name="construct-outline" size={14} color={UI.midnightGlow} />
            <Text style={styles.highlightText}>Pro Service</Text>
          </View>
        </View>

        <View style={styles.actionsBlock}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryPill,
              pressed && styles.buttonPressed,
            ]}
            onPress={() => navigation.navigate('ModeSelection')}
          >
            <Text style={styles.primaryPillText}>Get Started</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: UI.midnightBg,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: 32,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  platformBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
  },
  platformBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  centerHero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  welcomePrefix: {
    marginTop: 10,
    fontSize: 18,
    fontWeight: '600',
    color: '#CBD5E1',
    letterSpacing: -0.2,
  },
  brandHero: {
    marginTop: 4,
    fontSize: 36,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1,
  },
  tagline: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: '800',
    color: UI.midnightGlow,
    textAlign: 'center',
  },
  welcomeBody: {
    marginTop: 12,
    fontSize: 13.5,
    lineHeight: 20,
    color: UI.midnightTextMuted,
    textAlign: 'center',
    maxWidth: 320,
  },
  highlightsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 16,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(30, 41, 59, 0.75)',
    borderWidth: 1,
    borderColor: UI.midnightBorder,
  },
  highlightText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  actionsBlock: {
    paddingTop: 8,
  },
  primaryPill: {
    height: 54,
    borderRadius: 999,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  primaryPillText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  buttonPressed: {
    opacity: 0.88,
  },
});
