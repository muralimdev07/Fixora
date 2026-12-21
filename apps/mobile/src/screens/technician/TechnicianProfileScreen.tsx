import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RESOLVEAI_APPLIANCES, RESOLVEAI_BRANDS } from '@fixora/shared';
import { ServerConnectionCard } from '@/components/ServerConnectionCard';
import { useAuth } from '@/context/AuthContext';
import { getMyTechnicianProfileApi, saveMyTechnicianProfileApi } from '@/lib/api';
import { UI } from '@/theme/ui';

const TECH_ACCENT = '#0F766E';
const TECH_TINT = '#CCFBF1';

export function TechnicianProfileScreen() {
  const { user, token, logout } = useAuth();

  const [serviceArea, setServiceArea] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');
  const [applianceExpertise, setApplianceExpertise] = useState<string[]>(['washing_machine']);
  const [brandExpertise, setBrandExpertise] = useState<string[]>(['Samsung', 'LG']);
  const [isAvailable, setIsAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getMyTechnicianProfileApi(token);
      if (res.profile) {
        setServiceArea(res.profile.serviceArea || '');
        setPhone(res.profile.phone || user?.phone || '');
        setApplianceExpertise(res.profile.applianceExpertise || []);
        setBrandExpertise(res.profile.brandExpertise || []);
        setIsAvailable(res.profile.isAvailable);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load technician profile.');
    } finally {
      setLoading(false);
    }
  }, [token, user?.phone]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const toggleItem = (list: string[], value: string, setter: (v: string[]) => void) => {
    if (list.includes(value)) setter(list.filter((x) => x !== value));
    else setter([...list, value]);
  };

  const handleSave = async () => {
    if (!token || saving) return;
    setError(null);
    setBanner(null);

    if (serviceArea.trim().length < 2) {
      setError('Service area is required.');
      return;
    }
    if (applianceExpertise.length === 0) {
      setError('Select at least one appliance expertise.');
      return;
    }

    setSaving(true);
    try {
      const res = await saveMyTechnicianProfileApi(token, {
        applianceExpertise,
        brandExpertise,
        serviceArea: serviceArea.trim(),
        isAvailable,
        phone: phone.trim() || undefined,
      });
      setBanner(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save technician profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.title}>Technician Profile</Text>
        <Text style={styles.subtitle}>Manage service area, specialties &amp; availability</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.identityCard}>
          <View style={styles.avatar}>
            <Ionicons name="construct" size={24} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{user?.displayName || 'Technician'}</Text>
            <Text style={styles.email}>{user?.email}</Text>
          </View>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {banner ? (
          <View style={styles.bannerBox}>
            <Text style={styles.bannerText}>{banner}</Text>
          </View>
        ) : null}

        <View style={styles.card}>
          {loading ? (
            <ActivityIndicator size="small" color={TECH_ACCENT} />
          ) : (
            <>
              <View style={styles.availRow}>
                <View>
                  <Text style={styles.sectionLabel}>Availability Status</Text>
                  <Text style={styles.availSub}>
                    {isAvailable ? 'Visible to customers for bookings' : 'Hidden from new bookings'}
                  </Text>
                </View>
                <Switch
                  value={isAvailable}
                  onValueChange={setIsAvailable}
                  trackColor={{ false: '#CBD5E1', true: '#5EEAD4' }}
                  thumbColor={isAvailable ? TECH_ACCENT : '#F8FAFC'}
                />
              </View>

              <Text style={styles.fieldLabel}>Service Area</Text>
              <TextInput
                value={serviceArea}
                onChangeText={setServiceArea}
                placeholder="City / Service Zone"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
              />

              <Text style={styles.fieldLabel}>Contact Phone</Text>
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="+91 98765 43210"
                keyboardType="phone-pad"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
              />

              <Text style={styles.fieldLabel}>Appliance Expertise</Text>
              <View style={styles.chipWrap}>
                {RESOLVEAI_APPLIANCES.map((app) => {
                  const selected = applianceExpertise.includes(app.id);
                  return (
                    <Pressable
                      key={app.id}
                      onPress={() => toggleItem(applianceExpertise, app.id, setApplianceExpertise)}
                      style={[styles.chip, selected && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                        {app.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>Supported Brands</Text>
              <View style={styles.chipWrap}>
                {RESOLVEAI_BRANDS.map((b) => {
                  const selected = brandExpertise.includes(b);
                  return (
                    <Pressable
                      key={b}
                      onPress={() => toggleItem(brandExpertise, b, setBrandExpertise)}
                      style={[styles.chip, selected && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                        {b}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Pressable
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveBtn, saving && { opacity: 0.65 }]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>Save Technician Profile</Text>
                )}
              </Pressable>
            </>
          )}
        </View>

        <ServerConnectionCard />

        <Pressable onPress={logout} style={styles.logoutBtn}>
          <Ionicons name="log-out-outline" size={18} color="#B91C1C" />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.navy },
  subtitle: { marginTop: 2, fontSize: 12.5, color: COLORS.muted },
  content: { padding: 18, gap: 14, paddingBottom: 32 },
  identityCard: {
    ...UI.card,
    ...UI.shadow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: TECH_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 17, fontWeight: '800', color: COLORS.navy },
  email: { fontSize: 13, color: COLORS.muted, marginTop: 2 },
  errorBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { fontSize: 12.5, fontWeight: '600', color: '#B91C1C' },
  bannerBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  bannerText: { fontSize: 12.5, fontWeight: '600', color: '#047857' },
  card: { ...UI.card, ...UI.shadow, padding: 16, gap: 10 },
  availRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  sectionLabel: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  availSub: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  fieldLabel: { fontSize: 12.5, fontWeight: '700', color: COLORS.slate, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: COLORS.navy,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
  },
  chipActive: { backgroundColor: TECH_TINT, borderColor: TECH_ACCENT },
  chipText: { fontSize: 11.5, fontWeight: '600', color: COLORS.slate },
  chipTextActive: { color: TECH_ACCENT, fontWeight: '800' },
  saveBtn: {
    marginTop: 6,
    height: 48,
    borderRadius: 13,
    backgroundColor: TECH_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  logoutBtn: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  logoutText: { fontSize: 14, fontWeight: '800', color: '#B91C1C' },
});
