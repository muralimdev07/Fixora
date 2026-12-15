import { COLORS } from '@fixora/shared';

export const UI = {
  midnightBg: '#070D19',
  midnightSurface: '#0E172A',
  midnightBorder: 'rgba(56, 189, 248, 0.18)',
  midnightGlow: '#22D3EE',
  midnightBlueGlow: '#3B82F6',
  midnightTextMuted: '#94A3B8',
  radius: {
    sm: 10,
    md: 14,
    lg: 18,
    xl: 22,
    pill: 999,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  shadow: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
} as const;
