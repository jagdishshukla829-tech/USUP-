import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  readDb,
  mutateDb,
  createDefaultPreferences,
  syncToSupabaseIfConfigured,
  type AttachmentMeta,
  type ConversationRecord,
  type MessageRecord,
  type UserRecord,
} from './server/db.ts';
import {
  attachSessionCookie,
  clearSessionCookie,
  createOrUpdateGoogleUser,
  hashPassword,
  optionalAuth,
  requireAdmin,
  requireAuth,
  sanitizeUser,
  signSessionToken,
  verifyGoogleIdToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  editImageWithGemini,
  formatGeminiError,
  generateImageWithGemini,
  runInternetSearch,
  shouldAutoSearch,
  streamChatTurn,
  synthesizeSpeechWithGemini,
  transcribeAudioWithGemini,
} from './server/gemini.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '20mb' }));

// Global API rate limiter
const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 140,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
});

// Dynamic AI endpoint rate limiter backed by Admin settings
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: async () => {
    const limit = await readDb((db) => db.settings.aiRequestsPerMinute);
    return Math.max(5, limit || 30);
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'AI rate limit reached. Please pause briefly before sending more requests.' },
});

app.use('/api', generalLimiter);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB max
});

const ALLOWED_FILE_MIME_PREFIXES = [
  'image/',
  'audio/',
  'text/',
  'application/pdf',
  'application/json',
  'application/xml',
  'application/javascript',
];

function isAllowedMime(mime: string): boolean {
  return ALLOWED_FILE_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix));
}

function getAttachmentKind(mime: string): 'image' | 'audio' | 'document' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'USUP AI Backend',
    timestamp: new Date().toISOString(),
    googleAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
    supabaseConfigured: Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
  });
});

// Auth routes
app.get('/api/auth/me', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const adminExists = await readDb((db) => db.users.some((u) => u.role === 'admin'));
  const settings = await readDb((db) => db.settings);
  res.json({
    user: req.authUser ? sanitizeUser(req.authUser) : null,
    adminExists,
    googleClientId: process.env.VITE_GOOGLE_CLIENT_ID?.trim() || process.env.GOOGLE_CLIENT_ID?.trim() || '',
    publicSettings: {
      enableWebSearch: settings.enableWebSearch,
      enableImageStudio: settings.enableImageStudio,
      allowGuestAccess: settings.allowGuestAccess,
    },
  });
});

