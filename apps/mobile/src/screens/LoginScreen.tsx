import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { COLORS, validateEmail, validatePassword } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { ServerConnectionCard } from '@/components/ServerConnectionCard';
import { useAuth } from '@/context/AuthContext';
import type { AuthStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export function LoginScreen({ navigation }: Props) {
  const { loginCustomer } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async () => {
    if (submitting) return;
    setError('');
    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Enter a valid email.');
      return;
    }
    const passwordCheck = validatePassword(password, 1);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error || 'Password is required.');
      return;
    }

    setSubmitting(true);
    try {
      await loginCustomer(email, password, rememberMe);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerRow}>
            <BrandLogo showTagline compact />
            <Pressable
              style={styles.backChip}
              onPress={() => navigation.goBack()}
            >
              <Ionicons name="arrow-back" size={14} color={COLORS.primary} />
              <Text style={styles.backChipText}>Back</Text>
            </Pressable>
          </View>

          <View style={styles.heroBlock}>
            <View style={styles.rolePill}>
              <Ionicons name="person-outline" size={12} color={COLORS.primary} />
              <Text style={styles.rolePillText}>CUSTOMER SIGN IN</Text>
            </View>
            <Text style={styles.title}>Sign in to Customer Portal</Text>
            <Text style={styles.subtitle}>
              Track appliance complaints, view AI solutions, and manage technician bookings.
            </Text>
          </View>

          <View style={styles.card}>
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={COLORS.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>Email address</Text>
            <View style={styles.inputWrap}>
              <Ionicons
                name="mail-outline"
                size={18}
                color={COLORS.muted}
                style={styles.inputIcon}
              />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor="#94A3B8"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                style={styles.input}
              />
            </View>

            <View style={styles.labelRow}>
              <Text style={styles.label}>Password</Text>
              <Pressable onPress={() => navigation.navigate('ForgotPassword')}>
                <Text style={styles.forgotLink}>Forgot password?</Text>
              </Pressable>
            </View>
            <View style={styles.inputWrap}>
              <Ionicons
                name="lock-closed-outline"
                size={18}
                color={COLORS.muted}
                style={styles.inputIcon}
              />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                style={styles.input}
              />
              <Pressable
                onPress={() => setShowPassword((prev) => !prev)}
                hitSlop={10}
                style={styles.eyeButton}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={19}
                  color={COLORS.muted}
                />
              </Pressable>
            </View>

            <View style={styles.rememberRow}>
              <View style={styles.rememberLeft}>
                <Switch
                  value={rememberMe}
                  onValueChange={setRememberMe}
                  trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
                  thumbColor={rememberMe ? COLORS.primary : '#F8FAFC'}
                />
                <Text style={styles.rememberText}>Keep me signed in</Text>
              </View>
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.primaryBtn,
                submitting && styles.primaryBtnDisabled,
                pressed && !submitting && styles.primaryBtnPressed,
              ]}
              onPress={handleLogin}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Text style={styles.primaryBtnText}>Customer Sign In</Text>
                  <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                </>
              )}
            </Pressable>
          </View>

          <View style={styles.footerRow}>
            <Text style={styles.footerPrompt}>New customer? </Text>
            <Pressable onPress={() => navigation.replace('Register')}>
              <Text style={styles.footerLink}>Create Customer Account</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => setShowServerConfig((prev) => !prev)}
            style={styles.serverToggleBtn}
          >
            <Ionicons name="wifi-outline" size={15} color={COLORS.primary} />
            <Text style={styles.serverToggleText}>
              {showServerConfig ? 'Hide Server Connection' : 'Server Connection & Diagnostics'}
            </Text>
          </Pressable>

          {showServerConfig ? <ServerConnectionCard compact /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 32 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  backChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  backChipText: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
  heroBlock: { marginBottom: 18 },
  rolePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
    marginBottom: 8,
  },
  rolePillText: { fontSize: 10.5, fontWeight: '800', color: COLORS.primary },
  title: { fontSize: 24, fontWeight: '800', color: COLORS.navy, letterSpacing: -0.4 },
  subtitle: { marginTop: 5, fontSize: 13.5, lineHeight: 19, color: COLORS.muted },
  card: { ...UI.card, ...UI.shadow, padding: 20 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    marginBottom: 14,
  },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: COLORS.danger },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: { fontSize: 12.5, fontWeight: '700', color: COLORS.slate, marginBottom: 7 },
  forgotLink: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary, marginBottom: 7 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    marginBottom: 14,
    paddingHorizontal: 12,
  },
  inputIcon: { marginRight: 9 },
  input: { flex: 1, fontSize: 14.5, color: COLORS.navy },
  eyeButton: { padding: 4 },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  rememberLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rememberText: { fontSize: 13, fontWeight: '600', color: COLORS.slate },
  primaryBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnDisabled: { opacity: 0.7 },
  primaryBtnPressed: { opacity: 0.9 },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 22,
  },
  footerPrompt: { fontSize: 13.5, color: COLORS.muted },
  footerLink: { fontSize: 13.5, fontWeight: '800', color: COLORS.primary },
  serverToggleBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  serverToggleText: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
});
