import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Camera,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Square,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import type {
  ActiveView,
  AttachmentMeta,
  ChatMessage,
  PublicSettings,
  UserProfile,
} from '../types';
import {
  streamChatMessage,
  synthesizeSpeech,
  transcribeAudioBlob,
  uploadAttachment,
} from '../lib/api';
import { UsupLogo } from './UsupLogo';
import { MarkdownView } from './MarkdownView';
import { CameraModal } from './CameraModal';

interface ChatWorkspaceProps {
  user: UserProfile;
  conversationId?: string;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onConversationCreated: (conversationId: string) => void;
  onNavigateView: (view: ActiveView) => void;
  publicSettings: PublicSettings;
}

const STARTER_PROMPTS = [
  {
    title: 'Solve & explain step by step',
    prompt:
      'Solve this physics & calculus problem step-by-step: A projectile is launched at 45 degrees with initial velocity 28 m/s. Find its maximum height, flight time, and horizontal range.',
  },
  {
    title: 'Live current affairs briefing',
    prompt: 'What are the most important global technology and science developments today? Include sources.',
  },
  {
    title: 'Translate & polish writing',
    prompt:
      'Translate "Artificial intelligence should amplify human creativity and clear reasoning" into Hindi, Spanish, and French, and explain the nuances.',
  },
  {
    title: 'MCQ & logical reasoning',
    prompt:
      'Find the next number in the series and explain the pattern: 3, 10, 29, 66, 127, ? Also create two practice MCQs with answers.',
  },
];

