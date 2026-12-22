import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CarFront,
  ExternalLink,
  Map as MapIcon,
  Moon,
  Plane,
  ShieldAlert,
  ShieldCheck,
  Ship,
  TrainFront,
} from 'lucide-react';
import { formatNgn, getCategoryLabel, NIGERIAN_STATES } from '../lib/nigeria';
import {
  adjustModeSafetyScore,
  calculateInterStateCorridorRisk,
} from '../lib/corridorRisk';
import { CorridorForecastChart } from './CorridorForecastChart';
import type { IncidentRecord, TravelCheckResult, TravelOptionRecord } from '../types';

interface TravelViewProps {
  travelOptions: TravelOptionRecord[];
  incidents: IncidentRecord[];
  isOffline?: boolean;
  onSaveFavoriteRoute: (origin: string, destination: string, mode: string) => void;
  onViewCorridorOnMap?: (origin: string, destination: string) => void;
}

const MAJOR_HUBS = [
  'Lagos',
  'Abuja',
  'Port Harcourt',
  'Kaduna',
  'Ibadan',
  'Bonny Island',
  'Enugu',
  'Benin City',
  'Kano',
  'Warri',
];

function getModeIcon(mode: string) {
  switch (mode) {
    case 'air':
      return Plane;
    case 'train':
      return TrainFront;
    case 'sea':
      return Ship;
    default:
      return CarFront;
  }
}

