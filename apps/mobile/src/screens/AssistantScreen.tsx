import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  COLORS,
  INITIAL_ASSISTANT_MESSAGE,
  RESOLVEAI_APPLIANCES,
  RESOLVEAI_BRANDS,
  type ChatAttachment,
  type ChatMessage,
} from '@fixora/shared';
import type { ApplianceId } from '@/config/appliances';
import { useAuth } from '@/context/AuthContext';
import {
  sendMobileComplaintFollowupApi,
  submitMobileComplaintApi,
} from '@/lib/api';
import type {
  CustomerRootStackParamList,
  CustomerTabParamList,
} from '@/navigation/types';
import { UI } from '@/theme/ui';

type AssistantNavProp = CompositeNavigationProp<
  BottomTabScreenProps<CustomerTabParamList, 'Assistant'>['navigation'],
  NativeStackNavigationProp<CustomerRootStackParamList>
>;

type Props = {
  navigation: AssistantNavProp;
  route: BottomTabScreenProps<CustomerTabParamList, 'Assistant'>['route'];
};

interface SupportThreadMessage extends ChatMessage {
  complaintId?: number;
  ticketCode?: string;
  ragCount?: number;
  escalated?: boolean;
}

function formatNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function createInitialMessages(): SupportThreadMessage[] {
  return [
    {
      id: 'welcome-resolveai',
      sender: 'assistant',
      text: INITIAL_ASSISTANT_MESSAGE,
      timestamp: formatNow(),
    },
  ];
}

function toVisionApplianceId(type: string): ApplianceId {
  if (
    type === 'washing_machine' ||
    type === 'refrigerator' ||
    type === 'air_conditioner' ||
    type === 'television'
  ) {
    return type;
  }
  return 'other_appliance';
}

