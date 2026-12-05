import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Info,
  Loader2,
  LogOut,
  Palette,
  Shield,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { AdminOverview, UserPreferences, UserProfile } from '../types';
import {
  claimAdminAccount,
  fetchAdminOverview,
  loginAccount,
  loginWithGoogleToken,
  logoutAccount,
  registerAccount,
  updateAdminSettings,
  updateAdminUser,
  updateProfile,
} from '../lib/api';
import { UsupLogo } from './UsupLogo';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'account' | 'appearance' | 'about' | 'admin';
  onClose: () => void;
  user: UserProfile;
  adminExists: boolean;
  googleClientId: string;
  onUserUpdated: (user: UserProfile, adminExists?: boolean) => void;
  onLoggedOut: () => void;
}

export function SettingsModal({
  open,
  initialTab = 'account',
  onClose,
  user,
  adminExists,
  googleClientId,
  onUserUpdated,
  onLoggedOut,
}: SettingsModalProps) {
  const [tab, setTab] = useState<'account' | 'appearance' | 'about' | 'admin'>(initialTab);
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'claim-admin'>('login');
  const [name, setName] = useState(user.role === 'guest' ? '' : user.name);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [profileName, setProfileName] = useState(user.name);
  const [prefs, setPrefs] = useState<UserPreferences>(user.preferences);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Admin state
  const [adminData, setAdminData] = useState<AdminOverview | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);

  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setProfileName(user.name);
      setPrefs(user.preferences);
      setError(null);
      setMessage(null);
    }
  }, [open, initialTab, user]);

  useEffect(() => {
    if (!open || tab !== 'account' || !googleClientId || !googleBtnRef.current) return;
    if (!window.google?.accounts?.id) return;

    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: async (response) => {
        if (!response.credential) return;
        setBusy(true);
        setError(null);
        try {
          const data = await loginWithGoogleToken(response.credential);
          onUserUpdated(data.user);
          setMessage('Signed in with Google.');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
        } finally {
          setBusy(false);
        }
      },
    });
    googleBtnRef.current.innerHTML = '';
    window.google.accounts.id.renderButton(googleBtnRef.current, {
      theme: prefs.theme === 'dark' ? 'filled_black' : 'outline',
      size: 'large',
      width: 320,
    });
  }, [open, tab, googleClientId, prefs.theme, onUserUpdated]);

  useEffect(() => {
    if (!open || tab !== 'admin' || user.role !== 'admin') return;
    setAdminLoading(true);
    fetchAdminOverview()
      .then((overview) => setAdminData(overview))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load admin console.'))
      .finally(() => setAdminLoading(false));
  }, [open, tab, user.role]);

  if (!open) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      if (authMode === 'login') {
        const res = await loginAccount({ email, password });
        onUserUpdated(res.user);
        setMessage('Signed in successfully.');
      } else if (authMode === 'register') {
        const res = await registerAccount({ name, email, password });
        onUserUpdated(res.user);
        setMessage('Account created and signed in.');
      } else {
        const res = await claimAdminAccount({ name, email, password });
        onUserUpdated(res.user, true);
        setMessage('Administrator account configured.');
      }
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePreferences = async (nextPrefs: UserPreferences, nextName = profileName) => {
    setPrefs(nextPrefs);
    setBusy(true);
    setError(null);
    try {
      const res = await updateProfile({ name: nextName, preferences: nextPrefs });
      onUserUpdated(res.user);
      setMessage('Preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update preferences.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await logoutAccount();
      onLoggedOut();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Profile"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Settings &amp; Profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close settings"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex flex-1 flex-col overflow-hidden sm:flex-row">
          {/* Tab Navigation */}
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40 sm:w-52 sm:flex-col sm:border-b-0 sm:border-r">
            <button
              type="button"
              onClick={() => setTab('account')}
              className={`inline-flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'account'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <UserIcon className="h-4 w-4" />
              <span>Account</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('appearance')}
              className={`inline-flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'appearance'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Palette className="h-4 w-4" />
              <span>Appearance</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('about')}
              className={`inline-flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'about'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Info className="h-4 w-4" />
              <span>About USUP AI</span>
            </button>
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => setTab('admin')}
                className={`inline-flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'admin'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Shield className="h-4 w-4" />
                <span>Admin Console</span>
              </button>
            )}
          </nav>

          {/* Content Pane */}
          <div className="flex-1 overflow-y-auto p-6">
            {error && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </div>
            )}
            {message && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                <Check className="h-4 w-4 shrink-0" />
                <span>{message}</span>
              </div>
            )}

            {tab === 'account' && (
              <div className="space-y-6">
                {/* Active Profile Summary */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex items-center gap-3.5">
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.name}
                        referrerPolicy="no-referrer"
                        className="h-11 w-11 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white dark:bg-white dark:text-slate-900">
                        {user.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{user.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {user.role === 'guest' ? 'Guest Workspace' : user.email} ·{' '}
                        <span className="capitalize">{user.role}</span>
                      </div>
                    </div>
                  </div>

                  {user.role !== 'guest' && (
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  )}
                </div>

                {/* Display Name Editor */}
                <div className="space-y-2">
                  <label
                    htmlFor="profile-name"
                    className="block text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    Display Name
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="profile-name"
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={busy || profileName.trim().length < 2}
                      onClick={() => void handleSavePreferences(prefs, profileName)}
                      style={{ backgroundColor: 'var(--usup-accent)' }}
                      className="rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-45 whitespace-nowrap"
                    >
                      Update
                    </button>
                  </div>
                </div>

                {/* Sign In / Register / Claim Admin */}
                {user.role === 'guest' && (
                  <div className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setAuthMode('login')}
                        className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          authMode === 'login'
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthMode('register')}
                        className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          authMode === 'register'
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Create Account
                      </button>
                      {!adminExists && (
                        <button
                          type="button"
                          onClick={() => setAuthMode('claim-admin')}
                          className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            authMode === 'claim-admin'
                              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Claim Admin
                        </button>
                      )}
                    </div>

                    {googleClientId && (
                      <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                        <div ref={googleBtnRef} />
                      </div>
                    )}

                    <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3">
                      {authMode !== 'login' && (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                            Full Name
                          </label>
                          <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Utkarsh Shukla"
                            className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Email Address
                        </label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Password (minimum 8 characters)
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        style={{ backgroundColor: 'var(--usup-accent)' }}
                        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        <span>
                          {authMode === 'login'
                            ? 'Sign In'
                            : authMode === 'register'
                              ? 'Create Account'
                              : 'Initialize Administrator Account'}
                        </span>
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Color Mode
                  </h3>
                  <div className="mt-2.5 grid grid-cols-3 gap-2.5">
                    {(['light', 'dark', 'system'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => void handleSavePreferences({ ...prefs, theme: t })}
                        className={`rounded-xl border px-3 py-2.5 text-sm font-medium capitalize transition-colors ${
                          prefs.theme === t
                            ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Accent Palette
                  </h3>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {(
                      [
                        { id: 'cobalt', label: 'Cobalt', swatch: '#1d4ed8' },
                        { id: 'ink', label: 'Monochrome', swatch: '#0f172a' },
                        { id: 'emerald', label: 'Emerald', swatch: '#047857' },
                        { id: 'indigo', label: 'Indigo', swatch: '#4338ca' },
                      ] as const
                    ).map((acc) => (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => void handleSavePreferences({ ...prefs, accent: acc.id })}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                          prefs.accent === acc.id
                            ? 'border-slate-900 bg-slate-50 text-slate-900 dark:border-white dark:bg-slate-800 dark:text-white'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: acc.swatch }}
                        />
                        <span>{acc.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-sm font-semibold text-slate-900 dark:text-white">
                      Default Answer Style
                    </label>
                    <select
                      value={prefs.responseStyle}
                      onChange={(e) =>
                        void handleSavePreferences({
                          ...prefs,
                          responseStyle: e.target.value as UserPreferences['responseStyle'],
                        })
                      }
                      className="mt-2 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      <option value="balanced">Balanced</option>
                      <option value="concise">Concise Short Answers</option>
                      <option value="detailed">Detailed Explanations</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-900 dark:text-white">
                      Preferred Language
                    </label>
                    <select
                      value={prefs.language}
                      onChange={(e) =>
                        void handleSavePreferences({ ...prefs, language: e.target.value })
                      }
                      className="mt-2 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      <option value="auto">Auto-detect user language</option>
                      <option value="English">English</option>
                      <option value="Hindi">Hindi (हिन्दी)</option>
                      <option value="Spanish">Spanish</option>
                      <option value="French">French</option>
                      <option value="German">German</option>
                      <option value="Japanese">Japanese</option>
                      <option value="Arabic">Arabic</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {tab === 'about' && (
              <div className="space-y-5">
                <UsupLogo size={36} />
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  USUP AI is an all-in-one artificial intelligence platform combining multi-turn
                  reasoning across STEM, humanities, business, and languages with verified live
                  Internet search, multimodal document &amp; voice analysis, and the USUP AI Image
                  Studio for visual creation and editing.
                </p>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Ownership &amp; Credits
                  </div>
                  <p className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
                    Developed and Owned by Utkarsh Shukla, Pandey.
                  </p>
                </div>
              </div>
            )}

            {tab === 'admin' && user.role === 'admin' && (
              <div className="space-y-6">
                {adminLoading || !adminData ? (
                  <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Loading administrator console…</span>
                  </div>
                ) : (
                  <>
                    {/* Metrics Row */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {[
                        { label: 'Accounts', value: adminData.stats.usersCount },
                        { label: 'Conversations', value: adminData.stats.totalConversations },
                        { label: 'Messages', value: adminData.stats.totalMessages },
                        { label: 'Studio Images', value: adminData.stats.totalImages },
                      ].map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                        >
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {metric.label}
                          </div>
                          <div className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                            {metric.value}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Global Feature & Rate Limit Controls */}
                    <div className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Platform Controls &amp; Rate Limiting
                      </h3>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-slate-600 dark:text-slate-300">
                          AI Requests / Minute Limit
                        </span>
                        <input
                          type="number"
                          min={5}
                          max={300}
                          value={adminData.settings.aiRequestsPerMinute}
                          onChange={async (e) => {
                            const val = Number(e.target.value);
                            if (!Number.isFinite(val) || val < 5) return;
                            const updated = await updateAdminSettings({
                              aiRequestsPerMinute: val,
                            });
                            setAdminData({ ...adminData, settings: updated });
                          }}
                          className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-3">
                        {(
                          [
                            { key: 'enableWebSearch', label: 'Internet Search' },
                            { key: 'enableImageStudio', label: 'Image Studio' },
                            { key: 'allowGuestAccess', label: 'Guest Access' },
                          ] as const
                        ).map((toggle) => (
                          <button
                            key={toggle.key}
                            type="button"
                            onClick={async () => {
                              const updated = await updateAdminSettings({
                                [toggle.key]: !adminData.settings[toggle.key],
                              });
                              setAdminData({ ...adminData, settings: updated });
                            }}
                            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                              adminData.settings[toggle.key]
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                            }`}
                          >
                            {toggle.label}: {adminData.settings[toggle.key] ? 'Enabled' : 'Disabled'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Users Table */}
                    <div>
                      <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                        Registered &amp; Workspace Users
                      </h3>
                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                            <tr>
                              <th className="px-3 py-2.5 font-semibold">User</th>
                              <th className="px-3 py-2.5 font-semibold">Role</th>
                              <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {adminData.users
                              .filter((u) => u.provider !== 'guest')
                              .map((u) => (
                                <tr key={u.id}>
                                  <td className="px-3 py-2.5">
                                    <div className="font-medium text-slate-900 dark:text-white">
                                      {u.name}
                                    </div>
                                    <div className="text-slate-500">{u.email}</div>
                                  </td>
                                  <td className="px-3 py-2.5 capitalize">{u.role}</td>
                                  <td className="px-3 py-2.5 text-right">
                                    {u.id !== user.id && (
                                      <div className="inline-flex gap-2">
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            const nextRole =
                                              u.role === 'admin' ? 'user' : 'admin';
                                            const res = await updateAdminUser(u.id, {
                                              role: nextRole,
                                            });
                                            setAdminData({
                                              ...adminData,
                                              users: adminData.users.map((x) =>
                                                x.id === u.id ? res.user : x
                                              ),
                                            });
                                          }}
                                          className="rounded-lg border border-slate-200 px-2 py-1 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                                        >
                                          {u.role === 'admin' ? 'Set User' : 'Make Admin'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            const res = await updateAdminUser(u.id, {
                                              suspended: !u.suspended,
                                            });
                                            setAdminData({
                                              ...adminData,
                                              users: adminData.users.map((x) =>
                                                x.id === u.id ? res.user : x
                                              ),
                                            });
                                          }}
                                          className="rounded-lg border border-slate-200 px-2 py-1 font-medium text-red-600 hover:bg-red-50 dark:border-slate-700 dark:hover:bg-red-950/30"
                                        >
                                          {u.suspended ? 'Restore' : 'Suspend'}
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
