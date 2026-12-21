import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeElapsedRecordingSeconds,
  computeFinalAudioDurationSeconds,
  normalizeLocalMediaUri,
  shouldApplyRouteApplianceReset,
  shouldAutoStopRecording,
  startAvRecording,
  stopAvRecording,
} from '../src/lib/audioRecording.ts';

test('startAvRecording aborts cleanly when microphone permission is denied', async () => {
  let audioModeCalled = false;
  let createCalled = false;

  const audioApi = {
    requestPermissionsAsync: async () => ({ granted: false }),
    setAudioModeAsync: async () => {
      audioModeCalled = true;
    },
    createRecordingAsync: async () => {
      createCalled = true;
      throw new Error('Should not create recorder when permission denied');
    },
  };

  const res = await startAvRecording({
    audioApi,
    onStatusUpdate: () => {},
  });

  assert.deepEqual(res, { ok: false, reason: 'permission_denied' });
  assert.equal(audioModeCalled, false);
  assert.equal(createCalled, false);
});

test('startAvRecording + live status + 30s auto-stop + stopAvRecording full trace', async () => {
  const modeCalls = [];
  let emittedCallback = null;
  let stopCalled = false;

  const fakeRecording = {
    getStatusAsync: async () => ({ isRecording: true, durationMillis: 12450 }),
    getURI: () => '/data/user/0/ai.fixora.customer/cache/Audio/recording-123.m4a',
    stopAndUnloadAsync: async () => {
      stopCalled = true;
      return {
        isRecording: false,
        isDoneRecording: true,
        durationMillis: 12450,
        uri: '/data/user/0/ai.fixora.customer/cache/Audio/recording-123.m4a',
      };
    },
  };

  const audioApi = {
    requestPermissionsAsync: async () => ({ granted: true }),
    setAudioModeAsync: async (mode) => {
      modeCalls.push(mode);
    },
    createRecordingAsync: async (onStatusUpdate, progressIntervalMs) => {
      assert.equal(progressIntervalMs, 250);
      emittedCallback = onStatusUpdate;
      onStatusUpdate({ canRecord: true, isRecording: true, durationMillis: 0 });
      return {
        recording: fakeRecording,
        status: { canRecord: true, isRecording: true, durationMillis: 0 },
      };
    },
  };

  const statuses = [];
  const startRes = await startAvRecording({
    audioApi,
    onStatusUpdate: (s) => statuses.push(s),
    progressIntervalMs: 250,
  });

  assert.equal(startRes.ok, true);
  assert.ok(emittedCallback);
  assert.equal(statuses.length, 1);
  assert.equal(statuses[0].isRecording, true);
  assert.deepEqual(modeCalls[0], { allowsRecordingIOS: true, playsInSilentModeIOS: true });

  assert.equal(computeElapsedRecordingSeconds(5800), 5);
  assert.equal(computeElapsedRecordingSeconds(35000), 30);
  assert.equal(shouldAutoStopRecording(true, 29999, false), false);
  assert.equal(shouldAutoStopRecording(true, 30000, false), true);
  assert.equal(shouldAutoStopRecording(true, 30000, true), false);

  const stopRes = await stopAvRecording({
    audioApi,
    recording: fakeRecording,
    applianceId: 'refrigerator',
    fallbackDurationMillis: 12450,
  });

  assert.equal(stopCalled, true);
  assert.deepEqual(modeCalls[1], { allowsRecordingIOS: false, playsInSilentModeIOS: true });
  assert.deepEqual(stopRes.clip, {
    uri: 'file:///data/user/0/ai.fixora.customer/cache/Audio/recording-123.m4a',
    name: 'refrigerator-audio.m4a',
    mimeType: 'audio/m4a',
    durationSeconds: 12.5,
  });
});

test('startAvRecording resets audio mode and surfaces failure if createRecordingAsync throws', async () => {
  const modeCalls = [];
  const audioApi = {
    requestPermissionsAsync: async () => ({ granted: true }),
    setAudioModeAsync: async (mode) => {
      modeCalls.push(mode);
    },
    createRecordingAsync: async () => {
      throw new Error('Audio hardware busy');
    },
  };

  const res = await startAvRecording({
    audioApi,
    onStatusUpdate: () => {},
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.reason, 'failed');
    assert.match(res.errorMessage || '', /Audio hardware busy/);
  }
  assert.equal(modeCalls[0].allowsRecordingIOS, true);
  assert.equal(modeCalls[1].allowsRecordingIOS, false);
});

