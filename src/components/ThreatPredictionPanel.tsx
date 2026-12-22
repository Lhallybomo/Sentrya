import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Navigation,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

export interface ThreatForecastResult {
  summary: string;
  generatedForScope: string;
  generatedAt: string;
  sampleSize: number;
  cached?: boolean;
  peakRiskWindow: string;
  safestTravelWindow: string;
  confidenceNote: string;
  corridorForecasts: Array<{
    corridor: string;
    states: string[];
    riskLevel: 'high' | 'moderate' | 'low';
    predictedRiskScore: number;
    peakHoursWat: string;
    primaryThreats: string[];
    safestAlternative: string;
    historicalSignal: string;
  }>;
  timeWindowBreakdown: Array<{
    label: string;
    windowWat: string;
    riskLevel: 'high' | 'moderate' | 'low';
    riskScore: number;
    guidance: string;
  }>;
}

interface ThreatPredictionPanelProps {
  selectedState: string;
  isOffline: boolean;
  onInspectCorridor?: (originState: string, destState: string) => void;
}

const CACHE_PREFIX = 'sentrya_threat_forecast_v1:';

function loadCachedForecast(scope: string): ThreatForecastResult | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${scope.toLowerCase()}`);
    return raw ? (JSON.parse(raw) as ThreatForecastResult) : null;
  } catch {
    return null;
  }
}

function saveCachedForecast(scope: string, data: ThreatForecastResult): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${scope.toLowerCase()}`, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

function riskToneClasses(level: 'high' | 'moderate' | 'low') {
  if (level === 'high') {
    return {
      text: 'text-rose-700 dark:text-rose-300',
      bar: 'bg-rose-600',
      border: 'border-rose-200 dark:border-rose-900',
      bg: 'bg-rose-50/70 dark:bg-rose-950/30',
      label: 'High Risk',
    };
  }
  if (level === 'moderate') {
    return {
      text: 'text-amber-700 dark:text-amber-300',
      bar: 'bg-amber-500',
      border: 'border-amber-200 dark:border-amber-900',
      bg: 'bg-amber-50/70 dark:bg-amber-950/30',
      label: 'Moderate Risk',
    };
  }
  return {
    text: 'text-emerald-700 dark:text-emerald-300',
    bar: 'bg-emerald-600',
    border: 'border-emerald-200 dark:border-emerald-900',
    bg: 'bg-emerald-50/70 dark:bg-emerald-950/30',
    label: 'Lower Risk',
  };
}

