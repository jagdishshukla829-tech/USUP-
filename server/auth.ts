import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { readDb, mutateDb, createDefaultPreferences, type UserRecord } from './db.ts';

// Ephemeral fallback secret if SESSION_SECRET is unset (never stored in .env.example or client).
const RUNTIME_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
const googleOAuthClient = googleClientId ? new OAuth2Client(googleClientId) : null;

export interface SessionPayload {
  uid: string;
  role: 'user' | 'admin' | 'guest';
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserRecord;
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(storedHash, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', RUNTIME_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', RUNTIME_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function verifyGoogleIdToken(idToken: string): Promise<{
  sub: string;
  email: string;
  name: string;
  picture?: string;
}> {
  if (!googleOAuthClient || !googleClientId) {
    throw new Error('Google authentication is not configured on this server.');
  }
  const ticket = await googleOAuthClient.verifyIdToken({
    idToken,
    audience: googleClientId,
  });
  const payload = ticket.getPayload();
  if (!payload || !payload.email || !payload.email_verified) {
    throw new Error('Google account email could not be verified.');
  }
  return {
    sub: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name || payload.email.split('@')[0],
    picture: payload.picture,
  };
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

export function attachSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie('usup_session', token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    maxAge: TOKEN_TTL_MS,
    path: '/',
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie('usup_session', {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    path: '/',
  });
}

export function extractToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.usup_session || null;
}

export function verifySameOriginForCookieMutation(req: Request): boolean {
  if (req.headers.authorization?.startsWith('Bearer ')) return true;
  if (req.headers['x-requested-with'] === 'USUP-Client') return true;
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!origin || !host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export async function optionalAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractToken(req);
  if (!token) {
    next();
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    next();
    return;
  }
  const user = await readDb((db) => db.users.find((u) => u.id === payload.uid));
  if (user && !user.suspended) {
    req.authUser = user;
  }
  next();
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (!verifySameOriginForCookieMutation(req)) {
      res.status(403).json({ error: 'Forbidden: Cross-origin state mutation blocked.' });
      return;
    }
  }
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const user = await readDb((db) => db.users.find((u) => u.id === payload.uid));
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  if (user.suspended) {
    res.status(403).json({ error: 'This account has been suspended by an administrator.' });
    return;
  }
  req.authUser = user;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export async function createOrUpdateGoogleUser(profile: {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}): Promise<UserRecord> {
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const now = new Date().toISOString();

  return mutateDb((db) => {
    const existing = db.users.find((u) => u.email.toLowerCase() === profile.email.toLowerCase());
    if (existing) {
      existing.name = profile.name;
      existing.avatarUrl = profile.picture;
      existing.provider = 'google';
      existing.lastActiveAt = now;
      if (adminEmail && existing.email.toLowerCase() === adminEmail) {
        existing.role = 'admin';
      }
      return existing;
    }

    const shouldBeAdmin = Boolean(adminEmail && profile.email.toLowerCase() === adminEmail);
    const created: UserRecord = {
      id: `usr_${crypto.randomUUID()}`,
      email: profile.email,
      name: profile.name,
      avatarUrl: profile.picture,
      role: shouldBeAdmin ? 'admin' : 'user',
      provider: 'google',
      preferences: createDefaultPreferences(),
      createdAt: now,
      lastActiveAt: now,
    };
    db.users.push(created);
    return created;
  });
}

export function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    role: user.role,
    provider: user.provider,
    suspended: Boolean(user.suspended),
    preferences: user.preferences,
    createdAt: user.createdAt,
    lastActiveAt: user.lastActiveAt,
  };
}
