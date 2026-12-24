import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  ImagePlus,
  Loader2,
  Send,
  Sparkles,
  Ticket,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  INITIAL_ASSISTANT_MESSAGE,
  QUICK_DIAGNOSIS_PROMPTS,
  type ChatAttachment,
  type ChatMessage,
} from '@fixora/shared';
import { webApi } from '@/lib/api';

interface AssistantViewMessage extends ChatMessage {
  safetyWarning?: string;
  followUpQuestions?: string[];
  ragSources?: Array<{ title?: string; brand?: string; citationScope?: string }>;
  recommendFormalComplaint?: boolean;
  detectedAppliance?: string;
  detectedBrand?: string | null;
  userQueryText?: string;
}

interface AiAssistantPanelProps {
  token: string;
  pendingAttachment?: ChatAttachment | null;
  onClearPendingAttachment?: () => void;
  onAttachImage?: (attachment: ChatAttachment) => void;
  onRaiseFormalComplaint?: (prefill: {
    applianceType?: string;
    brand?: string;
    description?: string;
  }) => void;
  resetSignal?: number;
}

function formatNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function createInitialMessages(): AssistantViewMessage[] {
  return [
    {
      id: 'welcome-msg',
      sender: 'assistant',
      text: INITIAL_ASSISTANT_MESSAGE,
      timestamp: formatNow(),
    },
  ];
}