export function ThreatPredictionPanel({
  selectedState,
  isOffline,
  onInspectCorridor,
}: ThreatPredictionPanelProps) {
  const scope = selectedState || 'All Nigeria';
  const [forecast, setForecast] = useState<ThreatForecastResult | null>(() =>
    loadCachedForecast(scope),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync cached forecast when user switches state scope
  useEffect(() => {
    setForecast(loadCachedForecast(scope));
    setError(null);
  }, [scope]);

  const runForecast = useCallback(
    async (force = false) => {
      if (isOffline) {
        setError('You are offline. Showing your last saved corridor forecast, if available.');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/threats/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ focusState: scope, force }),
        });
        const data = (await res.json()) as ThreatForecastResult & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Could not generate the threat forecast.');
        }
        setForecast(data);
        saveCachedForecast(scope, data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to run the community threat forecast right now.',
        );
      } finally {
        setLoading(false);
      }
    },
    [scope, isOffline],
  );

  return (
    <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              AI Threat Forecast
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Scope: {scope}
            {forecast ? (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span className="tabular-nums">{forecast.sampleSize} incident records</span>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span>
                  {forecast.cached ? 'Cached' : 'Updated'}{' '}
                  {new Date(forecast.generatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            ) : (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span>Forecasts high-risk Nigerian corridors & departure windows</span>
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          disabled={loading || isOffline}
          onClick={() => void runForecast(Boolean(forecast))}
          className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-orange-500 dark:hover:bg-orange-400 disabled:opacity-55 text-white dark:text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Analyzing Patterns…' : forecast ? 'Refresh Forecast' : 'Run Threat Forecast'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!forecast && !loading && !error && (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Predict corridor risks before you travel
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Analyzes active and historical community incident reports across Nigerian states to rank high-risk corridors, pinpoint peak danger hours (WAT), and suggest safer travel windows.
            </p>
          </div>
          <button
            type="button"
            disabled={isOffline}
            onClick={() => void runForecast(false)}
            className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-55 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
          >
            Generate Forecast
          </button>
        </div>
      )}

      {loading && !forecast && (
        <div className="py-8 text-center space-y-2">
          <RefreshCw className="w-6 h-6 mx-auto animate-spin text-orange-500" />
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Analyzing historical incident patterns across {scope}…
          </p>
        </div>
      )}

      {forecast && (
        <div className="space-y-5">
          {/* Summary + Optimal Windows */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-1 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Analyst Summary
              </p>
              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                {forecast.summary}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                {forecast.confidenceNote}
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/25 p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Peak Risk Window</span>
              </div>
              <p className="font-display text-xl font-extrabold font-mono-tabular text-rose-900 dark:text-rose-100">
                {forecast.peakRiskWindow}
              </p>
              <p className="text-xs text-rose-800/85 dark:text-rose-200/80">
                Avoid non-essential inter-state road departures during this window.
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Safest Travel Window</span>
              </div>
              <p className="font-display text-xl font-extrabold font-mono-tabular text-emerald-900 dark:text-emerald-100">
                {forecast.safestTravelWindow}
              </p>
              <p className="text-xs text-emerald-800/85 dark:text-emerald-200/80">
                Best visibility, traffic flow, and active patrol coverage across corridors.
              </p>
            </div>
          </div>

          {/* 4-Window WAT Time Breakdown */}
          {forecast.timeWindowBreakdown.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                <Clock className="w-3.5 h-3.5 text-orange-500" />
                <span>Travel-Time Risk Forecast (WAT)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {forecast.timeWindowBreakdown.map((win) => {
                  const tone = riskToneClasses(win.riskLevel);
                  return (
                    <div
                      key={`${win.label}-${win.windowWat}`}
                      className={`rounded-2xl border ${tone.border} ${tone.bg} p-3.5 space-y-2`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {win.label}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-slate-600 dark:text-slate-400">
                            {win.windowWat}
                          </p>
                        </div>
                        <span className={`text-xs font-extrabold font-mono-tabular shrink-0 ${tone.text}`}>
                          {win.riskScore}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${tone.bar}`}
                          style={{ width: `${win.riskScore}%` }}
                        />
                      </div>
                      <p className={`text-[11px] font-semibold ${tone.text}`}>{tone.label}</p>
                      <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                        {win.guidance}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Ranked High-Risk Corridors */}
          {forecast.corridorForecasts.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Forecasted High-Risk Corridors
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                {forecast.corridorForecasts.map((item) => {
                  const tone = riskToneClasses(item.riskLevel);
                  const canRoute = item.states.length >= 2 && Boolean(onInspectCorridor);
                  return (
                    <div
                      key={item.corridor}
                      className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {item.corridor}
                          </h3>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {item.states.join(' · ')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Peak: <span className="font-mono-tabular font-semibold">{item.peakHoursWat}</span>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span>{item.primaryThreats.join(', ')}</span>
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Signal: {item.historicalSignal}
                        </p>
                        <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                          Safer option: {item.safestAlternative}
                        </p>
                      </div>

                      <div className="flex items-center md:flex-col md:items-end justify-between gap-2 shrink-0 md:min-w-[150px]">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-semibold ${tone.text}`}>{tone.label}</span>
                          <span className={`text-base font-extrabold font-mono-tabular ${tone.text}`}>
                            {item.predictedRiskScore}/100
                          </span>
                        </div>
                        <div className="w-28 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${tone.bar}`}
                            style={{ width: `${item.predictedRiskScore}%` }}
                          />
                        </div>
                        {canRoute && (
                          <button
                            type="button"
                            onClick={() => onInspectCorridor?.(item.states[0], item.states[item.states.length - 1])}
                            className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Navigation className="w-3.5 h-3.5" />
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
        </div>
      )}
    </section>
  );
}