app.post('/api/auth/guest', async (req, res) => {
  try {
    const allowGuest = await readDb((db) => db.settings.allowGuestAccess);
    if (!allowGuest) {
      res.status(403).json({ error: 'Guest workspace access is disabled by administrator.' });
      return;
    }
    const now = new Date().toISOString();
    const guestId = `gst_${crypto.randomUUID()}`;
    const guestUser: UserRecord = {
      id: guestId,
      email: `${guestId}@guest.usup.local`,
      name: 'Guest Workspace',
      role: 'guest',
      provider: 'guest',
      preferences: createDefaultPreferences(),
      createdAt: now,
      lastActiveAt: now,
    };
    await mutateDb((db) => {
      db.users.push(guestUser);
    });
    const token = signSessionToken({ uid: guestUser.id, role: guestUser.role });
    attachSessionCookie(req, res, token);
    res.json({ user: sanitizeUser(guestUser), token });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body as {
      name?: string;
      email?: string;
      password?: string;
    };

    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!cleanName || cleanName.length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const exists = await readDb((db) =>
      db.users.some((u) => u.email.toLowerCase() === cleanEmail && u.provider !== 'guest')
    );
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const now = new Date().toISOString();

    const newUser = await mutateDb((db) => {
      const user: UserRecord = {
        id: `usr_${crypto.randomUUID()}`,
        email: cleanEmail,
        name: cleanName,
        role: adminEmail && cleanEmail === adminEmail ? 'admin' : 'user',
        provider: 'local',
        passwordHash: hash,
        passwordSalt: salt,
        preferences: createDefaultPreferences(),
        createdAt: now,
        lastActiveAt: now,
      };
      db.users.push(user);
      return user;
    });

    void syncToSupabaseIfConfigured('users', {
      id: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role,
      created_at: newUser.createdAt,
    });

    const token = signSessionToken({ uid: newUser.id, role: newUser.role });
    attachSessionCookie(req, res, token);
    res.status(201).json({ user: sanitizeUser(newUser), token });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await readDb((db) =>
      db.users.find((u) => u.email.toLowerCase() === cleanEmail && u.provider === 'local')
    );
    if (!user || !user.passwordHash || !user.passwordSalt) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (user.suspended) {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }
    if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    await mutateDb((db) => {
      const target = db.users.find((u) => u.id === user.id);
      if (target) target.lastActiveAt = new Date().toISOString();
    });

    const token = signSessionToken({ uid: user.id, role: user.role });
    attachSessionCookie(req, res, token);
    res.json({ user: sanitizeUser(user), token });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const { idToken } = req.body as { idToken?: string };
    if (!idToken || typeof idToken !== 'string') {
      res.status(400).json({ error: 'Google ID token is required.' });
      return;
    }
    const profile = await verifyGoogleIdToken(idToken);
    const user = await createOrUpdateGoogleUser(profile);
    if (user.suspended) {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }
    void syncToSupabaseIfConfigured('users', {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      created_at: user.createdAt,
    });
    const token = signSessionToken({ uid: user.id, role: user.role });
    attachSessionCookie(req, res, token);
    res.json({ user: sanitizeUser(user), token });
  } catch (err) {
    res.status(401).json({ error: (err as Error).message || 'Google verification failed.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/admin-status', async (_req, res) => {
  const adminExists = await readDb((db) => db.users.some((u) => u.role === 'admin'));
  res.json({ adminExists });
});

// One-time first-run admin bootstrap (locks automatically once an admin account exists)
app.post('/api/auth/claim-admin', async (req, res) => {
  try {
    const { name, email, password } = req.body as {
      name?: string;
      email?: string;
      password?: string;
    };

    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Valid administrator email is required.' });
      return;
    }
    if (!cleanName || cleanName.length < 2) {
      res.status(400).json({ error: 'Administrator name is required.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const now = new Date().toISOString();

    const outcome = await mutateDb((db) => {
      if (db.users.some((u) => u.role === 'admin')) {
        return { error: 'An administrator account has already been claimed.' as const };
      }

      const existing = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
      if (existing) {
        existing.role = 'admin';
        existing.name = cleanName;
        existing.passwordHash = hash;
        existing.passwordSalt = salt;
        existing.provider = 'local';
        existing.lastActiveAt = now;
        return { user: existing };
      }

      const adminUser: UserRecord = {
        id: `usr_${crypto.randomUUID()}`,
        email: cleanEmail,
        name: cleanName,
        role: 'admin',
        provider: 'local',
        passwordHash: hash,
        passwordSalt: salt,
        preferences: createDefaultPreferences(),
        createdAt: now,
        lastActiveAt: now,
      };
      db.users.push(adminUser);
      return { user: adminUser };
    });

    if ('error' in outcome) {
      res.status(403).json({ error: outcome.error });
      return;
    }

    const token = signSessionToken({ uid: outcome.user.id, role: outcome.user.role });
    attachSessionCookie(req, res, token);
    res.status(201).json({ user: sanitizeUser(outcome.user), token });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// User profile & appearance preferences
app.patch('/api/user/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { name, preferences } = req.body as {
      name?: string;
      preferences?: Partial<UserRecord['preferences']>;
    };

    const updated = await mutateDb((db) => {
      const target = db.users.find((u) => u.id === req.authUser!.id);
      if (!target) return null;
      if (typeof name === 'string' && name.trim().length >= 2) {
        target.name = name.trim().slice(0, 60);
      }
      if (preferences && typeof preferences === 'object') {
        if (preferences.theme && ['light', 'dark', 'system'].includes(preferences.theme)) {
          target.preferences.theme = preferences.theme;
        }
        if (preferences.accent && ['cobalt', 'ink', 'emerald', 'indigo'].includes(preferences.accent)) {
          target.preferences.accent = preferences.accent;
        }
        if (
          preferences.responseStyle &&
          ['balanced', 'concise', 'detailed'].includes(preferences.responseStyle)
        ) {
          target.preferences.responseStyle = preferences.responseStyle;
        }
        if (typeof preferences.language === 'string' && preferences.language.trim()) {
          target.preferences.language = preferences.language.trim().slice(0, 40);
        }
      }
      target.lastActiveAt = new Date().toISOString();
      return target;
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Conversation history management
app.get('/api/conversations', requireAuth, async (req: AuthenticatedRequest, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const list = await readDb((db) => {
    const owned = db.conversations.filter((c) => c.userId === req.authUser!.id);
    const filtered = query
      ? owned.filter((c) => c.title.toLowerCase().includes(query))
      : owned;
    return [...filtered].sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  });
  res.json({ conversations: list });
});

app.post('/api/conversations', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { title } = req.body as { title?: string };
  const now = new Date().toISOString();
  const convo: ConversationRecord = {
    id: `conv_${crypto.randomUUID()}`,
    userId: req.authUser!.id,
    title: (title || 'New conversation').trim().slice(0, 120),
    createdAt: now,
    updatedAt: now,
  };
  await mutateDb((db) => {
    db.conversations.push(convo);
  });
  res.status(201).json({ conversation: convo });
});

app.get('/api/conversations/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const result = await readDb((db) => {
    const convo = db.conversations.find((c) => c.id === id && c.userId === req.authUser!.id);
    if (!convo) return null;
    const messages = db.messages
      .filter((m) => m.conversationId === id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return { conversation: convo, messages };
  });
  if (!result) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json(result);
});

app.patch('/api/conversations/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const { title, pinned } = req.body as { title?: string; pinned?: boolean };
  const updated = await mutateDb((db) => {
    const convo = db.conversations.find((c) => c.id === id && c.userId === req.authUser!.id);
    if (!convo) return null;
    if (typeof title === 'string' && title.trim()) {
      convo.title = title.trim().slice(0, 120);
    }
    if (typeof pinned === 'boolean') {
      convo.pinned = pinned;
    }
    convo.updatedAt = new Date().toISOString();
    return convo;
  });
  if (!updated) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ conversation: updated });
});

app.delete('/api/conversations/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const deleted = await mutateDb((db) => {
    const idx = db.conversations.findIndex((c) => c.id === id && c.userId === req.authUser!.id);
    if (idx === -1) return false;
    db.conversations.splice(idx, 1);
    db.messages = db.messages.filter((m) => m.conversationId !== id);
    return true;
  });
  if (!deleted) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ ok: true });
});

