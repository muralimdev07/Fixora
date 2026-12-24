import { COLORS } from '@fixora/shared';

export const UI = {
  midnightBg: '#FFF7ED',
  midnightSurface: '#FFFFFF',
  midnightBorder: 'rgba(234, 88, 12, 0.22)',
  midnightGlow: '#EA580C',
  midnightBlueGlow: '#FB923C',
  midnightTextMuted: '#64748B',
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
