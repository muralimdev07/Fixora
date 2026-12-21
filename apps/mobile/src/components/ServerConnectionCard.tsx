import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '@fixora/shared';
import { useAuth } from '@/context/AuthContext';
import { envApiBaseUrl, getDetectedDevServerApiUrl } from '@/lib/api';
import { UI } from '@/theme/ui';

interface ServerConnectionCardProps {
  compact?: boolean;
}

export function ServerConnectionCard({ compact = false }: ServerConnectionCardProps) {
  const { apiUrl, updateApiUrl, testServerConnection } = useAuth();
  const [urlInput, setUrlInput] = useState(apiUrl);
  const [testing, setTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const detectedDevUrl = getDetectedDevServerApiUrl();

  useEffect(() => {
    setUrlInput(apiUrl);
  }, [apiUrl]);

  const handleTest = async (target?: string) => {
    if (testing) return;
    setTesting(true);
    setStatusMessage(null);
    try {
      const candidate = (target ?? urlInput).trim();
      if (candidate && candidate !== apiUrl) {
        await updateApiUrl(candidate);
      }
      const res = await testServerConnection(candidate || undefined);
      setStatusMessage({
        ok: true,
        text: `Connected to ${res.url} (${res.database}, ${res.latencyMs}ms).`,
      });
    } catch (err) {
      setStatusMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to reach backend server.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleReset = async () => {
    if (testing) return;
    const next = await updateApiUrl(null);
    setUrlInput(next);
    setStatusMessage({
      ok: true,
      text: next
        ? `Reset to default URL (${next}).`
        : 'Cleared custom server URL.',
    });
  };

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="server-outline" size={17} color={COLORS.primary} />
          <Text style={styles.title}>Backend Server Connection</Text>
        </View>
        <Text style={styles.activeTag} numberOfLines={1}>
          {apiUrl ? 'Configured' : 'Unset'}
        </Text>
      </View>

      <Text style={styles.helper}>
        Set your laptop&apos;s current IPv4 URL (port 5000) when testing on the same Wi-Fi or hotspot.
      </Text>

      <TextInput
        value={urlInput}
        onChangeText={setUrlInput}
        placeholder="http://<your-laptop-ipv4>:5000"
        placeholderTextColor="#94A3B8"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        editable={!testing}
        style={styles.input}
      />

      {detectedDevUrl && detectedDevUrl !== urlInput.trim() ? (
        <Pressable
          onPress={() => {
            setUrlInput(detectedDevUrl);
            handleTest(detectedDevUrl);
          }}
          style={styles.detectedBtn}
        >
          <Ionicons name="flash-outline" size={14} color={COLORS.primary} />
          <Text style={styles.detectedText}>
            Use detected Expo host ({detectedDevUrl})
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.btnRow}>
        <Pressable
          onPress={() => handleTest()}
          disabled={testing}
          style={({ pressed }) => [
            styles.testBtn,
            testing && styles.disabled,
            pressed && { opacity: 0.88 },
          ]}
        >
          {testing ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="pulse-outline" size={16} color="#FFFFFF" />
          )}
          <Text style={styles.testBtnText}>
            {testing ? 'Testing...' : 'Save & Test Health'}
          </Text>
        </Pressable>

        {envApiBaseUrl && urlInput.trim() !== envApiBaseUrl ? (
          <Pressable
            onPress={handleReset}
            disabled={testing}
            style={styles.resetBtn}
          >
            <Text style={styles.resetBtnText}>Reset</Text>
          </Pressable>
        ) : null}
      </View>

      {statusMessage ? (
        <View
          style={[
            styles.statusBox,
            statusMessage.ok ? styles.statusOk : styles.statusErr,
          ]}
        >
          <Ionicons
            name={statusMessage.ok ? 'checkmark-circle' : 'alert-circle'}
            size={16}
            color={statusMessage.ok ? '#047857' : COLORS.danger}
          />
          <Text
            style={[
              styles.statusText,
              { color: statusMessage.ok ? '#065F46' : '#991B1B' },
            ]}
          >
            {statusMessage.text}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    ...UI.card,
    ...UI.shadow,
    padding: 16,
    gap: 10,
  },
  cardCompact: {
    marginTop: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  title: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.navy,
  },
  activeTag: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  helper: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.muted,
  },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    fontSize: 13.5,
    color: COLORS.navy,
  },
  detectedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  detectedText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  testBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  testBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  resetBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.slate,
  },
  disabled: {
    opacity: 0.65,
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  statusOk: {
    backgroundColor: COLORS.successTint,
    borderColor: '#A7F3D0',
  },
  statusErr: {
    backgroundColor: COLORS.dangerTint,
    borderColor: '#FECACA',
  },
  statusText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
});
