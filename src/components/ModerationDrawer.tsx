import { useEffect, useState } from 'react';
import { Check, Lock, ShieldCheck, Trash2, X } from 'lucide-react';
import type { IncidentRecord } from '../types';
import { getCategoryLabel } from '../lib/nigeria';

interface ModerationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  authToken: string | null;
  onRequireAuth: () => void;
  onModerated: (incident: IncidentRecord) => void;
  onNotify: (message: string, tone?: 'info' | 'warning' | 'success') => void;
}

export function ModerationDrawer({
  isOpen,
  onClose,
  authToken,
  onRequireAuth,
  onModerated,
  onNotify,
}: ModerationDrawerProps) {
  const [items, setItems] = useState<IncidentRecord[]>([]);
  const [threshold, setThreshold] = useState(3);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !authToken) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch('/api/moderation/incidents', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load moderation queue.');
        if (!cancelled) {
          setItems(data.incidents ?? []);
          setThreshold(Number(data.threshold ?? 3));
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Load failed.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, authToken]);

  if (!isOpen) return null;

  const pendingItems = items.filter((i) => i.moderationStatus === 'pending_review');
  const reviewedItems = items.filter((i) => i.moderationStatus !== 'pending_review').slice(0, 12);

  async function handleAction(id: number, action: 'approve' | 'reject') {
    if (!authToken) {
      onRequireAuth();
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/moderation/${id}/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      const updated = data.incident as IncidentRecord;
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      onModerated(updated);
      onNotify(
        action === 'approve'
          ? 'Report verified and escalated to live map.'
          : 'Report dismissed and removed from live map.',
        action === 'approve' ? 'success' : 'info',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update report.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Trust & Moderation Queue
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                High-severity reports require {threshold} confirmations or review
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close moderation queue"
            className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!authToken ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-6 text-center space-y-3">
              <Lock className="h-7 w-7 mx-auto text-slate-400" />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sign in to review community reports
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Authenticated reviewers can verify or dismiss pending high-severity safety submissions.
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold"
              >
                Sign In to Continue
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Pending Review ({pendingItems.length})
                  </h3>
                </div>

                {loading ? (
                  <p className="text-xs text-slate-500 py-4">Loading reports…</p>
                ) : pendingItems.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center">
                    All high-severity community reports are verified or cleared.
                  </p>
                ) : (
                  pendingItems.map((inc) => {
                    const progress = Math.min(100, Math.round((inc.verifiedCount / threshold) * 100));
                    return (
                      <article
                        key={inc.id}
                        className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                            {inc.title}
                          </h4>
                          <span className="text-[11px] font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
                            {inc.verifiedCount}/{threshold}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {getCategoryLabel(inc.category)} · {inc.city}, {inc.state} · {inc.reporterName}
                        </p>
                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          {inc.description}
                        </p>
                        <div className="h-1.5 rounded-full bg-amber-200/70 dark:bg-amber-900/50 overflow-hidden">
                          <div
                            className="h-full bg-amber-500 transition-all"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={busyId === inc.id}
                            onClick={() => handleAction(inc.id, 'approve')}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Verify & Escalate
                          </button>
                          <button
                            type="button"
                            disabled={busyId === inc.id}
                            onClick={() => handleAction(inc.id, 'reject')}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Dismiss
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </section>

              {reviewedItems.length > 0 && (
                <section className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Recent Decisions
                  </h3>
                  {reviewedItems.map((inc) => (
                    <div
                      key={inc.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {inc.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {inc.city}, {inc.state} · {inc.reviewedBy || 'Verified'}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold uppercase whitespace-nowrap shrink-0 ${
                          inc.moderationStatus === 'rejected'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {inc.moderationStatus === 'rejected' ? 'Dismissed' : 'Verified'}
                      </span>
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
