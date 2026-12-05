export type UserRole = 'user' | 'admin' | 'guest';

export interface UserPreferences {
  theme: 'light' | 'dark' | 'system';
  accent: 'cobalt' | 'ink' | 'emerald' | 'indigo';
  responseStyle: 'balanced' | 'concise' | 'detailed';
  language: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  role: UserRole;
  provider: 'local' | 'google' | 'guest';
  suspended?: boolean;
  preferences: UserPreferences;
  createdAt: string;
  lastActiveAt: string;
}

export interface CitationSource {
  title: string;
  uri: string;
  domain: string;
}

export interface AttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'document' | 'audio';
  previewDataUrl?: string;
  extractedText?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: AttachmentMeta[];
  sources?: CitationSource[];
  searchQueries?: string[];
  usedWebSearch?: boolean;
  responseMode?: 'balanced' | 'concise' | 'detailed';
  createdAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioImage {
  id: string;
  userId: string;
  mode: 'generate' | 'edit';
  prompt: string;
  style: string;
  aspectRatio: string;
  model: string;
  imageDataUrl: string;
  sourceImageDataUrl?: string;
  createdAt: string;
}

export interface PublicSettings {
  enableWebSearch: boolean;
  enableImageStudio: boolean;
  allowGuestAccess: boolean;
}

export interface AdminOverview {
  stats: {
    usersCount: number;
    guestsCount: number;
    totalConversations: number;
    totalMessages: number;
    totalImages: number;
    actionCounts: Record<string, number>;
  };
  users: UserProfile[];
  settings: {
    aiRequestsPerMinute: number;
    allowGuestAccess: boolean;
    defaultModel: string;
    enableWebSearch: boolean;
    enableImageStudio: boolean;
  };
}

export type ActiveView = 'chat' | 'search' | 'studio';
