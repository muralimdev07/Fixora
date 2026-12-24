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
  type ChatAttachment,
  type ChatMessage,
} from '@fixora/shared';
import { FixoraBotMascot } from '@/components/FixoraBotMascot';
import type { ApplianceId } from '@/config/appliances';
import { useAuth } from '@/context/AuthContext';
import {
  askMobileAssistantApi,
  type AskAssistantRagSource,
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
  intent?: string;
  detectedAppliance?: string;
  detectedBrand?: string | null;
  safetyWarning?: string;
  followUpQuestions?: string[];
  ragSources?: AskAssistantRagSource[];
  groundedBy?: string;
  recommendFormalComplaint?: boolean;
  userQueryText?: string;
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
  const [selectedAppliance, setSelectedAppliance] = useState<string>('other_appliance');
  const [selectedBrand, setSelectedBrand] = useState<string>('');
  const [messages, setMessages] = useState<SupportThreadMessage[]>(createInitialMessages);
  const [inputText, setInputText] = useState('');
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [sending, setSending] = useState(false);

  const listRef = useRef<FlatList<SupportThreadMessage> | null>(null);

  const selectedSpec =
    RESOLVEAI_APPLIANCES.find((a) => a.id === selectedAppliance) || null;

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

  const submitQuestion = async (rawQuestion: string) => {
    if (sending) return;
    const trimmed = rawQuestion.trim();
    if (trimmed.length < 2) {
      Alert.alert('Describe Query', 'Please type a question or appliance issue.');
      return;
    }
    if (!token) {
      Alert.alert('Authentication Required', 'Please sign in again to reach TechCare AI.');
      return;
    }

    const pendingImg = attachment;
    const contextPrefix = [selectedBrand.trim(), selectedSpec?.label].filter(Boolean).join(' ');
    const userMsg: SupportThreadMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: contextPrefix && selectedAppliance !== 'other_appliance'
        ? `[${contextPrefix}] ${trimmed}`
        : trimmed,
      timestamp: formatNow(),
      attachment: pendingImg || undefined,
    };

    const sessionHistory = messages
      .filter((m) => m.id !== 'welcome-resolveai')
      .slice(-8)
      .map((m) => ({
        role: (m.sender === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.text,
      }));

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setAttachment(null);
    setSending(true);

    try {
      const imgPayload = pendingImg
        ? { uri: pendingImg.uri, name: pendingImg.name, mimeType: 'image/jpeg' }
        : null;

      const res = await askMobileAssistantApi(token, {
        question: trimmed,
        conversationHistory: sessionHistory,
        applianceType: selectedAppliance !== 'other_appliance' ? selectedAppliance : '',
        brand: selectedBrand,
        image: imgPayload,
      });

      const botMsg: SupportThreadMessage = {
        id: `assistant-${Date.now() + 1}`,
        sender: 'assistant',
        text: res.answer,
        timestamp: formatNow(),
        intent: res.intent,
        detectedAppliance: res.detectedAppliance,
        detectedBrand: res.detectedBrand,
        safetyWarning: res.safetyWarning,
        followUpQuestions: res.followUpQuestions || [],
        ragSources: res.ragSources || [],
        groundedBy: res.groundedBy,
        recommendFormalComplaint: Boolean(res.recommendFormalComplaint),
        userQueryText: trimmed,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      const errMsg: SupportThreadMessage = {
        id: `err-${Date.now() + 1}`,
        sender: 'assistant',
        text:
          err instanceof Error
            ? `Unable to reach TechCare AI assistant: ${err.message}`
            : 'Unable to process your query right now.',
        timestamp: formatNow(),
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setSending(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const sendMessage = () => submitQuestion(inputText);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <FixoraBotMascot size="xs" showOrbits={false} mood="focused" />
          <View style={styles.headerTextCol}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              TechCare AI Assistant
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              Conversational Appliance &amp; Safety Help
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            setMessages(createInitialMessages());
            setAttachment(null);
            setSelectedAppliance('other_appliance');
            setSelectedBrand('');
          }}
          style={({ pressed }) => [styles.resetPill, pressed && { opacity: 0.85 }]}
        >
          <Ionicons name="add-circle-outline" size={14} color={COLORS.primary} />
          <Text style={styles.resetPillText}>New Query</Text>
        </Pressable>
      </View>

      {/* Quick Links: Formal Complaint Form or AI Image Analyzer */}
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
          <Ionicons name="camera-outline" size={15} color="#EA580C" />
          <Text style={[styles.quickActionText, { color: '#EA580C' }]}>
            AI Image Analyzer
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
                  {item.ragSources && item.ragSources.length > 0 ? (
                    <View style={styles.ticketMetaRow}>
                      <Text style={styles.ragBadge}>
                        {item.ragSources.length} Guide Reference(s)
                      </Text>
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

                  {item.safetyWarning ? (
                    <View style={styles.safetyCallout}>
                      <Ionicons name="warning" size={14} color="#B91C1C" />
                      <Text style={styles.safetyCalloutText}>{item.safetyWarning}</Text>
                    </View>
                  ) : null}

                  <Text style={[styles.msgText, isUser && styles.msgTextUser]}>
                    {item.text}
                  </Text>

                  {item.followUpQuestions && item.followUpQuestions.length > 0 ? (
                    <View style={styles.followUpWrap}>
                      {item.followUpQuestions.map((fq, fIdx) => (
                        <Pressable
                          key={`fq-${fIdx}`}
                          onPress={() => submitQuestion(fq)}
                          style={styles.followUpChip}
                        >
                          <Text style={styles.followUpChipText}>{fq}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  {!isUser && item.recommendFormalComplaint ? (
                    <Pressable
                      onPress={() =>
                        navigation.navigate('RaiseComplaint', {
                          initialApplianceType: item.detectedAppliance || selectedAppliance,
                          initialBrand: item.detectedBrand || selectedBrand || undefined,
                          initialDescription: item.userQueryText || inputText || undefined,
                        })
                      }
                      style={styles.flowBtn}
                    >
                      <Ionicons name="ticket-outline" size={15} color={COLORS.primary} />
                      <Text style={styles.flowBtnText}>
                        Raise Formal Complaint &amp; Book Technician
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
              TechCare AI Assistant is thinking...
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
            placeholder={
              selectedBrand || (selectedSpec && selectedAppliance !== 'other_appliance')
                ? `Ask about ${[selectedBrand, selectedSpec?.label.toLowerCase()].filter(Boolean).join(' ')}...`
                : 'Describe your appliance issue (e.g. LG fridge not cooling)...'
            }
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
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  headerTextCol: { flex: 1, minWidth: 0 },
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#FED7AA',
    backgroundColor: '#FFF7ED',
  },
  resetPillText: { fontSize: 11.5, fontWeight: '800', color: COLORS.primary },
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
  safetyCallout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    padding: 8,
    borderRadius: 9,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  safetyCalloutText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '700',
    color: '#991B1B',
  },
  followUpWrap: { gap: 6, marginTop: 4 },
  followUpChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFDFB',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  followUpChipText: { fontSize: 12, fontWeight: '600', color: '#9A3412' },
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
