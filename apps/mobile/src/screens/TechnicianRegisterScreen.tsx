import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  COLORS,
  RESOLVEAI_APPLIANCES,
  RESOLVEAI_BRANDS,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validatePassword,
} from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/context/AuthContext';
import type { AuthStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<AuthStackParamList, 'TechnicianRegister'>;

const TECH_ACCENT = '#0F766E';
const TECH_TINT = '#CCFBF1';

export function TechnicianRegisterScreen({ navigation }: Props) {
  const { registerTechnician } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [serviceArea, setServiceArea] = useState('');
  const [applianceExpertise, setApplianceExpertise] = useState<string[]>(['washing_machine']);
  const [brandExpertise, setBrandExpertise] = useState<string[]>(['Samsung', 'LG']);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  };

  const handleRegister = async () => {
    if (submitting) return;
    setError('');

    const nameCheck = validateFullName(fullName);
    if (!nameCheck.valid) {
      setError(nameCheck.error || 'Full name is required.');
      return;
    }

    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Valid email is required.');
      return;
    }

    if (phone.trim().length < 7) {
      setError('Please enter a valid technician phone number.');
      return;
    }

    const passwordCheck = validatePassword(password, 8);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error || 'Invalid password.');
      return;
    }

    const confirmCheck = validateConfirmPassword(password, confirmPassword);
    if (!confirmCheck.valid) {
      setError(confirmCheck.error || 'Passwords do not match.');
      return;
    }

    if (applianceExpertise.length === 0) {
      setError('Select at least one appliance expertise.');
      return;
    }

    if (brandExpertise.length === 0) {
      setError('Select at least one supported brand.');
      return;
    }

    if (serviceArea.trim().length < 2) {
      setError('Please enter your service area / city.');
      return;
    }

    setSubmitting(true);
    try {
      await registerTechnician({
        fullName,
        email,
        phone: phone.trim(),
        password,
        applianceExpertise,
        brandExpertise,
        serviceArea: serviceArea.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register technician account.');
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
            <Pressable style={styles.backChip} onPress={() => navigation.goBack()}>
              <Ionicons name="arrow-back" size={14} color={TECH_ACCENT} />
              <Text style={styles.backChipText}>Back</Text>
            </Pressable>
          </View>

          <View style={styles.heroBlock}>
            <View style={styles.rolePill}>
              <Ionicons name="construct-outline" size={12} color={TECH_ACCENT} />
              <Text style={styles.rolePillText}>TECHNICIAN SIGN UP</Text>
            </View>
            <Text style={styles.title}>Register as Service Technician</Text>
            <Text style={styles.subtitle}>
              Create your technician profile to receive appliance service bookings in your area.
            </Text>
          </View>

          <View style={styles.card}>
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={COLORS.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>Full Name</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="person-outline" size={18} color={COLORS.muted} style={styles.inputIcon} />
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                placeholder="Vikram Rao"
                placeholderTextColor="#94A3B8"
                autoComplete="name"
                style={styles.input}
              />
            </View>

            <Text style={styles.label}>Email</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="mail-outline" size={18} color={COLORS.muted} style={styles.inputIcon} />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="technician@example.com"
                placeholderTextColor="#94A3B8"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                style={styles.input}
              />
            </View>

            <Text style={styles.label}>Phone Number</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="call-outline" size={18} color={COLORS.muted} style={styles.inputIcon} />
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="+91 98765 43210"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                autoComplete="tel"
                style={styles.input}
              />
            </View>

            <Text style={styles.label}>Service Area</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="location-outline" size={18} color={COLORS.muted} style={styles.inputIcon} />
              <TextInput
                value={serviceArea}
                onChangeText={setServiceArea}
                placeholder="e.g. Chennai Central, Bengaluru South"
                placeholderTextColor="#94A3B8"
                style={styles.input}
              />
            </View>

            <Text style={styles.label}>Appliance Expertise</Text>
            <View style={styles.chipWrap}>
              {RESOLVEAI_APPLIANCES.map((app) => {
                const selected = applianceExpertise.includes(app.id);
                return (
                  <Pressable
                    key={app.id}
                    onPress={() => toggleItem(applianceExpertise, app.id, setApplianceExpertise)}
                    style={[styles.chip, selected && styles.chipTechActive]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                      {app.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.label, { marginTop: 10 }]}>Supported Brands</Text>
            <View style={styles.chipWrap}>
              {RESOLVEAI_BRANDS.map((b) => {
                const selected = brandExpertise.includes(b);
                return (
                  <Pressable
                    key={b}
                    onPress={() => toggleItem(brandExpertise, b, setBrandExpertise)}
                    style={[styles.chip, selected && styles.chipTechActive]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                      {b}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.label, { marginTop: 12 }]}>Password</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="lock-closed-outline" size={18} color={COLORS.muted} style={styles.inputIcon} />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Minimum 8 characters"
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

            <Text style={styles.label}>Confirm Password</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="lock-closed-outline" size={18} color={COLORS.muted} style={styles.inputIcon} />
              <TextInput
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Re-enter your password"
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showConfirm}
                autoCapitalize="none"
                style={styles.input}
              />
              <Pressable
                onPress={() => setShowConfirm((prev) => !prev)}
                hitSlop={10}
                style={styles.eyeButton}
              >
                <Ionicons
                  name={showConfirm ? 'eye-off-outline' : 'eye-outline'}
                  size={19}
                  color={COLORS.muted}
                />
              </Pressable>
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.primaryBtn,
                submitting && styles.primaryBtnDisabled,
                pressed && !submitting && { opacity: 0.9 },
              ]}
              onPress={handleRegister}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Text style={styles.primaryBtnText}>Create Technician Account</Text>
                  <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                </>
              )}
            </Pressable>
          </View>

          <View style={styles.footerRow}>
            <Text style={styles.footerPrompt}>Already registered as Technician? </Text>
            <Pressable onPress={() => navigation.replace('TechnicianLogin')}>
              <Text style={styles.footerLink}>Technician Sign In</Text>
            </Pressable>
          </View>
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
    marginBottom: 18,
  },
  backChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: TECH_TINT,
  },
  backChipText: { fontSize: 12.5, fontWeight: '700', color: TECH_ACCENT },
  heroBlock: { marginBottom: 16 },
  rolePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: TECH_TINT,
    marginBottom: 8,
  },
  rolePillText: { fontSize: 10.5, fontWeight: '800', color: TECH_ACCENT },
  title: { fontSize: 23, fontWeight: '800', color: COLORS.navy, letterSpacing: -0.4 },
  subtitle: { marginTop: 4, fontSize: 13.5, lineHeight: 19, color: COLORS.muted },
  card: { ...UI.card, ...UI.shadow, padding: 20, borderColor: '#99F6E4' },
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
  label: { fontSize: 12.5, fontWeight: '700', color: COLORS.slate, marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    marginBottom: 12,
    paddingHorizontal: 12,
  },
  inputIcon: { marginRight: 9 },
  input: { flex: 1, fontSize: 14.5, color: COLORS.navy },
  eyeButton: { padding: 4 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 4 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
  },
  chipTechActive: { backgroundColor: TECH_TINT, borderColor: TECH_ACCENT },
  chipText: { fontSize: 11.5, fontWeight: '600', color: COLORS.slate },
  chipTextActive: { color: TECH_ACCENT, fontWeight: '800' },
  primaryBtn: {
    marginTop: 8,
    height: 50,
    borderRadius: 14,
    backgroundColor: TECH_ACCENT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnDisabled: { opacity: 0.7 },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
  },
  footerPrompt: { fontSize: 13.5, color: COLORS.muted },
  footerLink: { fontSize: 13.5, fontWeight: '800', color: TECH_ACCENT },
});
