import { useCallback, useEffect, useState } from 'react';
import {
  Globe,
  Info,
  Loader2,
  Menu,
  MessageSquare,
  Moon,
  Pin,
  Plus,
  Search as SearchIcon,
  Settings,
  Sun,
  Trash2,
  User as UserIcon,
  Wand2,
  X,
} from 'lucide-react';
import {
  createConversation,
  deleteConversation,
  fetchConversation,
  fetchSessionState,
  listConversations,
  startGuestSession,
  updateConversation,
  updateProfile,
} from './lib/api';
import type {
  ActiveView,
  ChatMessage,
  Conversation,
  PublicSettings,
  UserProfile,
} from './types';
import { UsupLogo } from './components/UsupLogo';
import { ChatWorkspace } from './components/ChatWorkspace';
import { SearchWorkspace } from './components/SearchWorkspace';
import { ImageStudio } from './components/ImageStudio';
import { SettingsModal } from './components/SettingsModal';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [adminExists, setAdminExists] = useState(true);
  const [googleClientId, setGoogleClientId] = useState('');
  const [publicSettings, setPublicSettings] = useState<PublicSettings>({
    enableWebSearch: true,
    enableImageStudio: true,
    allowGuestAccess: true,
  });
  const [booting, setBooting] = useState(true);

  const [activeView, setActiveView] = useState<ActiveView>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [historyFilter, setHistoryFilter] = useState('');
  const [activeConvoId, setActiveConvoId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'account' | 'appearance' | 'about' | 'admin'>(
    'account'
  );

  // Sync theme & accent attributes to <html>
  useEffect(() => {
    const root = document.documentElement;
    const theme = user?.preferences.theme || 'light';
    const accent = user?.preferences.accent || 'cobalt';

    const applyDarkClass = (isDark: boolean) => {
      if (isDark) root.classList.add('dark');
      else root.classList.remove('dark');
    };

    if (theme === 'dark') {
      applyDarkClass(true);
    } else if (theme === 'light') {
      applyDarkClass(false);
    } else {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      applyDarkClass(mq.matches);
    }

    root.setAttribute('data-accent', accent);
  }, [user?.preferences.theme, user?.preferences.accent]);

  const refreshConversations = useCallback(async (q = '') => {
    try {
      const list = await listConversations(q);
      setConversations(list);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  const bootstrapApp = useCallback(async () => {
    setBooting(true);
    try {
      const state = await fetchSessionState();
      setAdminExists(state.adminExists);
      setGoogleClientId(state.googleClientId);
      setPublicSettings(state.publicSettings);

      if (state.user) {
        setUser(state.user);
        await refreshConversations();
      } else if (state.publicSettings.allowGuestAccess) {
        const guest = await startGuestSession();
        setUser(guest.user);
        await refreshConversations();
      }
    } catch {
      // Fallback handled in UI
    } finally {
      setBooting(false);
    }
  }, [refreshConversations]);

  useEffect(() => {
    void bootstrapApp();
  }, [bootstrapApp]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      void refreshConversations(historyFilter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [historyFilter, user, refreshConversations]);

  const handleSelectConversation = async (id: string) => {
    setActiveView('chat');
    setActiveConvoId(id);
    setSidebarOpen(false);
    try {
      const data = await fetchConversation(id);
      setMessages(data.messages);
    } catch {
      setMessages([]);
    }
  };

  const handleNewChat = () => {
    setActiveView('chat');
    setActiveConvoId(undefined);
    setMessages([]);
    setSidebarOpen(false);
  };

  const handleDeleteConversation = async (id: string) => {
    await deleteConversation(id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConvoId === id) {
      setActiveConvoId(undefined);
      setMessages([]);
    }
  };

  const handleTogglePin = async (convo: Conversation) => {
    const updated = await updateConversation(convo.id, { pinned: !convo.pinned });
    setConversations((prev) =>
      prev
        .map((c) => (c.id === convo.id ? updated : c))
        .sort((a, b) => {
          if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
          return b.updatedAt.localeCompare(a.updatedAt);
        })
    );
  };

  const handleQuickThemeToggle = async () => {
    if (!user) return;
    const currentIsDark = document.documentElement.classList.contains('dark');
    const nextTheme = currentIsDark ? 'light' : 'dark';
    const updatedUser = {
      ...user,
      preferences: { ...user.preferences, theme: nextTheme as 'light' | 'dark' },
    };
    setUser(updatedUser);
    try {
      const res = await updateProfile({ preferences: { theme: nextTheme } });
      setUser(res.user);
    } catch {
      // Optimistic state kept
    }
  };

  const handleContinueSearchInChat = async (query: string, summary: string) => {
    try {
      const convo = await createConversation(query.slice(0, 56));
      setActiveConvoId(convo.id);
      setMessages([
        {
          id: `srch_u_${Date.now()}`,
          conversationId: convo.id,
          role: 'user',
          content: query,
          createdAt: new Date().toISOString(),
        },
        {
          id: `srch_a_${Date.now()}`,
          conversationId: convo.id,
          role: 'assistant',
          content: summary,
          usedWebSearch: true,
          createdAt: new Date().toISOString(),
        },
      ]);
      setActiveView('chat');
      await refreshConversations(historyFilter);
    } catch {
      setActiveView('chat');
    }
  };

  if (booting || !user) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-white text-slate-900 dark:bg-slate-950 dark:text-white">
        <UsupLogo size={38} />
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Starting USUP AI workspace…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Chat History & Navigation Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-200 bg-slate-50/95 transition-transform duration-200 dark:border-slate-800 dark:bg-slate-900/95 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <button type="button" onClick={handleNewChat} className="text-left">
            <UsupLogo size={28} />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* New Chat Button */}
        <div className="px-3">
          <button
            type="button"
            onClick={handleNewChat}
            style={{ backgroundColor: 'var(--usup-accent)' }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>New Chat</span>
          </button>
        </div>

        {/* Mode Shortcuts */}
        <div className="mt-3 space-y-1 px-3">
          <button
            type="button"
            onClick={() => {
              setActiveView('chat');
              setSidebarOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              activeView === 'chat'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/70'
            }`}
          >
            <MessageSquare className="h-4 w-4 shrink-0" />
            <span>Assistant Chat</span>
          </button>

          {publicSettings.enableWebSearch && (
            <button
              type="button"
              onClick={() => {
                setActiveView('search');
                setSidebarOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                activeView === 'search'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/70'
              }`}
            >
              <Globe className="h-4 w-4 shrink-0" />
              <span>Internet Search</span>
            </button>
          )}

          {publicSettings.enableImageStudio && (
            <button
              type="button"
              onClick={() => {
                setActiveView('studio');
                setSidebarOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                activeView === 'studio'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/70'
              }`}
            >
              <Wand2 className="h-4 w-4 shrink-0" />
              <span>Image Studio</span>
            </button>
          )}
        </div>

        {/* History Filter */}
        <div className="mt-4 px-3">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              placeholder="Filter conversations…"
              className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Chat History List */}
        <div className="mt-3 flex-1 overflow-y-auto px-3 pb-3">
          <div className="mb-1.5 px-2 text-xs font-medium text-slate-400 dark:text-slate-500">
            Recent Chats
          </div>
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-400 dark:text-slate-500">
              No saved chats yet. Start a conversation to keep history here.
            </p>
          ) : (
            <div className="space-y-1">
              {conversations.map((convo) => {
                const isActive = activeView === 'chat' && activeConvoId === convo.id;
                return (
                  <div
                    key={convo.id}
                    className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                      isActive
                        ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectConversation(convo.id)}
                      className="min-w-0 flex-1 truncate text-left"
                    >
                      {convo.title}
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(convo)}
                        aria-label={convo.pinned ? 'Unpin conversation' : 'Pin conversation'}
                        className={`rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700 ${
                          convo.pinned ? 'text-slate-900 dark:text-white' : 'text-slate-400'
                        }`}
                      >
                        <Pin className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteConversation(convo.id)}
                        aria-label="Delete conversation"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Profile & Settings Footer */}
        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setSettingsTab('account');
                setSettingsOpen(true);
              }}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-slate-200/60 dark:hover:bg-slate-800"
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white dark:bg-white dark:text-slate-900">
                  <UserIcon className="h-4 w-4" />
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                  {user.name}
                </div>
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {user.role === 'guest' ? 'Sign in / Claim Admin' : user.role}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsTab('about');
                setSettingsOpen(true);
              }}
              aria-label="About USUP AI"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Info className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('appearance');
                setSettingsOpen(true);
              }}
              aria-label="Open Settings"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Top Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-950 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display truncate text-sm font-semibold text-slate-900 dark:text-white">
              {activeView === 'chat'
                ? 'USUP AI Assistant'
                : activeView === 'search'
                  ? 'USUP AI Internet Search'
                  : 'USUP AI Image Studio'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleQuickThemeToggle()}
              aria-label="Toggle Light or Dark theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              <Sun className="hidden h-4 w-4 dark:block" />
              <Moon className="h-4 w-4 dark:hidden" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('account');
                setSettingsOpen(true);
              }}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap shrink-0"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>{user.role === 'guest' ? 'Account' : 'Profile'}</span>
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="min-h-0 flex-1">
          {activeView === 'chat' && (
            <ChatWorkspace
              user={user}
              conversationId={activeConvoId}
              messages={messages}
              setMessages={setMessages}
              onConversationCreated={(id) => {
                setActiveConvoId(id);
                void refreshConversations(historyFilter);
              }}
              onNavigateView={(v) => setActiveView(v)}
              publicSettings={publicSettings}
            />
          )}

          {activeView === 'search' && (
            <SearchWorkspace
              onContinueInChat={(q, summary) => void handleContinueSearchInChat(q, summary)}
            />
          )}

          {activeView === 'studio' && <ImageStudio />}
        </main>
      </div>

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        user={user}
        adminExists={adminExists}
        googleClientId={googleClientId}
        onUserUpdated={(updatedUser, nextAdminExists) => {
          setUser(updatedUser);
          if (typeof nextAdminExists === 'boolean') {
            setAdminExists(nextAdminExists);
          }
          void refreshConversations(historyFilter);
        }}
        onLoggedOut={() => {
          setActiveConvoId(undefined);
          setMessages([]);
          void bootstrapApp();
        }}
      />
    </div>
  );
}
