import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '@fixora/shared';
import { useAuth } from '@/context/AuthContext';

export function FirebaseSetupNotice() {
  const { isConfigured } = useAuth();

  if (isConfigured) return null;

  return (
    <View style={styles.container}>
      <Ionicons name="warning-outline" size={18} color="#B45309" style={styles.icon} />
      <View style={styles.content}>
        <Text style={styles.title}>Backend not connected</Text>
        <Text style={styles.body}>
          This preview build is running without a connected backend server. You can explore the app interface, while sign-in and live AI inspection require an active backend URL.
        </Text>
      </View>
    </View>
  );
}

export const ApiSetupNotice = FirebaseSetupNotice;

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: COLORS.warningTint,
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  icon: {
    marginTop: 1,
  },
  content: {
    flex: 1,
  },
  title: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  body: {
    fontSize: 11,
    color: '#92400E',
    marginTop: 3,
    lineHeight: 16,
  },
});