// File upload & processing
app.post(
  '/api/files/upload',
  requireAuth,
  upload.single('file'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
      }
      if (!isAllowedMime(file.mimetype)) {
        res.status(400).json({
          error: `Unsupported file type (${file.mimetype}). Supported: images, audio, PDF, TXT, CSV, JSON, Markdown.`,
        });
        return;
      }

      const kind = getAttachmentKind(file.mimetype);
      let extractedText: string | undefined;
      let base64Data: string | undefined;
      let previewDataUrl: string | undefined;

      if (
        file.mimetype.startsWith('text/') ||
        file.mimetype === 'application/json' ||
        file.mimetype === 'application/xml' ||
        file.mimetype === 'application/javascript'
      ) {
        extractedText = file.buffer.toString('utf8').slice(0, 40000);
      } else {
        base64Data = file.buffer.toString('base64');
        if (kind === 'image') {
          previewDataUrl = `data:${file.mimetype};base64,${base64Data}`;
        }
      }

      const fileId = `fil_${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      await mutateDb((db) => {
        db.uploadedFiles.push({
          id: fileId,
          userId: req.authUser!.id,
          name: file.originalname,
          mimeType: file.mimetype,
          size: file.size,
          kind,
          extractedText,
          base64Data,
          createdAt: now,
        });
        db.usageLogs.push({
          id: `log_${crypto.randomUUID()}`,
          userId: req.authUser!.id,
          action: 'upload',
          createdAt: now,
        });
      });

      const meta: AttachmentMeta = {
        id: fileId,
        name: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        kind,
        previewDataUrl,
        extractedText: extractedText ? extractedText.slice(0, 500) : undefined,
      };
      res.status(201).json({ file: meta });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Audio transcription (microphone)
app.post(
  '/api/audio/transcribe',
  requireAuth,
  aiLimiter,
  upload.single('audio'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Audio recording is required.' });
        return;
      }
      const base64Audio = file.buffer.toString('base64');
      const mimeType = file.mimetype || 'audio/webm';
      const transcript = await transcribeAudioWithGemini(base64Audio, mimeType);

      await mutateDb((db) => {
        db.usageLogs.push({
          id: `log_${crypto.randomUUID()}`,
          userId: req.authUser!.id,
          action: 'transcribe',
          createdAt: new Date().toISOString(),
        });
      });

      res.json({ transcript });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

// Text-to-speech read-aloud
app.post('/api/audio/tts', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const { text } = req.body as { text?: string };
    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Text is required for speech playback.' });
      return;
    }
    const audioDataUrl = await synthesizeSpeechWithGemini(text);
    res.json({ audioDataUrl });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Multi-turn streaming AI chat
app.post('/api/chat/stream', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const {
    conversationId,
    message,
    attachmentIds = [],
    webSearchMode = 'auto',
    responseMode,
    language,
  } = req.body as {
    conversationId?: string;
    message?: string;
    attachmentIds?: string[];
    webSearchMode?: 'auto' | 'always' | 'off';
    responseMode?: 'balanced' | 'concise' | 'detailed';
    language?: string;
  };

  const trimmedMessage = (message || '').trim();
  if (!trimmedMessage && attachmentIds.length === 0) {
    res.status(400).json({ error: 'Please enter a message or attach a file.' });
    return;
  }

  const user = req.authUser!;
  const settings = await readDb((db) => db.settings);
  const useWebSearch =
    settings.enableWebSearch &&
    (webSearchMode === 'always' || (webSearchMode === 'auto' && shouldAutoSearch(trimmedMessage)));

  const effectiveMode = responseMode || user.preferences.responseStyle || 'balanced';
  const effectiveLang = language || user.preferences.language || 'auto';

  // Resolve or create conversation & load attachments
  let activeConvoId = conversationId;
  const resolvedAttachments: Array<{ meta: AttachmentMeta; base64Data?: string }> = [];

  await mutateDb((db) => {
    if (activeConvoId) {
      const existing = db.conversations.find(
        (c) => c.id === activeConvoId && c.userId === user.id
      );
      if (!existing) {
        activeConvoId = undefined;
      }
    }

    if (!activeConvoId) {
      const now = new Date().toISOString();
      const titleBase = trimmedMessage || 'Multimodal prompt';
      const title = titleBase.length > 56 ? `${titleBase.slice(0, 56)}…` : titleBase;
      const newConvo: ConversationRecord = {
        id: `conv_${crypto.randomUUID()}`,
        userId: user.id,
        title,
        createdAt: now,
        updatedAt: now,
      };
      db.conversations.push(newConvo);
      activeConvoId = newConvo.id;
    }

    for (const fileId of attachmentIds) {
      const fileRec = db.uploadedFiles.find((f) => f.id === fileId && f.userId === user.id);
      if (fileRec) {
        resolvedAttachments.push({
          meta: {
            id: fileRec.id,
            name: fileRec.name,
            mimeType: fileRec.mimeType,
            size: fileRec.size,
            kind: fileRec.kind,
            previewDataUrl:
              fileRec.kind === 'image' && fileRec.base64Data
                ? `data:${fileRec.mimeType};base64,${fileRec.base64Data}`
                : undefined,
            extractedText: fileRec.extractedText,
          },
          base64Data: fileRec.base64Data,
        });
      }
    }
  });

  const history = await readDb((db) =>
    db.messages
      .filter((m) => m.conversationId === activeConvoId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  );

  // Persist user message
  const userMsgId = `msg_${crypto.randomUUID()}`;
  const userMsg: MessageRecord = {
    id: userMsgId,
    conversationId: activeConvoId!,
    role: 'user',
    content: trimmedMessage || 'Analyze the attached file.',
    attachments: resolvedAttachments.map((a) => ({
      id: a.meta.id,
      name: a.meta.name,
      mimeType: a.meta.mimeType,
      size: a.meta.size,
      kind: a.meta.kind,
      previewDataUrl: a.meta.previewDataUrl,
    })),
    createdAt: new Date().toISOString(),
  };

  await mutateDb((db) => {
    db.messages.push(userMsg);
    const convo = db.conversations.find((c) => c.id === activeConvoId);
    if (convo) {
      convo.updatedAt = new Date().toISOString();
      if (convo.title === 'New conversation' && trimmedMessage) {
        convo.title = trimmedMessage.length > 56 ? `${trimmedMessage.slice(0, 56)}…` : trimmedMessage;
      }
    }
    db.usageLogs.push({
      id: `log_${crypto.randomUUID()}`,
      userId: user.id,
      action: useWebSearch ? 'search' : 'chat',
      createdAt: new Date().toISOString(),
    });
  });

  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent('meta', {
    conversationId: activeConvoId,
    userMessage: userMsg,
    usedWebSearch: useWebSearch,
  });

  try {
    const { fullText, sources, searchQueries } = await streamChatTurn({
      history,
      userMessage: userMsg.content,
      attachments: resolvedAttachments,
      useWebSearch,
      responseMode: effectiveMode,
      language: effectiveLang,
      onChunk: (chunk) => {
        sendEvent('chunk', { text: chunk });
      },
    });

    const assistantMsg: MessageRecord = {
      id: `msg_${crypto.randomUUID()}`,
      conversationId: activeConvoId!,
      role: 'assistant',
      content: fullText,
      sources: sources.length > 0 ? sources : undefined,
      searchQueries: searchQueries.length > 0 ? searchQueries : undefined,
      usedWebSearch: useWebSearch,
      responseMode: effectiveMode,
      createdAt: new Date().toISOString(),
    };

    await mutateDb((db) => {
      db.messages.push(assistantMsg);
      const convo = db.conversations.find((c) => c.id === activeConvoId);
      if (convo) convo.updatedAt = assistantMsg.createdAt;
    });

    sendEvent('done', { message: assistantMsg });
    res.end();
  } catch (err) {
    const formatted = formatGeminiError(err);
    const errorMessage = useWebSearch
      ? 'Unable to fetch information. Please check your Internet connection and try again.'
      : formatted.message;
    sendEvent('error', { error: errorMessage });
    res.end();
  }
});

// Dedicated Internet Search endpoint
app.post('/api/search', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const { query } = req.body as { query?: string };
    const cleanQuery = (query || '').trim();
    if (!cleanQuery) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }

    const enabled = await readDb((db) => db.settings.enableWebSearch);
    if (!enabled) {
      res.status(403).json({ error: 'Internet search is currently disabled by administrator.' });
      return;
    }

    const result = await runInternetSearch(cleanQuery);
    await mutateDb((db) => {
      db.usageLogs.push({
        id: `log_${crypto.randomUUID()}`,
        userId: req.authUser!.id,
        action: 'search',
        createdAt: new Date().toISOString(),
      });
    });

    res.json(result);
  } catch (err) {
    res.status(503).json({
      error:
        err instanceof Error
          ? err.message
          : 'Unable to fetch information. Please check your Internet connection and try again.',
    });
  }
});

// USUP AI Image Studio — Generate
app.post('/api/studio/generate', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const enabled = await readDb((db) => db.settings.enableImageStudio);
    if (!enabled) {
      res.status(403).json({ error: 'Image Studio is currently disabled by administrator.' });
      return;
    }

    const { prompt, style = 'realistic', aspectRatio = '1:1', quality = 'standard' } = req.body as {
      prompt?: string;
      style?: string;
      aspectRatio?: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
      quality?: 'standard' | 'hd';
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Image prompt is required.' });
      return;
    }

    const validRatios = ['1:1', '3:4', '4:3', '9:16', '16:9'];
    const safeRatio = validRatios.includes(aspectRatio) ? aspectRatio : '1:1';

    const generated = await generateImageWithGemini({
      prompt: prompt.trim(),
      style,
      aspectRatio: safeRatio,
      quality: quality === 'hd' ? 'hd' : 'standard',
    });

    const record = await mutateDb((db) => {
      const item = {
        id: `img_${crypto.randomUUID()}`,
        userId: req.authUser!.id,
        mode: 'generate' as const,
        prompt: prompt.trim(),
        style,
        aspectRatio: safeRatio,
        model: generated.modelUsed,
        imageDataUrl: generated.imageDataUrl,
        createdAt: new Date().toISOString(),
      };
      db.studioImages.unshift(item);
      db.usageLogs.push({
        id: `log_${crypto.randomUUID()}`,
        userId: req.authUser!.id,
        action: 'image_generate',
        createdAt: item.createdAt,
      });
      return item;
    });

    res.status(201).json({ image: record, caption: generated.caption });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// USUP AI Image Studio — Edit
app.post(
  '/api/studio/edit',
  requireAuth,
  aiLimiter,
  upload.single('image'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const enabled = await readDb((db) => db.settings.enableImageStudio);
      if (!enabled) {
        res.status(403).json({ error: 'Image Studio is currently disabled by administrator.' });
        return;
      }

      const instruction = String(req.body?.instruction || '').trim();
      const style = String(req.body?.style || 'preserve');
      const aspectRatio = req.body?.aspectRatio as
        | '1:1'
        | '3:4'
        | '4:3'
        | '9:16'
        | '16:9'
        | undefined;
      const sourceDataUrl = typeof req.body?.sourceDataUrl === 'string' ? req.body.sourceDataUrl : '';

      if (!instruction) {
        res.status(400).json({ error: 'Editing instruction is required.' });
        return;
      }

      let imageBase64 = '';
      let mimeType = 'image/png';
      let storedSourceUrl = '';

      if (req.file) {
        if (!req.file.mimetype.startsWith('image/')) {
          res.status(400).json({ error: 'Uploaded file must be an image.' });
          return;
        }
        imageBase64 = req.file.buffer.toString('base64');
        mimeType = req.file.mimetype;
        storedSourceUrl = `data:${mimeType};base64,${imageBase64}`;
      } else if (sourceDataUrl.startsWith('data:image/')) {
        const match = sourceDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) {
          res.status(400).json({ error: 'Invalid source image data.' });
          return;
        }
        mimeType = match[1];
        imageBase64 = match[2];
        storedSourceUrl = sourceDataUrl;
      } else {
        res.status(400).json({ error: 'Please upload a photo to edit.' });
        return;
      }

      const edited = await editImageWithGemini({
        imageBase64,
        mimeType,
        instruction,
        style,
        aspectRatio,
      });

      const record = await mutateDb((db) => {
        const item = {
          id: `img_${crypto.randomUUID()}`,
          userId: req.authUser!.id,
          mode: 'edit' as const,
          prompt: instruction,
          style,
          aspectRatio: aspectRatio || '1:1',
          model: edited.modelUsed,
          imageDataUrl: edited.imageDataUrl,
          sourceImageDataUrl: storedSourceUrl,
          createdAt: new Date().toISOString(),
        };
        db.studioImages.unshift(item);
        db.usageLogs.push({
          id: `log_${crypto.randomUUID()}`,
          userId: req.authUser!.id,
          action: 'image_edit',
          createdAt: item.createdAt,
        });
        return item;
      });

      res.status(201).json({ image: record, caption: edited.caption });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

app.get('/api/studio/gallery', requireAuth, async (req: AuthenticatedRequest, res) => {
  const images = await readDb((db) =>
    db.studioImages.filter((img) => img.userId === req.authUser!.id).slice(0, 40)
  );
  res.json({ images });
});

app.delete('/api/studio/gallery/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const removed = await mutateDb((db) => {
    const idx = db.studioImages.findIndex(
      (img) => img.id === id && img.userId === req.authUser!.id
    );
    if (idx === -1) return false;
    db.studioImages.splice(idx, 1);
    return true;
  });
  if (!removed) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }
  res.json({ ok: true });
});

// Admin endpoints
app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  const overview = await readDb((db) => {
    const totalMessages = db.messages.length;
    const totalConversations = db.conversations.length;
    const totalImages = db.studioImages.length;
    const actionCounts = db.usageLogs.reduce<Record<string, number>>((acc, log) => {
      acc[log.action] = (acc[log.action] || 0) + 1;
      return acc;
    }, {});

    return {
      stats: {
        usersCount: db.users.filter((u) => u.provider !== 'guest').length,
        guestsCount: db.users.filter((u) => u.provider === 'guest').length,
        totalConversations,
        totalMessages,
        totalImages,
        actionCounts,
      },
      users: db.users.map(sanitizeUser),
      settings: db.settings,
    };
  });
  res.json(overview);
});

app.patch(
  '/api/admin/users/:id',
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const { role, suspended } = req.body as { role?: 'user' | 'admin'; suspended?: boolean };

    if (id === req.authUser!.id && (role === 'user' || suspended === true)) {
      res.status(400).json({ error: 'You cannot demote or suspend your own active admin account.' });
      return;
    }

    const updated = await mutateDb((db) => {
      const target = db.users.find((u) => u.id === id);
      if (!target) return null;
      if (role && ['user', 'admin'].includes(role)) {
        target.role = role;
      }
      if (typeof suspended === 'boolean') {
        target.suspended = suspended;
      }
      return target;
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: sanitizeUser(updated) });
  }
);

app.patch('/api/admin/settings', requireAuth, requireAdmin, async (req, res) => {
  const { aiRequestsPerMinute, allowGuestAccess, enableWebSearch, enableImageStudio } =
    req.body as Partial<{
      aiRequestsPerMinute: number;
      allowGuestAccess: boolean;
      enableWebSearch: boolean;
      enableImageStudio: boolean;
    }>;

  const updated = await mutateDb((db) => {
    if (typeof aiRequestsPerMinute === 'number' && aiRequestsPerMinute >= 5 && aiRequestsPerMinute <= 300) {
      db.settings.aiRequestsPerMinute = Math.round(aiRequestsPerMinute);
    }
    if (typeof allowGuestAccess === 'boolean') {
      db.settings.allowGuestAccess = allowGuestAccess;
    }
    if (typeof enableWebSearch === 'boolean') {
      db.settings.enableWebSearch = enableWebSearch;
    }
    if (typeof enableImageStudio === 'boolean') {
      db.settings.enableImageStudio = enableImageStudio;
    }
    return db.settings;
  });

  res.json({ settings: updated });
});

async function startServer() {
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`USUP AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start USUP AI server:', err);
  process.exit(1);
});