export function AiAssistantPanel({
  token,
  pendingAttachment = null,
  onClearPendingAttachment,
  onAttachImage,
  onRaiseFormalComplaint,
  resetSignal = 0,
}: AiAssistantPanelProps) {
  const [messages, setMessages] = useState<AssistantViewMessage[]>(createInitialMessages);
  const [inputText, setInputText] = useState('');
  const [localAttachment, setLocalAttachment] = useState<ChatAttachment | null>(null);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (resetSignal > 0) {
      setMessages(createInitialMessages());
      setInputText('');
      setLocalAttachment(null);
      setAttachedFile(null);
      onClearPendingAttachment?.();
      textInputRef.current?.focus();
    }
  }, [resetSignal, onClearPendingAttachment]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const activeAttachment = pendingAttachment || localAttachment;

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    const attachment: ChatAttachment = {
      id: `img-${Date.now()}`,
      uri: previewUrl,
      name: file.name,
    };
    setAttachedFile(file);
    setLocalAttachment(attachment);
    onAttachImage?.(attachment);
    e.target.value = '';
  };

  const clearAttachment = () => {
    setLocalAttachment(null);
    setAttachedFile(null);
    onClearPendingAttachment?.();
  };

  const sendMessage = async (textValue: string) => {
    const trimmed = textValue.trim();
    if (!trimmed || sending) return;

    const userMessage: AssistantViewMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: formatNow(),
      attachment: activeAttachment || undefined,
    };

    const history = messages
      .filter((m) => m.id !== 'welcome-msg')
      .slice(-8)
      .map((m) => ({
        role: (m.sender === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.text,
      }));

    setMessages((prev) => [...prev, userMessage]);
    setInputText('');
    const pendingFile = attachedFile;
    clearAttachment();
    setSending(true);

    try {
      const reply = await webApi.askAssistant(token, {
        question: trimmed,
        conversationHistory: history,
        imageFile: pendingFile,
      });
      const assistantMessage: AssistantViewMessage = {
        id: `assistant-${Date.now() + 1}`,
        sender: 'assistant',
        text: reply.answer,
        timestamp: formatNow(),
        safetyWarning: reply.safetyWarning,
        followUpQuestions: reply.followUpQuestions || [],
        ragSources: reply.ragSources || [],
        recommendFormalComplaint: Boolean(reply.recommendFormalComplaint),
        detectedAppliance: reply.detectedAppliance,
        detectedBrand: reply.detectedBrand,
        userQueryText: trimmed,
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now() + 1}`,
          sender: 'assistant',
          text:
            err instanceof Error
              ? `Unable to reach TechCare AI Assistant: ${err.message}`
              : 'Unable to answer right now.',
          timestamp: formatNow(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage(inputText);
  };

  return (
    <section
      aria-label="Ask AI Assistant"
      className="flex h-[540px] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-soft sm:h-[580px]"
    >
      {/* Assistant Header */}
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-700 text-white">
            <Sparkles className="h-4 w-4 text-cyan-300" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">TechCare AI Assistant</h2>
            <p className="text-xs text-slate-500">
              Conversational troubleshooting, error codes, safety &amp; ticket help
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setMessages(createInitialMessages());
            clearAttachment();
          }}
          className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-200/80 hover:bg-brand-100"
        >
          New Chat
        </button>
      </div>

      {/* Chat Message Area */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
        {messages.map((msg) => {
          const isAssistant = msg.sender === 'assistant';
          return (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${isAssistant ? '' : 'flex-row-reverse'}`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  isAssistant
                    ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-100'
                    : 'bg-slate-900 text-white'
                }`}
              >
                {isAssistant ? (
                  <Sparkles className="h-4 w-4" />
                ) : (
                  <UserIcon className="h-4 w-4" />
                )}
              </div>

              <div
                className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[75%] ${
                  isAssistant
                    ? 'rounded-tl-sm border border-slate-200/80 bg-slate-50 text-slate-800'
                    : 'rounded-tr-sm bg-brand-700 text-white'
                }`}
              >
                {msg.attachment && (
                  <div className="mb-2.5 overflow-hidden rounded-xl border border-white/20 bg-black/10">
                    <img
                      src={msg.attachment.uri}
                      alt={msg.attachment.name}
                      className="max-h-44 w-full object-cover"
                    />
                    <div className="px-2.5 py-1 text-[11px] opacity-90 truncate">
                      {msg.attachment.name}
                    </div>
                  </div>
                )}
                {msg.safetyWarning && (
                  <div className="mb-2 flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 p-2 text-xs font-semibold text-red-800">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{msg.safetyWarning}</span>
                  </div>
                )}
                <p className="whitespace-pre-line">{msg.text}</p>
                {msg.followUpQuestions && msg.followUpQuestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {msg.followUpQuestions.map((fq) => (
                      <button
                        key={fq}
                        type="button"
                        onClick={() => sendMessage(fq)}
                        className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-left text-[11px] font-semibold text-brand-800 hover:bg-brand-50"
                      >
                        {fq}
                      </button>
                    ))}
                  </div>
                )}
                {msg.recommendFormalComplaint && onRaiseFormalComplaint && (
                  <button
                    type="button"
                    onClick={() =>
                      onRaiseFormalComplaint({
                        applianceType: msg.detectedAppliance,
                        brand: msg.detectedBrand || undefined,
                        description: msg.userQueryText,
                      })
                    }
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-brand-800"
                  >
                    <Ticket className="h-3.5 w-3.5" />
                    Raise Formal Complaint
                  </button>
                )}
                <span
                  className={`mt-1.5 block text-[10px] ${
                    isAssistant ? 'text-slate-400' : 'text-brand-100'
                  }`}
                >
                  {msg.timestamp}
                </span>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick Prompts */}
      <div className="flex items-center gap-2 overflow-x-auto border-t border-slate-100 bg-slate-50/40 px-4 py-2.5">
        {QUICK_DIAGNOSIS_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => sendMessage(prompt)}
            className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="border-t border-slate-200 bg-white p-3 sm:p-4">
        {activeAttachment && (
          <div className="mb-3 flex items-center justify-between rounded-xl border border-brand-200 bg-brand-50/60 px-3 py-2">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <img
                src={activeAttachment.uri}
                alt={activeAttachment.name}
                className="h-10 w-10 rounded-lg object-cover ring-1 ring-brand-200"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-800">
                  {activeAttachment.name}
                </p>
                <p className="text-[11px] text-slate-500">Appliance image attached</p>
              </div>
            </div>
            <button
              type="button"
              onClick={clearAttachment}
              aria-label="Remove attached image"
              className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Upload appliance image"
            aria-label="Upload appliance image"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
          >
            <ImagePlus className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            title="Take appliance photo"
            aria-label="Capture appliance photo with camera"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-cyan-300 hover:bg-cyan-50 hover:text-cyan-700 md:hidden"
          >
            <Camera className="h-4 w-4" />
          </button>

          <input
            ref={textInputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Describe the appliance fault, error code, or sound..."
            className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
          />

          <button
            type="submit"
            disabled={(!inputText.trim() && !activeAttachment) || sending}
            aria-label="Send message"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span className="hidden sm:inline">{sending ? 'Thinking...' : 'Send'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
