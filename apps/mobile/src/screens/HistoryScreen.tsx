import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { COLORS } from '@fixora/shared';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import type {
  CustomerRootStackParamList,
  CustomerTabParamList,
} from '@/navigation/types';

type HistoryNavProp = CompositeNavigationProp<
  BottomTabScreenProps<CustomerTabParamList, 'History'>['navigation'],
  NativeStackNavigationProp<CustomerRootStackParamList>
>;

type Props = {
  navigation: HistoryNavProp;
};

export function HistoryScreen({ navigation }: Props) {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.title}>Repair History</Text>
        <Text style={styles.subtitle}>Saved appliance inspections &amp; repair records</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <EmptyStateCard
          icon="time-outline"
          title="No repair history yet"
          description="Completed diagnoses, uploaded inspection images, and technician reports will appear here once history persistence is enabled."
          actionLabel="Start Washing Machine Check"
          onAction={() => navigation.navigate('WashingMachineUpload')}
        />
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
  },
});
