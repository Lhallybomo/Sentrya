import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SunMedium,
  Sunset,
  MoonStar,
  ThumbsUp,
  X,
} from 'lucide-react';
import { getCategoryLabel, MAJOR_HIGHWAYS, NIGERIAN_STATES } from '../lib/nigeria';
import { ThreatPredictionPanel } from './ThreatPredictionPanel';
import type { AlertCacheMeta, AlertNotification, IncidentRecord } from '../types';

const GEOPOLITICAL_ZONES = [
  'South-West',
  'South-South',
  'North-Central',
  'South-East',
  'North-West',
  'North-East',
] as const;

type GeopoliticalZone = (typeof GEOPOLITICAL_ZONES)[number];

const STATE_TO_REGION = new Map<string, string>(
  NIGERIAN_STATES.map((s) => [s.name, s.region]),
);

function getWatClock(): { hours: number; minutes: number; formatted: string } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '12') % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const formatted = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return { hours: h, minutes: m, formatted };
}

function SafetyRing({ score, size = 44 }: { score: number; size?: number }) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.max(0, Math.min(100, score)) / 100) * circ;
  const strokeColor =
    score >= 76 ? '#10b981' : score >= 55 ? '#f59e0b' : '#ef4444';

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-slate-200 dark:text-slate-800"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold font-mono-tabular text-slate-900 dark:text-white">
        {score}
      </span>
    </div>
  );
}

interface AlertsViewProps {
  incidents: IncidentRecord[];
  notifications: AlertNotification[];
  selectedState: string;
  alertCacheMeta: AlertCacheMeta | null;
  isOffline: boolean;
  onSelectState: (state: string) => void;
  onShowOnMap: (inc: IncidentRecord) => void;
  onConfirmIncident: (id: number) => void;
  onDismissNotification: (id: number) => void;
  onSyncLiveNews: (
    focusState?: string,
    force?: boolean,
  ) => Promise<{
    added: number;
    cached?: boolean;
    summary: string;
    sources: Array<{ url: string; title?: string }>;
  }>;
  onOpenReport: () => void;
  onOpenModeration: () => void;
  onInspectCorridor?: (originState: string, destState: string) => void;
}

