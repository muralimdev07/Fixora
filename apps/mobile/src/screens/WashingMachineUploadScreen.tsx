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
import { COLORS, type ChatAttachment } from '@fixora/shared';
import { useAuth } from '@/context/AuthContext';
import {
  analyzeWashingMachineImageApi,
  type WashingMachineAnalysis,
} from '@/lib/api';
import type { CustomerRootStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = NativeStackScreenProps<CustomerRootStackParamList, 'WashingMachineUpload'>;

interface SelectedMachinePhoto extends ChatAttachment {
  mimeType?: string;
}

const SYMPTOM_OPTIONS = [
  'Machine not starting',
  'Water not draining',
  'Drum not spinning',
  'Unusual noise',
  'Water leakage',
  'Excessive vibration',
  'Other problem',
] as const;

function ResultBulletSection({
  title,
  icon,
  iconColor,
  items,
  emptyLabel,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  items: string[];
  emptyLabel: string;
}) {
  return (
    <View style={styles.resultCard}>
      <View style={styles.resultHeader}>
        <View style={[styles.resultIconWrap, { backgroundColor: `${iconColor}14` }]}>
          <Ionicons name={icon} size={17} color={iconColor} />
        </View>
        <Text style={styles.resultTitle}>{title}</Text>
      </View>
      {items.length > 0 ? (
        <View style={styles.bulletList}>
          {items.map((item, idx) => (
            <View key={`${title}-${idx}`} style={styles.bulletRow}>
              <View style={styles.bulletDot} />
              <Text style={styles.bulletText}>{item}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.emptySectionText}>{emptyLabel}</Text>
      )}
    </View>
  );
}

export function WashingMachineUploadScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [selectedPhoto, setSelectedPhoto] = useState<SelectedMachinePhoto | null>(null);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [otherProblemText, setOtherProblemText] = useState('');
  const [pickingSource, setPickingSource] = useState<'camera' | 'gallery' | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<WashingMachineAnalysis | null>(null);

  const hasOtherSelected = selectedSymptoms.includes('Other problem');

  const toggleSymptom = (label: string) => {
    if (analyzing) return;
    setAnalysisError(null);
    setSelectedSymptoms((prev) => {
      if (prev.includes(label)) {
        if (label === 'Other problem') {
          setOtherProblemText('');
        }
        return prev.filter((item) => item !== label);
      }
      return [...prev, label];
    });
  };

  const applySelectedAsset = (asset: ImagePicker.ImagePickerAsset, fallbackName: string) => {
    setSelectedPhoto({
      id: `wm-${Date.now()}`,
      uri: asset.uri,
      name: asset.fileName || fallbackName,
      mimeType: asset.mimeType || 'image/jpeg',
    });
    setAnalysisResult(null);
    setAnalysisError(null);
  };

  const handleTakePhoto = async () => {
    if (pickingSource || analyzing) return;
    setPickingSource('camera');

    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Camera Permission Required',
          'Please allow camera access in your device settings to take a photo of your washing machine.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });

      if (!result.canceled && result.assets[0]) {
        applySelectedAsset(result.assets[0], 'washing-machine-camera.jpg');
      }
    } catch {
      Alert.alert(
        'Camera Unavailable',
        'Unable to open the camera on this device. You can choose a photo from your gallery instead.'
      );
    } finally {
      setPickingSource(null);
    }
  };

  const handleChooseFromGallery = async () => {
    if (pickingSource || analyzing) return;
    setPickingSource('gallery');

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Gallery Permission Required',
          'Please allow photo library access in your device settings to choose a washing machine photo.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });

      if (!result.canceled && result.assets[0]) {
        applySelectedAsset(result.assets[0], 'washing-machine-gallery.jpg');
      }
    } catch {
      Alert.alert(
        'Gallery Unavailable',
        'Unable to open the photo gallery right now. Please try again.'
      );
    } finally {
      setPickingSource(null);
    }
  };

  const handleRemovePhoto = () => {
    if (analyzing) return;
    setSelectedPhoto(null);
    setAnalysisResult(null);
    setAnalysisError(null);
  };

  const handleAnalyzePhoto = async () => {
    if (!selectedPhoto || analyzing) return;
    if (!token) {
      setAnalysisError('Your session token is missing. Please sign in again.');
      return;
    }

    if (hasOtherSelected && !otherProblemText.trim()) {
      setAnalysisError('Please describe the issue when "Other problem" is selected.');
      return;
    }

    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const response = await analyzeWashingMachineImageApi(token, selectedPhoto, {
        symptoms: selectedSymptoms,
        otherProblem: hasOtherSelected ? otherProblemText.trim() : undefined,
      });
      setAnalysisResult(response.analysis);
    } catch (error) {
      setAnalysisError(
        error instanceof Error ? error.message : 'Unable to analyze washing machine image.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const isBusy = pickingSource !== null || analyzing;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={10}
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.75 }]}
        >
          <Ionicons name="arrow-back" size={20} color={COLORS.navy} />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>Washing Machine</Text>
          <Text style={styles.headerSub}>Gemini Vision Inspection</Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.instructionCard}>
            <Ionicons name="information-circle-outline" size={20} color={COLORS.primary} />
            <Text style={styles.instructionText}>
              Upload a clear photo of your washing machine or its visible problem area.
            </Text>
          </View>

          {/* Photo Frame */}
          <View style={styles.previewCard}>
            {selectedPhoto ? (
              <>
                <View style={styles.imageFrame}>
                  <Image
                    source={{ uri: selectedPhoto.uri }}
                    style={styles.previewImage}
                    resizeMode="contain"
                  />
                </View>
                <View style={styles.photoMetaRow}>
                  <View style={styles.photoMetaLeft}>
                    <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
                    <Text style={styles.photoName} numberOfLines={1}>
                      {selectedPhoto.name}
                    </Text>
                  </View>
                  <View style={styles.readyBadge}>
                    <Text style={styles.readyBadgeText}>Ready</Text>
                  </View>
                </View>
              </>
            ) : (
              <View style={styles.emptyPreview}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="camera-outline" size={30} color={COLORS.primary} />
                </View>
                <Text style={styles.emptyTitle}>No photo selected yet</Text>
                <Text style={styles.emptySubtitle}>
                  Use your camera or choose a photo from your gallery below.
                </Text>
              </View>
            )}
          </View>

          {/* Symptom Selection */}
          <View style={styles.symptomsCard}>
            <Text style={styles.symptomsTitle}>What problem are you facing?</Text>
            <Text style={styles.symptomsSubtitle}>
              Optional • Select one or more symptoms
            </Text>

            <View style={styles.symptomsGrid}>
              {SYMPTOM_OPTIONS.map((symptom) => {
                const selected = selectedSymptoms.includes(symptom);
                return (
                  <Pressable
                    key={symptom}
                    onPress={() => toggleSymptom(symptom)}
                    disabled={analyzing}
                    style={({ pressed }) => [
                      styles.symptomChip,
                      selected && styles.symptomChipSelected,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name={selected ? 'checkbox' : 'square-outline'}
                      size={17}
                      color={selected ? '#FFFFFF' : COLORS.muted}
                    />
                    <Text
                      style={[
                        styles.symptomChipText,
                        selected && styles.symptomChipTextSelected,
                      ]}
                    >
                      {symptom}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {hasOtherSelected ? (
              <View style={styles.otherInputWrap}>
                <Text style={styles.otherInputLabel}>Describe your other problem</Text>
                <TextInput
                  value={otherProblemText}
                  onChangeText={(text) => {
                    setOtherProblemText(text);
                    if (analysisError) setAnalysisError(null);
                  }}
                  placeholder="e.g., Door stays locked after cycle finishes"
                  placeholderTextColor="#94A3B8"
                  maxLength={300}
                  multiline
                  editable={!analyzing}
                  style={styles.otherInput}
                />
              </View>
            ) : null}
          </View>

          {analysisError ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color={COLORS.danger} />
              <Text style={styles.errorText}>{analysisError}</Text>
            </View>
          ) : null}

          {/* Action Buttons */}
          <View style={styles.actionsStack}>
            {selectedPhoto ? (
              <Pressable
                onPress={handleAnalyzePhoto}
                disabled={isBusy}
                style={({ pressed }) => [
                  styles.analyzeBtn,
                  isBusy && styles.disabledBtn,
                  pressed && { opacity: 0.9 },
                ]}
              >
                {analyzing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="sparkles" size={18} color={UI.midnightGlow} />
                )}
                <Text style={styles.primaryBtnText}>
                  {analyzing ? 'Analyzing with Gemini Vision...' : 'Analyze Photo'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={handleTakePhoto}
              disabled={isBusy}
              style={({ pressed }) => [
                selectedPhoto ? styles.secondaryBtn : styles.primaryBtn,
                isBusy && styles.disabledBtn,
                pressed && { opacity: 0.88 },
              ]}
            >
              {pickingSource === 'camera' ? (
                <ActivityIndicator
                  size="small"
                  color={selectedPhoto ? COLORS.primary : '#FFFFFF'}
                />
              ) : (
                <Ionicons
                  name="camera-outline"
                  size={20}
                  color={selectedPhoto ? COLORS.primary : '#FFFFFF'}
                />
              )}
              <Text style={selectedPhoto ? styles.secondaryBtnText : styles.primaryBtnText}>
                {selectedPhoto ? 'Replace Using Camera' : 'Take Photo'}
              </Text>
            </Pressable>

            <Pressable
              onPress={handleChooseFromGallery}
              disabled={isBusy}
              style={({ pressed }) => [
                styles.secondaryBtn,
                isBusy && styles.disabledBtn,
                pressed && { backgroundColor: COLORS.primaryLight },
              ]}
            >
              {pickingSource === 'gallery' ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Ionicons name="images-outline" size={20} color={COLORS.primary} />
              )}
              <Text style={styles.secondaryBtnText}>
                {selectedPhoto ? 'Select Another Photo from Gallery' : 'Choose Photo from Gallery'}
              </Text>
            </Pressable>

            {selectedPhoto ? (
              <Pressable
                onPress={handleRemovePhoto}
                disabled={isBusy}
                style={({ pressed }) => [
                  styles.removeBtn,
                  isBusy && styles.disabledBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="trash-outline" size={18} color="#B91C1C" />
                <Text style={styles.removeBtnText}>Remove Photo</Text>
              </Pressable>
            ) : null}
          </View>

          {analysisResult ? (
            <View style={styles.resultsStack}>
              <ResultBulletSection
                title="Visible Observations"
                icon="eye-outline"
                iconColor={COLORS.primary}
                items={analysisResult.visibleObservations}
                emptyLabel="No distinct visual details reported."
              />

              <ResultBulletSection
                title="Identified Components"
                icon="hardware-chip-outline"
                iconColor={COLORS.cyan}
                items={analysisResult.identifiedComponents}
                emptyLabel="No specific washing machine components clearly recognizable."
              />

              <ResultBulletSection
                title="Possible Visible Faults"
                icon="alert-circle-outline"
                iconColor={COLORS.warning}
                items={analysisResult.possibleVisibleFaults}
                emptyLabel="No obvious visible external faults detected."
              />

              <ResultBulletSection
                title="Reported Symptoms"
                icon="list-outline"
                iconColor={COLORS.slate}
                items={analysisResult.reportedSymptoms}
                emptyLabel="None reported (image-only inspection)."
              />

              <ResultBulletSection
                title="Potential Causes (Possibilities)"
                icon="help-circle-outline"
                iconColor={COLORS.primary}
                items={analysisResult.potentialCauses}
                emptyLabel="No potential causes could be inferred."
              />

              <ResultBulletSection
                title="Recommended Safe Checks"
                icon="checkmark-done-outline"
                iconColor={COLORS.success}
                items={analysisResult.recommendedChecks}
                emptyLabel="No specific user checks recommended."
              />

              <View style={styles.safetyCard}>
                <View style={styles.resultHeader}>
                  <View style={[styles.resultIconWrap, { backgroundColor: '#FEF3C7' }]}>
                    <Ionicons name="warning-outline" size={17} color="#B45309" />
                  </View>
                  <Text style={styles.safetyTitle}>Safety Warnings</Text>
                </View>
                <View style={styles.bulletList}>
                  {analysisResult.safetyWarnings.map((warning, idx) => (
                    <View key={`warn-${idx}`} style={styles.bulletRow}>
                      <View style={[styles.bulletDot, { backgroundColor: '#B45309' }]} />
                      <Text style={styles.safetyText}>{warning}</Text>
                    </View>
                  ))}
                </View>
              </View>

              <View style={styles.resultCard}>
                <View style={styles.confidenceHeaderRow}>
                  <View style={styles.resultHeader}>
                    <View style={[styles.resultIconWrap, { backgroundColor: COLORS.surfaceSubtle }]}>
                      <Ionicons name="shield-checkmark-outline" size={17} color={COLORS.slate} />
                    </View>
                    <Text style={styles.resultTitle}>Confidence &amp; Limitations</Text>
                  </View>
                  <View style={styles.confidenceBadge}>
                    <Text style={styles.confidenceBadgeText}>
                      {analysisResult.confidenceAndLimitations.confidenceLevel.toUpperCase()}
                    </Text>
                  </View>
                </View>
                <Text style={styles.bulletText}>
                  {analysisResult.confidenceAndLimitations.summary}
                </Text>
                <View style={styles.bulletList}>
                  {analysisResult.confidenceAndLimitations.limitations.map((limitation, idx) => (
                    <View key={`lim-${idx}`} style={styles.bulletRow}>
                      <View style={styles.bulletDot} />
                      <Text style={styles.limitationText}>{limitation}</Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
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
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.navy,
  },
  headerSub: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 30,
    gap: 14,
  },
  instructionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  instructionText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.slate,
    fontWeight: '500',
  },
  previewCard: {
    ...UI.card,
    ...UI.shadow,
    padding: 14,
  },
  imageFrame: {
    width: '100%',
    height: 240,
    borderRadius: 14,
    backgroundColor: UI.midnightBg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  photoMetaRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  photoMetaLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  photoName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.navy,
  },
  readyBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.successTint,
  },
  readyBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#047857',
  },
  emptyPreview: {
    minHeight: 196,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.primaryBorder,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  emptyIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    marginTop: 12,
    fontSize: 15.5,
    fontWeight: '800',
    color: COLORS.navy,
  },
  emptySubtitle: {
    marginTop: 5,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.muted,
    textAlign: 'center',
  },
  symptomsCard: {
    ...UI.card,
    ...UI.shadow,
    padding: 16,
  },
  symptomsTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: COLORS.navy,
  },
  symptomsSubtitle: {
    marginTop: 3,
    fontSize: 12.5,
    color: COLORS.muted,
  },
  symptomsGrid: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  symptomChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  symptomChipSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  symptomChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.slate,
  },
  symptomChipTextSelected: {
    color: '#FFFFFF',
  },
  otherInputWrap: {
    marginTop: 14,
  },
  otherInputLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.slate,
    marginBottom: 6,
  },
  otherInput: {
    minHeight: 74,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.navy,
    textAlignVertical: 'top',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: '#991B1B',
    fontWeight: '600',
  },
  actionsStack: {
    gap: 10,
  },
  analyzeBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: UI.midnightBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  removeBtn: {
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  removeBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#B91C1C',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  resultsStack: {
    gap: 12,
    marginTop: 4,
  },
  resultCard: {
    ...UI.card,
    ...UI.shadow,
    padding: 16,
    gap: 10,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  resultIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.navy,
  },
  bulletList: {
    gap: 7,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
    marginTop: 6,
  },
  bulletText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.slate,
  },
  emptySectionText: {
    fontSize: 13,
    color: COLORS.muted,
    fontStyle: 'italic',
  },
  safetyCard: {
    borderRadius: 18,
    padding: 16,
    gap: 10,
    backgroundColor: COLORS.warningTint,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  safetyTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#92400E',
  },
  safetyText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: '#78350F',
    fontWeight: '500',
  },
  confidenceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  confidenceBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
  },
  confidenceBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
  },
  limitationText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.muted,
  },
});
