import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BRAND, COLORS } from '@fixora/shared';

interface BrandLogoProps {
  showTagline?: boolean;
  compact?: boolean;
  inverted?: boolean;
}

export function BrandLogo({
  showTagline = false,
  compact = false,
  inverted = false,
}: BrandLogoProps) {
  return (
    <View style={styles.row}>
      <View
        style={[
          styles.badge,
          compact && styles.badgeCompact,
          inverted && styles.badgeInverted,
        ]}
      >
        <Ionicons
          name="scan-outline"
          size={compact ? 18 : 20}
          color={inverted ? '#38BDF8' : COLORS.cyanBright}
        />
      </View>
      <View>
        <Text
          style={[
            styles.title,
            compact && styles.titleCompact,
            inverted && styles.titleInverted,
          ]}
        >
          {BRAND.name}
        </Text>
        {showTagline ? (
          <Text style={[styles.tagline, inverted && styles.taglineInverted]}>
            {BRAND.tagline}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  badge: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeInverted: {
    backgroundColor: 'rgba(37, 99, 235, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
  },
  badgeCompact: {
    width: 32,
    height: 32,
    borderRadius: 9,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.navy,
    letterSpacing: -0.3,
  },
  titleInverted: {
    color: '#F8FAFC',
  },
  titleCompact: {
    fontSize: 15,
  },
  tagline: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.cyan,
    marginTop: 1,
  },
  taglineInverted: {
    color: '#38BDF8',
  },
});