export function AlertsView({
  incidents,
  notifications,
  selectedState,
  alertCacheMeta,
  isOffline,
  onSelectState,
  onShowOnMap,
  onConfirmIncident,
  onDismissNotification,
  onSyncLiveNews,
  onOpenReport,
  onOpenModeration,
  onInspectCorridor,
}: AlertsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedZone, setSelectedZone] = useState<GeopoliticalZone | null>(null);
  const [watClock, setWatClock] = useState(() => getWatClock());
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);
  const [syncSources, setSyncSources] = useState<Array<{ url: string; title?: string }>>([]);

  useEffect(() => {
    const id = window.setInterval(() => setWatClock(getWatClock()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const decimalHour = watClock.hours + watClock.minutes / 60;
  const markerPct = Math.max(0, Math.min(100, (decimalHour / 24) * 100));
  const travelWindow =
    decimalHour >= 6 && decimalHour < 17.5
      ? {
          label: 'Daylight travel window',
          detail: 'Best visibility for interstate trips. Still check corridor alerts before leaving.',
          tone: 'text-emerald-600 dark:text-emerald-400',
          Icon: SunMedium,
        }
      : decimalHour >= 17.5 && decimalHour < 19.5
        ? {
            label: 'Dusk caution window',
            detail: 'Daylight fading fast. Wrap up highway transit or switch to vetted urban rides.',
            tone: 'text-amber-600 dark:text-amber-400',
            Icon: Sunset,
          }
        : {
            label: 'Night risk window',
            detail: 'Avoid unlit interstate highways. Prefer flights, daytime trains, or safe overnight stays.',
            tone: 'text-rose-600 dark:text-rose-400',
            Icon: MoonStar,
          };

  const WindowIcon = travelWindow.Icon;

  const zoneMetrics = useMemo(() => {
    const active = incidents.filter((i) => i.moderationStatus !== 'rejected');
    return GEOPOLITICAL_ZONES.map((zone) => {
      const items = active.filter((inc) => STATE_TO_REGION.get(inc.state) === zone);
      const danger = items.filter((i) => i.severity === 'danger').length;
      const caution = items.filter((i) => i.severity === 'caution').length;
      const safe = items.filter((i) => i.severity === 'safe').length;
      const rawScore = 96 - danger * 18 - caution * 6 + safe * 2;
      const score = Math.max(25, Math.min(96, rawScore));
      const status = score >= 76 ? 'Lower risk' : score >= 55 ? 'Caution' : 'High alert';
      return { zone, total: items.length, danger, caution, safe, score, status };
    });
  }, [incidents]);

  const handleRefreshLive = async (force = false) => {
    setSyncing(true);
    setSyncError(null);
    try {
      const res = await onSyncLiveNews(selectedState, force);
      setSyncSummary(
        res.cached
          ? `${res.summary} (Served from 15-minute server cache.)`
          : `${res.summary} (${res.added} new report${res.added === 1 ? '' : 's'} added.)`,
      );
      setSyncSources(res.sources);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Unable to refresh live Nigeria news right now.',
      );
    } finally {
      setSyncing(false);
    }
  };

  const pendingReviewCount = useMemo(
    () => incidents.filter((i) => i.moderationStatus === 'pending_review').length,
    [incidents],
  );

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      if (inc.moderationStatus === 'rejected') return false;
      if (selectedZone && STATE_TO_REGION.get(inc.state) !== selectedZone) return false;
      if (!selectedZone && selectedState !== 'All Nigeria' && inc.state !== selectedState) {
        return false;
      }
      if (categoryFilter === 'security_all') {
        return ['security', 'kidnapping', 'fight', 'protest', 'roadblock'].includes(inc.category);
      }
      if (categoryFilter !== 'all' && inc.category !== categoryFilter) return false;
      return true;
    });
  }, [incidents, selectedState, selectedZone, categoryFilter]);

  const filteredNotifications = useMemo(() => {
    if (selectedZone) {
      return notifications
        .filter((n) => STATE_TO_REGION.get(n.state) === selectedZone)
        .slice(0, 12);
    }
    if (selectedState === 'All Nigeria') return notifications.slice(0, 12);
    return notifications.filter((n) => n.state === selectedState).slice(0, 12);
  }, [notifications, selectedState, selectedZone]);

  const focusTabs = [
    { label: 'All Nigeria', value: 'All Nigeria' },
    { label: 'Port Harcourt', value: 'Rivers' },
    { label: 'Lagos', value: 'Lagos' },
    { label: 'Abuja (FCT)', value: 'Abuja (FCT)' },
  ];

  const dangerCount = filteredIncidents.filter((i) => i.severity === 'danger').length;
  const cautionCount = filteredIncidents.filter((i) => i.severity === 'caution').length;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto px-4 py-4 sm:px-6 sm:py-5 space-y-5 pb-20 lg:pb-8">
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              National Safety Watchtower
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Live regional risk index, daylight departure clock, and verified incidents across Nigeria.
            </p>
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Clock className="w-3.5 h-3.5" />
              {isOffline
                ? 'Offline · Showing cached device alerts'
                : alertCacheMeta?.lastSyncedAt
                  ? `15-min smart cache · Last refreshed ${new Date(alertCacheMeta.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : '15-min smart cache active across all 36 states + FCT'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenModeration}
              className="min-h-[42px] px-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/60 whitespace-nowrap"
            >
              Moderation{pendingReviewCount > 0 ? ` (${pendingReviewCount})` : ''}
            </button>
            <button
              type="button"
              onClick={onOpenReport}
              className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Report Incident
            </button>
            <button
              type="button"
              disabled={syncing || isOffline}
              onClick={() => void handleRefreshLive(true)}
              className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shadow-sm"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Checking News…' : 'Refresh Live News'}
            </button>
          </div>
        </div>

        {/* AI-Powered Community Threat Prediction Engine */}
        <ThreatPredictionPanel
          selectedState={selectedState}
          isOffline={isOffline}
          onInspectCorridor={onInspectCorridor}
        />

        {/* Signature Feature 1: Live WAT Departure Safety Clock */}
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <WindowIcon className={`w-5 h-5 shrink-0 ${travelWindow.tone}`} />
              <div>
                <p className={`text-sm font-bold ${travelWindow.tone}`}>{travelWindow.label}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">{travelWindow.detail}</p>
              </div>
            </div>
            <div className="text-left sm:text-right shrink-0">
              <p className="text-lg font-extrabold font-mono-tabular text-slate-900 dark:text-white leading-none">
                {watClock.formatted} WAT
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Nigeria time (UTC+1)
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="relative h-3 rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
              <div className="h-full bg-rose-500/85" style={{ width: '25%' }} title="00:00–06:00 Night risk" />
              <div className="h-full bg-emerald-500/90" style={{ width: '47.9%' }} title="06:00–17:30 Daylight window" />
              <div className="h-full bg-amber-500/90" style={{ width: '8.3%' }} title="17:30–19:30 Dusk caution" />
              <div className="h-full bg-rose-500/85" style={{ width: '18.8%' }} title="19:30–24:00 Night risk" />
              <div
                className="absolute top-[-2px] bottom-[-2px] w-1 bg-slate-950 dark:bg-white rounded-full shadow"
                style={{ left: `calc(${markerPct}% - 2px)` }}
                aria-label={`Current Nigeria time marker ${watClock.formatted}`}
              />
            </div>
            <div className="flex justify-between text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
              <span>00:00</span>
              <span>06:00 Safe</span>
              <span>12:00</span>
              <span>17:30 Dusk</span>
              <span>24:00</span>
            </div>
          </div>
        </section>

        {/* Signature Feature 2: Live 6-Geopolitical-Zone Safety Heat Strip */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Six geopolitical zones · live index
            </h2>
            {selectedZone && (
              <button
                type="button"
                onClick={() => setSelectedZone(null)}
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Show all zones
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {zoneMetrics.map((z) => {
              const active = selectedZone === z.zone;
              return (
                <button
                  key={z.zone}
                  type="button"
                  onClick={() => setSelectedZone(active ? null : z.zone)}
                  className={`text-left rounded-2xl border p-3 flex items-center gap-2.5 transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-emerald-500 border-slate-900 dark:border-emerald-400 text-white dark:text-slate-950'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <SafetyRing score={z.score} size={42} />
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-bold truncate ${
                        active ? 'text-white dark:text-slate-950' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {z.zone}
                    </p>
                    <p
                      className={`text-[11px] truncate ${
                        active
                          ? 'text-slate-200 dark:text-slate-900/80'
                          : z.danger > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {z.status}
                    </p>
                    <p
                      className={`text-[11px] font-mono-tabular truncate ${
                        active ? 'text-slate-300 dark:text-slate-900/75' : 'text-slate-400'
                      }`}
                    >
                      {z.total} pin{z.total === 1 ? '' : 's'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live Search Summary */}
        {syncSummary && (
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 p-4 space-y-2">
            <p className="text-sm font-medium text-emerald-950 dark:text-emerald-100">{syncSummary}</p>
            {syncSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {syncSources.slice(0, 5).map((src, i) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-800 dark:text-emerald-300 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {src.title || `Source ${i + 1}`}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {syncError && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-4 text-sm text-rose-800 dark:text-rose-200">
            {syncError}
          </div>
        )}

        {/* Major Highway Corridors Status Strip */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400">
            Key Nigerian highway corridors
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {MAJOR_HIGHWAYS.map((hw) => {
              const statusLabel =
                hw.status === 'danger' ? 'Not Safe' : hw.status === 'caution' ? 'Caution' : 'Safe';
              const statusText =
                hw.status === 'danger'
                  ? 'text-rose-600 dark:text-rose-400'
                  : hw.status === 'caution'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400';
              return (
                <div
                  key={hw.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`font-bold ${statusText}`}>{statusLabel}</span>
                    <span className="text-slate-400 truncate">{hw.corridor.split('→')[0]?.trim()}</span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                    {hw.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {hw.summary}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Quick State Focus & Dropdown */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {focusTabs.map((t) => {
              const active = !selectedZone && selectedState === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => {
                    setSelectedZone(null);
                    onSelectState(t.value);
                  }}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
            <select
              aria-label="Filter by any Nigerian state"
              value={selectedZone ? 'All Nigeria' : selectedState}
              onChange={(e) => {
                setSelectedZone(null);
                onSelectState(e.target.value);
              }}
              className="min-h-[38px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <option value="All Nigeria">All 36 States + FCT</option>
              {NIGERIAN_STATES.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.capital})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            <span>{dangerCount} danger</span>
            <span aria-hidden="true">·</span>
            <span>{cautionCount} caution</span>
            <span aria-hidden="true">·</span>
            <span>{filteredIncidents.length} total</span>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: 'all', label: 'All Events' },
            { id: 'security_all', label: 'Security, Fights & Kidnapping' },
            { id: 'traffic', label: 'Traffic' },
            { id: 'accident', label: 'Accidents' },
            { id: 'bad_road', label: 'Bad Roads' },
            { id: 'safe_clear', label: 'Safe / Clear' },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                categoryFilter === cat.id
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Main 2-Column Split on Desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Verified Happenings ({selectedZone ?? selectedState})
            </h2>
            {filteredIncidents.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  No reports match this filter yet for {selectedZone ?? selectedState}.
                </p>
                <button
                  type="button"
                  onClick={() => void handleRefreshLive()}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Search Google for Latest Updates
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                {filteredIncidents.map((inc) => {
                  const SevIcon =
                    inc.severity === 'danger'
                      ? ShieldAlert
                      : inc.severity === 'caution'
                        ? AlertTriangle
                        : ShieldCheck;
                  const sevColor =
                    inc.severity === 'danger'
                      ? 'text-rose-600 dark:text-rose-400'
                      : inc.severity === 'caution'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400';

                  return (
                    <article key={inc.id} className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className={`inline-flex items-center gap-1 font-semibold ${sevColor}`}>
                              <SevIcon className="w-3.5 h-3.5" />
                              {inc.severity === 'danger'
                                ? 'Danger'
                                : inc.severity === 'caution'
                                  ? 'Caution'
                                  : 'Safe'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{getCategoryLabel(inc.category)}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {inc.city}, {inc.state}
                            </span>
                            {inc.moderationStatus === 'pending_review' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-600 dark:text-amber-400 font-semibold tabular-nums">
                                  Pending review ({inc.verifiedCount}/3)
                                </span>
                              </>
                            )}
                            {inc.sourceType === 'google_news' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-sky-600 dark:text-sky-400 font-medium">
                                  Live News
                                </span>
                              </>
                            )}
                          </div>
                          <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                            {inc.title}
                          </h3>
                        </div>
                        <time className="text-xs text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                          {new Date(inc.createdAt).toLocaleDateString('en-NG', {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </time>
                      </div>

                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {inc.description}
                      </p>

                      {inc.photoUrl && (
                        <img
                          src={inc.photoUrl}
                          alt={inc.title}
                          className="w-full max-h-56 object-cover rounded-xl border border-slate-200 dark:border-slate-800"
                        />
                      )}

                      <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => onShowOnMap(inc)}
                          className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 hover:underline min-h-[34px]"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          View on map
                        </button>
                        <button
                          type="button"
                          onClick={() => onConfirmIncident(inc.id)}
                          className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 hover:underline min-h-[34px] tabular-nums"
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                          {inc.moderationStatus === 'pending_review'
                            ? `Verify (${inc.verifiedCount}/3)`
                            : `Confirm (${inc.verifiedCount})`}
                        </button>
                        {inc.sourceUrl && (
                          <a
                            href={inc.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:underline min-h-[34px]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Read source
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Rail: Dismissible Active Alert Feed */}
          <aside className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Active Notifications ({filteredNotifications.length})
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
              {filteredNotifications.length === 0 ? (
                <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                  No active notifications for {selectedZone ?? selectedState}.
                </p>
              ) : (
                filteredNotifications.map((n) => (
                  <div key={n.id} className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          n.severity === 'danger'
                            ? 'text-rose-600 dark:text-rose-400'
                            : n.severity === 'caution'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {n.location}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDismissNotification(n.id)}
                        aria-label="Dismiss notification"
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                      {n.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {n.message}
                    </p>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
