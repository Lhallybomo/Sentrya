import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Clock, Map as MapIcon, RefreshCw, Sparkles } from 'lucide-react';

interface HighwayMeta {
  id: 'lagos-ibadan' | 'abuja-kaduna' | 'east-west' | 'benin-ore';
  name: string;
  corridor: string;
  peakWindowWat: string;
  safestWindowWat: string;
  peakRiskScore: number;
  avgRiskScore: number;
  recommendedMode: string;
  driverTip: string;
  incidentCount: number;
}

interface HourlyPoint {
  hourWat: string;
  lagosIbadan: number;
  abujaKaduna: number;
  eastWest: number;
  beninOre: number;
}

interface HighwayForecastResponse {
  summary: string;
  generatedAt: string;
  sampleSize: number;
  cached?: boolean;
  highways: HighwayMeta[];
  hourlyPoints: HourlyPoint[];
}

interface CorridorForecastChartProps {
  isOffline?: boolean;
  onViewCorridorOnMap?: (origin: string, destination: string) => void;
}

const CACHE_KEY = 'sentrya_highway_forecast_v1';

const SERIES_CONFIG = [
  {
    id: 'abuja-kaduna' as const,
    dataKey: 'abujaKaduna' as const,
    label: 'Abuja–Kaduna',
    color: '#e11d48',
    origin: 'Abuja',
    destination: 'Kaduna',
  },
  {
    id: 'lagos-ibadan' as const,
    dataKey: 'lagosIbadan' as const,
    label: 'Lagos–Ibadan',
    color: '#f59e0b',
    origin: 'Lagos',
    destination: 'Ibadan',
  },
  {
    id: 'east-west' as const,
    dataKey: 'eastWest' as const,
    label: 'East–West (PH–Warri)',
    color: '#2563eb',
    origin: 'Port Harcourt',
    destination: 'Warri',
  },
  {
    id: 'benin-ore' as const,
    dataKey: 'beninOre' as const,
    label: 'Benin–Ore–Lagos',
    color: '#10b981',
    origin: 'Lagos',
    destination: 'Benin City',
  },
] as const;

function loadCached(): HighwayForecastResponse | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as HighwayForecastResponse) : null;
  } catch {
    return null;
  }
}

function getCurrentWatSlot(): string {
  const now = new Date();
  const watHour = (now.getUTCHours() + 1) % 24;
  const rounded = Math.floor(watHour / 2) * 2;
  return `${String(rounded).padStart(2, '0')}:00`;
}

