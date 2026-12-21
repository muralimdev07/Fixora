import type { SelectedAudioClip } from './api';
import type { ApplianceId } from '../config/appliances';

export const MAX_AUDIO_DURATION_SECONDS = 30;
export const MAX_AUDIO_FILE_BYTES = 10 * 1024 * 1024;

export interface RecordingStatusLike {
  canRecord?: boolean;
  isRecording?: boolean;
  isDoneRecording?: boolean;
  durationMillis?: number;
  uri?: string | null;
}

export interface AvRecordingLike {
  getStatusAsync: () => Promise<RecordingStatusLike>;
  stopAndUnloadAsync: () => Promise<RecordingStatusLike>;
  getURI: () => string | null;
}

export interface AvAudioApiLike {
  requestPermissionsAsync: () => Promise<{ granted: boolean }>;
  setAudioModeAsync: (mode: {
    allowsRecordingIOS?: boolean;
    playsInSilentModeIOS?: boolean;
  }) => Promise<void>;
  createRecordingAsync: (
    onStatusUpdate: (status: RecordingStatusLike) => void,
    progressIntervalMs: number
  ) => Promise<{
    recording: AvRecordingLike;
    status: RecordingStatusLike;
  }>;
}

export function normalizeLocalMediaUri(uri: string): string {
  const trimmed = String(uri || '').trim();
  if (!trimmed) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `file://${trimmed}`;
  }
  return `file:///${trimmed}`;
}

export function computeElapsedRecordingSeconds(durationMillis: number): number {
  const safeMillis = Number.isFinite(durationMillis) ? Math.max(0, durationMillis) : 0;
  return Math.min(MAX_AUDIO_DURATION_SECONDS, Math.floor(safeMillis / 1000));
}

export function computeFinalAudioDurationSeconds(durationMillis: number): number {
  const safeMillis = Number.isFinite(durationMillis) ? Math.max(0, durationMillis) : 0;
  return Math.max(
    1,
    Math.min(MAX_AUDIO_DURATION_SECONDS, Math.round((safeMillis / 1000) * 10) / 10)
  );
}

export function shouldAutoStopRecording(
  isRecording: boolean,
  durationMillis: number,
  alreadyStopping: boolean
): boolean {
  return (
    Boolean(isRecording) &&
    !alreadyStopping &&
    Number.isFinite(durationMillis) &&
    durationMillis >= MAX_AUDIO_DURATION_SECONDS * 1000
  );
}

export function shouldApplyRouteApplianceReset(
  nextRouteAppliance: ApplianceId | undefined,
  previousRouteAppliance: ApplianceId | undefined
): boolean {
  return Boolean(nextRouteAppliance && nextRouteAppliance !== previousRouteAppliance);
}

export async function startAvRecording({
  audioApi,
  onStatusUpdate,
  progressIntervalMs = 250,
}: {
  audioApi: AvAudioApiLike;
  onStatusUpdate: (status: RecordingStatusLike) => void;
  progressIntervalMs?: number;
}): Promise<
  | { ok: true; recording: AvRecordingLike; status: RecordingStatusLike }
  | { ok: false; reason: 'permission_denied' | 'failed'; errorMessage?: string }
> {
  console.log('[FixoraAudio] Checking microphone recording permission...');
  const permission = await audioApi.requestPermissionsAsync();
  console.log('[FixoraAudio] Permission check result:', { granted: Boolean(permission?.granted) });
  if (!permission.granted) {
    return { ok: false, reason: 'permission_denied' };
  }

  let createdRecording: AvRecordingLike | null = null;
  try {
    console.log('[FixoraAudio] Setting audio mode for recording...');
    await audioApi.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
    });

    console.log('[FixoraAudio] Calling Audio.Recording.createAsync()...');
    const result = await audioApi.createRecordingAsync(
      onStatusUpdate,
      progressIntervalMs
    );
    const recording = result?.recording || null;
    const status = result?.status || {};
    createdRecording = recording;

    console.log('[FixoraAudio] Recording.createAsync() resolved:', {
      hasRecording: Boolean(recording),
      canRecord: status.canRecord,
      isRecording: status.isRecording,
      durationMillis: status.durationMillis,
    });

    if (!recording || typeof recording.stopAndUnloadAsync !== 'function') {
      throw new Error('Audio recorder initialization returned an invalid recording instance.');
    }
    if (status.isRecording === false) {
      throw new Error('Audio recorder initialized but did not enter active recording state.');
    }

    return {
      ok: true,
      recording,
      status,
    };
  } catch (error) {
    console.error('[FixoraAudio] startAvRecording failed:', error);
    if (createdRecording && typeof createdRecording.stopAndUnloadAsync === 'function') {
      await createdRecording.stopAndUnloadAsync().catch(() => {});
    }
    await audioApi
      .setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      })
      .catch(() => {});

    return {
      ok: false,
      reason: 'failed',
      errorMessage: error instanceof Error ? error.message : String(error || 'Recording failed'),
    };
  }
}

export async function stopAvRecording({
  audioApi,
  recording,
  applianceId,
  fallbackDurationMillis = 0,
}: {
  audioApi: Pick<AvAudioApiLike, 'setAudioModeAsync'>;
  recording: AvRecordingLike;
  applianceId: ApplianceId;
  fallbackDurationMillis?: number;
}): Promise<{ clip: SelectedAudioClip | null; errorMessage?: string }> {
  try {
    console.log('[FixoraAudio] Stopping active recording...');
    const preStatus = await recording.getStatusAsync().catch(() => null);
    const preUri = recording.getURI();
    const stopStatus = await recording.stopAndUnloadAsync();

    const rawUri = stopStatus?.uri || recording.getURI() || preUri;
    const normalizedUri = rawUri ? normalizeLocalMediaUri(rawUri) : '';

    console.log('[FixoraAudio] Recording stopped:', {
      hasUri: Boolean(normalizedUri),
      stopDurationMillis: stopStatus?.durationMillis,
      preDurationMillis: preStatus?.durationMillis,
      fallbackDurationMillis,
    });

    if (!normalizedUri) {
      return {
        clip: null,
        errorMessage: 'Unable to locate the recorded audio file. Please try again.',
      };
    }

    const finalMillis = Math.max(
      Number(stopStatus?.durationMillis || 0),
      Number(preStatus?.durationMillis || 0),
      Number(fallbackDurationMillis || 0)
    );

    return {
      clip: {
        uri: normalizedUri,
        name: `${applianceId}-audio.m4a`,
        mimeType: 'audio/m4a',
        durationSeconds: computeFinalAudioDurationSeconds(finalMillis),
      },
    };
  } catch (error) {
    console.error('[FixoraAudio] stopAvRecording error:', error);
    const rawMsg = error instanceof Error ? error.message : String(error || '');
    if (/E_AUDIO_NODATA|stop failed/i.test(rawMsg)) {
      return {
        clip: null,
        errorMessage: 'Recording was too short. Hold Record for at least 1 second before stopping.',
      };
    }
    return {
      clip: null,
      errorMessage: 'Unable to finalize audio recording. Please try recording again.',
    };
  } finally {
    await audioApi
      .setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      })
      .catch(() => {});
  }
}
