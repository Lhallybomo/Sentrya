import { useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CloudOff,
  FileKey2,
  PhoneCall,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wifi,
} from 'lucide-react';
import type { AlertCacheMeta, IncidentRecord } from '../types';
import { SentryaLogo } from './SentryaLogo';
import { AuditDecryptPanel } from './AuditDecryptModal';
import { PWAInstallButton } from './PWAInstallButton';
import { getPlatformCapabilities } from '../lib/platform';
import { MAJOR_HIGHWAYS, formatNgn } from '../lib/nigeria';

const WATCHTOWER_HERO = '/src/assets/images/sentrya_watchtower_hero_1797926764948.jpg';

interface PlansAndOfflineViewProps {
  incidents: IncidentRecord[];
  cacheMeta: AlertCacheMeta | null;
  isOffline: boolean;
  authToken: string | null;
  userName?: string;
  userEmail?: string;
  onNotify: (message: string, tone?: 'info' | 'warning' | 'success') => void;
  onReplayIntro?: () => void;
  onReplayAuditTrail?: (trail: Array<{ lat: number; lng: number; timestamp: number }>, label: string) => void;
}

const EMERGENCY_CONTACTS = [
  { label: 'National Emergency Hotline', number: '112', scope: 'All 36 states & FCT' },
  { label: 'FRSC Road Safety Rescue', number: '122', scope: 'Highways & crashes' },
  { label: 'NEMA Disaster Response', number: '0800-2255-6362', scope: 'Floods & emergencies' },
  { label: 'Nigeria Police Force (NPF)', number: '0803-200-3913', scope: 'Security threats' },
];

