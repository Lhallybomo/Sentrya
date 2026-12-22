import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  MapPin,
  Navigation,
  Share2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { SentryaLogo } from './SentryaLogo';
import type { TripCheckinRecord } from '../types';
import { findStateByName } from '../lib/nigeria';

interface TripCheckinModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName?: string;
  selectedState: string;
  userCoords: { lat: number; lng: number } | null;
  activeCheckin: TripCheckinRecord | null;
  onCheckinChange: (checkin: TripCheckinRecord | null) => void;
  authToken?: string | null;
  onNotify: (message: string, tone?: 'info' | 'warning' | 'success') => void;
  tripMonitor?: {
    enabled: boolean;
    status: 'idle' | 'watching' | 'alert';
    lastDeviationKm: number;
    stoppedSeconds: number;
    deviationKm: number;
    stopAlertMinutes: number;
    onToggle: (next: boolean) => void;
    onSimulateDeviation: () => void;
    onSimulateLongStop: () => void;
  };
}

const MODE_OPTIONS = [
  { id: 'road', label: 'Road' },
  { id: 'ride', label: 'Ride' },
  { id: 'air', label: 'Air' },
  { id: 'train', label: 'Train' },
  { id: 'sea', label: 'Sea' },
] as const;

export function TripCheckinModal({
  isOpen,
  onClose,
  userName,
  selectedState,
  userCoords,
  activeCheckin,
  onCheckinChange,
  authToken,
  onNotify,
  tripMonitor,
}: TripCheckinModalProps) {
  const defaultState = selectedState === 'All Nigeria' ? 'Lagos' : selectedState;
  const [travelerName, setTravelerName] = useState(userName || '');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [originLabel, setOriginLabel] = useState(defaultState);
  const [destLabel, setDestLabel] = useState(defaultState === 'Abuja (FCT)' ? 'Kaduna' : 'Abuja (FCT)');
  const [transportMode, setTransportMode] = useState<'road' | 'air' | 'train' | 'sea' | 'ride'>('road');
  const [expectedMinutes, setExpectedMinutes] = useState('90');
  const [noteInput, setNoteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (userName && !travelerName) setTravelerName(userName);
  }, [userName, travelerName]);

  useEffect(() => {
    if (selectedState && selectedState !== 'All Nigeria') {
      setOriginLabel(selectedState);
    }
  }, [selectedState]);

  if (!isOpen) return null;

  const shareUrl = activeCheckin
    ? `${window.location.origin}/track/${activeCheckin.shareToken}`
    : '';

  const whatsappHref = activeCheckin
    ? `https://wa.me/${activeCheckin.contactPhone.replace(/[^\d]/g, '')}?text=${encodeURIComponent(
        `Track my Sentrya trip live from ${activeCheckin.originLabel} to ${activeCheckin.destLabel}: ${shareUrl}`,
      )}`
    : '#';

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const st = findStateByName(originLabel);
      const lat = userCoords?.lat ?? st?.lat ?? 6.5244;
      const lng = userCoords?.lng ?? st?.lng ?? 3.3792;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const res = await fetch('/api/checkins', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          travelerName: travelerName.trim(),
          contactName: contactName.trim(),
          contactPhone: contactPhone.trim(),
          originLabel: originLabel.trim(),
          destLabel: destLabel.trim(),
          transportMode,
          expectedMinutes: Math.max(10, Math.min(1440, Number(expectedMinutes) || 90)),
          lat,
          lng,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start trip check-in.');
      onCheckinChange(data.checkin);
      localStorage.setItem('sentrya_active_checkin_token', data.checkin.shareToken);
      onNotify('Live trip check-in started. Share your tracking link with family.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start check-in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePing(status: 'active' | 'sos') {
    if (!activeCheckin) return;
    setSubmitting(true);
    setError(null);
    try {
      let lat = userCoords?.lat ?? activeCheckin.lastLat;
      let lng = userCoords?.lng ?? activeCheckin.lastLng;
      if (navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000 }),
          );
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
        } catch {
          // Keep existing coordinates if geolocation times out
        }
      }

      const res = await fetch(`/api/checkins/${activeCheckin.shareToken}/ping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat,
          lng,
          status,
          note: noteInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update trip status.');
      onCheckinChange(data.checkin);
      setNoteInput('');
      onNotify(
        status === 'sos'
          ? 'SOS status pushed to your live tracking link.'
          : 'Safe check-in location updated.',
        status === 'sos' ? 'warning' : 'success',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEndTrip() {
    if (!activeCheckin) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/checkins/${activeCheckin.shareToken}/end`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not close check-in.');
      onCheckinChange(data.checkin);
      localStorage.removeItem('sentrya_active_checkin_token');
      onNotify('Marked arrived safely. Family link updated.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to finish trip.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onNotify('Tracking link copied to clipboard.', 'success');
    } catch {
      onNotify('Copy failed — please highlight and copy the link manually.', 'warning');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Share2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Family Trip Check-In
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Share a live tracking link with loved ones
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close check-in dialog"
            className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {activeCheckin ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {activeCheckin.originLabel} → {activeCheckin.destLabel}
                  </p>
                  <span
                    className={`text-xs font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 ${
                      activeCheckin.status === 'sos'
                        ? 'text-rose-600 dark:text-rose-400'
                        : activeCheckin.status === 'safe_arrived'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {activeCheckin.status === 'sos'
                      ? 'SOS Active'
                      : activeCheckin.status === 'safe_arrived'
                        ? 'Arrived Safely'
                        : 'Live · En Route'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Contact: {activeCheckin.contactName} · {activeCheckin.contactPhone} ·{' '}
                  {activeCheckin.transportMode.toUpperCase()}
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300 pt-1">
                  {activeCheckin.lastNote}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-slate-400">
                  Last ping: {new Date(activeCheckin.lastPingAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {activeCheckin.lastLat.toFixed(4)}, {activeCheckin.lastLng.toFixed(4)}
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Shareable Tracking Link
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2.5 text-xs font-semibold whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Send via WhatsApp
                  </a>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    Preview
                  </a>
                </div>
              </div>

              {activeCheckin.status !== 'safe_arrived' && tripMonitor && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Smart Trip Monitor
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        Deviation: {tripMonitor.lastDeviationKm.toFixed(1)}/{tripMonitor.deviationKm} km · Stop: {Math.floor(tripMonitor.stoppedSeconds / 60)}m/{tripMonitor.stopAlertMinutes}m
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => tripMonitor.onToggle(!tripMonitor.enabled)}
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 ${
                        tripMonitor.enabled
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {tripMonitor.enabled ? 'Watching' : 'Enable'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={tripMonitor.onSimulateDeviation}
                      className="rounded-lg border border-amber-300 dark:border-amber-800 bg-white/80 dark:bg-slate-900/70 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 whitespace-nowrap"
                    >
                      Test Route Deviation
                    </button>
                    <button
                      type="button"
                      onClick={tripMonitor.onSimulateLongStop}
                      className="rounded-lg border border-amber-300 dark:border-amber-800 bg-white/80 dark:bg-slate-900/70 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 whitespace-nowrap"
                    >
                      Test Long Stop
                    </button>
                  </div>
                </div>
              )}

              {activeCheckin.status !== 'safe_arrived' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Optional quick note (e.g. Passed Benin bypass, fuel stop)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handlePing('active')}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 px-2 py-2.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Ping Safe
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handlePing('sos')}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-2 py-2.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Push SOS
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleEndTrip}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-2 py-2.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Arrived
                    </button>
                  </div>
                </div>
              )}

              {activeCheckin.status === 'safe_arrived' && (
                <button
                  type="button"
                  onClick={() => onCheckinChange(null)}
                  className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-sm font-semibold"
                >
                  Start a New Trip Check-In
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={handleStart} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Your Name
                  </label>
                  <input
                    required
                    value={travelerName}
                    onChange={(e) => setTravelerName(e.target.value)}
                    placeholder="e.g. Chinedu Okafor"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Travel Mode
                  </label>
                  <select
                    value={transportMode}
                    onChange={(e) =>
                      setTransportMode(e.target.value as 'road' | 'air' | 'train' | 'sea' | 'ride')
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {MODE_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Emergency Contact Name
                  </label>
                  <input
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="e.g. Ada (Sister)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Contact Phone (WhatsApp)
                  </label>
                  <input
                    required
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+234 803 000 0000"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    From
                  </label>
                  <input
                    required
                    value={originLabel}
                    onChange={(e) => setOriginLabel(e.target.value)}
                    placeholder="Origin city or park"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    To
                  </label>
                  <input
                    required
                    value={destLabel}
                    onChange={(e) => setDestLabel(e.target.value)}
                    placeholder="Destination city"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Expected Duration (minutes)
                </label>
                <input
                  type="number"
                  min={10}
                  max={1440}
                  value={expectedMinutes}
                  onChange={(e) => setExpectedMinutes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white py-3 text-sm font-bold"
              >
                {submitting ? 'Creating Shareable Link…' : 'Start Live Trip Check-In'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function PublicTripTracker({ token }: { token: string }) {
  const [checkin, setCheckin] = useState<TripCheckinRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`/api/checkins/${token}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Trip link not found.');
        if (active) setCheckin(data.checkin);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load trip.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const es = new EventSource('/api/events');
    es.addEventListener('checkin_updated', (ev) => {
      try {
        const updated = JSON.parse((ev as MessageEvent).data) as TripCheckinRecord;
        if (updated.shareToken === token) {
          setCheckin(updated);
        }
      } catch {
        // Ignore malformed event
      }
    });

    return () => {
      active = false;
      es.close();
    };
  }, [token]);

  const mapsLink = checkin
    ? `https://www.google.com/maps/search/?api=1&query=${checkin.lastLat},${checkin.lastLng}`
    : '#';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <SentryaLogo size="xs" />
            <span className="text-xs font-bold tracking-tight text-slate-600 dark:text-slate-300 whitespace-nowrap">
              Live Trip
            </span>
          </div>
          <a
            href="/"
            className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
          >
            Open App
          </a>
        </div>

        {loading ? (
          <p className="text-sm text-slate-500 py-8 text-center">Loading live trip status…</p>
        ) : error || !checkin ? (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 p-4 text-center space-y-2">
            <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">
              {error || 'Trip link not found.'}
            </p>
            <a
              href="/"
              className="inline-block text-xs font-semibold text-slate-700 dark:text-slate-300 underline"
            >
              Return to Sentrya
            </a>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              className={`rounded-2xl p-4 border ${
                checkin.status === 'sos'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800'
                  : checkin.status === 'safe_arrived'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
              }`}
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                {checkin.status === 'sos'
                  ? 'SOS Alert Triggered'
                  : checkin.status === 'safe_arrived'
                    ? 'Arrived Safely'
                    : 'Active Check-In'}
              </p>
              <h1 className="text-lg font-extrabold mt-1">
                {checkin.travelerName}
              </h1>
              <p className="text-sm text-slate-700 dark:text-slate-200 mt-0.5">
                {checkin.originLabel} → {checkin.destLabel}
              </p>
            </div>

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <p className="text-sm text-slate-800 dark:text-slate-200">{checkin.lastNote}</p>
              <p className="font-mono tabular-nums">
                Last check-in: {new Date(checkin.lastPingAt).toLocaleString()}
              </p>
              <p>
                Mode: {checkin.transportMode.toUpperCase()} · ETA ~{checkin.expectedMinutes} min · Emergency contact: {checkin.contactName}
              </p>
            </div>

            <a
              href={mapsLink}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 py-3 text-sm font-bold"
            >
              <MapPin className="h-4 w-4" />
              View Last Location on Map
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