export function TravelView({
  travelOptions,
  incidents,
  isOffline = false,
  onSaveFavoriteRoute,
  onViewCorridorOnMap,
}: TravelViewProps) {
  const [origin, setOrigin] = useState('Lagos');
  const [destination, setDestination] = useState('Port Harcourt');
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [advice, setAdvice] = useState<TravelCheckResult | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const corridorRisk = useMemo(
    () => calculateInterStateCorridorRisk(origin, destination, incidents),
    [origin, destination, incidents],
  );

  const matchingOptions = useMemo(() => {
    const exact = travelOptions.filter(
      (opt) =>
        (opt.originCity.toLowerCase() === origin.toLowerCase() &&
          opt.destCity.toLowerCase() === destination.toLowerCase()) ||
        (opt.originCity.toLowerCase() === destination.toLowerCase() &&
          opt.destCity.toLowerCase() === origin.toLowerCase()),
    );
    return exact.length > 0 ? exact : travelOptions;
  }, [travelOptions, origin, destination]);

  const showingFallback = useMemo(() => {
    return !travelOptions.some(
      (opt) =>
        (opt.originCity.toLowerCase() === origin.toLowerCase() &&
          opt.destCity.toLowerCase() === destination.toLowerCase()) ||
        (opt.originCity.toLowerCase() === destination.toLowerCase() &&
          opt.destCity.toLowerCase() === origin.toLowerCase()),
    );
  }, [travelOptions, origin, destination]);

  const adjustedOptions = useMemo(
    () =>
      matchingOptions.map((opt) => {
        const optionRisk = showingFallback
          ? calculateInterStateCorridorRisk(opt.originCity, opt.destCity, incidents)
          : corridorRisk;
        const { adjustedScore, delta } = adjustModeSafetyScore(opt.safetyScore, opt.mode, optionRisk);
        return {
          opt,
          adjustedScore,
          delta,
          optionRisk,
        };
      }),
    [matchingOptions, showingFallback, incidents, corridorRisk],
  );

  const safestId = useMemo(() => {
    if (adjustedOptions.length === 0) return null;
    return [...adjustedOptions].sort((a, b) => b.adjustedScore - a.adjustedScore)[0].opt.id;
  }, [adjustedOptions]);

  const handleShouldITravel = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const res = await fetch('/api/travel-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin, destination }),
      });
      const data = (await res.json()) as TravelCheckResult & { error?: string };
      if (!res.ok) {
        setCheckError(data.error ?? 'Could not check live safety conditions.');
        return;
      }
      setAdvice(data);
    } catch {
      setCheckError('Network error while checking route safety.');
    } finally {
      setChecking(false);
    }
  };

  const handleSaveRoute = (mode: string) => {
    onSaveFavoriteRoute(origin, destination, mode);
    setSavedNotice(`Saved ${origin} → ${destination}`);
    window.setTimeout(() => setSavedNotice(null), 2000);
  };

  const allCityChoices = Array.from(
    new Set([...MAJOR_HUBS, ...NIGERIAN_STATES.map((s) => s.capital)]),
  );

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto px-4 py-4 sm:px-6 sm:py-5 space-y-5 pb-20 lg:pb-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Should I Travel? & Multi-Transport
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Compare Road, Air, Train, and Sea options with live corridor safety checks across Nigeria.
          </p>
        </div>

        {/* Corridor Selector + Should I Travel CTA */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>From</span>
              <select
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
              >
                {allCityChoices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>To</span>
              <select
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
              >
                {allCityChoices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              disabled={checking || origin === destination}
              onClick={() => void handleShouldITravel()}
              className="min-h-[46px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              {checking ? 'Checking Live Conditions…' : 'Should I Travel?'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <span>Popular:</span>
              {[
                ['Lagos', 'Abuja'],
                ['Lagos', 'Port Harcourt'],
                ['Abuja', 'Kaduna'],
                ['Lagos', 'Ibadan'],
                ['Port Harcourt', 'Bonny Island'],
              ].map(([a, b]) => (
                <button
                  key={`${a}-${b}`}
                  type="button"
                  onClick={() => {
                    setOrigin(a);
                    setDestination(b);
                  }}
                  className="font-semibold text-slate-700 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 underline-offset-2 hover:underline"
                >
                  {a} ↔ {b}
                </button>
              ))}
            </div>

            {savedNotice && <span className="text-emerald-600 font-semibold">{savedNotice}</span>}
          </div>
        </div>

        {/* Live Inter-State Corridor Safety Risk Index */}
        {origin !== destination && (
          <section
            className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${
              corridorRisk.riskLevel === 'high'
                ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900'
                : corridorRisk.riskLevel === 'moderate'
                  ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
                  : 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <span>Live Inter-State Safety Risk Index</span>
                  <span>·</span>
                  <span>{corridorRisk.distanceKm > 0 ? `~${Math.round(corridorRisk.distanceKm)} km corridor` : 'Nigeria corridor'}</span>
                  {corridorRisk.isNightTime && (
                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                      <Moon className="w-3.5 h-3.5" />
                      Night WAT (+{corridorRisk.nightPenalty} risk)
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white leading-tight">
                  {origin} ↔ {destination} ·{' '}
                  <span
                    className={
                      corridorRisk.riskLevel === 'high'
                        ? 'text-rose-600 dark:text-rose-400'
                        : corridorRisk.riskLevel === 'moderate'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }
                  >
                    {corridorRisk.riskLabel}
                  </span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {corridorRisk.summary}
                </p>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <div className="text-left sm:text-right">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Risk Index
                  </span>
                  <p className="text-3xl font-extrabold font-mono-tabular text-slate-900 dark:text-white leading-none">
                    {corridorRisk.riskIndex}
                    <span className="text-sm font-semibold text-slate-500">/100</span>
                  </p>
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                    Safety Score {corridorRisk.safetyScore}%
                  </p>
                </div>
                {onViewCorridorOnMap && (
                  <button
                    type="button"
                    onClick={() => onViewCorridorOnMap(origin, destination)}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MapIcon className="w-3.5 h-3.5" />
                    Route on Map
                  </button>
                )}
              </div>
            </div>

            {/* Risk Meter Bar */}
            <div className="space-y-1.5">
              <div className="h-2.5 rounded-full bg-white/80 dark:bg-slate-900/70 overflow-hidden border border-slate-200/70 dark:border-slate-700/70">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    corridorRisk.riskLevel === 'high'
                      ? 'bg-rose-600'
                      : corridorRisk.riskLevel === 'moderate'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${corridorRisk.riskIndex}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                <div className="flex flex-wrap items-center gap-3 font-semibold">
                  <span className="text-rose-600 dark:text-rose-400">
                    {corridorRisk.dangerCount} Danger
                  </span>
                  <span className="text-amber-600 dark:text-amber-400">
                    {corridorRisk.cautionCount} Caution
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {corridorRisk.safeCount} Clear
                  </span>
                  {corridorRisk.matchedHighwayName && (
                    <span className="text-slate-700 dark:text-slate-200">
                      Highway: {corridorRisk.matchedHighwayName}
                    </span>
                  )}
                </div>
                {corridorRisk.statesCrossed.length > 0 && (
                  <span className="truncate max-w-full">
                    States: {corridorRisk.statesCrossed.slice(0, 6).join(' → ')}
                  </span>
                )}
              </div>
            </div>

            {corridorRisk.categoryBreakdown.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                <span className="font-semibold text-slate-500 dark:text-slate-400">Breakdown:</span>
                {corridorRisk.categoryBreakdown.map((item) => (
                  <span
                    key={item.category}
                    className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/80 px-2 py-0.5 font-semibold tabular-nums"
                  >
                    {getCategoryLabel(item.category)}: {item.count}
                  </span>
                ))}
              </div>
            )}

            {corridorRisk.hits.length > 0 && (
              <div className="rounded-2xl bg-white/85 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                {corridorRisk.hits.slice(0, 4).map((hit) => (
                  <div key={hit.incident.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {hit.incident.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {getCategoryLabel(hit.incident.category)} · {hit.incident.city}, {hit.incident.state}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`text-[11px] font-bold uppercase ${
                          hit.incident.severity === 'danger'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {hit.incident.severity}
                      </span>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">
                        {hit.distanceFromCorridorKm} km off route
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* AI-Powered 24-Hour Interstate Highway Risk Forecast Chart */}
        <CorridorForecastChart
          isOffline={isOffline}
          onViewCorridorOnMap={onViewCorridorOnMap}
        />

        {/* Live Travel Check Verdict */}
        {checkError && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-4 text-sm text-rose-800 dark:text-rose-200">
            {checkError}
          </div>
        )}

        {advice && (
          <section
            className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${
              advice.verdict === 'Safe'
                ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900'
                : advice.verdict === 'Not Safe'
                  ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-900'
                  : 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {advice.verdict === 'Safe' ? (
                  <ShieldCheck className="w-7 h-7 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : advice.verdict === 'Not Safe' ? (
                  <ShieldAlert className="w-7 h-7 text-rose-600 dark:text-rose-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-7 h-7 text-amber-600 dark:text-amber-400 shrink-0" />
                )}
                <div>
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {advice.verdict} · Recommended: {advice.recommendedMode.toUpperCase()} · Best window:{' '}
                    {advice.bestDepartureWindow}
                  </p>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {advice.headline}
                  </h2>
                </div>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <span className="text-xs text-slate-500">Safety Score</span>
                <p className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {advice.safetyScore}/100
                </p>
              </div>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              {advice.advice}
            </p>

            {advice.riskFactors.length > 0 && (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
                {advice.riskFactors.map((rf, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1 w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
                    <span>{rf}</span>
                  </li>
                ))}
              </ul>
            )}

            {advice.sources.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                {advice.sources.slice(0, 5).map((s, idx) => (
                  <a
                    key={s.url}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {s.title || `Source ${idx + 1}`}
                  </a>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Transport Options Cards */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {showingFallback
                ? 'Major Nigerian Corridors (Road, Air, Train, Sea)'
                : `Transport Options: ${origin} ↔ ${destination}`}
            </h2>
            <span className="text-xs text-slate-500">External booking links only</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {adjustedOptions.map(({ opt, adjustedScore, delta, optionRisk }) => {
              const Icon = getModeIcon(opt.mode);
              const isSafest = opt.id === safestId && !showingFallback;
              const liveLevel =
                adjustedScore >= 72 ? 'safe' : adjustedScore >= 48 ? 'caution' : 'danger';
              const barColor =
                liveLevel === 'safe'
                  ? 'bg-emerald-500'
                  : liveLevel === 'caution'
                    ? 'bg-amber-500'
                    : 'bg-rose-500';

              return (
                <article
                  key={opt.id}
                  className={`rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 transition-shadow ${
                    isSafest
                      ? 'border-2 border-emerald-500 shadow-lg shadow-emerald-500/10'
                      : 'border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-slate-800 dark:text-slate-100" />
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {opt.mode.toUpperCase()} · {opt.originCity} ↔ {opt.destCity}
                          {isSafest ? ' · Safest Option' : ''}
                        </p>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                          {opt.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{opt.provider}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-extrabold font-mono-tabular text-slate-900 dark:text-white">
                        {adjustedScore}%
                      </span>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">
                        Risk {optionRisk.riskIndex}
                        {delta !== 0 ? ` (${delta > 0 ? '+' : ''}${delta})` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Safety Progress Bar */}
                  <div className="space-y-1">
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${adjustedScore}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {opt.advisory}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="text-slate-500">Duration</span>
                      <p className="font-bold text-slate-900 dark:text-white">{opt.durationLabel}</p>
                    </div>
                    <div>
                      <span className="text-slate-500">Typical Fare</span>
                      <p className="font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatNgn(opt.fareMinNgn)} – {formatNgn(opt.fareMaxNgn)}
                      </p>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-500">Schedule: </span>
                      <span className="text-slate-700 dark:text-slate-200">{opt.scheduleText}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <a
                      href={opt.bookingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[42px] rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      {opt.mode === 'air'
                        ? 'Book Flight'
                        : opt.mode === 'train'
                          ? 'View NRC Schedule'
                          : opt.mode === 'sea'
                            ? 'Check Ferry Info'
                            : 'View Operator'}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleSaveRoute(opt.mode)}
                      aria-label="Save favorite route"
                      className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Bookmark className="w-4 h-4" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
