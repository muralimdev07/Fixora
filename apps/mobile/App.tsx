import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { BRAND, COLORS } from '@fixora/shared';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { DiagnosisSessionProvider } from '@/context/DiagnosisSessionContext';
import { UI } from '@/theme/ui';
import type {
  AuthStackParamList,
  CustomerRootStackParamList,
  CustomerTabParamList,
  TechnicianRootStackParamList,
  TechnicianTabParamList,
} from '@/navigation/types';
import { AssistantScreen } from '@/screens/AssistantScreen';
import { ComplaintDetailScreen } from '@/screens/ComplaintDetailScreen';
import { CustomerAuthScreen } from '@/screens/CustomerAuthScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { DiagnosisResultScreen } from '@/screens/DiagnosisResultScreen';
import { ForgotPasswordScreen } from '@/screens/ForgotPasswordScreen';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { InspectionResultsScreen } from '@/screens/InspectionResultsScreen';
import { LandingScreen } from '@/screens/LandingScreen';
import { LoginScreen } from '@/screens/LoginScreen';
import { ModeSelectionScreen } from '@/screens/ModeSelectionScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { RaiseComplaintScreen } from '@/screens/RaiseComplaintScreen';
import { RegisterScreen } from '@/screens/RegisterScreen';
import { TechnicianAuthScreen } from '@/screens/TechnicianAuthScreen';
import { TechnicianLoginScreen } from '@/screens/TechnicianLoginScreen';
import { TechnicianRegisterScreen } from '@/screens/TechnicianRegisterScreen';
import { TechnicianDashboardScreen } from '@/screens/technician/TechnicianDashboardScreen';
import { TechnicianProfileScreen } from '@/screens/technician/TechnicianProfileScreen';
import {
  ApplianceInspectionScreen,
  WashingMachineUploadScreen,
} from '@/screens/WashingMachineUploadScreen';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const CustomerTabs = createBottomTabNavigator<CustomerTabParamList>();
const CustomerRootStack = createNativeStackNavigator<CustomerRootStackParamList>();
const TechnicianTabs = createBottomTabNavigator<TechnicianTabParamList>();
const TechnicianRootStack = createNativeStackNavigator<TechnicianRootStackParamList>();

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
          let iconName: keyof typeof Ionicons.glyphMap = focused ? 'home' : 'home-outline';
          if (route.name === 'Dashboard') iconName = focused ? 'home' : 'home-outline';
          else if (route.name === 'Assistant') iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
          else if (route.name === 'History') iconName = focused ? 'time' : 'time-outline';
          else if (route.name === 'Profile') iconName = focused ? 'person' : 'person-outline';
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <CustomerTabs.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{ title: 'Support' }}
      />
      <CustomerTabs.Screen
        name="Assistant"
        component={AssistantScreen}
        options={{ title: 'Ask AI' }}
      />
      <CustomerTabs.Screen
        name="History"
        component={HistoryScreen}
        options={{ title: 'History' }}
      />
      <CustomerTabs.Screen name="Profile" component={ProfileScreen} />
    </CustomerTabs.Navigator>
  );
}

function AuthenticatedNavigator() {
  return (
    <CustomerRootStack.Navigator screenOptions={{ headerShown: false }}>
      <CustomerRootStack.Screen name="CustomerTabs" component={CustomerTabsNavigator} />
      <CustomerRootStack.Screen
        name="RaiseComplaint"
        component={RaiseComplaintScreen}
      />
      <CustomerRootStack.Screen
        name="ComplaintDetail"
        component={ComplaintDetailScreen}
      />
      <CustomerRootStack.Screen
        name="DiagnosisResult"
        component={DiagnosisResultScreen}
      />
      <CustomerRootStack.Screen
        name="InspectionResults"
        component={InspectionResultsScreen}
      />
      <CustomerRootStack.Screen
        name="WashingMachineUpload"
        component={WashingMachineUploadScreen}
      />
      <CustomerRootStack.Screen
        name="ApplianceInspection"
        component={ApplianceInspectionScreen}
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
      <StatusBar style="dark" />
      <Animated.View style={[styles.splashContent, { opacity: fadeAnim }]}>
        <FixoraBotMascot size="lg" showOrbits={false} mood="happy" />
        <Text style={styles.splashBrand}>
          TechCare <Text style={styles.splashBrandAccent}>AI</Text>
        </Text>

        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { width: barWidth }]} />
        </View>
        <Text style={styles.loaderText}>Initializing TechCare AI...</Text>
      </Animated.View>
    </View>
  );
}