export function ChatWorkspace({
  user,
  conversationId,
  messages,
  setMessages,
  onConversationCreated,
  onNavigateView,
  publicSettings,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [webSearchMode, setWebSearchMode] = useState<'auto' | 'always' | 'off'>('auto');
  const [responseMode, setResponseMode] = useState<'balanced' | 'concise' | 'detailed'>(
    user.preferences.responseStyle || 'balanced'
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingSearching, setStreamingSearching] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  // Camera & Microphone state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setResponseMode(user.preferences.responseStyle || 'balanced');
  }, [user.preferences.responseStyle]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const handleFilesSelected = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;
    setErrorBanner(null);
    setUploadingCount((c) => c + fileArray.length);

    for (const file of fileArray) {
      try {
        const meta = await uploadAttachment(file);
        setAttachments((prev) => [...prev, meta]);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'File upload failed.');
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }
  };

  const toggleRecording = async () => {
    setErrorBanner(null);
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone recording is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 200) return;
        setIsTranscribing(true);
        try {
          const transcript = await transcribeAudioBlob(blob, 'voice-note.webm');
          if (transcript) {
            setInput((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
            textareaRef.current?.focus();
          }
        } catch (err) {
          setErrorBanner(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Unable to access microphone. Please verify microphone permissions.'
      );
    }
  };

  const handleSend = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? input).trim();
    if ((!promptText && attachments.length === 0) || isStreaming || uploadingCount > 0) {
      return;
    }

    setErrorBanner(null);
    const currentAttachments = [...attachments];
    if (!overridePrompt) {
      setInput('');
    }
    setAttachments([]);

    const tempUserId = `temp_u_${Date.now()}`;
    const optimisticUserMsg: ChatMessage = {
      id: tempUserId,
      conversationId: conversationId || 'pending',
      role: 'user',
      content: promptText || 'Analyze the attached file.',
      attachments: currentAttachments,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUserMsg]);
    setIsStreaming(true);
    setStreamingText('');
    setStreamingSearching(webSearchMode === 'always');

    const controller = new AbortController();
    abortControllerRef.current = controller;
    let resolvedConvoId = conversationId;

    try {
      await streamChatMessage({
        conversationId,
        message: promptText,
        attachmentIds: currentAttachments.map((a) => a.id),
        webSearchMode: publicSettings.enableWebSearch ? webSearchMode : 'off',
        responseMode,
        language: user.preferences.language || 'auto',
        signal: controller.signal,
        onMeta: (meta) => {
          resolvedConvoId = meta.conversationId;
          setStreamingSearching(meta.usedWebSearch);
          setMessages((prev) =>
            prev.map((m) => (m.id === tempUserId ? meta.userMessage : m))
          );
          if (!conversationId && meta.conversationId) {
            onConversationCreated(meta.conversationId);
          }
        },
        onChunk: (chunk) => {
          setStreamingText((prev) => prev + chunk);
        },
        onDone: (finalAssistantMsg) => {
          setMessages((prev) => [...prev, finalAssistantMsg]);
          setStreamingText('');
          setIsStreaming(false);
          if (resolvedConvoId) {
            onConversationCreated(resolvedConvoId);
          }
        },
        onError: (errMsg) => {
          setErrorBanner(errMsg);
          setStreamingText('');
          setIsStreaming(false);
        },
      });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to send message.');
      }
      setStreamingText('');
      setIsStreaming(false);
    } finally {
      abortControllerRef.current = null;
      setStreamingSearching(false);
    }
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore
    }
  };

  const handleReadAloud = async (msg: ChatMessage) => {
    if (playingId === msg.id) {
      audioPlayerRef.current?.pause();
      setPlayingId(null);
      return;
    }
    setPlayingId(msg.id);
    try {
      const audioUrl = await synthesizeSpeech(msg.content);
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
      const audio = new Audio(audioUrl);
      audioPlayerRef.current = audio;
      audio.onended = () => setPlayingId(null);
      audio.onerror = () => setPlayingId(null);
      await audio.play();
    } catch (err) {
      setPlayingId(null);
      setErrorBanner(err instanceof Error ? err.message : 'Speech playback failed.');
    }
  };

  const isEmpty = messages.length === 0 && !isStreaming;

  return (
    <div className="flex h-full flex-col bg-white dark:bg-slate-950">
      {/* Hidden file pickers */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.csv,.json,.md,.xml,.js,.ts,.py,image/*,audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => void handleFilesSelected([file])}
      />

      {/* Message viewport */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl">
          {isEmpty ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="flex flex-col items-center pt-6 pb-8 text-center sm:pt-12"
            >
              <UsupLogo size={42} showWordmark={false} className="mb-5" />
              <h1 className="font-display max-w-xl text-balance text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
                Welcome to USUP AI{user.role !== 'guest' ? `, ${user.name.split(' ')[0]}` : ''}
              </h1>
              <p className="mt-3 max-w-lg text-base leading-relaxed text-slate-600 dark:text-slate-400">
                Ask complex STEM, math, reasoning, writing, or multilingual questions, search the live web with citations, or open Image Studio.
              </p>

              {/* Quick Workspace Shortcuts */}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {publicSettings.enableImageStudio && (
                  <button
                    type="button"
                    onClick={() => onNavigateView('studio')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-700 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Wand2 className="h-4 w-4" style={{ color: 'var(--usup-accent)' }} />
                    <span>Open Image Studio</span>
                  </button>
                )}
                {publicSettings.enableWebSearch && (
                  <button
                    type="button"
                    onClick={() => onNavigateView('search')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-700 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Globe className="h-4 w-4" style={{ color: 'var(--usup-accent)' }} />
                    <span>Live Web Search</span>
                  </button>
                )}
              </div>

              {/* Starter Prompts Grid */}
              <div className="mt-9 grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => void handleSend(item.prompt)}
                    className="group rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700 dark:hover:bg-slate-900"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.title}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </motion.div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={
                    msg.role === 'user'
                      ? 'flex justify-end'
                      : 'flex justify-start'
                  }
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap gap-2">
                          {msg.attachments.map((att) => (
                            <div
                              key={att.id}
                              className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                            >
                              {att.previewDataUrl ? (
                                <img
                                  src={att.previewDataUrl}
                                  alt={att.name}
                                  referrerPolicy="no-referrer"
                                  className="h-28 w-28 object-cover"
                                />
                              ) : (
                                <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200">
                                  <FileText className="h-4 w-4 shrink-0" />
                                  <span className="max-w-36 truncate">{att.name}</span>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{msg.content}</p>
                    </div>
                  ) : (
                    <div className="w-full space-y-3">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <UsupLogo size={20} showWordmark={false} />
                        <span className="font-semibold text-slate-900 dark:text-white">USUP AI</span>
                        {msg.usedWebSearch && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Grounded with Internet Search</span>
                          </>
                        )}
                      </div>

                      <MarkdownView content={msg.content} />

                      {/* Sources & Citations */}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                          <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Verified Sources ({msg.sources.length})
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {msg.sources.map((src, idx) => (
                              <a
                                key={src.uri}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                                    {idx + 1}. {src.title}
                                  </div>
                                  <div className="truncate text-slate-500 dark:text-slate-400">
                                    {src.domain}
                                  </div>
                                </div>
                                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Response Actions */}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReadAloud(msg)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>{playingId === msg.id ? 'Stop Audio' : 'Read Aloud'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {/* Active streaming message */}
              {isStreaming && (
                <div className="w-full space-y-2.5">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <UsupLogo size={20} showWordmark={false} />
                    <span className="font-semibold text-slate-900 dark:text-white">USUP AI</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {streamingSearching ? 'Searching live web sources…' : 'Thinking…'}
                    </span>
                  </div>
                  {streamingText ? (
                    <MarkdownView content={streamingText} />
                  ) : (
                    <div className="space-y-2 py-2">
                      <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                      <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </div>
                  )}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Unified Large Composer */}
      <div className="border-t border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-950 sm:px-8">
        <div className="mx-auto max-w-3xl">
          {errorBanner && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="rounded p-1 hover:bg-red-100 dark:hover:bg-red-900/40"
                aria-label="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Mode Controls Bar */}
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
              {(['auto', 'always', 'off'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!publicSettings.enableWebSearch && mode !== 'off'}
                  onClick={() => setWebSearchMode(mode)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    webSearchMode === mode
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  } disabled:opacity-40`}
                >
                  {mode === 'auto' ? 'Auto Search' : mode === 'always' ? 'Web Search On' : 'Offline Chat'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
              {(['concise', 'balanced', 'detailed'] as const).map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => setResponseMode(depth)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    responseMode === depth
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {depth}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 focus-within:border-slate-400 dark:border-slate-800 dark:bg-slate-900/70 dark:focus-within:border-slate-600">
            {/* Attached files preview */}
            {(attachments.length > 0 || uploadingCount > 0) && (
              <div className="mb-2.5 flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5 pr-7 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {att.previewDataUrl ? (
                      <img
                        src={att.previewDataUrl}
                        alt={att.name}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-lg object-cover"
                      />
                    ) : (
                      <FileText className="ml-1.5 h-4 w-4 text-slate-500" />
                    )}
                    <span className="max-w-36 truncate font-medium text-slate-700 dark:text-slate-200">
                      {att.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-white"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {uploadingCount > 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Uploading…</span>
                  </div>
                )}
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                isRecording
                  ? `Listening… (${recordingSeconds}s) — Click microphone to finish`
                  : isTranscribing
                    ? 'Transcribing speech…'
                    : 'Ask USUP AI anything — math, science, writing, translation, or live search…'
              }
              className="w-full resize-none bg-transparent px-1 py-1 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
            />

            <div className="mt-2 flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  title="Upload Image"
                  aria-label="Upload image"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <ImageIcon className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  title="Take Photo with Camera"
                  aria-label="Take photo with camera"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Camera className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleRecording()}
                  disabled={isTranscribing}
                  title={isRecording ? 'Stop Recording' : 'Voice Input'}
                  aria-label={isRecording ? 'Stop recording' : 'Start voice recording'}
                  className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-2.5 transition-colors ${
                    isRecording
                      ? 'bg-red-600 text-white'
                      : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  {isTranscribing ? (
                    <Loader2 className="h-4.5 w-4.5 animate-spin" />
                  ) : isRecording ? (
                    <>
                      <MicOff className="h-4 w-4" />
                      <span className="text-xs font-medium tabular-nums">
                        {Math.floor(recordingSeconds / 60)}:
                        {String(recordingSeconds % 60).padStart(2, '0')}
                      </span>
                    </>
                  ) : (
                    <Mic className="h-4.5 w-4.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach File (PDF, TXT, CSV, JSON)"
                  aria-label="Attach file"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Paperclip className="h-4.5 w-4.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      (!input.trim() && attachments.length === 0) || uploadingCount > 0
                    }
                    onClick={() => void handleSend()}
                    style={{ backgroundColor: 'var(--usup-accent)' }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
                    aria-label="Send message"
                  >
                    <span>Send</span>
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
            <span>Supports multi-turn context, documents, camera, voice, and live web grounding.</span>
            <span className="hidden sm:inline">Developed and Owned by Utkarsh Shukla, Pandey.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
