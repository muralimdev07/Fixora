import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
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
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import {
  COLORS,
  QUICK_DIAGNOSIS_PROMPTS,
  RESOLVEAI_APPLIANCES,
  RESOLVEAI_BRANDS,
} from '@fixora/shared';
import { useAuth } from '@/context/AuthContext';
import { submitMobileComplaintApi } from '@/lib/api';
import type { CustomerRootStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<CustomerRootStackParamList, 'RaiseComplaint'>;

export function RaiseComplaintScreen({ navigation, route }: Props) {
  const { token } = useAuth();

  const [applianceType, setApplianceType] = useState<string>(
    route.params?.initialApplianceType || 'washing_machine'
  );
  const [brand, setBrand] = useState<string>(route.params?.initialBrand || 'Samsung');
  const [model, setModel] = useState<string>(route.params?.initialModel || '');
  const [description, setDescription] = useState<string>(
    route.params?.initialDescription || ''
  );
  const [attachedImage, setAttachedImage] = useState<{
    uri: string;
    name: string;
    mimeType?: string;
  } | null>(
    route.params?.initialImage
      ? { uri: route.params.initialImage.uri, name: route.params.initialImage.name }
      : null
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickPhotoFromGallery = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Photo Permission Needed',
        'Please allow photo library access to attach an optional appliance photo.'
      );
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets[0]) {
      const asset = res.assets[0];
      setAttachedImage({
        uri: asset.uri,
        name: asset.fileName || 'complaint-photo.jpg',
        mimeType: asset.mimeType || 'image/jpeg',
      });
    }
  };

  const capturePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Camera Permission Needed',
        'Please allow camera access to capture an optional appliance photo.'
      );
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets[0]) {
      const asset = res.assets[0];
      setAttachedImage({
        uri: asset.uri,
        name: asset.fileName || 'camera-complaint.jpg',
        mimeType: asset.mimeType || 'image/jpeg',
      });
    }
  };

  const submitComplaint = async (confirmRecurrence = false) => {
    if (submitting || !token) return;
    setSubmitting(true);
    try {
      const res = await submitMobileComplaintApi(token, {
        applianceType,
        brand,
        model: model.trim(),
        description: description.trim(),
        confirmRecurrence,
        image: attachedImage,
      });
      if (res.recurrenceConfirmationNeeded && !confirmRecurrence) {
        Alert.alert(
          'Previous Resolved Ticket Found',
          res.message,
          [
            {
              text: 'View Old Ticket',
              style: 'cancel',
              onPress: () => {
                if (res.ticket?.id) {
                  navigation.replace('ComplaintDetail', {
                    complaintId: res.ticket.id,
                  });
                }
              },
            },
            {
              text: 'Yes, Same Issue Returned',
              onPress: () => {
                void submitComplaint(true);
              },
            },
          ]
        );
        return;
      }
      if (res.ticket?.id) {
        navigation.replace('ComplaintDetail', {
          complaintId: res.ticket.id,
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit complaint. Please verify backend and AI service are running.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setError(null);

    if (!token) {
      setError('Session expired. Please sign in again.');
      return;
    }
    if (description.trim().length < 5) {
      setError('Please describe your query or complaint (at least 5 characters).');
      return;
    }

    await submitComplaint(false);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
        </Pressable>
        <View style={styles.flex}>
          <Text style={styles.headerTitle}>Raise a Complaint</Text>
          <Text style={styles.headerSub}>
            TechCare AI 5-Agent Triage • Manual RAG &amp; Ticket Tracking
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color="#B91C1C" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.aiAgentIntroCard}>
            <FixoraBotMascot size="sm" showOrbits={false} mood="happy" />
            <View style={styles.flex}>
              <Text style={styles.aiAgentIntroTitle}>TechCare AI 5-Agent Diagnosis</Text>
              <Text style={styles.aiAgentIntroSub}>
                Describe your appliance issue and tap Analyze to get verified troubleshooting, safety risk check, and instant ticket tracking.
              </Text>
            </View>
          </View>

          {/* Appliance Category */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>1. Select Appliance Category</Text>
            <View style={styles.chipWrap}>
              {RESOLVEAI_APPLIANCES.map((item) => {
                const active = applianceType === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setApplianceType(item.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Brand & Model */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>2. Brand &amp; Model Details</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.brandRow}
            >
              {RESOLVEAI_BRANDS.map((b) => {
                const active = brand === b;
                return (
                  <Pressable
                    key={b}
                    onPress={() => setBrand(b)}
                    style={[styles.brandChip, active && styles.brandChipActive]}
                  >
                    <Text style={[styles.brandText, active && styles.brandTextActive]}>
                      {b}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={styles.inputLabel}>Model Name / Number (Optional)</Text>
            <TextInput
              value={model}
              onChangeText={setModel}
              placeholder="e.g. WW70T502DAN, Dual Inverter, SilencePlus"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
            />
          </View>

          {/* Complaint Description */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>3. Describe Your Query or Complaint</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              placeholder="Describe the issue, display error codes (e.g. 5C, E24, CH05), or safety symptoms..."
              placeholderTextColor={COLORS.muted}
              style={styles.textArea}
            />

            <Text style={styles.helperHint}>Quick example prompts:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.examplesRow}
            >
              {QUICK_DIAGNOSIS_PROMPTS.map((q, idx) => (
                <Pressable
                  key={idx}
                  onPress={() => setDescription(q)}
                  style={styles.exampleChip}
                >
                  <Text style={styles.exampleChipText} numberOfLines={1}>
                    {q}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          {/* Optional Secondary Image Attachment */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>
              4. Optional Photo Attachment (Secondary Vision Support)
            </Text>
            <Text style={styles.optionalSub}>
              Attach a photo if you want TechCare AI Vision to read visible error codes or exterior symptoms before passing context to the complaint agents. Hidden internal faults cannot be confirmed from photos alone.
            </Text>

            {attachedImage ? (
              <View style={styles.previewRow}>
                <Image source={{ uri: attachedImage.uri }} style={styles.previewImg} />
                <View style={styles.flex}>
                  <Text style={styles.previewName} numberOfLines={1}>
                    {attachedImage.name}
                  </Text>
                  <Text style={styles.previewHint}>Attached for secondary visual check</Text>
                </View>
                <Pressable onPress={() => setAttachedImage(null)} hitSlop={8}>
                  <Ionicons name="close-circle" size={22} color="#DC2626" />
                </Pressable>
              </View>
            ) : (
              <View style={styles.mediaRow}>
                <Pressable onPress={pickPhotoFromGallery} style={styles.mediaBtn}>
                  <Ionicons name="images-outline" size={18} color={COLORS.primary} />
                  <Text style={styles.mediaBtnText}>Gallery Photo</Text>
                </Pressable>
                <Pressable onPress={capturePhoto} style={styles.mediaBtn}>
                  <Ionicons name="camera-outline" size={18} color={COLORS.cyan} />
                  <Text style={styles.mediaBtnText}>Take Photo</Text>
                </Pressable>
              </View>
            )}
          </View>

          <Pressable
            onPress={handleSubmit}
            disabled={submitting}
            style={({ pressed }) => [
              styles.submitBtn,
              submitting && styles.disabledBtn,
              pressed && { opacity: 0.9 },
            ]}
          >
            {submitting ? (
              <>
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text style={styles.submitBtnText}>Analyzing with TechCare AI Agents...</Text>
              </>
            ) : (
              <>
                <Ionicons name="sparkles" size={17} color="#FFFFFF" />
                <Text style={styles.submitBtnText}>Analyze &amp; Submit Complaint</Text>
              </>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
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
  headerTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy },
  headerSub: { fontSize: 11.5, color: COLORS.muted, marginTop: 1 },
  scrollContent: { padding: 16, paddingBottom: 34, gap: 14 },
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
  aiAgentIntroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 16,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  aiAgentIntroTitle: { fontSize: 14.5, fontWeight: '800', color: '#0F172A' },
  aiAgentIntroSub: { fontSize: 12, lineHeight: 17, color: '#475569', marginTop: 2 },
  card: { ...UI.card, ...UI.shadow, padding: 16, gap: 10 },
  sectionLabel: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
  },
  chipActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  chipText: { fontSize: 12.5, fontWeight: '600', color: COLORS.slate },
  chipTextActive: { color: COLORS.primary, fontWeight: '800' },
  brandRow: { gap: 8, paddingVertical: 2 },
  brandChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
  },
  brandChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  brandText: { fontSize: 12, fontWeight: '600', color: COLORS.slate },
  brandTextActive: { color: '#FFFFFF', fontWeight: '700' },
  inputLabel: { fontSize: 12, fontWeight: '700', color: COLORS.slate, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: COLORS.navy,
  },
  textArea: {
    minHeight: 104,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: COLORS.navy,
  },
  helperHint: { fontSize: 11.5, fontWeight: '700', color: COLORS.muted },
  examplesRow: { gap: 8 },
  exampleChip: {
    maxWidth: 230,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
  },
  exampleChipText: { fontSize: 11.5, color: COLORS.slate, fontWeight: '600' },
  optionalSub: { fontSize: 12, lineHeight: 17, color: COLORS.muted },
  mediaRow: { flexDirection: 'row', gap: 10 },
  mediaBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  mediaBtnText: { fontSize: 12.5, fontWeight: '700', color: COLORS.navy },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  previewImg: { width: 46, height: 46, borderRadius: 8 },
  previewName: { fontSize: 12.5, fontWeight: '700', color: COLORS.navy },
  previewHint: { fontSize: 11, color: COLORS.muted },
  submitBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  submitBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  disabledBtn: { opacity: 0.65 },
});