function TechnicianTabsNavigator() {
  return (
    <TechnicianTabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: '#0F766E',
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
          const iconName: keyof typeof Ionicons.glyphMap =
            route.name === 'TechnicianDashboard'
              ? focused
                ? 'construct'
                : 'construct-outline'
              : focused
                ? 'person'
                : 'person-outline';
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <TechnicianTabs.Screen
        name="TechnicianDashboard"
        component={TechnicianDashboardScreen}
        options={{ title: 'Jobs' }}
      />
      <TechnicianTabs.Screen
        name="TechnicianProfile"
        component={TechnicianProfileScreen}
        options={{ title: 'Profile' }}
      />
    </TechnicianTabs.Navigator>
  );
}

function TechnicianNavigator() {
  return (
    <TechnicianRootStack.Navigator screenOptions={{ headerShown: false }}>
      <TechnicianRootStack.Screen name="TechnicianTabs" component={TechnicianTabsNavigator} />
    </TechnicianRootStack.Navigator>
  );
}

function AdminSeparateNotice() {
  const { logout } = useAuth();
  return (
    <View style={styles.adminNoticeWrap}>
      <Ionicons name="shield-checkmark-outline" size={44} color={COLORS.primary} />
      <Text style={styles.adminNoticeTitle}>Admin Dashboard is Web-Only</Text>
      <Text style={styles.adminNoticeSub}>
        TechCare AI Admin Operations remain separate from mobile Customer and Technician portals. Please use the TechCare AI Web Dashboard for admin tools or sign in with a Customer or Technician account.
      </Text>
      <Pressable onPress={logout} style={styles.adminSignOutBtn}>
        <Text style={styles.adminSignOutText}>Sign Out to Welcome Screen</Text>
      </Pressable>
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
    const role = String(user.role || 'customer').toLowerCase();
    if (role === 'technician') {
      return <TechnicianNavigator />;
    }
    if (role === 'admin' || role === 'shop_owner') {
      return <AdminSeparateNotice />;
    }
    return <AuthenticatedNavigator />;
  }

  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false }} initialRouteName="Landing">
      <AuthStack.Screen name="Landing" component={LandingScreen} />
      <AuthStack.Screen name="ModeSelection" component={ModeSelectionScreen} />
      <AuthStack.Screen name="CustomerAuth" component={CustomerAuthScreen} />
      <AuthStack.Screen name="Login" component={LoginScreen} />
      <AuthStack.Screen name="Register" component={RegisterScreen} />
      <AuthStack.Screen name="TechnicianAuth" component={TechnicianAuthScreen} />
      <AuthStack.Screen name="TechnicianLogin" component={TechnicianLoginScreen} />
      <AuthStack.Screen name="TechnicianRegister" component={TechnicianRegisterScreen} />
      <AuthStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
    </AuthStack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <DiagnosisSessionProvider>
          <NavigationContainer>
            <StatusBar style="dark" />
            <RootNavigator />
          </NavigationContainer>
        </DiagnosisSessionProvider>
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
    marginTop: 14,
    fontSize: 32,
    fontWeight: '900',
    color: '#0F172A',
    letterSpacing: 0.8,
  },
  splashBrandAccent: {
    color: '#EA580C',
  },
  progressTrack: {
    marginTop: 24,
    width: 156,
    height: 4,
    borderRadius: 99,
    backgroundColor: 'rgba(234, 88, 12, 0.16)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: UI.midnightGlow,
  },
  loaderText: {
    marginTop: 10,
    fontSize: 12.5,
    color: '#475569',
    fontWeight: '700',
  },
  adminNoticeWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    backgroundColor: COLORS.background,
    gap: 12,
  },
  adminNoticeTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
    textAlign: 'center',
  },
  adminNoticeSub: {
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.muted,
    textAlign: 'center',
  },
  adminSignOutBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
  },
  adminSignOutText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
