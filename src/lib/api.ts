import type {
  AdminOverview,
  AttachmentMeta,
  ChatMessage,
  CitationSource,
  Conversation,
  PublicSettings,
  StudioImage,
  UserPreferences,
  UserProfile,
} from '../types';

// Ephemeral in-memory Bearer token (never persisted to localStorage/sessionStorage).
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

function buildHeaders(extra?: Record<string, string>, isFormData = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'USUP-Client',
    ...extra,
  };
  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  return headers;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: buildHeaders(init.headers as Record<string, string> | undefined, isFormData),
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchSessionState(): Promise<{
  user: UserProfile | null;
  adminExists: boolean;
  googleClientId: string;
  publicSettings: PublicSettings;
}> {
  return apiRequest('/api/auth/me');
}

export async function startGuestSession(): Promise<{ user: UserProfile; token: string }> {
  const data = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/guest', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  setAuthToken(data.token);
  return data;
}

export async function registerAccount(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: UserProfile; token: string }> {
  const data = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: UserProfile; token: string }> {
  const data = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function loginWithGoogleToken(
  idToken: string
): Promise<{ user: UserProfile; token: string }> {
  const data = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ idToken }),
  });
  setAuthToken(data.token);
  return data;
}

export async function claimAdminAccount(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: UserProfile; token: string }> {
  const data = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/claim-admin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function logoutAccount(): Promise<void> {
  await apiRequest('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
  setAuthToken(null);
}

export async function updateProfile(payload: {
  name?: string;
  preferences?: Partial<UserPreferences>;
}): Promise<{ user: UserProfile }> {
  return apiRequest('/api/user/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function listConversations(query = ''): Promise<Conversation[]> {
  const qs = query ? `?q=${encodeURIComponent(query)}` : '';
  const data = await apiRequest<{ conversations: Conversation[] }>(`/api/conversations${qs}`);
  return data.conversations;
}

export async function createConversation(title?: string): Promise<Conversation> {
  const data = await apiRequest<{ conversation: Conversation }>('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return data.conversation;
}

export async function fetchConversation(
  id: string
): Promise<{ conversation: Conversation; messages: ChatMessage[] }> {
  return apiRequest(`/api/conversations/${encodeURIComponent(id)}`);
}

export async function updateConversation(
  id: string,
  payload: { title?: string; pinned?: boolean }
): Promise<Conversation> {
  const data = await apiRequest<{ conversation: Conversation }>(
    `/api/conversations/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return data.conversation;
}

export async function deleteConversation(id: string): Promise<void> {
  await apiRequest(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function uploadAttachment(file: File): Promise<AttachmentMeta> {
  const form = new FormData();
  form.append('file', file);
  const data = await apiRequest<{ file: AttachmentMeta }>('/api/files/upload', {
    method: 'POST',
    body: form,
  });
  return data.file;
}

export async function transcribeAudioBlob(blob: Blob, filename = 'recording.webm'): Promise<string> {
  const form = new FormData();
  form.append('audio', blob, filename);
  const data = await apiRequest<{ transcript: string }>('/api/audio/transcribe', {
    method: 'POST',
    body: form,
  });
  return data.transcript;
}

export async function synthesizeSpeech(text: string): Promise<string> {
  const data = await apiRequest<{ audioDataUrl: string }>('/api/audio/tts', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
  return data.audioDataUrl;
}

export async function streamChatMessage(params: {
  conversationId?: string;
  message: string;
  attachmentIds: string[];
  webSearchMode: 'auto' | 'always' | 'off';
  responseMode: 'balanced' | 'concise' | 'detailed';
  language: string;
  signal?: AbortSignal;
  onMeta: (meta: {
    conversationId: string;
    userMessage: ChatMessage;
    usedWebSearch: boolean;
  }) => void;
  onChunk: (text: string) => void;
  onDone: (message: ChatMessage) => void;
  onError: (error: string) => void;
}): Promise<void> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(),
    signal: params.signal,
    body: JSON.stringify({
      conversationId: params.conversationId,
      message: params.message,
      attachmentIds: params.attachmentIds,
      webSearchMode: params.webSearchMode,
      responseMode: params.responseMode,
      language: params.language,
    }),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Chat request failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventType = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);
      if (eventType === 'meta') {
        params.onMeta(parsed);
      } else if (eventType === 'chunk') {
        params.onChunk(parsed.text || '');
      } else if (eventType === 'done') {
        params.onDone(parsed.message);
      } else if (eventType === 'error') {
        params.onError(parsed.error || 'Unable to generate response.');
      }
    }
  }
}

export async function searchInternet(query: string): Promise<{
  answer: string;
  sources: CitationSource[];
  searchQueries: string[];
}> {
  return apiRequest('/api/search', {
    method: 'POST',
    body: JSON.stringify({ query }),
  });
}

export async function generateStudioImage(payload: {
  prompt: string;
  style: string;
  aspectRatio: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
  quality: 'standard' | 'hd';
}): Promise<{ image: StudioImage; caption?: string }> {
  return apiRequest('/api/studio/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function editStudioImage(payload: {
  file?: File;
  sourceDataUrl?: string;
  instruction: string;
  style?: string;
  aspectRatio?: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
}): Promise<{ image: StudioImage; caption?: string }> {
  const form = new FormData();
  if (payload.file) {
    form.append('image', payload.file);
  } else if (payload.sourceDataUrl) {
    form.append('sourceDataUrl', payload.sourceDataUrl);
  }
  form.append('instruction', payload.instruction);
  if (payload.style) form.append('style', payload.style);
  if (payload.aspectRatio) form.append('aspectRatio', payload.aspectRatio);

  return apiRequest('/api/studio/edit', {
    method: 'POST',
    body: form,
  });
}

export async function fetchStudioGallery(): Promise<StudioImage[]> {
  const data = await apiRequest<{ images: StudioImage[] }>('/api/studio/gallery');
  return data.images;
}

export async function deleteStudioImage(id: string): Promise<void> {
  await apiRequest(`/api/studio/gallery/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  return apiRequest('/api/admin/overview');
}

export async function updateAdminUser(
  userId: string,
  payload: { role?: 'user' | 'admin'; suspended?: boolean }
): Promise<{ user: UserProfile }> {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminSettings(payload: {
  aiRequestsPerMinute?: number;
  allowGuestAccess?: boolean;
  enableWebSearch?: boolean;
  enableImageStudio?: boolean;
}): Promise<AdminOverview['settings']> {
  const data = await apiRequest<{ settings: AdminOverview['settings'] }>('/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return data.settings;
}
