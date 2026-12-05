import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export type UserRole = 'user' | 'admin' | 'guest';

export interface UserPreferences {
  theme: 'light' | 'dark' | 'system';
  accent: 'cobalt' | 'ink' | 'emerald' | 'indigo';
  responseStyle: 'balanced' | 'concise' | 'detailed';
  language: string;
}

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  role: UserRole;
  provider: 'local' | 'google' | 'guest';
  passwordHash?: string;
  passwordSalt?: string;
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

export interface MessageRecord {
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

export interface ConversationRecord {
  id: string;
  userId: string;
  title: string;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioImageRecord {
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

export interface UploadedFileRecord {
  id: string;
  userId: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'document' | 'audio';
  extractedText?: string;
  base64Data?: string;
  createdAt: string;
}

export interface SystemSettings {
  aiRequestsPerMinute: number;
  allowGuestAccess: boolean;
  defaultModel: string;
  enableWebSearch: boolean;
  enableImageStudio: boolean;
}

export interface DatabaseState {
  users: UserRecord[];
  conversations: ConversationRecord[];
  messages: MessageRecord[];
  studioImages: StudioImageRecord[];
  uploadedFiles: UploadedFileRecord[];
  usageLogs: Array<{
    id: string;
    userId: string;
    action: 'chat' | 'search' | 'image_generate' | 'image_edit' | 'transcribe' | 'upload';
    createdAt: string;
  }>;
  settings: SystemSettings;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'usup-ai.json');

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'light',
  accent: 'cobalt',
  responseStyle: 'balanced',
  language: 'auto',
};

const INITIAL_STATE: DatabaseState = {
  users: [],
  conversations: [],
  messages: [],
  studioImages: [],
  uploadedFiles: [],
  usageLogs: [],
  settings: {
    aiRequestsPerMinute: 30,
    allowGuestAccess: true,
    defaultModel: 'gemini-4-hydrogen',
    enableWebSearch: true,
    enableImageStudio: true,
  },
};

let cachedState: DatabaseState | null = null;
let writeQueue: Promise<void> = Promise.resolve();

async function ensureLoaded(): Promise<DatabaseState> {
  if (cachedState) return cachedState;
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    cachedState = {
      users: parsed.users ?? [],
      conversations: parsed.conversations ?? [],
      messages: parsed.messages ?? [],
      studioImages: parsed.studioImages ?? [],
      uploadedFiles: parsed.uploadedFiles ?? [],
      usageLogs: parsed.usageLogs ?? [],
      settings: { ...INITIAL_STATE.settings, ...(parsed.settings ?? {}) },
    };
  } catch {
    cachedState = structuredClone(INITIAL_STATE);
    await persistState(cachedState);
  }
  return cachedState;
}

async function persistState(state: DatabaseState): Promise<void> {
  const tmpPath = `${DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tmpPath, DB_PATH);
}

export async function readDb<T>(fn: (db: DatabaseState) => T): Promise<T> {
  const db = await ensureLoaded();
  return fn(db);
}

export async function mutateDb<T>(fn: (db: DatabaseState) => T): Promise<T> {
  let result!: T;
  writeQueue = writeQueue.then(async () => {
    const db = await ensureLoaded();
    result = fn(db);
    await persistState(db);
  });
  await writeQueue;
  return result;
}

export function createDefaultPreferences(): UserPreferences {
  return { ...DEFAULT_PREFERENCES };
}

/**
 * Optional Supabase PostgreSQL REST sync helper when SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY
 * are configured in standalone production deployments.
 */
export async function syncToSupabaseIfConfigured(
  table: string,
  payload: Record<string, unknown>
): Promise<void> {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return;

  try {
    await fetch(`${url.replace(/\/$/, '')}/rest/v1/${encodeURIComponent(table)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.warn(`[Supabase sync warning] table=${table}:`, (err as Error).message);
  }
}
