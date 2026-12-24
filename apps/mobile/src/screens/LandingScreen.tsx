import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { BRAND, COLORS } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import type { AuthStackParamList } from '@/navigation/types';
import { UI } from '@/theme/ui';

type Props = {
  navigation: NativeStackNavigationProp<AuthStackParamList, 'Landing'>;
};

const WELCOME_SLIDES = [
  {
    key: 'vision',
    badge: 'AI IMAGE ANALYZER',
    title: 'Smart Visual Fault Scan',
    description:
      'Snap 1–3 appliance photos to identify the appliance, verify wrong images, and inspect visible defects safely.',
    primaryIcon: 'washing-machine' as const,
    secondaryIcon: 'camera-iris' as const,
    accentBg: '#FFF7ED',
    accentColor: '#EA580C',
  },
  {
    key: 'agents',
    badge: '5 LANGGRAPH AGENTS',
    title: 'Intelligent Complaint Triage',
    description:
      'Checks repeat history, retrieves verified product manuals, and generates safe troubleshooting & tracked tickets.',
    primaryIcon: 'robot-excited-outline' as const,
    secondaryIcon: 'shield-check-outline' as const,
    accentBg: '#FFEDD5',
    accentColor: '#C2410C',
  },
  {
    key: 'technician',
    badge: 'TECHNICIAN MATCHING',
    title: 'Instant Specialist Support',
    description:
      'Tap Need Technician anytime to find registered brand & appliance experts for your exact issue.',
    primaryIcon: 'tools' as const,
    secondaryIcon: 'account-check-outline' as const,
    accentBg: '#F0FDFA',
    accentColor: '#0F766E',
  },
] as const;

