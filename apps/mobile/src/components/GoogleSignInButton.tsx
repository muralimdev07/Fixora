import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '@fixora/shared';

interface GoogleSignInButtonProps {
  label: string;
  disabled?: boolean;
  onError: (message: string) => void;
}

export function GoogleSignInButton({ label, disabled, onError }: GoogleSignInButtonProps) {
  return (
    <Pressable
      onPress={() =>
        onError(
          'Google Sign-In with the MySQL backend will be integrated in a future phase. Please use email and password.'
        )
      }
      disabled={disabled}
      style={({ pressed }) => [styles.button, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <Ionicons name="logo-google" size={18} color="#94A3B8" />
      <Text style={styles.label}>{label}</Text>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>Next Phase</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  pressed: {
    backgroundColor: COLORS.surfaceSubtle,
  },
  disabled: {
    opacity: 0.6,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.muted,
  },
  badge: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.muted,
  },
});
