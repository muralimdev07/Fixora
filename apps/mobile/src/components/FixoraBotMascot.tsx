import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

interface FixoraBotMascotProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showOrbits?: boolean;
  mood?: 'happy' | 'focused';
  interactive?: boolean;
  onPress?: () => void;
}

const SCALE_MAP = {
  xs: 0.34,
  sm: 0.56,
  md: 0.8,
  lg: 1,
} as const;

export function FixoraBotMascot({
  size = 'lg',
  showOrbits = true,
  mood = 'happy',
  interactive = true,
  onPress,
}: FixoraBotMascotProps) {
  const floatAnim = useRef(new Animated.Value(0)).current;
  const tiltAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0.75)).current;
  const blinkAnim = useRef(new Animated.Value(1)).current;
  const lookXAnim = useRef(new Animated.Value(0)).current;
  const shineAnim = useRef(new Animated.Value(-1)).current;
  const tapScaleAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const floatHeight = size === 'xs' ? -2 : size === 'sm' ? -4 : -7;

    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: floatHeight,
          duration: 1650,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: 1650,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    const tiltLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(tiltAnim, {
          toValue: 1,
          duration: 2100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(tiltAnim, {
          toValue: -1,
          duration: 2400,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(tiltAnim, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1650,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.72,
          duration: 1650,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    // Natural eye blink cadence
    const blinkLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(2400),
        Animated.timing(blinkAnim, {
          toValue: 0.12,
          duration: 95,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(blinkAnim, {
          toValue: 1,
          duration: 115,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.delay(250),
        Animated.timing(blinkAnim, {
          toValue: 0.12,
          duration: 90,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(blinkAnim, {
          toValue: 1,
          duration: 120,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.delay(1400),
      ])
    );

    // Eyes gently glance left -> center -> right -> center
    const lookLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(900),
        Animated.timing(lookXAnim, {
          toValue: -1,
          duration: 420,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.delay(1100),
        Animated.timing(lookXAnim, {
          toValue: 1,
          duration: 620,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.delay(1100),
        Animated.timing(lookXAnim, {
          toValue: 0,
          duration: 420,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );

    // Glossy 3D visor specular sweep
    const shineLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(1600),
        Animated.timing(shineAnim, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(shineAnim, {
          toValue: -1,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );

    floatLoop.start();
    tiltLoop.start();
    pulseLoop.start();
    blinkLoop.start();
    lookLoop.start();
    shineLoop.start();

    return () => {
      floatLoop.stop();
      tiltLoop.stop();
      pulseLoop.stop();
      blinkLoop.stop();
      lookLoop.stop();
      shineLoop.stop();
    };
  }, [blinkAnim, floatAnim, lookXAnim, pulseAnim, shineAnim, size, tiltAnim]);

  const handleTap = () => {
    Animated.sequence([
      Animated.spring(tapScaleAnim, {
        toValue: 1.12,
        friction: 4,
        tension: 180,
        useNativeDriver: true,
      }),
      Animated.spring(tapScaleAnim, {
        toValue: 1,
        friction: 5,
        tension: 140,
        useNativeDriver: true,
      }),
    ]).start();
    if (onPress) onPress();
  };

  const scale = SCALE_MAP[size];
  const isMini = size === 'xs';
  const headWidth = 132 * scale;
  const headHeight = 112 * scale;

  const headRotate = tiltAnim.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: ['-4.5deg', '0deg', '4.5deg'],
  });
  const eyeShiftX = lookXAnim.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: [-5 * scale, 0, 5 * scale],
  });
  const shineTranslateX = shineAnim.interpolate({
    inputRange: [-1, 1],
    outputRange: [-85 * scale, 95 * scale],
  });
  const shadowScale = floatAnim.interpolate({
    inputRange: [-7, 0],
    outputRange: [0.84, 1],
  });

  const stageWidth = (showOrbits ? 246 : 162) * scale;
  const stageHeight = (showOrbits ? 224 : 166) * scale;

  const content = (
    <View style={[styles.stage, { width: stageWidth, height: stageHeight }]}>
      {showOrbits ? (
        <>
          <View
            style={[
              styles.orbit,
              {
                width: 232 * scale,
                height: 150 * scale,
                borderRadius: 116 * scale,
                transform: [{ rotate: '-18deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.orbitInner,
              {
                width: 198 * scale,
                height: 128 * scale,
                borderRadius: 99 * scale,
                transform: [{ rotate: '14deg' }],
              },
            ]}
          />
        </>
      ) : null}

      <Animated.View
        style={[
          styles.ambientGlow,
          {
            width: 156 * scale,
            height: 156 * scale,
            borderRadius: 78 * scale,
            opacity: pulseAnim,
          },
        ]}
      />

      <Animated.View
        style={[
          styles.botAssembly,
          {
            transform: [
              { translateY: floatAnim },
              { scale: tapScaleAnim },
            ],
          },
        ]}
      >
        {/* Head Assembly with 3D Tilting */}
        <Animated.View
          style={[
            styles.botWrapper,
            {
              transform: [{ rotate: headRotate }],
            },
          ]}
        >
          {/* Left 3D Earpod */}
          <View
            style={[
              styles.ear,
              styles.earLeft,
              {
                width: Math.max(4, 15 * scale),
                height: Math.max(10, 40 * scale),
                borderWidth: isMini ? 1 : 2,
              },
            ]}
          >
            <View
              style={[
                styles.earHighlight,
                { width: Math.max(2, 4 * scale), height: Math.max(5, 16 * scale) },
              ]}
            />
          </View>

          {/* 3D Glossy White Helmet Shell */}
          <View
            style={[
              styles.shell,
              {
                width: headWidth,
                height: headHeight,
                borderRadius: 52 * scale,
                borderWidth: isMini ? 1.5 : 2.5,
              },
            ]}
          >
            {/* Top-left 3D spherical specular glare */}
            <View
              style={[
                styles.shellTopGloss,
                {
                  width: 68 * scale,
                  height: 18 * scale,
                  top: 6 * scale,
                  borderRadius: 12 * scale,
                },
              ]}
            />
            {/* Lower chin 3D warm rim bounce */}
            <View
              style={[
                styles.shellChinRim,
                {
                  width: 90 * scale,
                  height: 10 * scale,
                  bottom: 4 * scale,
                  borderRadius: 10 * scale,
                },
              ]}
            />

            {/* Dark Curved 3D Glass Visor */}
            <View
              style={[
                styles.visor,
                {
                  width: 98 * scale,
                  height: 78 * scale,
                  borderRadius: 32 * scale,
                  paddingTop: 5 * scale,
                  borderWidth: isMini ? 1 : 1.5,
                },
              ]}
            >
              <View
                style={[
                  styles.visorHighlight,
                  {
                    width: 58 * scale,
                    height: Math.max(3, 13 * scale),
                    top: 6 * scale,
                  },
                ]}
              />

              {/* Animated glass reflection shimmer */}
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.visorShineSweep,
                  {
                    width: 24 * scale,
                    height: 110 * scale,
                    transform: [{ translateX: shineTranslateX }, { rotate: '22deg' }],
                  },
                ]}
              />

              {/* Animated Looking + Blinking Eyes */}
              <Animated.View
                style={[
                  styles.eyesRow,
                  {
                    gap: 20 * scale,
                    marginTop: 6 * scale,
                    transform: [{ translateX: eyeShiftX }, { scaleY: blinkAnim }],
                  },
                ]}
              >
                <View
                  style={[
                    mood === 'happy' ? styles.eyeOrb : styles.eyeFocused,
                    {
                      width: Math.max(5, 16 * scale),
                      height: mood === 'happy' ? Math.max(5, 16 * scale) : Math.max(4, 15 * scale),
                      borderRadius: 10 * scale,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.eyePupilGleam,
                      {
                        width: Math.max(2, 5 * scale),
                        height: Math.max(2, 5 * scale),
                        borderRadius: 4 * scale,
                      },
                    ]}
                  />
                </View>

                <View
                  style={[
                    mood === 'happy' ? styles.eyeOrb : styles.eyeFocused,
                    {
                      width: Math.max(5, 16 * scale),
                      height: mood === 'happy' ? Math.max(5, 16 * scale) : Math.max(4, 15 * scale),
                      borderRadius: 10 * scale,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.eyePupilGleam,
                      {
                        width: Math.max(2, 5 * scale),
                        height: Math.max(2, 5 * scale),
                        borderRadius: 4 * scale,
                      },
                    ]}
                  />
                </View>
              </Animated.View>

              {/* Glowing Cheeks & Friendly Smile */}
              <View style={[styles.mouthRow, { gap: 14 * scale, marginTop: 6 * scale }]}>
                <View
                  style={[
                    styles.cheek,
                    {
                      width: Math.max(3, 10 * scale),
                      height: Math.max(2, 4 * scale),
                    },
                  ]}
                />
                <View
                  style={[
                    styles.smile,
                    {
                      width: Math.max(5, 18 * scale),
                      height: Math.max(3, 9 * scale),
                      borderBottomWidth: isMini ? 1.5 : 3,
                      borderLeftWidth: isMini ? 1 : 2,
                      borderRightWidth: isMini ? 1 : 2,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.cheek,
                    {
                      width: Math.max(3, 10 * scale),
                      height: Math.max(2, 4 * scale),
                    },
                  ]}
                />
              </View>
            </View>
          </View>

          {/* Right 3D Earpod */}
          <View
            style={[
              styles.ear,
              styles.earRight,
              {
                width: Math.max(4, 15 * scale),
                height: Math.max(10, 40 * scale),
                borderWidth: isMini ? 1 : 2,
              },
            ]}
          >
            <View
              style={[
                styles.earHighlight,
                { width: Math.max(2, 4 * scale), height: Math.max(5, 16 * scale) },
              ]}
            />
          </View>
        </Animated.View>
      </Animated.View>

      {/* 3D Floating Halo Ring / Ground Shadow */}
      {!isMini ? (
        <Animated.View
          style={[
            styles.haloRing,
            {
              width: 78 * scale,
              height: 15 * scale,
              borderRadius: 39 * scale,
              marginTop: 6 * scale,
              opacity: pulseAnim,
              transform: [{ scaleX: shadowScale }],
            },
          ]}
        />
      ) : null}
    </View>
  );

  if (interactive && !isMini) {
    return (
      <Pressable
        onPress={handleTap}
        accessibilityRole="button"
        accessibilityLabel="Animate TechCare AI 3D Robot"
        hitSlop={6}
      >
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbit: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: 'rgba(249, 115, 22, 0.22)',
  },
  orbitInner: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: 'rgba(234, 88, 12, 0.28)',
  },
  ambientGlow: {
    position: 'absolute',
    backgroundColor: 'rgba(251, 146, 60, 0.22)',
  },
  botAssembly: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  botWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  ear: {
    backgroundColor: '#EA580C',
    borderColor: '#FED7AA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  earHighlight: {
    borderRadius: 4,
    backgroundColor: 'rgba(255, 247, 237, 0.55)',
  },
  earLeft: {
    marginRight: -4,
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
  },
  earRight: {
    marginLeft: -4,
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
  },
  shell: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FED7AA',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EA580C',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    overflow: 'hidden',
  },
  shellTopGloss: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
  },
  shellChinRim: {
    position: 'absolute',
    backgroundColor: 'rgba(254, 215, 170, 0.55)',
  },
  visor: {
    backgroundColor: '#0F172A',
    borderColor: 'rgba(251, 146, 60, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  visorHighlight: {
    position: 'absolute',
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  visorShineSweep: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
  },
  eyesRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eyeOrb: {
    backgroundColor: '#FB923C',
    shadowColor: '#FDBA74',
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    padding: 2,
  },
  eyeFocused: {
    backgroundColor: '#F97316',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    padding: 2,
  },
  eyePupilGleam: {
    backgroundColor: '#FFF7ED',
  },
  mouthRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cheek: {
    borderRadius: 99,
    backgroundColor: 'rgba(251, 146, 60, 0.6)',
  },
  smile: {
    borderColor: '#FDBA74',
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  haloRing: {
    borderWidth: 2,
    borderColor: '#F97316',
    backgroundColor: 'rgba(249, 115, 22, 0.14)',
    shadowColor: '#F97316',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
});