export function CorridorForecastChart({
  isOffline = false,
  onViewCorridorOnMap,
}: CorridorForecastChartProps) {
  const [forecast, setForecast] = useState<HighwayForecastResponse | null>(() => loadCached());
  const [selectedHighway, setSelectedHighway] = useState<'all' | HighwayMeta['id']>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentWatSlot = useMemo(() => getCurrentWatSlot(), []);

  const offlineNow =
    isOffline || (typeof navigator !== 'undefined' ? !navigator.onLine : false);

  const runForecast = useCallback(
    async (force = false) => {
      if (offlineNow) {
        setError('Offline mode — showing your last saved interstate highway forecast.');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/threats/highway-forecast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force }),
        });
        const data = (await res.json()) as HighwayForecastResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Could not generate highway forecast chart.');
        }
        setForecast(data);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(data));
        } catch {
          // ignore storage quota errors
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load the highway risk forecast right now.',
        );
      } finally {
        setLoading(false);
      }
    },
    [offlineNow],
  );

  // Clear stale offline notice if user reconnects
  useEffect(() => {
    if (!offlineNow && error?.startsWith('Offline mode')) {
      setError(null);
    }
  }, [offlineNow, error]);

  const visibleSeries = useMemo(
    () =>
      selectedHighway === 'all'
        ? SERIES_CONFIG
        : SERIES_CONFIG.filter((s) => s.id === selectedHighway),
    [selectedHighway],
  );

  return (
    <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              AI Highway Risk Forecast by Time of Day
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            24-hour WAT predictions across Nigerian interstate highways
            {forecast ? (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span className="tabular-nums">{forecast.sampleSize} records</span>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span>
                  {forecast.cached ? 'Cached' : 'Updated'}{' '}
                  {new Date(forecast.generatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            ) : null}
          </p>
        </div>

        <button
          type="button"
          disabled={loading || offlineNow}
          onClick={() => void runForecast(Boolean(forecast))}
          className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-orange-500 dark:hover:bg-orange-400 disabled:opacity-55 text-white dark:text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Forecasting…' : forecast ? 'Refresh Chart' : 'Generate Forecast Chart'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!forecast && !loading && !error && (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Spot peak danger hours before setting out
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Generate an interactive 24-hour risk curve comparing Lagos–Ibadan, Abuja–Kaduna, East–West (PH–Warri), and Benin–Ore–Lagos highways using live community incident data.
            </p>
          </div>
          <button
            type="button"
            disabled={offlineNow}
            onClick={() => void runForecast(false)}
            className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-55 text-white text-xs font-bold whitespace-nowrap shrink-0"
          >
            Run AI Forecast
          </button>
        </div>
      )}

      {loading && !forecast && (
        <div className="py-10 text-center space-y-2">
          <RefreshCw className="w-6 h-6 mx-auto animate-spin text-orange-500" />
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Forecasting 24-hour risk curves across 4 Nigerian interstate highways…
          </p>
        </div>
      )}

      {forecast && (
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {forecast.summary}
          </p>

          {/* Highway Filter Controls */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter highway series">
            <button
              type="button"
              onClick={() => setSelectedHighway('all')}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedHighway === 'all'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              All Highways
            </button>
            {SERIES_CONFIG.map((s) => {
              const active = selectedHighway === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedHighway(active ? 'all' : s.id)}
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap border ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>

          {/* 24-Hour WAT Responsive Area Chart */}
          <div className="h-[260px] sm:h-[300px] w-full rounded-2xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2 sm:p-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={forecast.hourlyPoints}
                margin={{ top: 14, right: 12, left: -18, bottom: 4 }}
              >
                <defs>
                  {SERIES_CONFIG.map((s) => (
                    <linearGradient key={s.id} id={`grad-${s.id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={s.color} stopOpacity={selectedHighway === s.id ? 0.34 : 0.14} />
                      <stop offset="95%" stopColor={s.color} stopOpacity={0.01} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                <XAxis
                  dataKey="hourWat"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.3)' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine
                  x={currentWatSlot}
                  stroke="#f97316"
                  strokeDasharray="4 4"
                  label={{
                    value: `Now (${currentWatSlot})`,
                    position: 'top',
                    fill: '#ea580c',
                    fontSize: 10,
                    fontWeight: 700,
                  }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '14px',
                    border: '1px solid rgba(148,163,184,0.28)',
                    backgroundColor: 'rgba(15,23,42,0.95)',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                  labelStyle={{ fontWeight: 700, marginBottom: '4px', color: '#fb923c' }}
                  formatter={(value, name) => [`${String(value)}/100 Risk`, String(name)]}
                  labelFormatter={(label) => `${String(label)} WAT`}
                />
                {visibleSeries.map((s) => (
                  <Area
                    key={s.id}
                    type="monotone"
                    dataKey={s.dataKey}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={selectedHighway === s.id ? 3 : 2.2}
                    fill={`url(#grad-${s.id})`}
                    activeDot={{ r: 5 }}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-orange-500" />
              Orange dashed line marks current Nigeria time ({currentWatSlot} WAT)
            </span>
            <span>Risk scale: 0–34 Low · 35–64 Moderate · 65–100 High</span>
          </div>

          {/* 4 Highway Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {forecast.highways.map((hw) => {
              const meta = SERIES_CONFIG.find((s) => s.id === hw.id);
              const isSelected = selectedHighway === hw.id;
              return (
                <div
                  key={hw.id}
                  onClick={() => setSelectedHighway(isSelected ? 'all' : hw.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedHighway(isSelected ? 'all' : hw.id);
                    }
                  }}
                  className={`text-left rounded-2xl border p-4 space-y-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-slate-800/80'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: meta?.color ?? '#64748b' }}
                          aria-hidden="true"
                        />
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {hw.name}
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-4">
                        {hw.corridor} · {hw.incidentCount} report{hw.incidentCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-sm font-extrabold font-mono-tabular ${
                          hw.peakRiskScore >= 70
                            ? 'text-rose-600 dark:text-rose-400'
                            : hw.peakRiskScore >= 45
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        Peak {hw.peakRiskScore}
                      </p>
                      <p className="text-[10px] font-mono-tabular text-slate-500">
                        Avg {hw.avgRiskScore}/100
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] pl-4">
                    <span className="text-rose-700 dark:text-rose-300 font-semibold">
                      Peak: {hw.peakWindowWat}
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                      Safest: {hw.safestWindowWat}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 pl-4 leading-snug">
                    {hw.driverTip}
                  </p>

                  <div className="flex items-center justify-between gap-2 pl-4 pt-1">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Mode: {hw.recommendedMode}
                    </span>
                    {onViewCorridorOnMap && meta && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onViewCorridorOnMap(meta.origin, meta.destination);
                        }}
                        className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <MapIcon className="w-3 h-3" />
                        Route on Map
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