test('stopAvRecording handles short recording E_AUDIO_NODATA, missing URI, and URI scheme normalization', async () => {
  assert.equal(normalizeLocalMediaUri('/data/local/clip.m4a'), 'file:///data/local/clip.m4a');
  assert.equal(normalizeLocalMediaUri('file:///storage/clip.m4a'), 'file:///storage/clip.m4a');
  assert.equal(normalizeLocalMediaUri('content://media/audio/12'), 'content://media/audio/12');
  assert.equal(computeFinalAudioDurationSeconds(200), 1);

  let modeReset = false;
  const shortRes = await stopAvRecording({
    audioApi: {
      setAudioModeAsync: async (m) => {
        if (m.allowsRecordingIOS === false) modeReset = true;
      },
    },
    recording: {
      getStatusAsync: async () => ({ durationMillis: 100 }),
      getURI: () => 'file:///tmp/short.m4a',
      stopAndUnloadAsync: async () => {
        throw new Error('E_AUDIO_NODATA: stop failed');
      },
    },
    applianceId: 'washing_machine',
  });

  assert.equal(shortRes.clip, null);
  assert.match(shortRes.errorMessage || '', /at least 1 second/i);
  assert.equal(modeReset, true);

  const missingUriRes = await stopAvRecording({
    audioApi: { setAudioModeAsync: async () => {} },
    recording: {
      getStatusAsync: async () => ({ durationMillis: 2000 }),
      getURI: () => null,
      stopAndUnloadAsync: async () => ({ uri: null, durationMillis: 2000 }),
    },
    applianceId: 'television',
  });

  assert.equal(missingUriRes.clip, null);
  assert.match(missingUriRes.errorMessage || '', /Unable to locate/i);
});

test('continuous multi-tick recording lifecycle stays active across re-renders until 30s or manual stop', async () => {
  // Same route param across re-renders (e.g., isRecordingAudio false -> true) must NEVER reset/stop
  assert.equal(shouldApplyRouteApplianceReset('washing_machine', 'washing_machine'), false);
  assert.equal(shouldApplyRouteApplianceReset(undefined, 'washing_machine'), false);
  assert.equal(shouldApplyRouteApplianceReset('refrigerator', 'washing_machine'), true);

  let statusHandler = null;
  let stopped = false;
  const fakeRecording = {
    getStatusAsync: async () => ({ isRecording: true, durationMillis: 15000 }),
    getURI: () => 'file:///data/user/0/ai.fixora.customer/cache/Audio/clip.m4a',
    stopAndUnloadAsync: async () => {
      stopped = true;
      return { isRecording: false, isDoneRecording: true, durationMillis: 30000 };
    },
  };

  const startRes = await startAvRecording({
    audioApi: {
      requestPermissionsAsync: async () => ({ granted: true }),
      setAudioModeAsync: async () => {},
      createRecordingAsync: async (onUpdate) => {
        statusHandler = onUpdate;
        return {
          recording: fakeRecording,
          status: { canRecord: true, isRecording: true, durationMillis: 0 },
        };
      },
    },
    onStatusUpdate: (s) => statusHandler?.(s),
    progressIntervalMs: 250,
  });

  assert.equal(startRes.ok, true);
  assert.equal(startRes.status?.isRecording, true);

  for (const ms of [250, 1000, 5250, 15000, 29999]) {
    assert.equal(shouldAutoStopRecording(true, ms, false), false);
    assert.ok(computeElapsedRecordingSeconds(ms) < 30);
  }
  assert.equal(shouldAutoStopRecording(true, 30000, false), true);
  assert.equal(stopped, false);
});

test('startAvRecording rejects invalid recording instance or inactive recording status and cleans up', async () => {
  let cleanedUp = false;
  let resetAudioMode = false;

  const nullRecRes = await startAvRecording({
    audioApi: {
      requestPermissionsAsync: async () => ({ granted: true }),
      setAudioModeAsync: async (m) => {
        if (m.allowsRecordingIOS === false) resetAudioMode = true;
      },
      createRecordingAsync: async () => ({
        recording: null,
        status: { canRecord: true, isRecording: true },
      }),
    },
    onStatusUpdate: () => {},
  });
  assert.equal(nullRecRes.ok, false);
  assert.equal(resetAudioMode, true);

  const inactiveRes = await startAvRecording({
    audioApi: {
      requestPermissionsAsync: async () => ({ granted: true }),
      setAudioModeAsync: async () => {},
      createRecordingAsync: async () => ({
        recording: {
          getStatusAsync: async () => ({ isRecording: false }),
          getURI: () => null,
          stopAndUnloadAsync: async () => {
            cleanedUp = true;
            return { isRecording: false };
          },
        },
        status: { canRecord: true, isRecording: false, durationMillis: 0 },
      }),
    },
    onStatusUpdate: () => {},
  });

  assert.equal(inactiveRes.ok, false);
  if (!inactiveRes.ok) {
    assert.match(inactiveRes.errorMessage || '', /did not enter active recording state/i);
  }
  assert.equal(cleanedUp, true);
});
