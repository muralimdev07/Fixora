import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '@fixora/shared';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { UI } from '@/theme/ui';

export function ShopsScreen() {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.title}>Nearby Repair Shops</Text>
        <Text style={styles.subtitle}>Verified appliance repair centers &amp; specialists</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <EmptyStateCard
          icon="location-outline"
          title="No repair shops available yet"
          description="Verified repair shops, technician specialties, and distance filters will appear here once local shop directory services are connected."
        />

        <View style={styles.noteCard}>
          <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.primary} />
          <Text style={styles.noteText}>
            ResolveAI only displays verified service providers—no unverified or sample listings are shown.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 12.5,
    color: COLORS.muted,
  },
  content: {
    flexGrow: 1,
    padding: 18,
    justifyContent: 'center',
    gap: 14,
  },
  noteCard: {
    ...UI.card,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primaryBorder,
  },
  noteText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.slate,
  },
});
