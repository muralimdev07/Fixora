import { useEffect, useRef, useState } from 'react';
import {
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
  type ChatAttachment,
  type ChatMessage,
} from '@fixora/shared';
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

interface AssistantThreadMessage extends ChatMessage {
  offerWashingMachineFlow?: boolean;
}

const APPLIANCE_CATEGORIES = [
  'Washing Machine',
  'Refrigerator',
  'Air Conditioner',
  'Microwave',
  'Other',
];

function formatNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function createInitialMessages(): AssistantThreadMessage[] {
  return [
    {
      id: 'welcome-mobile',
      sender: 'assistant',
      text: INITIAL_ASSISTANT_MESSAGE,
      timestamp: formatNow(),
      offerWashingMachineFlow: true,
    },
  ];
}

export function AssistantScreen({ navigation, route }: Props) {
  const [selectedAppliance, setSelectedAppliance] = useState<string>('Washing Machine');
  const [messages, setMessages] = useState<AssistantThreadMessage[]>(createInitialMessages);
  const [inputText, setInputText] = useState('');
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const listRef = useRef<FlatList<AssistantThreadMessage> | null>(null);

  useEffect(() => {
    if (route.params?.stagedAttachment) {
      setAttachment(route.params.stagedAttachment);
    }
  }, [route.params?.stagedAttachment]);

  useEffect(() => {
    if (route.params?.startFresh) {
      setMessages(createInitialMessages());
      setInputText('');
      setAttachment(null);
    }
  }, [route.params?.startFresh]);

  const handleSelectAppliance = (category: string) => {
    setSelectedAppliance(category);
    if (category === 'Washing Machine') {
      navigation.navigate('WashingMachineUpload');
    }
  };

  const pickFromLibrary = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Photo Permission Required',
        'Please allow photo library access to upload an appliance image.'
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
        name: asset.fileName || 'appliance-image.jpg',
      });
    }
  };

  const captureFromCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Camera Permission Required',
        'Please allow camera access to photograph your appliance.'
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
        name: asset.fileName || 'camera-capture.jpg',
      });
    }
  };

  const sendMessage = () => {
    const trimmed = inputText.trim();
    if (!trimmed && !attachment) return;

    const note = trimmed || 'Attached an appliance photo.';

    const userMsg: AssistantThreadMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: `[${selectedAppliance}] ${note}`,
      timestamp: formatNow(),
      attachment: attachment || undefined,
    };

    const replyText =
      selectedAppliance === 'Washing Machine'
        ? 'Live Gemini Vision image analysis and symptom review are ready in the Washing Machine Inspection tool. Tap below to upload or analyze your photo safely.'
        : `Automated Gemini Vision diagnosis is currently live for Washing Machine only. Support for ${selectedAppliance} will be added in an upcoming update.`;

    const assistantMsg: AssistantThreadMessage = {
      id: `assistant-${Date.now() + 1}`,
      sender: 'assistant',
      text: replyText,
      timestamp: formatNow(),
      offerWashingMachineFlow: selectedAppliance === 'Washing Machine',
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInputText('');
    setAttachment(null);
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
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
            <Text style={styles.headerTitle}>AI Repair Assistant</Text>
            <Text style={styles.headerSub}>FIXORA AI • Guided Inspection</Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            setMessages(createInitialMessages());
            setAttachment(null);
          }}
          style={styles.resetPill}
        >
          <Text style={styles.resetPillText}>New Chat</Text>
        </Pressable>
      </View>

      {/* Appliance Selector */}
      <View style={styles.applianceBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.applianceChips}
        >
          {APPLIANCE_CATEGORIES.map((category) => {
            const active = selectedAppliance === category;
            const isLive = category === 'Washing Machine';
            return (
              <Pressable
                key={category}
                onPress={() => handleSelectAppliance(category)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {category}
                </Text>
                {isLive ? (
                  <View style={[styles.liveDot, active && styles.liveDotActive]} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Dedicated Washing Machine Inspection Banner */}
      <View style={styles.bannerWrap}>
        <Pressable
          onPress={() => navigation.navigate('WashingMachineUpload')}
          style={({ pressed }) => [
            styles.washingMachineCard,
            pressed && { opacity: 0.88 },
          ]}
        >
          <View style={styles.washingMachineIcon}>
            <Ionicons name="camera-outline" size={20} color={COLORS.primary} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.washingMachineTitle}>Washing Machine Inspection</Text>
            <Text style={styles.washingMachineSub}>
              Upload photo + symptoms for Gemini Vision analysis
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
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

                  {item.offerWashingMachineFlow ? (
                    <Pressable
                      onPress={() => navigation.navigate('WashingMachineUpload')}
                      style={({ pressed }) => [
                        styles.flowBtn,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Ionicons name="scan-outline" size={15} color={COLORS.primary} />
                      <Text style={styles.flowBtnText}>Open Washing Machine Tool</Text>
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

        {attachment ? (
          <View style={styles.stagedBar}>
            <Image source={{ uri: attachment.uri }} style={styles.stagedThumb} />
            <View style={styles.flex}>
              <Text style={styles.stagedName} numberOfLines={1}>
                {attachment.name}
              </Text>
              <Text style={styles.stagedHint}>Attached photo</Text>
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
            placeholder={`Describe ${selectedAppliance.toLowerCase()} symptoms...`}
            placeholderTextColor="#94A3B8"
            multiline
            style={styles.composerInput}
          />
          <Pressable
            onPress={sendMessage}
            disabled={!inputText.trim() && !attachment}
            style={[
              styles.sendBtn,
              !inputText.trim() && !attachment && styles.sendBtnDisabled,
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
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: {
    flex: 1,
  },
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
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sparkleBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: UI.midnightBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.navy,
  },
  headerSub: {
    fontSize: 11.5,
    color: COLORS.muted,
    fontWeight: '500',
  },
  resetPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  resetPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slate,
  },
  applianceBar: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 10,
  },
  applianceChips: {
    paddingHorizontal: 16,
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.slate,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.success,
  },
  liveDotActive: {
    backgroundColor: '#A7F3D0',
  },
  bannerWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  washingMachineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  washingMachineIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  washingMachineTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.navy,
  },
  washingMachineSub: {
    fontSize: 12,
    color: COLORS.slate,
    marginTop: 2,
  },
  chatList: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 12,
  },
  msgRow: {
    flexDirection: 'row',
  },
  msgRowUser: {
    justifyContent: 'flex-end',
  },
  msgRowBot: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  bubbleUser: {
    backgroundColor: COLORS.primary,
    borderBottomRightRadius: 4,
  },
  bubbleBot: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderBottomLeftRadius: 4,
  },
  msgImageWrap: {
    marginBottom: 8,
    borderRadius: 12,
    overflow: 'hidden',
  },
  msgImage: {
    width: 190,
    height: 125,
  },
  msgText: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.navy,
  },
  msgTextUser: {
    color: '#FFFFFF',
  },
  flowBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  flowBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  msgTime: {
    marginTop: 6,
    fontSize: 10.5,
    color: COLORS.muted,
    alignSelf: 'flex-end',
  },
  msgTimeUser: {
    color: '#DBEAFE',
  },
  stagedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 8,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  stagedThumb: {
    width: 40,
    height: 40,
    borderRadius: 10,
  },
  stagedName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.navy,
  },
  stagedHint: {
    fontSize: 11,
    color: COLORS.primary,
  },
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
  mediaBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerInput: {
    flex: 1,
    minHeight: 38,
    maxHeight: 100,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: COLORS.navy,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
});
