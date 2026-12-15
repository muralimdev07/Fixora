import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { COLORS, type FaultSeverity } from '@fixora/shared';
import type { CustomerRootStackParamList } from '@/navigation/types';

type Props = NativeStackScreenProps<CustomerRootStackParamList, 'DiagnosisResult'>;

const SEVERITY_STYLE: Record<FaultSeverity, { bg: string; text: string; label: string }> = {
  low: { bg: COLORS.successTint, text: '#047857', label: 'Low Risk' },
  moderate: { bg: COLORS.warningTint, text: '#B45309', label: 'Moderate Priority' },
  critical: { bg: COLORS.dangerTint, text: '#B91C1C', label: 'Safety Priority' },
};

const SAFE_GUIDANCE_STEPS = [
  'Power down the appliance at the wall socket or circuit breaker before opening any service cover.',
  'Visually inspect accessible filters, seals, and hoses for debris, moisture, or loose connectors.',
  'Do not touch exposed high-voltage capacitors, heating coils, or sealed refrigerant lines.',
  'If symptoms persist after basic external checks, share this summary with a verified technician.',
];

export function DiagnosisResultScreen({ navigation, route }: Props) {
  const { diagnosis, imageUri } = route.params;
  const sev = SEVERITY_STYLE[diagnosis.severity];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={10}
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>Diagnosis Result</Text>
          <Text style={styles.headerSub}>{diagnosis.dateLabel}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: sev.bg }]}>
          <Text style={[styles.statusBadgeText, { color: sev.text }]}>{sev.label}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {imageUri ? (
          <View style={styles.imageCard}>
            <Image source={{ uri: imageUri }} style={styles.previewImage} resizeMode="cover" />
            <Text style={styles.imageCaption}>Uploaded appliance photo</Text>
          </View>
        ) : null}

        {/* Appliance & Symptom Summary */}
        <View style={styles.card}>
          <Text style={styles.category}>{diagnosis.category}</Text>
          <Text style={styles.applianceName}>{diagnosis.applianceName}</Text>
          <Text style={styles.symptom}>{diagnosis.symptomSummary}</Text>
          <View style={styles.metaRow}>
            <Ionicons name="time-outline" size={14} color={COLORS.muted} />
            <Text style={styles.metaText}>
              {diagnosis.dateLabel} • Status: {diagnosis.status}
            </Text>
          </View>
        </View>

        {/* Probable Cause */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <Ionicons name="hardware-chip-outline" size={18} color={COLORS.primary} />
            <Text style={styles.sectionTitle}>Probable Root Cause</Text>
          </View>
          <Text style={styles.bodyText}>{diagnosis.probableCause}</Text>
        </View>

        {/* Mandatory Safety Notice */}
        <View style={styles.safetyCard}>
          <View style={styles.sectionHeader}>
            <Ionicons name="warning-outline" size={18} color="#B45309" />
            <Text style={styles.safetyTitle}>Safety Precaution</Text>
          </View>
          <Text style={styles.safetyText}>{diagnosis.safetyNote}</Text>
        </View>

        {/* Safe Troubleshooting Checklist */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.cyan} />
            <Text style={styles.sectionTitle}>Safe Troubleshooting Guidance</Text>
          </View>
          <View style={styles.stepsList}>
            {SAFE_GUIDANCE_STEPS.map((step, index) => (
              <View key={index} style={styles.stepRow}>
                <View style={styles.stepNum}>
                  <Text style={styles.stepNumText}>{index + 1}</Text>
                </View>
                <Text style={styles.stepText}>{step}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* CTA to Nearby Shops */}
        <Pressable
          onPress={() =>
            navigation.navigate('CustomerTabs', {
              screen: 'Shops',
            } as never)
          }
          style={({ pressed }) => [
            styles.primaryBtn,
            pressed && { backgroundColor: COLORS.primaryHover },
          ]}
        >
          <Ionicons name="location-outline" size={18} color="#FFFFFF" />
          <Text style={styles.primaryBtnText}>Find Nearby Repair Shops</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: { flex: 1 },
  headerTitle: { fontSize: 16, fontWeight: '800', color: COLORS.navy },
  headerSub: { fontSize: 11, color: COLORS.muted },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 28 },
  imageCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  previewImage: { width: '100%', height: 190 },
  imageCaption: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 11,
    color: COLORS.muted,
    fontWeight: '600',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 8,
  },
  category: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  applianceName: { fontSize: 19, fontWeight: '800', color: COLORS.navy },
  symptom: { fontSize: 14, lineHeight: 20, color: COLORS.slate },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceSubtle,
  },
  metaText: { fontSize: 12, color: COLORS.muted },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  bodyText: { fontSize: 14, lineHeight: 21, color: COLORS.slate },
  safetyCard: {
    backgroundColor: COLORS.warningTint,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 16,
    gap: 6,
  },
  safetyTitle: { fontSize: 14, fontWeight: '800', color: '#92400E' },
  safetyText: { fontSize: 13, lineHeight: 19, color: '#92400E' },
  stepsList: { gap: 10, marginTop: 4 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stepNum: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  stepText: { flex: 1, fontSize: 13, lineHeight: 19, color: COLORS.slate },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 15,
    marginTop: 4,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
});