export function AssistantScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const [selectedAppliance, setSelectedAppliance] = useState<string>('washing_machine');
  const [selectedBrand, setSelectedBrand] = useState<string>('Samsung');
  const [activeComplaintId, setActiveComplaintId] = useState<number | null>(null);
  const [activeTicketCode, setActiveTicketCode] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportThreadMessage[]>(createInitialMessages);
  const [inputText, setInputText] = useState('');
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [sending, setSending] = useState(false);

  const listRef = useRef<FlatList<SupportThreadMessage> | null>(null);

  const selectedSpec =
    RESOLVEAI_APPLIANCES.find((a) => a.id === selectedAppliance) ||
    RESOLVEAI_APPLIANCES[0];

  useEffect(() => {
    if (route.params?.stagedAttachment) {
      setAttachment(route.params.stagedAttachment);
    }
    if (route.params?.initialApplianceType) {
      setSelectedAppliance(route.params.initialApplianceType);
    }
    if (route.params?.initialBrand) {
      setSelectedBrand(route.params.initialBrand);
    }
    if (route.params?.initialQuery) {
      setInputText(route.params.initialQuery);
    }
  }, [
    route.params?.stagedAttachment,
    route.params?.initialApplianceType,
    route.params?.initialBrand,
    route.params?.initialQuery,
  ]);

  useEffect(() => {
    if (route.params?.startFresh) {
      setMessages(createInitialMessages());
      setInputText('');
      setAttachment(null);
      setActiveComplaintId(null);
      setActiveTicketCode(null);
    }
  }, [route.params?.startFresh]);

  const pickFromLibrary = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Photo Permission Required',
        'Allow photo library access to attach an optional appliance photo.'
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setAttachment({
        id: `lib-${Date.now()}`,
        uri: asset.uri,
        name: asset.fileName || 'appliance-photo.jpg',
      });
    }
  };

  const captureFromCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Camera Permission Required',
        'Allow camera access to take an optional appliance photo.'
      );
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setAttachment({
        id: `cam-${Date.now()}`,
        uri: asset.uri,
        name: asset.fileName || 'camera-photo.jpg',
      });
    }
  };

  const sendMessage = async () => {
    if (sending) return;
    const trimmed = inputText.trim();
    if (trimmed.length < 3) {
      Alert.alert('Describe Query', 'Please type at least a brief question or issue.');
      return;
    }
    if (!token) {
      Alert.alert('Authentication Required', 'Please sign in again to reach ResolveAI.');
      return;
    }

    const pendingImg = attachment;
    const userMsg: SupportThreadMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: `[${selectedBrand} ${selectedSpec.label}] ${trimmed}`,
      timestamp: formatNow(),
      attachment: pendingImg || undefined,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setAttachment(null);
    setSending(true);

    try {
      const imgPayload = pendingImg
        ? { uri: pendingImg.uri, name: pendingImg.name, mimeType: 'image/jpeg' }
        : null;

      const res = activeComplaintId
        ? await sendMobileComplaintFollowupApi(token, activeComplaintId, trimmed, imgPayload)
        : await submitMobileComplaintApi(token, {
            applianceType: selectedAppliance,
            brand: selectedBrand,
            description: trimmed,
            image: imgPayload,
          });

      setActiveComplaintId(res.ticket.id);
      setActiveTicketCode(res.ticket.ticketCode);

      const stepsText =
        res.aiSummary.troubleshootingSteps.length > 0
          ? `\n\nRecommended Steps:\n${res.aiSummary.troubleshootingSteps
              .map((s, idx) => `${idx + 1}. ${s}`)
              .join('\n')}`
          : '';

      const escalationNote = res.aiSummary.escalated
        ? `\n\nEscalation Notice: ${
            res.aiSummary.escalationReason || 'Flagged for Support Operations review.'
          }`
        : '';

      const botMsg: SupportThreadMessage = {
        id: `assistant-${Date.now() + 1}`,
        sender: 'assistant',
        text: `${res.aiSummary.solutionText}${stepsText}${escalationNote}`,
        timestamp: formatNow(),
        complaintId: res.ticket.id,
        ticketCode: res.ticket.ticketCode,
        ragCount: res.aiSummary.ragSources?.length || 0,
        escalated: res.aiSummary.escalated,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      const errMsg: SupportThreadMessage = {
        id: `err-${Date.now() + 1}`,
        sender: 'assistant',
        text:
          err instanceof Error
            ? `Unable to reach ResolveAI support engine: ${err.message}`
            : 'Unable to process your query right now.',
        timestamp: formatNow(),
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setSending(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.sparkleBox}>
            <Ionicons name="sparkles" size={16} color={UI.midnightGlow} />
          </View>
          <View>
            <Text style={styles.headerTitle}>ResolveAI Support Assistant</Text>
            <Text style={styles.headerSub}>
              {activeTicketCode
                ? `Active Ticket: ${activeTicketCode}`
                : 'LangGraph + Manual RAG • Query & Escalation'}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            setMessages(createInitialMessages());
            setAttachment(null);
            setActiveComplaintId(null);
            setActiveTicketCode(null);
          }}
          style={styles.resetPill}
        >
          <Text style={styles.resetPillText}>New Query</Text>
        </Pressable>
      </View>

      {/* Appliance Selector */}
      <View style={styles.applianceBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.applianceChips}
        >
          {RESOLVEAI_APPLIANCES.map((item) => {
            const active = selectedAppliance === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => setSelectedAppliance(item.id)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.brandChips}
        >
          {RESOLVEAI_BRANDS.map((b) => {
            const active = selectedBrand === b;
            return (
              <Pressable
                key={b}
                onPress={() => setSelectedBrand(b)}
                style={[styles.brandPill, active && styles.brandPillActive]}
              >
                <Text style={[styles.brandText, active && styles.brandTextActive]}>
                  {b}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Secondary Quick Links: Raise Formal Complaint or Secondary Image Analyzer */}
      <View style={styles.bannerWrap}>
        <Pressable
          onPress={() =>
            navigation.navigate('RaiseComplaint', {
              initialApplianceType: selectedAppliance,
              initialBrand: selectedBrand,
              initialDescription: inputText,
              initialImage: attachment || undefined,
            })
          }
          style={styles.quickActionPill}
        >
          <Ionicons name="add-circle-outline" size={15} color={COLORS.primary} />
          <Text style={styles.quickActionText}>Formal Complaint Form</Text>
        </Pressable>

        <Pressable
          onPress={() =>
            navigation.navigate('ApplianceInspection', {
              applianceType: toVisionApplianceId(selectedAppliance),
              stagedAttachment: attachment || undefined,
            })
          }
          style={styles.quickActionPill}
        >
          <Ionicons name="camera-outline" size={15} color={COLORS.slate} />
          <Text style={[styles.quickActionText, { color: COLORS.slate }]}>
            Image Analyzer (Secondary)
          </Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={8}
      >
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.chatList}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const isUser = item.sender === 'user';
            return (
              <View style={[styles.msgRow, isUser ? styles.msgRowUser : styles.msgRowBot]}>
                <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleBot]}>
                  {item.ticketCode ? (
                    <View style={styles.ticketMetaRow}>
                      <Text style={styles.ticketMetaCode}>{item.ticketCode}</Text>
                      {typeof item.ragCount === 'number' && item.ragCount > 0 ? (
                        <Text style={styles.ragBadge}>{item.ragCount} Manual Source(s)</Text>
                      ) : null}
                      {item.escalated ? (
                        <Text style={styles.escBadge}>Escalated</Text>
                      ) : null}
                    </View>
                  ) : null}

                  {item.attachment ? (
                    <View style={styles.msgImageWrap}>
                      <Image
                        source={{ uri: item.attachment.uri }}
                        style={styles.msgImage}
                        resizeMode="cover"
                      />
                    </View>
                  ) : null}

                  <Text style={[styles.msgText, isUser && styles.msgTextUser]}>
                    {item.text}
                  </Text>

                  {item.complaintId ? (
                    <Pressable
                      onPress={() =>
                        navigation.navigate('ComplaintDetail', {
                          complaintId: item.complaintId!,
                        })
                      }
                      style={styles.flowBtn}
                    >
                      <Ionicons name="ticket-outline" size={15} color={COLORS.primary} />
                      <Text style={styles.flowBtnText}>
                        Open Ticket &amp; Confirm / Escalate
                      </Text>
                    </Pressable>
                  ) : null}

                  <Text style={[styles.msgTime, isUser && styles.msgTimeUser]}>
                    {item.timestamp}
                  </Text>
                </View>
              </View>
            );
          }}
        />

        {sending ? (
          <View style={styles.sendingBar}>
            <ActivityIndicator size="small" color={COLORS.primary} />
            <Text style={styles.sendingText}>
              ResolveAI 5-agent workflow is searching manuals &amp; checking ticket history...
            </Text>
          </View>
        ) : null}

        {attachment ? (
          <View style={styles.stagedBar}>
            <Image source={{ uri: attachment.uri }} style={styles.stagedThumb} />
            <View style={styles.flex}>
              <Text style={styles.stagedName} numberOfLines={1}>
                {attachment.name}
              </Text>
              <Text style={styles.stagedHint}>Optional photo attached</Text>
            </View>
            <Pressable onPress={() => setAttachment(null)} hitSlop={8}>
              <Ionicons name="close-circle" size={20} color={COLORS.muted} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.composer}>
          <Pressable onPress={pickFromLibrary} style={styles.mediaBtn} hitSlop={6}>
            <Ionicons name="images-outline" size={20} color={COLORS.slate} />
          </Pressable>
          <Pressable onPress={captureFromCamera} style={styles.mediaBtn} hitSlop={6}>
            <Ionicons name="camera-outline" size={20} color={COLORS.slate} />
          </Pressable>
          <TextInput
            value={inputText}
            onChangeText={setInputText}
            editable={!sending}
            placeholder={`Ask about ${selectedBrand} ${selectedSpec.label.toLowerCase()}...`}
            placeholderTextColor="#94A3B8"
            multiline
            style={styles.composerInput}
          />
          <Pressable
            onPress={sendMessage}
            disabled={sending || inputText.trim().length < 3}
            style={[
              styles.sendBtn,
              (sending || inputText.trim().length < 3) && styles.sendBtnDisabled,
            ]}
          >
            <Ionicons name="send" size={16} color="#FFFFFF" />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  sparkleBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: UI.midnightBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 15.5, fontWeight: '800', color: COLORS.navy },
  headerSub: { fontSize: 11, color: COLORS.muted, marginTop: 1 },
  resetPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  resetPillText: { fontSize: 11.5, fontWeight: '800', color: COLORS.primary },
  applianceBar: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 8,
    gap: 6,
  },
  applianceChips: { paddingHorizontal: 14, gap: 7 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  chipTextActive: { color: '#FFFFFF' },
  brandChips: { paddingHorizontal: 14, gap: 6 },
  brandPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  brandPillActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  brandText: { fontSize: 11, fontWeight: '600', color: COLORS.muted },
  brandTextActive: { color: COLORS.primary, fontWeight: '800' },
  bannerWrap: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
  },
  quickActionPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickActionText: { fontSize: 11.5, fontWeight: '700', color: COLORS.primary },
  chatList: { padding: 14, gap: 12 },
  msgRow: { flexDirection: 'row' },
  msgRowUser: { justifyContent: 'flex-end' },
  msgRowBot: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '88%', borderRadius: 16, padding: 12, gap: 6 },
  bubbleUser: { backgroundColor: COLORS.primary, borderBottomRightRadius: 4 },
  bubbleBot: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderBottomLeftRadius: 4,
  },
  ticketMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 },
  ticketMetaCode: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  ragBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  escBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  msgImageWrap: { borderRadius: 10, overflow: 'hidden', marginBottom: 4 },
  msgImage: { width: 180, height: 120 },
  msgText: { fontSize: 13.5, lineHeight: 19, color: COLORS.navy },
  msgTextUser: { color: '#FFFFFF' },
  flowBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
  },
  flowBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  msgTime: { fontSize: 10, color: COLORS.muted, alignSelf: 'flex-end' },
  msgTimeUser: { color: '#DBEAFE' },
  sendingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: COLORS.primaryLight,
  },
  sendingText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.primary },
  stagedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  stagedThumb: { width: 38, height: 38, borderRadius: 8 },
  stagedName: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  stagedHint: { fontSize: 10.5, color: COLORS.muted },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  mediaBtn: { padding: 8, borderRadius: 10, backgroundColor: COLORS.surfaceSubtle },
  composerInput: {
    flex: 1,
    maxHeight: 96,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13.5,
    color: COLORS.navy,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { opacity: 0.45 },
});