export function LandingScreen({ navigation }: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const slideWidth = Math.max(240, windowWidth - 48);
  const [introReady, setIntroReady] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const carouselRef = useRef<ScrollView | null>(null);

  // Stage 1 -> Stage 2: robot starts centered on screen, then glides upward as Welcome & Get Started appear
  const mascotTranslateY = useRef(new Animated.Value(115)).current;
  const mascotScale = useRef(new Animated.Value(1.14)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const contentTranslateY = useRef(new Animated.Value(26)).current;
  const headerOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const sequence = Animated.sequence([
      Animated.delay(750),
      Animated.parallel([
        Animated.timing(mascotTranslateY, {
          toValue: 0,
          duration: 650,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(mascotScale, {
          toValue: 1,
          duration: 650,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(140),
          Animated.parallel([
            Animated.timing(headerOpacity, {
              toValue: 1,
              duration: 420,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(contentOpacity, {
              toValue: 1,
              duration: 480,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(contentTranslateY, {
              toValue: 0,
              duration: 500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
        ]),
      ]),
    ]);

    sequence.start(({ finished }) => {
      if (finished) {
        setIntroReady(true);
      }
    });

    const fallbackTimer = setTimeout(() => setIntroReady(true), 1450);

    return () => {
      clearTimeout(fallbackTimer);
      sequence.stop();
    };
  }, [contentOpacity, contentTranslateY, headerOpacity, mascotScale, mascotTranslateY]);

  useEffect(() => {
    if (!introReady) return;
    const interval = setInterval(() => {
      setActiveSlide((prev) => {
        const next = (prev + 1) % WELCOME_SLIDES.length;
        carouselRef.current?.scrollTo({ x: next * slideWidth, animated: true });
        return next;
      });
    }, 3200);
    return () => clearInterval(interval);
  }, [introReady, slideWidth]);

  const handleSlideScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(offsetX / slideWidth);
    if (index >= 0 && index < WELCOME_SLIDES.length) {
      setActiveSlide(index);
    }
  };

  const jumpToSlide = (index: number) => {
    setActiveSlide(index);
    carouselRef.current?.scrollTo({ x: index * slideWidth, animated: true });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={[styles.topRow, { opacity: headerOpacity }]}>
          <BrandLogo compact />
          <View style={styles.platformBadge}>
            <Ionicons name="shield-checkmark-outline" size={13} color={COLORS.primary} />
            <Text style={styles.platformBadgeText}>Customer Support Platform</Text>
          </View>
        </Animated.View>

        <View style={styles.centerHero}>
          <Animated.View
            style={{
              transform: [{ translateY: mascotTranslateY }, { scale: mascotScale }],
            }}
          >
            <FixoraBotMascot size="lg" showOrbits mood="happy" />
          </Animated.View>

          <Animated.View
            style={[
              styles.welcomeTextWrap,
              {
                opacity: contentOpacity,
                transform: [{ translateY: contentTranslateY }],
              },
            ]}
          >
            <Text style={styles.welcomePrefix}>Welcome to</Text>
            <Text style={styles.brandHero}>{BRAND.name}</Text>
            <Text style={styles.tagline}>Smart Support. Faster Resolution.</Text>
          </Animated.View>

          {/* Sliding Image + Text Showcase Below the Robot Logo */}
          <Animated.View
            style={[
              styles.carouselOuter,
              {
                width: slideWidth,
                opacity: contentOpacity,
                transform: [{ translateY: contentTranslateY }],
              },
            ]}
          >
            <ScrollView
              ref={carouselRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={handleSlideScrollEnd}
              decelerationRate="fast"
            >
              {WELCOME_SLIDES.map((slide) => (
                <View key={slide.key} style={[styles.slideCard, { width: slideWidth }]}>
                  <View style={[styles.slideVisualBox, { backgroundColor: slide.accentBg }]}>
                    <MaterialCommunityIcons
                      name={slide.primaryIcon}
                      size={40}
                      color={slide.accentColor}
                    />
                    <View
                      style={[
                        styles.slideSecondaryBadge,
                        { borderColor: slide.accentColor },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={slide.secondaryIcon}
                        size={16}
                        color={slide.accentColor}
                      />
                    </View>
                  </View>
                  <View style={styles.slideTextCol}>
                    <Text style={[styles.slideBadgeText, { color: slide.accentColor }]}>
                      {slide.badge}
                    </Text>
                    <Text style={styles.slideTitle}>{slide.title}</Text>
                    <Text style={styles.slideDescription}>{slide.description}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={styles.dotsRow}>
              {WELCOME_SLIDES.map((slide, idx) => {
                const isActive = idx === activeSlide;
                return (
                  <Pressable
                    key={slide.key}
                    onPress={() => jumpToSlide(idx)}
                    hitSlop={8}
                    style={[styles.dot, isActive && styles.dotActive]}
                  />
                );
              })}
            </View>
          </Animated.View>
        </View>

        <Animated.View
          style={{
            opacity: contentOpacity,
            transform: [{ translateY: contentTranslateY }],
          }}
        >
          <View style={styles.actionsBlock} pointerEvents={introReady ? 'auto' : 'none'}>
            <Pressable
              style={({ pressed }) => [
                styles.primaryPill,
                pressed && styles.buttonPressed,
              ]}
              onPress={() => navigation.navigate('ModeSelection')}
            >
              <Text style={styles.primaryPillText}>Get Started</Text>
              <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
            </Pressable>
          </View>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFDFB',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: 32,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  platformBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#FED7AA',
    backgroundColor: '#FFF7ED',
  },
  platformBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#C2410C',
  },
  centerHero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  welcomeTextWrap: {
    alignItems: 'center',
  },
  carouselOuter: {
    marginTop: 18,
    gap: 10,
  },
  slideCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 15,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FED7AA',
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  slideVisualBox: {
    width: 72,
    height: 72,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  slideSecondaryBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slideTextCol: {
    flex: 1,
    gap: 3,
  },
  slideBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  slideTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  slideDescription: {
    fontSize: 12,
    lineHeight: 17,
    color: '#64748B',
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 999,
    backgroundColor: '#CBD5E1',
  },
  dotActive: {
    width: 22,
    backgroundColor: COLORS.primary,
  },
  welcomePrefix: {
    marginTop: 10,
    fontSize: 18,
    fontWeight: '600',
    color: '#475569',
    letterSpacing: -0.2,
  },
  brandHero: {
    marginTop: 4,
    fontSize: 36,
    fontWeight: '900',
    color: '#0F172A',
    letterSpacing: 0.6,
  },
  tagline: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: '800',
    color: '#EA580C',
    textAlign: 'center',
  },
  welcomeBody: {
    marginTop: 12,
    fontSize: 13.5,
    lineHeight: 20,
    color: '#64748B',
    textAlign: 'center',
    maxWidth: 320,
  },
  highlightsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 16,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  highlightText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#9A3412',
  },
  actionsBlock: {
    paddingTop: 8,
  },
  primaryPill: {
    height: 54,
    borderRadius: 999,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  primaryPillText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  buttonPressed: {
    opacity: 0.88,
  },
});
