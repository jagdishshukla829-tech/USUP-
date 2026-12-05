import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  Globe,
  Loader2,
  Search,
} from 'lucide-react';
import { searchInternet } from '../lib/api';
import type { CitationSource } from '../types';
import { MarkdownView } from './MarkdownView';

interface SearchWorkspaceProps {
  onContinueInChat: (query: string, summary: string) => void;
}

const SUGGESTED_QUERIES = [
  'Latest global scientific and space exploration breakthroughs',
  'Current Indian and global economic market highlights today',
  'Recent advancements in renewable energy and battery technology',
  'Major software engineering and AI model releases this month',
];

export function SearchWorkspace({ onContinueInChat }: SearchWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    query: string;
    answer: string;
    sources: CitationSource[];
    searchQueries: string[];
  } | null>(null);

  const executeSearch = async (targetQuery?: string) => {
    const clean = (targetQuery ?? query).trim();
    if (!clean || loading) return;
    if (targetQuery) setQuery(targetQuery);

    setLoading(true);
    setError(null);
    try {
      const data = await searchInternet(clean);
      setResult({
        query: clean,
        answer: data.answer,
        sources: data.sources,
        searchQueries: data.searchQueries,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch information. Please check your Internet connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-white px-4 py-8 dark:bg-slate-950 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Globe className="h-4 w-4" style={{ color: 'var(--usup-accent)' }} />
            <span>USUP AI Live Search</span>
            <span aria-hidden="true">·</span>
            <span>Verified citations &amp; real-time web grounding</span>
          </div>
          <h1 className="font-display mt-2 text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Internet Search with Citations
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Retrieve current affairs, live updates, and verified reference links without fabricated sources.
          </p>
        </div>

        {/* Search Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSearch();
          }}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search current news, facts, documentation, or live events…"
              className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-600"
            />
          </div>
          <button
            type="submit"
            disabled={!query.trim() || loading}
            style={{ backgroundColor: 'var(--usup-accent)' }}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span>{loading ? 'Searching…' : 'Search Web'}</span>
          </button>
        </form>

        {/* Suggested Queries */}
        {!result && !loading && (
          <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {SUGGESTED_QUERIES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void executeSearch(q)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:border-slate-700"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {/* Error State */}
        {error && (
          <div className="mt-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <div className="font-semibold">Search Unavailable</div>
              <p className="mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && (
          <div className="mt-8 space-y-4 rounded-2xl border border-slate-200 p-6 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Querying live web sources and verifying citations…</span>
            </div>
            <div className="h-4 w-4/5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          </div>
        )}

        {/* Results */}
        {result && !loading && (
          <div className="mt-8 space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900/50">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3.5 dark:border-slate-800">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {result.query}
                  </h2>
                  {result.searchQueries.length > 0 && (
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Queries: {result.searchQueries.join(' · ')}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onContinueInChat(result.query, result.answer)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <span>Continue in Chat</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <MarkdownView content={result.answer} />
            </div>

            {/* Verified Sources */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 dark:border-slate-800 dark:bg-slate-900/40">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Sources &amp; Citations ({result.sources.length})
              </h3>
              {result.sources.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                  No direct external web URLs were attached to this response.
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {result.sources.map((src, idx) => (
                    <a
                      key={src.uri}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Source {idx + 1} · {src.domain}
                        </div>
                        <div className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {src.title}
                        </div>
                        <div className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                          {src.uri}
                        </div>
                      </div>
                      <ExternalLink className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
