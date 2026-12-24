import { useCallback, useEffect, useRef, useState } from 'react';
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
import { Audio, type AVPlaybackStatus } from 'expo-av';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { COLORS } from '@fixora/shared';
import {
  APPLIANCE_CATALOG,
  getMobileApplianceSpec,
  type ApplianceId,
} from '@/config/appliances';
import { useAuth } from '@/context/AuthContext';
import { useDiagnosisSession } from '@/context/DiagnosisSessionContext';
import {
  analyzeApplianceImageApi,
  type SelectedAudioClip,
} from '@/lib/api';
import {
  computeElapsedRecordingSeconds,
  MAX_AUDIO_DURATION_SECONDS,
  MAX_AUDIO_FILE_BYTES,
  normalizeLocalMediaUri,
  shouldApplyRouteApplianceReset,
  shouldAutoStopRecording,
  startAvRecording,
  stopAvRecording,
  type AvAudioApiLike,
  type RecordingStatusLike,
} from '@/lib/audioRecording';
import { buildDiagnosisResultViewModel } from '@/lib/diagnosisResultViewModel';
import {
  appendValidatedImages,
  MAX_IMAGES_PER_DIAGNOSIS,
  removePhotoById,
  validateAndNormalizeImageAsset,
  type IncomingImageAsset,
  type SelectedAppliancePhoto,
} from '@/lib/imageUpload';
import type { CustomerRootStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type InspectionRoute =
  | RouteProp<CustomerRootStackParamList, 'ApplianceInspection'>
  | RouteProp<CustomerRootStackParamList, 'WashingMachineUpload'>;

type Props = {
  navigation: NativeStackNavigationProp<CustomerRootStackParamList>;
  route: InspectionRoute;
};

export function ApplianceInspectionScreen({ navigation, route }: Props) {
  const { token, testServerConnection } = useAuth();
  const {
    activeSession,
    setDiagnosisSession,
    clearDiagnosisSession,
  } = useDiagnosisSession();
  const initialAppliance: ApplianceId =
    route.params && 'applianceType' in route.params && route.params.applianceType
      ? route.params.applianceType
      : 'washing_machine';
  const stagedParam =
    route.params && 'stagedAttachment' in route.params
      ? route.params.stagedAttachment
      : undefined;

  const [selectedAppliance, setSelectedAppliance] = useState<ApplianceId>(initialAppliance);
  const [selectedPhotos, setSelectedPhotos] = useState<SelectedAppliancePhoto[]>(() => {
    if (!stagedParam?.uri) return [];
    const { photo } = validateAndNormalizeImageAsset(
      { uri: stagedParam.uri, fileName: stagedParam.name, mimeType: 'image/jpeg' },
      `${initialAppliance}-staged.jpg`
    );
    return photo ? [{ ...photo, id: stagedParam.id || photo.id }] : [];
  });
  const [selectedAudio, setSelectedAudio] = useState<SelectedAudioClip | null>(null);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [otherProblemText, setOtherProblemText] = useState('');
  const [applianceNameText, setApplianceNameText] = useState('');
  const [brandText, setBrandText] = useState('');
  const [modelText, setModelText] = useState('');
  const [pickingSource, setPickingSource] = useState<'camera' | 'gallery' | 'audio' | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionHint, setConnectionHint] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [startingRecording, setStartingRecording] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingDurationMillis, setRecordingDurationMillis] = useState(0);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [pickedAudioDurationSec, setPickedAudioDurationSec] = useState<number | null>(null);

  const recordingRef = useRef<Audio.Recording | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);
  const startingRecordingRef = useRef(false);
  const stoppingRecordingRef = useRef(false);
  const recordingDurationRef = useRef(0);
  const lastLoggedRecordingSecRef = useRef(-1);
  const lastRouteApplianceRef = useRef<ApplianceId | undefined>(
    route.params && 'applianceType' in route.params ? route.params.applianceType : undefined
  );
  const stopAudioRecordingRef = useRef<() => Promise<void>>(async () => {});

  const spec = getMobileApplianceSpec(selectedAppliance);
  const hasOtherSelected = selectedSymptoms.includes('Other problem');
  const currentSessionForAppliance =
    activeSession && activeSession.selectedAppliance === selectedAppliance
      ? activeSession
      : null;
  const completedSessionVm = currentSessionForAppliance
    ? buildDiagnosisResultViewModel(currentSessionForAppliance.analysisResult, {
        selectedApplianceId: currentSessionForAppliance.selectedAppliance,
        selectedApplianceTitle: currentSessionForAppliance.applianceTitle,
        selectedPhotoCount: currentSessionForAppliance.selectedPhotoCount,
        hasAudioInput: currentSessionForAppliance.hasAudioInput,
      })
    : null;

  const unloadAudioSound = useCallback(async () => {
    const activeSound = soundRef.current;
    soundRef.current = null;
    setIsPlayingAudio(false);
    if (activeSound) {
      await activeSound.stopAsync().catch(() => {});
      await activeSound.unloadAsync().catch(() => {});
    }
  }, []);

  const avAudioApi: AvAudioApiLike = {
    requestPermissionsAsync: () => Audio.requestPermissionsAsync(),
    setAudioModeAsync: (mode) => Audio.setAudioModeAsync(mode),
    createRecordingAsync: (onStatusUpdate, progressIntervalMs) =>
      Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY,
        onStatusUpdate,
        progressIntervalMs
      ),
  };

  const handleStopAudioRecording = useCallback(async (reason = 'user_or_auto') => {
    const activeRecording = recordingRef.current;
    if (stoppingRecordingRef.current || !activeRecording) return;
    stoppingRecordingRef.current = true;
    console.log('[FixoraAudio] handleStopAudioRecording triggered:', {
      reason,
      elapsedMillis: recordingDurationRef.current,
    });
    try {
      const stopResult = await stopAvRecording({
        audioApi: { setAudioModeAsync: (mode) => Audio.setAudioModeAsync(mode) },
        recording: activeRecording,
        applianceId: selectedAppliance,
        fallbackDurationMillis: recordingDurationRef.current,
      });

      recordingRef.current = null;
      setIsRecordingAudio(false);
      setRecordingDurationMillis(0);
      recordingDurationRef.current = 0;
      lastLoggedRecordingSecRef.current = -1;

      if (stopResult.clip) {
        await unloadAudioSound();
        setPickedAudioDurationSec(stopResult.clip.durationSeconds ?? null);
        setSelectedAudio(stopResult.clip);
        clearDiagnosisSession();
        setAnalysisError(null);
      } else if (stopResult.errorMessage) {
        setAnalysisError(stopResult.errorMessage);
      }
    } catch (err) {
      console.error('[FixoraAudio] handleStopAudioRecording unexpected error:', err);
      recordingRef.current = null;
      setIsRecordingAudio(false);
      setAnalysisError('Unable to finalize audio recording. Please try recording again.');
    } finally {
      stoppingRecordingRef.current = false;
    }
  }, [selectedAppliance, unloadAudioSound]);

  stopAudioRecordingRef.current = () => handleStopAudioRecording('route_param_change');

  useEffect(() => {
    return () => {
      if (recordingRef.current) {
        console.log('[FixoraAudio] Unmounting screen with active recording; cleaning up.');
        void recordingRef.current.stopAndUnloadAsync().catch(() => {});
        recordingRef.current = null;
      }
      if (soundRef.current) {
        void soundRef.current.unloadAsync().catch(() => {});
        soundRef.current = null;
      }
    };
  }, []);

  const routeApplianceParam: ApplianceId | undefined =
    route.params && 'applianceType' in route.params ? route.params.applianceType : undefined;

  useEffect(() => {
    if (!shouldApplyRouteApplianceReset(routeApplianceParam, lastRouteApplianceRef.current)) {
      return;
    }
    lastRouteApplianceRef.current = routeApplianceParam;
    if (routeApplianceParam) {
      if (recordingRef.current) {
        void stopAudioRecordingRef.current();
      }
      setSelectedAppliance(routeApplianceParam);
      setSelectedSymptoms([]);
      setOtherProblemText('');
      setApplianceNameText('');
      setBrandText('');
      setModelText('');
      clearDiagnosisSession();
      setAnalysisError(null);
      setConnectionHint(null);
    }
  }, [clearDiagnosisSession, routeApplianceParam]);

  useEffect(() => {
    if (stagedParam?.uri) {
      setSelectedPhotos((prev) => {
        const { nextPhotos } = appendValidatedImages({
          existingPhotos: prev,
          incomingAssets: [
            {
              uri: stagedParam.uri,
              fileName: stagedParam.name,
              mimeType: 'image/jpeg',
            },
          ],
          applianceId: selectedAppliance,
          sourcePrefix: 'gallery',
        });
        return nextPhotos;
      });
      clearDiagnosisSession();
      setAnalysisError(null);
    }
  }, [clearDiagnosisSession, selectedAppliance, stagedParam]);

  const handleSelectAppliance = (id: ApplianceId) => {
    if (analyzing || isRecordingAudio || startingRecording || id === selectedAppliance) return;
    void unloadAudioSound();
    setSelectedAppliance(id);
    setSelectedSymptoms([]);
    setOtherProblemText('');
    setApplianceNameText('');
    setBrandText('');
    setModelText('');
    clearDiagnosisSession();
    setAnalysisError(null);
    setConnectionHint(null);
  };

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

  const applySelectedAssets = (
    assets: IncomingImageAsset[],
    sourcePrefix: 'camera' | 'gallery'
  ) => {
    const { nextPhotos, addedCount, errorMessage } = appendValidatedImages({
      existingPhotos: selectedPhotos,
      incomingAssets: assets,
      applianceId: selectedAppliance,
      sourcePrefix,
    });

    if (addedCount > 0) {
      setSelectedPhotos(nextPhotos);
      clearDiagnosisSession();
    }
    setAnalysisError(errorMessage);
  };

  const pickImageFromSource = async (source: 'camera' | 'gallery') => {
    if (pickingSource || analyzing) return;

    if (selectedPhotos.length >= MAX_IMAGES_PER_DIAGNOSIS) {
      setAnalysisError(
        `Maximum ${MAX_IMAGES_PER_DIAGNOSIS} images allowed per diagnosis. Remove an existing photo before adding another.`
      );
      return;
    }

    setPickingSource(source);
    try {
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert(
            'Camera Permission Required',
            `Please allow camera access in your device settings to take a photo of your ${spec.title.toLowerCase()}.`
          );
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.85,
        });
        if (!result.canceled && result.assets[0]) {
          applySelectedAssets([result.assets[0]], 'camera');
        }
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert(
            'Gallery Permission Required',
            `Please allow photo library access in your device settings to choose ${spec.title.toLowerCase()} photos.`
          );
          return;
        }
        const remainingSlots = Math.max(1, MAX_IMAGES_PER_DIAGNOSIS - selectedPhotos.length);
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsMultipleSelection: true,
          selectionLimit: remainingSlots,
          allowsEditing: false,
          quality: 0.85,
        });
        if (!result.canceled && result.assets.length > 0) {
          applySelectedAssets(result.assets, 'gallery');
        }
      }
    } catch {
      Alert.alert(
        source === 'camera' ? 'Camera Unavailable' : 'Gallery Unavailable',
        source === 'camera'
          ? 'Unable to open the camera on this device. You can choose photos from your gallery instead.'
          : 'Unable to open the photo gallery right now. Please try again.'
      );
    } finally {
      setPickingSource(null);
    }
  };

  const handleTakePhoto = () => pickImageFromSource('camera');
  const handleChooseFromGallery = () => pickImageFromSource('gallery');

  const handleRecordingStatusUpdate = useCallback(
    (status: RecordingStatusLike) => {
      const millis = Number(status.durationMillis || 0);
      recordingDurationRef.current = millis;
      setRecordingDurationMillis(millis);

      const sec = Math.floor(millis / 1000);
      if (sec !== lastLoggedRecordingSecRef.current || status.isDoneRecording) {
        lastLoggedRecordingSecRef.current = sec;
        console.log('[FixoraAudio] Status update:', {
          canRecord: status.canRecord,
          isRecording: status.isRecording,
          isDoneRecording: status.isDoneRecording,
          durationMillis: millis,
        });
      }

      if (
        shouldAutoStopRecording(
          Boolean(status.isRecording),
          millis,
          stoppingRecordingRef.current
        )
      ) {
        void handleStopAudioRecording('max_duration_30s');
      }
    },
    [handleStopAudioRecording]
  );

  const handleStartAudioRecording = async () => {
    if (
      pickingSource ||
      analyzing ||
      isRecordingAudio ||
      startingRecordingRef.current
    ) {
      console.log('[FixoraAudio] Record button tap ignored while busy:', {
        pickingSource,
        analyzing,
        isRecordingAudio,
        starting: startingRecordingRef.current,
      });
      return;
    }

    startingRecordingRef.current = true;
    setStartingRecording(true);
    setAnalysisError(null);
    lastLoggedRecordingSecRef.current = -1;
    console.log('[FixoraAudio] Record button tapped:', { appliance: selectedAppliance });

    try {
      await unloadAudioSound();
      if (recordingRef.current) {
        await recordingRef.current.stopAndUnloadAsync().catch(() => {});
        recordingRef.current = null;
      }

      const result = await startAvRecording({
        audioApi: avAudioApi,
        onStatusUpdate: handleRecordingStatusUpdate,
        progressIntervalMs: 250,
      });

      if (!result.ok) {
        if (result.reason === 'permission_denied') {
          Alert.alert(
            'Microphone Permission Required',
            `Please allow microphone access in your device settings to record ${spec.title.toLowerCase()} sounds.`
          );
          return;
        }
        const message =
          result.errorMessage ||
          'Unable to start audio recording right now. You can upload an existing audio clip instead.';
        setAnalysisError(message);
        Alert.alert('Audio Recording Unavailable', message);
        return;
      }

      recordingRef.current = result.recording as unknown as Audio.Recording;
      recordingDurationRef.current = Number(result.status?.durationMillis || 0);
      setRecordingDurationMillis(recordingDurationRef.current);
      setIsRecordingAudio(true);
      console.log('[FixoraAudio] Recording active in UI:', {
        durationMillis: recordingDurationRef.current,
        isRecording: result.status?.isRecording,
      });
    } catch (err) {
      console.error('[FixoraAudio] handleStartAudioRecording exception:', err);
      const fallbackMsg =
        'Unable to start audio recording right now. You can upload an existing audio clip instead.';
      setAnalysisError(fallbackMsg);
      Alert.alert('Audio Recording Unavailable', fallbackMsg);
    } finally {
      startingRecordingRef.current = false;
      setStartingRecording(false);
    }
  };

  const handlePickAudioFile = async () => {
    if (pickingSource || analyzing || isRecordingAudio || startingRecording) return;
    setPickingSource('audio');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['audio/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        if (typeof asset.size === 'number' && asset.size > MAX_AUDIO_FILE_BYTES) {
          setAnalysisError(
            'Selected audio file exceeds 10 MB. Please choose a shorter clip (max 30 seconds).'
          );
          return;
        }
        if (typeof asset.size === 'number' && asset.size <= 0) {
          setAnalysisError('Selected audio file is empty.');
          return;
        }

        await unloadAudioSound();
        const normalizedUri = normalizeLocalMediaUri(asset.uri);
        let verifiedDurationSec: number | undefined;

        try {
          const { sound, status } = await Audio.Sound.createAsync(
            { uri: normalizedUri },
            { shouldPlay: false }
          );
          if (status.isLoaded && typeof status.durationMillis === 'number' && status.durationMillis > 0) {
            const sec = Math.round((status.durationMillis / 1000) * 10) / 10;
            if (sec > MAX_AUDIO_DURATION_SECONDS + 0.5) {
              await sound.unloadAsync().catch(() => {});
              setSelectedAudio(null);
              setPickedAudioDurationSec(null);
              setAnalysisError(
                `Selected audio file is ${Math.round(sec)}s long. Please keep audio clips to ${MAX_AUDIO_DURATION_SECONDS} seconds or shorter.`
              );
              return;
            }
            verifiedDurationSec = sec;
          }
          await sound.unloadAsync().catch(() => {});
        } catch {
          // Proceed with upload and let backend validate if metadata probe is unavailable.
        }

        setPickedAudioDurationSec(verifiedDurationSec ?? null);
        setSelectedAudio({
          uri: normalizedUri,
          name: asset.name || `${selectedAppliance}-audio.m4a`,
          mimeType: asset.mimeType || 'audio/m4a',
          sizeBytes: asset.size,
          durationSeconds: verifiedDurationSec,
        });
        clearDiagnosisSession();
        setAnalysisError(null);
      }
    } catch {
      Alert.alert(
        'Audio Picker Unavailable',
        'Unable to choose an audio file right now. Please try again.'
      );
    } finally {
      setPickingSource(null);
    }
  };

  const handleToggleAudioPlayback = async () => {
    if (!selectedAudio || isRecordingAudio || startingRecording || analyzing) return;
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      });

      if (soundRef.current) {
        if (isPlayingAudio) {
          await soundRef.current.pauseAsync();
          setIsPlayingAudio(false);
        } else {
          const status = await soundRef.current.getStatusAsync();
          if (
            status.isLoaded &&
            typeof status.durationMillis === 'number' &&
            status.positionMillis >= Math.max(0, status.durationMillis - 120)
          ) {
            await soundRef.current.setPositionAsync(0);
          }
          await soundRef.current.playAsync();
          setIsPlayingAudio(true);
        }
        return;
      }

      const { sound } = await Audio.Sound.createAsync(
        { uri: selectedAudio.uri },
        { shouldPlay: true },
        (status: AVPlaybackStatus) => {
          if (!status.isLoaded) return;
          setIsPlayingAudio(status.isPlaying);
          if (status.didJustFinish) {
            setIsPlayingAudio(false);
          }
        }
      );
      soundRef.current = sound;
      setIsPlayingAudio(true);
    } catch {
      setIsPlayingAudio(false);
    }
  };

  const handleRemoveAudio = () => {
    if (analyzing || isRecordingAudio || startingRecording) return;
    void unloadAudioSound();
    setSelectedAudio(null);
    setPickedAudioDurationSec(null);
    clearDiagnosisSession();
    setAnalysisError(null);
  };

  const handleRemoveSinglePhoto = (photoId: string) => {
    if (analyzing) return;
    setSelectedPhotos((prev) => removePhotoById(prev, photoId));
    clearDiagnosisSession();
    setAnalysisError(null);
  };

  const handleRemoveAllPhotos = () => {
    if (analyzing) return;
    setSelectedPhotos([]);
    clearDiagnosisSession();
    setAnalysisError(null);
  };

  const handleAnalyzePhoto = async () => {
    if (
      (selectedPhotos.length === 0 && !selectedAudio) ||
      analyzing ||
      isRecordingAudio ||
      startingRecording
    ) {
      return;
    }
    if (!token) {
      setAnalysisError('Your session token is missing. Please sign in again.');
      return;
    }

    if (hasOtherSelected && !otherProblemText.trim()) {
      setAnalysisError('Please describe the issue when "Other problem" is selected.');
      return;
    }

    await unloadAudioSound();
    setAnalyzing(true);
    clearDiagnosisSession();
    setAnalysisError(null);
    setConnectionHint(null);
    try {
      const response = await analyzeApplianceImageApi(token, selectedPhotos, {
        applianceType: selectedAppliance,
        applianceName:
          selectedAppliance === 'other_appliance'
            ? applianceNameText.trim() || undefined
            : undefined,
        symptoms: selectedSymptoms,
        otherProblem: hasOtherSelected ? otherProblemText.trim() : undefined,
        brand: brandText.trim() || undefined,
        model: modelText.trim() || undefined,
        audio: selectedAudio
          ? {
              ...selectedAudio,
              durationSeconds:
                selectedAudio.durationSeconds ?? pickedAudioDurationSec ?? undefined,
            }
          : null,
      });

      const sessionId = `diag-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const uploadedAudioClip = selectedAudio
        ? {
            ...selectedAudio,
            durationSeconds:
              selectedAudio.durationSeconds ?? pickedAudioDurationSec ?? undefined,
          }
        : null;
      setDiagnosisSession({
        sessionId,
        selectedAppliance,
        applianceTitle: spec.title,
        applianceName: applianceNameText.trim(),
        brand: brandText.trim(),
        model: modelText.trim(),
        symptoms: [...selectedSymptoms],
        otherProblem: hasOtherSelected ? otherProblemText.trim() : '',
        selectedPhotoCount: selectedPhotos.length,
        uploadedPhotos: selectedPhotos.map((p) => ({
          uri: p.uri,
          name: p.name,
          mimeType: p.mimeType,
        })),
        uploadedAudio: uploadedAudioClip,
        hasAudioInput: Boolean(selectedAudio),
        analysisResult: response.analysis,
        followUpAnswers: {},
        followUpStatusMessage: null,
      });
    } catch (error) {
      setAnalysisError(
        error instanceof Error
          ? error.message
          : `Unable to analyze ${spec.title.toLowerCase()} evidence.`
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleTestConnection = async () => {
    if (testingConnection || analyzing) return;
    setTestingConnection(true);
    setConnectionHint(null);
    try {
      const res = await testServerConnection();
      setConnectionHint(
        `Backend reachable at ${res.url} (${res.database}, ${res.latencyMs}ms). Tap Retry to analyze again.`
      );
    } catch (error) {
      setConnectionHint(
        error instanceof Error ? error.message : 'Unable to reach backend server.'
      );
    } finally {
      setTestingConnection(false);
    }
  };

  const hasPhotos = selectedPhotos.length > 0;
  const isPhotoLimitReached = selectedPhotos.length >= MAX_IMAGES_PER_DIAGNOSIS;
  const isBusy =
    pickingSource !== null ||
    analyzing ||
    isRecordingAudio ||
    startingRecording;
  const recordedSeconds = computeElapsedRecordingSeconds(recordingDurationMillis);
  const analyzeButtonLabel = analyzing
    ? 'TechCare AI is analyzing your appliance...'
    : 'Analyze with TechCare AI Vision';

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
          <Text style={styles.headerTitle}>{spec.title}</Text>
          <Text style={styles.headerSub}>TechCare AI Image Analyzer (Secondary Tool)</Text>
        </View>
      </View>

      {/* Appliance Switcher */}
      <View style={styles.categoryBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryChips}
        >
          {APPLIANCE_CATALOG.map((item) => {
            const active = item.id === selectedAppliance;
            return (
              <Pressable
                key={item.id}
                onPress={() => handleSelectAppliance(item.id)}
                disabled={analyzing}
                style={[styles.categoryChip, active && styles.categoryChipActive]}
              >
                <Ionicons
                  name={item.icon}
                  size={15}
                  color={active ? '#FFFFFF' : COLORS.slate}
                />
                <Text
                  style={[
                    styles.categoryChipText,
                    active && styles.categoryChipTextActive,
                  ]}
                >
                  {item.title}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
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
              Upload up to {MAX_IMAGES_PER_DIAGNOSIS} clear photos of your {spec.title.toLowerCase()} (overall view, defect close-up, or model/error display).
            </Text>
          </View>

          {/* Photo Gallery / Preview Section */}
          <View style={styles.previewCard}>
            <View style={styles.confidenceHeaderRow}>
              <Text style={styles.symptomsTitle}>
                Appliance Photos ({selectedPhotos.length}/{MAX_IMAGES_PER_DIAGNOSIS})
              </Text>
              {selectedPhotos.length > 1 ? (
                <Pressable
                  onPress={handleRemoveAllPhotos}
                  disabled={isBusy}
                  hitSlop={8}
                >
                  <Text style={styles.clearPhotosText}>Remove All</Text>
                </Pressable>
              ) : null}
            </View>

            {selectedPhotos.length === 1 ? (
              <View style={styles.singlePhotoWrap}>
                <View style={styles.imageFrame}>
                  <Image
                    source={{ uri: selectedPhotos[0].uri }}
                    style={styles.previewImage}
                    resizeMode="contain"
                  />
                </View>
                <View style={styles.photoMetaRow}>
                  <View style={styles.photoMetaLeft}>
                    <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
                    <Text style={styles.photoName} numberOfLines={1}>
                      {selectedPhotos[0].name}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => handleRemoveSinglePhoto(selectedPhotos[0].id)}
                    disabled={isBusy}
                    style={({ pressed }) => [
                      styles.photoRemovePill,
                      isBusy && styles.disabledBtn,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Ionicons name="trash-outline" size={14} color="#B91C1C" />
                    <Text style={styles.photoRemovePillText}>Remove</Text>
                  </Pressable>
                </View>
              </View>
            ) : selectedPhotos.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.multiPhotoStrip}
              >
                {selectedPhotos.map((photo, index) => (
                  <View key={photo.id} style={styles.multiPhotoTile}>
                    <View style={styles.multiPhotoFrame}>
                      <Image
                        source={{ uri: photo.uri }}
                        style={styles.previewImage}
                        resizeMode="cover"
                      />
                      <View style={styles.multiPhotoIndexBadge}>
                        <Text style={styles.multiPhotoIndexText}>Photo {index + 1}</Text>
                      </View>
                    </View>
                    <View style={styles.multiPhotoFooter}>
                      <Text style={styles.multiPhotoName} numberOfLines={1}>
                        {photo.name}
                      </Text>
                      <Pressable
                        onPress={() => handleRemoveSinglePhoto(photo.id)}
                        disabled={isBusy}
                        hitSlop={6}
                        accessibilityLabel={`Remove photo ${index + 1}`}
                        style={({ pressed }) => [
                          styles.photoRemoveIconBtn,
                          isBusy && styles.disabledBtn,
                          pressed && { opacity: 0.75 },
                        ]}
                      >
                        <Ionicons name="trash-outline" size={15} color="#B91C1C" />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </ScrollView>
            ) : (
              <View style={styles.emptyPreview}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name={spec.icon} size={30} color={COLORS.primary} />
                </View>
                <Text style={styles.emptyTitle}>No photos selected yet</Text>
                <Text style={styles.emptySubtitle}>
                  Take a photo or choose up to {MAX_IMAGES_PER_DIAGNOSIS} {spec.title.toLowerCase()} photos from your gallery below.
                </Text>
              </View>
            )}
          </View>

          {/* Optional Brand & Model Details */}
          <View style={styles.symptomsCard}>
            <Text style={styles.symptomsTitle}>Appliance Details (Optional)</Text>
            <Text style={styles.symptomsSubtitle}>
              {selectedAppliance === 'other_appliance'
                ? 'Optional appliance name, brand, and model help improve identification'
                : 'Helps tailor checks and identify missing model details'}
            </Text>
            {selectedAppliance === 'other_appliance' ? (
              <View style={{ marginBottom: 10 }}>
                <Text style={styles.detailLabel}>Appliance Name (Optional)</Text>
                <TextInput
                  value={applianceNameText}
                  onChangeText={setApplianceNameText}
                  placeholder="e.g., Microwave oven, Mixer grinder, Dishwasher"
                  placeholderTextColor="#94A3B8"
                  maxLength={80}
                  editable={!analyzing}
                  style={styles.detailInput}
                />
              </View>
            ) : null}
            <View style={styles.detailsRow}>
              <View style={styles.detailField}>
                <Text style={styles.detailLabel}>Brand</Text>
                <TextInput
                  value={brandText}
                  onChangeText={setBrandText}
                  placeholder={spec.brandPlaceholder}
                  placeholderTextColor="#94A3B8"
                  maxLength={80}
                  editable={!analyzing}
                  style={styles.detailInput}
                />
              </View>
              <View style={styles.detailField}>
                <Text style={styles.detailLabel}>Model</Text>
                <TextInput
                  value={modelText}
                  onChangeText={setModelText}
                  placeholder={spec.modelPlaceholder}
                  placeholderTextColor="#94A3B8"
                  maxLength={100}
                  editable={!analyzing}
                  style={styles.detailInput}
                />
              </View>
            </View>
          </View>

          {/* Symptom Selection */}
          <View style={styles.symptomsCard}>
            <Text style={styles.symptomsTitle}>What problem are you facing?</Text>
            <Text style={styles.symptomsSubtitle}>
              Optional • Select one or more {spec.title.toLowerCase()} symptoms
            </Text>

            <View style={styles.symptomsGrid}>
              {spec.symptoms.map((symptom) => {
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
                  placeholder={spec.otherPlaceholder}
                  placeholderTextColor="#94A3B8"
                  maxLength={300}
                  multiline
                  editable={!analyzing}
                  style={styles.otherInput}
                />
              </View>
            ) : null}
          </View>

          {/* Optional Audio Recording / Upload */}
          <View style={styles.symptomsCard}>
            <View style={styles.confidenceHeaderRow}>
              <View style={styles.audioHeaderLeft}>
                <Text style={styles.symptomsTitle}>Sound Clip (Optional)</Text>
                <Text style={styles.symptomsSubtitle}>
                  Up to 30s • Supporting acoustic evidence only
                </Text>
              </View>
              <View style={styles.optionalBadge}>
                <Text style={styles.optionalBadgeText}>OPTIONAL</Text>
              </View>
            </View>

            <Text style={styles.audioGuidanceText}>
              Record unusual humming, knocking, clicking, or rattling from a safe distance. Audio alone lowers confidence and cannot confirm hidden internal faults.
            </Text>

            {isRecordingAudio ? (
              <View style={styles.recordingBanner}>
                <View style={styles.recordingDot} />
                <Text style={styles.recordingTimerText}>
                  Recording {recordedSeconds}s / {MAX_AUDIO_DURATION_SECONDS}s
                </Text>
                <Pressable
                  onPress={() => void handleStopAudioRecording()}
                  style={({ pressed }) => [styles.stopRecBtn, pressed && { opacity: 0.85 }]}
                >
                  <Ionicons name="stop" size={14} color="#FFFFFF" />
                  <Text style={styles.stopRecBtnText}>Stop</Text>
                </Pressable>
              </View>
            ) : null}

            {selectedAudio ? (
              <View style={styles.audioClipBox}>
                <View style={styles.photoMetaLeft}>
                  <Ionicons name="musical-notes-outline" size={18} color={COLORS.primary} />
                  <View style={styles.flex}>
                    <Text style={styles.audioClipName} numberOfLines={1}>
                      {selectedAudio.name}
                    </Text>
                    <Text style={styles.audioClipMeta}>
                      {selectedAudio.durationSeconds
                        ? `${selectedAudio.durationSeconds}s`
                        : pickedAudioDurationSec
                          ? `${pickedAudioDurationSec}s`
                          : 'Audio attached'}
                      {selectedAudio.sizeBytes
                        ? ` • ${(selectedAudio.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                        : ''}
                    </Text>
                  </View>
                </View>
                <View style={styles.audioClipActions}>
                  <Pressable
                    onPress={() => void handleToggleAudioPlayback()}
                    disabled={analyzing || isRecordingAudio || startingRecording}
                    style={({ pressed }) => [styles.audioPlayBtn, pressed && { opacity: 0.8 }]}
                  >
                    <Ionicons
                      name={isPlayingAudio ? 'pause' : 'play'}
                      size={15}
                      color={COLORS.primary}
                    />
                    <Text style={styles.audioPlayBtnText}>
                      {isPlayingAudio ? 'Pause' : 'Play'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleRemoveAudio}
                    disabled={analyzing || isRecordingAudio || startingRecording}
                    hitSlop={6}
                    style={({ pressed }) => [styles.audioRemoveIconBtn, pressed && { opacity: 0.75 }]}
                  >
                    <Ionicons name="trash-outline" size={16} color="#B91C1C" />
                  </Pressable>
                </View>
              </View>
            ) : null}

            <View style={styles.audioButtonsRow}>
              <Pressable
                onPress={() => void handleStartAudioRecording()}
                disabled={isBusy}
                style={({ pressed }) => [
                  styles.audioActionBtn,
                  isBusy && styles.disabledBtn,
                  pressed && { backgroundColor: COLORS.primaryLight },
                ]}
              >
                {startingRecording ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <Ionicons name="mic-outline" size={18} color={COLORS.primary} />
                )}
                <Text style={styles.audioActionText}>
                  {startingRecording
                    ? 'Starting Mic...'
                    : selectedAudio
                      ? 'Re-record (30s)'
                      : 'Record Audio'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handlePickAudioFile()}
                disabled={isBusy}
                style={({ pressed }) => [
                  styles.audioActionBtn,
                  isBusy && styles.disabledBtn,
                  pressed && { backgroundColor: COLORS.primaryLight },
                ]}
              >
                {pickingSource === 'audio' ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <Ionicons name="document-attach-outline" size={18} color={COLORS.primary} />
                )}
                <Text style={styles.audioActionText}>Upload Audio</Text>
              </Pressable>
            </View>
          </View>

          {analysisError ? (
            <View style={styles.errorCard}>
              <View style={styles.errorBoxRow}>
                <Ionicons name="alert-circle" size={18} color={COLORS.danger} />
                <Text style={styles.errorText}>{analysisError}</Text>
              </View>
              <View style={styles.errorActionsRow}>
                {hasPhotos || selectedAudio ? (
                  <Pressable
                    onPress={handleAnalyzePhoto}
                    disabled={isBusy}
                    style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.85 }]}
                  >
                    <Ionicons name="refresh" size={14} color="#991B1B" />
                    <Text style={styles.retryBtnText}>Retry</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={handleTestConnection}
                  disabled={testingConnection || analyzing}
                  style={({ pressed }) => [
                    styles.healthCheckBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="pulse-outline" size={14} color={COLORS.primary} />
                  <Text style={styles.healthCheckBtnText}>
                    {testingConnection ? 'Checking...' : 'Test Connection'}
                  </Text>
                </Pressable>
              </View>
              {connectionHint ? (
                <Text style={styles.connectionHintText}>{connectionHint}</Text>
              ) : null}
            </View>
          ) : null}

          {/* Action Buttons */}
          <View style={styles.actionsStack}>
            {hasPhotos || selectedAudio ? (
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
                <Text style={styles.primaryBtnText}>{analyzeButtonLabel}</Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={handleTakePhoto}
              disabled={isBusy || isPhotoLimitReached}
              style={({ pressed }) => [
                hasPhotos ? styles.secondaryBtn : styles.primaryBtn,
                (isBusy || isPhotoLimitReached) && styles.disabledBtn,
                pressed && { opacity: 0.88 },
              ]}
            >
              {pickingSource === 'camera' ? (
                <ActivityIndicator
                  size="small"
                  color={hasPhotos ? COLORS.primary : '#FFFFFF'}
                />
              ) : (
                <Ionicons
                  name="camera-outline"
                  size={20}
                  color={hasPhotos ? COLORS.primary : '#FFFFFF'}
                />
              )}
              <Text style={hasPhotos ? styles.secondaryBtnText : styles.primaryBtnText}>
                {isPhotoLimitReached
                  ? `Photo Limit Reached (${MAX_IMAGES_PER_DIAGNOSIS}/${MAX_IMAGES_PER_DIAGNOSIS})`
                  : hasPhotos
                    ? 'Add Photo with Camera'
                    : 'Take Photo'}
              </Text>
            </Pressable>

            <Pressable
              onPress={handleChooseFromGallery}
              disabled={isBusy || isPhotoLimitReached}
              style={({ pressed }) => [
                styles.secondaryBtn,
                (isBusy || isPhotoLimitReached) && styles.disabledBtn,
                pressed && { backgroundColor: COLORS.primaryLight },
              ]}
            >
              {pickingSource === 'gallery' ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Ionicons name="images-outline" size={20} color={COLORS.primary} />
              )}
              <Text style={styles.secondaryBtnText}>
                {isPhotoLimitReached
                  ? `Gallery Selection Full (${MAX_IMAGES_PER_DIAGNOSIS}/${MAX_IMAGES_PER_DIAGNOSIS})`
                  : hasPhotos
                    ? `Add More from Gallery (${MAX_IMAGES_PER_DIAGNOSIS - selectedPhotos.length} left)`
                    : 'Choose Photos from Gallery (Up to 3)'}
              </Text>
            </Pressable>
          </View>

          {analyzing ? (
            <View style={styles.analyzingBanner}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <View style={styles.flex}>
                <Text style={styles.analyzingTitle}>
                  TechCare AI is analyzing your appliance...
                </Text>
                <Text style={styles.analyzingSub}>
                  Inspecting uploaded photos, audio cues, and reported symptoms.
                </Text>
              </View>
            </View>
          ) : null}

          {!analyzing && currentSessionForAppliance && completedSessionVm ? (
            <View style={styles.completedReportCard}>
              <View style={styles.confidenceHeaderRow}>
                <View style={styles.completedPill}>
                  <Ionicons name="checkmark-circle" size={14} color="#047857" />
                  <Text style={styles.completedPillText}>Analysis Completed</Text>
                </View>
                {completedSessionVm.refinementSummary.isRefined ? (
                  <View style={styles.refinedPill}>
                    <Ionicons name="sparkles-outline" size={13} color={COLORS.primary} />
                    <Text style={styles.refinedPillText}>REFINED</Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.detectedTitle}>
                {completedSessionVm.detectedApplianceName}
              </Text>
              <Text style={styles.completedReportDesc}>
                Your TechCare AI secondary visual inspection report is ready. View observations, possible causes, safety checks, and follow-up guidance on the results screen.
              </Text>

              <Pressable
                onPress={() =>
                  navigation.navigate('InspectionResults', {
                    sessionId: currentSessionForAppliance.sessionId,
                  })
                }
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Ionicons name="document-text-outline" size={19} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>View Diagnosis Report</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function WashingMachineUploadScreen(props: Props) {
  return <ApplianceInspectionScreen {...props} />;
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
  categoryBar: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 9,
  },
  categoryChips: {
    paddingHorizontal: 16,
    gap: 8,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  categoryChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  categoryChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.slate,
  },
  categoryChipTextActive: {
    color: '#FFFFFF',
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
    minHeight: 186,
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
  detailsRow: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 10,
  },
  detailField: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slate,
    marginBottom: 5,
  },
  detailInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    fontSize: 13.5,
    color: COLORS.navy,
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
  errorCard: {
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorBoxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  errorActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  healthCheckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  healthCheckBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.primary,
  },
  connectionHintText: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.slate,
    fontWeight: '600',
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
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#991B1B',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  resultsStack: {
    width: '100%',
    minWidth: 0,
    gap: 12,
    marginTop: 4,
  },
  resultCard: {
    ...UI.card,
    ...UI.shadow,
    width: '100%',
    minWidth: 0,
    padding: 16,
    gap: 10,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
    minWidth: 0,
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  resultIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  resultTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.navy,
    flexShrink: 1,
  },
  bulletList: {
    gap: 7,
    width: '100%',
    minWidth: 0,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    width: '100%',
    minWidth: 0,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
    marginTop: 6,
    flexShrink: 0,
  },
  bulletText: {
    flex: 1,
    minWidth: 0,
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
    width: '100%',
    minWidth: 0,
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
    flexShrink: 1,
  },
  safetyText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 19,
    color: '#78350F',
    fontWeight: '500',
  },
  confidenceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    width: '100%',
    minWidth: 0,
  },
  confidenceBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
    maxWidth: '100%',
    flexShrink: 1,
  },
  confidenceBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
    flexShrink: 1,
  },
  limitationText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.muted,
  },
  techBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
    maxWidth: '100%',
    flexShrink: 1,
  },
  techBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B91C1C',
    flexShrink: 1,
  },
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    minWidth: 0,
  },
  metaPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
    maxWidth: '100%',
    flexShrink: 1,
  },
  metaPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.slate,
    textTransform: 'capitalize',
    flexShrink: 1,
  },
  riskHighPill: {
    backgroundColor: COLORS.dangerTint,
  },
  riskHighPillText: {
    color: '#B91C1C',
  },
  priorityHighPill: {
    backgroundColor: COLORS.warningTint,
  },
  priorityHighPillText: {
    color: '#B45309',
  },
  mismatchCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 18,
    padding: 16,
    gap: 8,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  mismatchTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '800',
    color: '#991B1B',
  },
  mismatchText: {
    fontSize: 13.5,
    lineHeight: 19,
    color: '#7F1D1D',
    fontWeight: '500',
  },
  evidenceBox: {
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 4,
  },
  evidenceFaultTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.navy,
  },
  evidenceSubText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.slate,
  },
  evidenceGapText: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.muted,
    fontStyle: 'italic',
  },
  followUpQuestionText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.navy,
    fontWeight: '600',
  },
  audioHeaderLeft: {
    flex: 1,
  },
  optionalBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  optionalBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
  audioGuidanceText: {
    marginTop: 8,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.slate,
  },
  recordingBanner: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  recordingDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#DC2626',
  },
  recordingTimerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#991B1B',
  },
  stopRecBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#DC2626',
  },
  stopRecBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  audioClipBox: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 11,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  audioClipName: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.navy,
  },
  audioClipMeta: {
    fontSize: 11.5,
    color: COLORS.muted,
    marginTop: 1,
  },
  audioClipActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  audioPlayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  audioPlayBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  audioRemoveIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.dangerTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioButtonsRow: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 10,
  },
  audioActionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  audioActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
  },
  audioOnlyBanner: {
    borderRadius: 16,
    padding: 14,
    gap: 8,
    backgroundColor: COLORS.warningTint,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  clearPhotosText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#B91C1C',
  },
  singlePhotoWrap: {
    marginTop: 10,
  },
  photoRemovePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  photoRemovePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  multiPhotoStrip: {
    marginTop: 12,
    gap: 10,
    paddingRight: 4,
  },
  multiPhotoTile: {
    width: 210,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    overflow: 'hidden',
  },
  multiPhotoFrame: {
    width: '100%',
    height: 165,
    backgroundColor: UI.midnightBg,
    position: 'relative',
  },
  multiPhotoIndexBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
  },
  multiPhotoIndexText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  multiPhotoFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  multiPhotoName: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.navy,
  },
  photoRemoveIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.dangerTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultSummaryCard: {
    ...UI.card,
    ...UI.shadow,
    width: '100%',
    minWidth: 0,
    padding: 16,
    gap: 10,
    borderColor: COLORS.primaryBorder,
  },
  completedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    maxWidth: '100%',
    flexShrink: 1,
  },
  completedPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#047857',
    flexShrink: 1,
  },
  detectedTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
    width: '100%',
    flexShrink: 1,
  },
  overallStatusBox: {
    width: '100%',
    minWidth: 0,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  overallStatusTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '800',
  },
  overallStatusSummary: {
    fontSize: 13,
    lineHeight: 18.5,
    fontWeight: '500',
  },
  resultSubtitle: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 1,
    flexShrink: 1,
  },
  causesStack: {
    gap: 9,
    width: '100%',
    minWidth: 0,
  },
  causeItemCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 6,
  },
  causeTitle: {
    width: '100%',
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.navy,
    flexShrink: 1,
  },
  basisBadge: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  basisBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.primary,
    flexShrink: 1,
  },
  causeExplanation: {
    fontSize: 13,
    lineHeight: 18.5,
    color: COLORS.slate,
  },
  safetyCardCritical: {
    backgroundColor: COLORS.dangerTint,
    borderColor: '#FECACA',
  },
  escalationCallout: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 10,
  },
  escalationCalloutText: {
    fontSize: 13,
    lineHeight: 18.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  nextStepsBox: {
    width: '100%',
    minWidth: 0,
    borderTopWidth: 1,
    borderTopColor: 'rgba(180, 83, 9, 0.16)',
    paddingTop: 10,
    gap: 7,
  },
  subGroupHeading: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.navy,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  disclaimerNote: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.muted,
    fontStyle: 'italic',
  },
  confidenceBlock: {
    width: '100%',
    minWidth: 0,
    gap: 6,
    paddingTop: 4,
  },
  questionNum: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.primary,
    width: 18,
    flexShrink: 0,
  },
  expandHeaderBtn: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  expandBody: {
    width: '100%',
    minWidth: 0,
    gap: 12,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  refinedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    maxWidth: '100%',
    flexShrink: 1,
  },
  refinedPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.primary,
    flexShrink: 1,
  },
  followUpSuccessBanner: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  followUpSuccessText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: '#065F46',
  },
  followUpItemCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
  },
  quickOptionChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: '100%',
  },
  quickOptionChipSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  quickOptionText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slate,
  },
  quickOptionTextSelected: {
    color: '#FFFFFF',
  },
  followUpInput: {
    width: '100%',
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 13,
    color: COLORS.navy,
  },
  followUpPhotoBox: {
    width: '100%',
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
  },
  followUpPhotoPreviewRow: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 8,
  },
  followUpPhotoThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: UI.midnightBg,
    flexShrink: 0,
  },
  analyzingBanner: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  analyzingTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.navy,
  },
  analyzingSub: {
    fontSize: 12.5,
    color: COLORS.slate,
    marginTop: 2,
  },
  completedReportCard: {
    ...UI.card,
    ...UI.shadow,
    width: '100%',
    minWidth: 0,
    padding: 16,
    gap: 10,
    borderColor: '#A7F3D0',
    backgroundColor: '#FFFFFF',
  },
  completedReportDesc: {
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.slate,
  },
});
