import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { COLORS } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { useAuth } from '@/context/AuthContext';
import type {
  CustomerRootStackParamList,
  CustomerTabParamList,
} from '@/navigation/types';
import { UI } from '@/theme/ui';

type DashboardNavProp = CompositeNavigationProp<
  BottomTabScreenProps<CustomerTabParamList, 'Dashboard'>['navigation'],
  NativeStackNavigationProp<CustomerRootStackParamList>
>;

type Props = {
  navigation: DashboardNavProp;
};

export function DashboardScreen({ navigation }: Props) {
  const { user, logout } = useAuth();
  const customerName = user?.displayName?.trim() || user?.email?.split('@')[0] || 'there';

  const handleUploadImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Photo Permission Needed',
        'Allow photo library access so you can upload an appliance image.'
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });

    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      navigation.navigate('Assistant', {
        stagedAttachment: {
          id: `mobile-img-${Date.now()}`,
          uri: asset.uri,
          name: asset.fileName || 'appliance-photo.jpg',
        },
      });
    }
  };

  const handleCameraCapture = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Camera Permission Needed',
        'Allow camera access to capture an appliance photo.'
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });

    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      navigation.navigate('Assistant', {
        stagedAttachment: {
          id: `mobile-cam-${Date.now()}`,
          uri: asset.uri,
          name: asset.fileName || 'camera-photo.jpg',
        },
      });
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        <BrandLogo compact />
        <Pressable
          onPress={logout}
          hitSlop={8}
          style={({ pressed }) => [styles.logoutBtn, pressed && { opacity: 0.75 }]}
        >
          <Ionicons name="log-out-outline" size={16} color={COLORS.slate} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Welcome Hero */}
        <View style={styles.heroCard}>
          <View style={styles.heroBadge}>
            <Ionicons name="sparkles" size={13} color={UI.midnightGlow} />
            <Text style={styles.heroBadgeText}>FIXORA AI DIAGNOSTICS</Text>
          </View>
          <Text style={styles.welcomeTitle}>Welcome, {customerName}</Text>
          <Text style={styles.welcomeSub}>
            Upload a washing machine photo and select symptoms for Gemini Vision fault analysis.
          </Text>

          <View style={styles.heroButtons}>
            <Pressable
              onPress={() => navigation.navigate('WashingMachineUpload')}
              style={({ pressed }) => [
                styles.heroPrimaryBtn,
                pressed && { opacity: 0.9 },
              ]}
            >
              <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
              <Text style={styles.heroPrimaryText}>Start New Diagnosis</Text>
            </Pressable>
          </View>
        </View>

        {/* Quick Actions */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>Quick Actions</Text>
          <View style={styles.quickGrid}>
            <Pressable
              onPress={() => navigation.navigate('Assistant', { startFresh: Date.now() })}
              style={({ pressed }) => [styles.actionCard, pressed && styles.cardPressed]}
            >
              <View style={[styles.actionIcon, { backgroundColor: COLORS.primaryLight }]}>
                <Ionicons name="chatbubbles-outline" size={20} color={COLORS.primary} />
              </View>
              <Text style={styles.actionTitle}>AI Assistant</Text>
              <Text style={styles.actionSub}>Describe symptoms or stage photos</Text>
            </Pressable>

            <Pressable
              onPress={() => navigation.navigate('WashingMachineUpload')}
              style={({ pressed }) => [styles.actionCard, pressed && styles.cardPressed]}
            >
              <View style={[styles.actionIcon, { backgroundColor: COLORS.cyanTint }]}>
                <Ionicons name="scan-outline" size={20} color={COLORS.cyan} />
              </View>
              <Text style={styles.actionTitle}>Washing Machine</Text>
              <Text style={styles.actionSub}>Visual check with Gemini Vision</Text>
            </Pressable>
          </View>
        </View>

        {/* Upload Appliance Image */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Upload Appliance Image</Text>
          <Text style={styles.cardSub}>
            Stage a photo from your device into the AI Repair Assistant.
          </Text>
          <View style={styles.intakeRow}>
            <Pressable
              onPress={handleUploadImage}
              style={({ pressed }) => [styles.intakeBtn, pressed && { opacity: 0.82 }]}
            >
              <Ionicons name="images-outline" size={20} color={COLORS.primary} />
              <Text style={styles.intakeText}>Choose Photo</Text>
            </Pressable>
            <Pressable
              onPress={handleCameraCapture}
              style={({ pressed }) => [styles.intakeBtn, pressed && { opacity: 0.82 }]}
            >
              <Ionicons name="camera-outline" size={20} color={COLORS.cyan} />
              <Text style={styles.intakeText}>Take Photo</Text>
            </Pressable>
          </View>
        </View>

        {/* Recent Diagnosis Empty State */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Recent Diagnoses</Text>
            <Pressable onPress={() => navigation.navigate('History')}>
              <Text style={styles.sectionLink}>View History</Text>
            </Pressable>
          </View>
          <EmptyStateCard
            compact
            icon="document-text-outline"
            title="No recent diagnoses yet"
            description="Saved diagnosis summaries will appear here once inspection history sync is enabled."
            actionLabel="Inspect Washing Machine"
            onAction={() => navigation.navigate('WashingMachineUpload')}
          />
        </View>

        {/* Nearby Repair Shops Empty State */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Nearby Repair Shops</Text>
            <Pressable onPress={() => navigation.navigate('Shops')}>
              <Text style={styles.sectionLink}>Explore</Text>
            </Pressable>
          </View>
          <EmptyStateCard
            compact
            icon="location-outline"
            title="No repair shops available yet"
            description="Verified service centers near you will appear once shop directory integration is live."
          />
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
  },
  logoutText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slate,
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 28,
    gap: 18,
  },
  heroCard: {
    backgroundColor: UI.midnightBg,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: UI.midnightBorder,
    ...UI.shadow,
  },
  heroBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 211, 238, 0.12)',
  },
  heroBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: UI.midnightGlow,
    letterSpacing: 0.7,
  },
  welcomeTitle: {
    marginTop: 12,
    fontSize: 23,
    fontWeight: '800',
    color: '#F8FAFC',
    letterSpacing: -0.3,
  },
  welcomeSub: {
    marginTop: 6,
    fontSize: 13.5,
    lineHeight: 20,
    color: UI.midnightTextMuted,
  },
  heroButtons: {
    marginTop: 16,
  },
  heroPrimaryBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  heroPrimaryText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.navy,
  },
  sectionLink: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
  },
  quickGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  actionCard: {
    flex: 1,
    ...UI.card,
    ...UI.shadow,
    padding: 15,
  },
  cardPressed: {
    opacity: 0.88,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTitle: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.navy,
  },
  actionSub: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.muted,
  },
  card: {
    ...UI.card,
    ...UI.shadow,
    padding: 18,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.navy,
  },
  cardSub: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.muted,
  },
  intakeRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
  },
  intakeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 13,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  intakeText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.navy,
  },
});
