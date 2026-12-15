import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { BRAND, COLORS } from '@fixora/shared';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { UI } from '@/theme/ui';
import type {
  AuthStackParamList,
  CustomerRootStackParamList,
  CustomerTabParamList,
} from '@/navigation/types';
import { AssistantScreen } from '@/screens/AssistantScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { DiagnosisResultScreen } from '@/screens/DiagnosisResultScreen';
import { ForgotPasswordScreen } from '@/screens/ForgotPasswordScreen';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { LandingScreen } from '@/screens/LandingScreen';
import { LoginScreen } from '@/screens/LoginScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { RegisterScreen } from '@/screens/RegisterScreen';
import { ShopsScreen } from '@/screens/ShopsScreen';
import { WashingMachineUploadScreen } from '@/screens/WashingMachineUploadScreen';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const CustomerTabs = createBottomTabNavigator<CustomerTabParamList>();
const CustomerRootStack = createNativeStackNavigator<CustomerRootStackParamList>();

function CustomerTabsNavigator() {
  return (
    <CustomerTabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.muted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
          marginBottom: 4,
        },
        tabBarStyle: {
          height: 62,
          paddingTop: 6,
          paddingBottom: 6,
          borderTopColor: COLORS.border,
          backgroundColor: COLORS.surface,
          elevation: 8,
        },
        tabBarIcon: ({ color, focused, size }) => {
          let iconName: keyof typeof Ionicons.glyphMap = focused ? 'grid' : 'grid-outline';
          if (route.name === 'Dashboard') iconName = focused ? 'grid' : 'grid-outline';
          else if (route.name === 'Assistant') iconName = focused ? 'sparkles' : 'sparkles-outline';
          else if (route.name === 'Shops') iconName = focused ? 'location' : 'location-outline';
          else if (route.name === 'History') iconName = focused ? 'time' : 'time-outline';
          else if (route.name === 'Profile') iconName = focused ? 'person' : 'person-outline';
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <CustomerTabs.Screen name="Dashboard" component={DashboardScreen} />
      <CustomerTabs.Screen
        name="Assistant"
        component={AssistantScreen}
        options={{ title: 'Assistant' }}
      />
      <CustomerTabs.Screen name="Shops" component={ShopsScreen} />
      <CustomerTabs.Screen name="History" component={HistoryScreen} />
      <CustomerTabs.Screen name="Profile" component={ProfileScreen} />
    </CustomerTabs.Navigator>
  );
}

function AuthenticatedNavigator() {
  return (
    <CustomerRootStack.Navigator screenOptions={{ headerShown: false }}>
      <CustomerRootStack.Screen name="CustomerTabs" component={CustomerTabsNavigator} />
      <CustomerRootStack.Screen
        name="DiagnosisResult"
        component={DiagnosisResultScreen}
      />
      <CustomerRootStack.Screen
        name="WashingMachineUpload"
        component={WashingMachineUploadScreen}
      />
    </CustomerRootStack.Navigator>
  );
}

function SplashView() {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0.15)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(progressAnim, {
        toValue: 1,
        duration: 1200,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }),
    ]).start();
  }, [fadeAnim, progressAnim]);

  const barWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['15%', '100%'],
  });

  return (
    <View style={styles.splash}>
      <StatusBar style="light" />
      <Animated.View style={[styles.splashContent, { opacity: fadeAnim }]}>
        <FixoraBotMascot size="lg" showOrbits={false} mood="happy" />
        <Text style={styles.splashBrand}>{BRAND.name}</Text>
        <Text style={styles.splashTagline}>{BRAND.tagline}</Text>
        <Text style={styles.splashWelcome}>
          Intelligent visual diagnosis and safe troubleshooting for your appliances.
        </Text>

        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { width: barWidth }]} />
        </View>
        <Text style={styles.loaderText}>Initializing FIXORA AI...</Text>
      </Animated.View>
    </View>
  );
}

function RootNavigator() {
  const { user, loading } = useAuth();
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSplashDone(true), 1400);
    return () => clearTimeout(timer);
  }, []);

  if (loading || !splashDone) {
    return <SplashView />;
  }

  if (user) {
    return <AuthenticatedNavigator />;
  }

  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false }} initialRouteName="Landing">
      <AuthStack.Screen name="Landing" component={LandingScreen} />
      <AuthStack.Screen name="Login" component={LoginScreen} />
      <AuthStack.Screen name="Register" component={RegisterScreen} />
      <AuthStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
    </AuthStack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer>
          <StatusBar style="dark" />
          <RootNavigator />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.midnightBg,
    paddingHorizontal: 32,
  },
  splashContent: {
    width: '100%',
    alignItems: 'center',
  },
  splashBrand: {
    marginTop: 12,
    fontSize: 30,
    fontWeight: '900',
    color: '#F8FAFC',
    letterSpacing: 1.2,
  },
  splashTagline: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: UI.midnightGlow,
    letterSpacing: 0.4,
  },
  splashWelcome: {
    marginTop: 12,
    fontSize: 14,
    lineHeight: 20,
    color: UI.midnightTextMuted,
    textAlign: 'center',
    maxWidth: 290,
  },
  progressTrack: {
    marginTop: 28,
    width: 148,
    height: 4,
    borderRadius: 99,
    backgroundColor: 'rgba(148, 163, 184, 0.2)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: UI.midnightGlow,
  },
  loaderText: {
    marginTop: 10,
    fontSize: 12,
    color: UI.midnightTextMuted,
    fontWeight: '600',
  },
});