export function PlansAndOfflineView({
  incidents,
  cacheMeta,
  isOffline,
  authToken,
  userName,
  userEmail,
  onNotify,
  onReplayIntro,
  onReplayAuditTrail,
}: PlansAndOfflineViewProps) {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [selectedTier, setSelectedTier] = useState<'pro' | 'b2b'>('pro');
  const [name, setName] = useState(userName || '');
  const [email, setEmail] = useState(userEmail || '');
  const [company, setCompany] = useState('');
  const [fleetSize, setFleetSize] = useState('10–50 vehicles');
  const [submitting, setSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  const proPrice = billingCycle === 'annual' ? 2800 : 3500;
  const b2bPrice = billingCycle === 'annual' ? 200000 : 250000;

  const statesCached = new Set(incidents.map((i) => i.state)).size;
  const readinessPct = Math.min(100, Math.round((statesCached / 25) * 100));
  const ringR = 26;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc - (readinessPct / 100) * ringCirc;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setSubmittedMessage(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
      const res = await fetch('/api/plans/inquire', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          company: company.trim(),
          planTier: selectedTier,
          billingCycle,
          fleetSize: selectedTier === 'b2b' ? fleetSize : '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit request.');
      setSubmittedMessage(
        selectedTier === 'b2b'
          ? 'Corporate request saved. Our enterprise team will reach out within 24 hours.'
          : 'You are on the Sentrya Pro priority list. We will email activation details shortly.',
      );
      onNotify('Plan request saved successfully.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Submission failed.', 'warning');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 pb-20 space-y-6">
      {/* Cinematic Watchtower Banner + Live Offline Readiness Ring */}
      <section className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800">
        <img
          src={WATCHTOWER_HERO}
          alt="Illuminated Nigerian highway bridge at twilight"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/80 to-slate-950/45" />

        <div className="relative z-10 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl space-y-2.5">
            <p className="text-xs font-mono-tabular text-amber-300">
              Sentrya Plans · Offline Watchtower
            </p>
            <h1
              className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Safety intelligence built to stay online when highways lose signal
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Upgrade personal protection with instant alerts or connect your fleet and staff to Sentrya corridor intelligence.
            </p>
          </div>

          {/* Live Offline Readiness Ring */}
          <div className="flex items-center gap-4 rounded-2xl bg-slate-950/75 backdrop-blur-md border border-white/10 p-4 shrink-0">
            <div className="relative w-16 h-16 shrink-0">
              <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-90">
                <circle
                  cx="32"
                  cy="32"
                  r={ringR}
                  fill="none"
                  stroke="rgba(148,163,184,0.22)"
                  strokeWidth="5"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={ringR}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-xs font-bold font-mono-tabular text-white">
                {statesCached}
              </span>
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-white inline-flex items-center gap-1.5">
                {isOffline ? (
                  <CloudOff className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                )}
                {isOffline ? 'Reading Device Cache' : 'Offline Cache Synced'}
              </p>
              <p className="text-slate-300 tabular-nums">
                {incidents.length} reports · {MAJOR_HIGHWAYS.length} corridors
              </p>
              <p className="text-slate-400 tabular-nums">
                {statesCached} states ready offline
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing Header + Billing Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            Choose your level of protection
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Free nationwide hazard access stays open to every Nigerian traveler.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
              billingCycle === 'monthly'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('annual')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
              billingCycle === 'annual'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Annual · Save 20%
          </button>
        </div>
      </div>

      {/* 3-Column Pricing Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Free Tier */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Free Traveler</h3>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Included
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-3xl font-extrabold font-mono-tabular text-slate-900 dark:text-white">
                ₦0
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">/forever</span>
            </div>
            <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              {[
                'Nationwide hazard map & 6-zone index',
                '3 route options with night caution',
                'Multi-transport & safe hotel finder',
                'Voice-phrase SOS & offline emergency numbers',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-6 text-center py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
            Active on this device
          </p>
        </div>

        {/* Sentrya Pro */}
        <div
          className={`rounded-3xl border p-6 flex flex-col justify-between transition-colors ${
            selectedTier === 'pro'
              ? 'border-emerald-500 bg-emerald-50/35 dark:bg-emerald-950/20'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Sentrya Pro</h3>
              </div>
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                Personal
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-3xl font-extrabold font-mono-tabular text-slate-900 dark:text-white">
                {formatNgn(proPrice)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">/month</span>
            </div>
            <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
              {[
                'Instant SMS & WhatsApp corridor alerts',
                'Unlimited family live trip check-in links',
                'Priority “Should I Travel?” safety briefs',
                'Extended offline corridor & hotel packs',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setSelectedTier('pro')}
            className={`mt-6 w-full min-h-[44px] rounded-xl text-sm font-bold transition-colors ${
              selectedTier === 'pro'
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {selectedTier === 'pro' ? 'Selected: Sentrya Pro' : 'Choose Sentrya Pro'}
          </button>
        </div>

        {/* Corporate & Fleet B2B */}
        <div
          className={`rounded-3xl border p-6 flex flex-col justify-between transition-colors ${
            selectedTier === 'b2b'
              ? 'border-slate-900 dark:border-amber-400 bg-slate-50 dark:bg-slate-800/45'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-slate-900 dark:text-amber-400" />
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Fleet & B2B
                </h3>
              </div>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Logistics · NGO
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-3xl font-extrabold font-mono-tabular text-slate-900 dark:text-white">
                {formatNgn(b2bPrice)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">/month</span>
            </div>
            <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
              {[
                'Multi-state corridor risk API & webhooks',
                'Fleet & staff trip deviation dashboard',
                'Verified incident moderation SLA',
                'Executive escort & vetted ride access',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setSelectedTier('b2b')}
            className={`mt-6 w-full min-h-[44px] rounded-xl text-sm font-bold transition-colors ${
              selectedTier === 'b2b'
                ? 'bg-slate-900 dark:bg-amber-400 text-white dark:text-slate-950'
                : 'border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {selectedTier === 'b2b' ? 'Selected: Fleet & B2B' : 'Request Corporate Access'}
          </button>
        </div>
      </div>

      {/* Persisted Inquiry Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {selectedTier === 'b2b' ? 'Request B2B Fleet Demo' : 'Join Sentrya Pro Early Access'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Billing cycle: {billingCycle === 'annual' ? 'Annual (20% off)' : 'Monthly'}
              {cacheMeta?.lastSyncedAt
                ? ` · Last live sync ${new Date(cacheMeta.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : ''}
            </p>
          </div>
        </div>

        {submittedMessage && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {submittedMessage}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full name"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
          />
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Work or personal email"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
          />
          {selectedTier === 'b2b' && (
            <>
              <input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Company or organization"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
              />
              <select
                value={fleetSize}
                onChange={(e) => setFleetSize(e.target.value)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
              >
                <option>1–10 vehicles</option>
                <option>10–50 vehicles</option>
                <option>50–200 vehicles</option>
                <option>200+ vehicles</option>
              </select>
            </>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white px-5 py-2.5 text-sm font-bold whitespace-nowrap"
        >
          {submitting
            ? 'Submitting…'
            : selectedTier === 'b2b'
              ? 'Submit Corporate Inquiry'
              : 'Reserve Sentrya Pro'}
        </button>
      </form>

      {/* Offline Emergency Directory & Cached Corridors */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
            Offline Emergency Speed-Dial & Cached Corridors
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Works even without data on low-signal Nigerian highway stretches.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {EMERGENCY_CONTACTS.map((c) => (
            <a
              key={c.number}
              href={`tel:${c.number.replace(/[^0-9]/g, '')}`}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-emerald-500 transition-colors space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {c.scope}
                </span>
                <PhoneCall className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{c.label}</p>
              <p className="text-base font-extrabold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                {c.number}
              </p>
            </a>
          ))}
        </div>

        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {MAJOR_HIGHWAYS.map((hw) => {
            const matching = incidents.filter(
              (inc) =>
                hw.corridor.toLowerCase().includes(inc.state.toLowerCase()) ||
                hw.name.toLowerCase().includes(inc.state.toLowerCase()),
            );
            const dangerCount = matching.filter((m) => m.severity === 'danger').length;
            const statusLabel =
              dangerCount > 0
                ? 'Caution · Active Danger Reports'
                : matching.length > 0
                  ? 'Advisory · Verify Live'
                  : 'Normal Daylight Ops';
            return (
              <div
                key={hw.id}
                className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className={`h-4 w-4 shrink-0 ${
                        dangerCount > 0
                          ? 'text-rose-500'
                          : matching.length > 0
                            ? 'text-amber-500'
                            : 'text-emerald-500'
                      }`}
                    />
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {hw.name}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 pl-6">
                    {hw.corridor} · Prefer 06:30–16:00 WAT departure
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold pl-6 sm:pl-0 whitespace-nowrap shrink-0 tabular-nums ${
                    dangerCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : matching.length > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {statusLabel} ({matching.length})
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Encrypted Emergency Audit Reader & Map Replay */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FileKey2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Encrypted Emergency Audit Reader</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload any exported <span className="font-mono">sentrya-encrypted-audit-*.json</span> file to decrypt locally, inspect emergency events, and replay the GPS trail on the map.
            </p>
          </div>
        </div>
        <AuditDecryptPanel
          onReplayOnMap={(trail, label) => {
            if (onReplayAuditTrail) {
              onReplayAuditTrail(trail, label);
            } else {
              onNotify(`Unlocked ${trail.length} GPS point(s) from ${label}.`, 'success');
            }
          }}
        />
      </section>

      {/* PWA Capabilities & Honest Browser Limitations */}
      {(() => {
        const caps = getPlatformCapabilities();
        const items = [
          {
            label: 'Offline App Shell & Cached Alerts',
            supported: caps.serviceWorker,
            note: 'Service worker caches core UI and last fetched safety data for low-signal roads.',
          },
          {
            label: 'Foreground GPS & Encrypted Local Audit',
            supported: caps.geolocation && caps.webCrypto,
            note: 'Works while Sentrya is open with screen awake; OS suspends GPS when closed.',
          },
          {
            label: 'One-Tap Emergency Calls & SMS Composer',
            supported: caps.smsUriHandoff,
            note: 'Opens your phone dialer (112/122/767) or pre-filled SMS app; you tap Send.',
          },
          {
            label: 'Silent Background SMS & Killed-App GPS',
            supported: caps.silentBackgroundSms && caps.backgroundGps,
            note: 'Restricted by mobile browsers. Planned for a future native / Capacitor release.',
          },
        ];
        return (
          <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>PWA Install & Device Capabilities</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Running as{' '}
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {caps.runtime === 'pwa'
                      ? 'Installed Standalone PWA'
                      : caps.runtime === 'capacitor'
                        ? 'Native App Wrapper'
                        : 'Mobile / Desktop Web Browser'}
                  </span>
                  . Honest status of what browsers support today vs. future native Android/iOS builds.
                </p>
              </div>
              <div className="shrink-0 w-full sm:w-auto">
                <PWAInstallButton compact />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {items.map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 flex items-start gap-2.5"
                >
                  {item.supported ? (
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-bold text-slate-900 dark:text-white">{item.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {item.note}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {onReplayIntro && (
        <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <SentryaLogo size="xs" />
            <span>Founded by Bomote Olali · Personal Safety Technology</span>
          </div>
          <button
            type="button"
            onClick={onReplayIntro}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-orange-500/60 hover:text-orange-600 dark:hover:text-orange-400 font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Replay Introduction
          </button>
        </div>
      )}
    </div>
  );
}
