import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { COLORS } from '@fixora/shared';

interface FixoraBotMascotProps {
  size?: 'md' | 'lg';
  showOrbits?: boolean;
  mood?: 'happy' | 'focused';
}

export function FixoraBotMascot({
  size = 'lg',
  showOrbits = true,
  mood = 'happy',
}: FixoraBotMascotProps) {
  const floatAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0.65)).current;

  useEffect(() => {
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: -7,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.65,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    floatLoop.start();
    pulseLoop.start();

    return () => {
      floatLoop.stop();
      pulseLoop.stop();
    };
  }, [floatAnim, pulseAnim]);

  const scale = size === 'md' ? 0.8 : 1;
  const headWidth = 132 * scale;
  const headHeight = 114 * scale;

  return (
    <View style={[styles.stage, { width: 250 * scale, height: 224 * scale }]}>
      {showOrbits ? (
        <>
          <View
            style={[
              styles.orbit,
              {
                width: 236 * scale,
                height: 152 * scale,
                borderRadius: 118 * scale,
                transform: [{ rotate: '-18deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.orbitInner,
              {
                width: 204 * scale,
                height: 132 * scale,
                borderRadius: 102 * scale,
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
            width: 170 * scale,
            height: 170 * scale,
            borderRadius: 85 * scale,
            opacity: pulseAnim,
          },
        ]}
      />

      <Animated.View
        style={[
          styles.botWrapper,
          {
            transform: [{ translateY: floatAnim }],
          },
        ]}
      >
        <View style={[styles.ear, styles.earLeft, { width: 14 * scale, height: 38 * scale }]} />
        <View style={[styles.ear, styles.earRight, { width: 14 * scale, height: 38 * scale }]} />

        <View
          style={[
            styles.shell,
            {
              width: headWidth,
              height: headHeight,
              borderRadius: 54 * scale,
            },
          ]}
        >
          <View
            style={[
              styles.visor,
              {
                width: 98 * scale,
                height: 82 * scale,
                borderRadius: 34 * scale,
              },
            ]}
          >
            <View style={[styles.visorHighlight, { width: 52 * scale, height: 14 * scale }]} />

            <View style={[styles.eyesRow, { gap: 22 * scale }]}>
              <View
                style={[
                  mood === 'happy' ? styles.eyeHappy : styles.eyeFocused,
                  {
                    width: 18 * scale,
                    height: mood === 'happy' ? 11 * scale : 16 * scale,
                  },
                ]}
              />
              <View
                style={[
                  mood === 'happy' ? styles.eyeHappy : styles.eyeFocused,
                  {
                    width: 18 * scale,
                    height: mood === 'happy' ? 11 * scale : 16 * scale,
                  },
                ]}
              />
            </View>

            <View style={[styles.mouthRow, { gap: 16 * scale }]}>
              <View style={[styles.cheek, { width: 10 * scale, height: 4 * scale }]} />
              <View style={[styles.smile, { width: 18 * scale, height: 9 * scale }]} />
              <View style={[styles.cheek, { width: 10 * scale, height: 4 * scale }]} />
            </View>
          </View>
        </View>
      </Animated.View>

      <Animated.View
        style={[
          styles.haloRing,
          {
            width: 82 * scale,
            height: 20 * scale,
            borderRadius: 41 * scale,
            opacity: pulseAnim,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbit: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.16)',
  },
  orbitInner: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.22)',
  },
  ambientGlow: {
    position: 'absolute',
    backgroundColor: 'rgba(34, 211, 238, 0.12)',
  },
  botWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ear: {
    backgroundColor: '#1E293B',
    borderWidth: 2,
    borderColor: '#38BDF8',
  },
  earLeft: {
    marginRight: -5,
    borderTopLeftRadius: 10,
    borderBottomLeftRadius: 10,
  },
  earRight: {
    marginLeft: -5,
    borderTopRightRadius: 10,
    borderBottomRightRadius: 10,
  },
  shell: {
    backgroundColor: '#F8FAFC',
    borderWidth: 3,
    borderColor: '#BAE6FD',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#22D3EE',
    shadowOpacity: 0.4,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  visor: {
    backgroundColor: '#050B16',
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 6,
    overflow: 'hidden',
  },
  visorHighlight: {
    position: 'absolute',
    top: 7,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  eyesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  eyeHappy: {
    borderTopWidth: 3.5,
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderColor: '#22D3EE',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
  },
  eyeFocused: {
    borderRadius: 99,
    backgroundColor: '#22D3EE',
  },
  mouthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 7,
  },
  cheek: {
    borderRadius: 99,
    backgroundColor: 'rgba(56, 189, 248, 0.55)',
  },
  smile: {
    borderBottomWidth: 3,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: COLORS.cyanBright,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  haloRing: {
    marginTop: 18,
    borderWidth: 3,
    borderColor: '#22D3EE',
    backgroundColor: 'rgba(34, 211, 238, 0.08)',
    shadowColor: '#22D3EE',
    shadowOpacity: 0.55,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
});
