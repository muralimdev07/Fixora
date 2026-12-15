import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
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
          <Pressable
            style={styles.signInChip}
            onPress={() => navigation.navigate('Login')}
          >
            <Text style={styles.signInChipText}>Sign In</Text>
          </Pressable>
        </View>

        <View style={styles.centerHero}>
          <FixoraBotMascot size="lg" showOrbits mood="happy" />

          <Text style={styles.welcomePrefix}>Welcome to</Text>
          <Text style={styles.brandHero}>{BRAND.name}</Text>
          <Text style={styles.welcomeBody}>
            Inspect appliance issues visually, get clear safety-first guidance, and troubleshoot smarter.
          </Text>
        </View>

        <View style={styles.actionsBlock}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryPill,
              pressed && styles.buttonPressed,
            ]}
            onPress={() => navigation.navigate('Register')}
          >
            <Text style={styles.primaryPillText}>Get Started</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.secondaryPill,
              pressed && styles.buttonPressed,
            ]}
            onPress={() => navigation.navigate('Login')}
          >
            <Text style={styles.secondaryPillText}>I Already Have an Account</Text>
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
    paddingTop: 12,
    paddingBottom: 28,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  signInChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
  },
  signInChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  centerHero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
  },
  welcomePrefix: {
    marginTop: 12,
    fontSize: 20,
    fontWeight: '600',
    color: '#E2E8F0',
    letterSpacing: -0.2,
  },
  brandHero: {
    marginTop: 4,
    fontSize: 36,
    fontWeight: '900',
    color: UI.midnightGlow,
    letterSpacing: 1.2,
  },
  welcomeBody: {
    marginTop: 12,
    fontSize: 14,
    lineHeight: 21,
    color: UI.midnightTextMuted,
    textAlign: 'center',
    maxWidth: 310,
  },
  actionsBlock: {
    gap: 12,
    paddingTop: 12,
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
  secondaryPill: {
    height: 52,
    borderRadius: 999,
    backgroundColor: UI.midnightSurface,
    borderWidth: 1,
    borderColor: UI.midnightBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryPillText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  buttonPressed: {
    opacity: 0.88,
  },
});
