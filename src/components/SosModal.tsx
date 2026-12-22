import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  Copy,
  Download,
  FileKey2,
  LocateFixed,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  Navigation,
  PhoneCall,
  Settings,
  ShieldAlert,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  buildSmsHref,
  buildWhatsAppHref,
  countPendingEncryptedBreadcrumbs,
  downloadEncryptedAuditExport,
  loadEncryptedBreadcrumbs,
  sortTrustedContactsByPriority,
  type TrustedContact,
} from '../lib/offlineEmergency';
import { findStateByName } from '../lib/nigeria';
import { requestPushPermission, sendSafetyNotification } from '../lib/notifications';
import type { VoiceSosSensitivity } from '../hooks/useVoiceSosTrigger';
import { useEmergencySiren } from '../hooks/useEmergencySiren';
import { PWAInstallButton } from './PWAInstallButton';
import { TrustedCircleDispatch, TrustedCircleEditor } from './TrustedCircleSection';
import { AuditDecryptModal } from './AuditDecryptModal';

export interface EmergencySettingsState {
  voiceEnabled: boolean;
  voicePhrase: string;
  voiceSensitivity: VoiceSosSensitivity;
  proximityEnabled: boolean;
  proximityRadiusKm: number;
  tripMonitorEnabled: boolean;
  deviationKm: number;
  stopAlertMinutes: number;
  autoSosOnAnomaly: boolean;
  autoEscalateOnMissedCheckin: boolean;
  emergencyContactName: string;
  emergencyContactPhone: string;
  trustedContacts: TrustedContact[];
  autoSmsOnVoiceSos: boolean;
  autoSmsOnOffline: boolean;
  offlineGpsGuardEnabled: boolean;
}

export interface ArrivalCheckinTimerState {
  label: string;
  targetTime: number;
  escalated: boolean;
}

export interface AutoSmsAlertState {
  reason: 'voice_sos' | 'offline_drop';
  recipientName: string;
  phone: string;
  body: string;
  smsHref: string;
  dispatchedAt: number;
}

interface SosModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedState: string;
  initialTab?: 'sos' | 'settings';
  settings: EmergencySettingsState;
  onUpdateSettings: (next: Partial<EmergencySettingsState>) => void;
  voiceStatus: {
    isSupported: boolean;
    isListening: boolean;
    wakeLockActive: boolean;
    lastTranscript: string;
    lastTestMatch?: { transcript: string; at: number } | null;
    error: string | null;
  };
  voiceTestMode?: boolean;
  onToggleVoiceTestMode?: (next: boolean) => void;
  arrivalCheckin?: ArrivalCheckinTimerState | null;
  onStartArrivalCheckin?: (minutes: number, label: string) => void;
  onCancelArrivalCheckin?: () => void;
  onCompleteArrivalCheckin?: () => void;
  onReplayAuditTrail?: (trail: Array<{ lat: number; lng: number; timestamp: number }>, label: string) => void;
  triggeredByVoice?: string | null;
  onClearVoiceTrigger?: () => void;
  pendingOfflineCount: number;
  pendingOfflinePingCount?: number;
  offlineTrailCount?: number;
  liveGps?: { lat: number; lng: number; accuracy?: number | null; timestamp: number } | null;
  autoSmsAlert?: AutoSmsAlertState | null;
  onClearAutoSmsAlert?: () => void;
  isOffline: boolean;
  onPushCheckinSos?: () => void;
  hasActiveCheckin?: boolean;
  activeCheckinContact?: { name: string; phone: string } | null;
}

const EMERGENCY_LINES = [
  { label: 'Nigeria National Emergency', number: '112', note: 'Police, Fire & Medical (Nationwide)' },
  { label: 'FRSC Road Rescue', number: '122', note: 'Federal Road Safety Corps Highway Help' },
  { label: 'Lagos State Emergency', number: '767', note: 'Lagos rapid response & ambulance' },
  { label: 'NEMA Disaster Hotline', number: '080022556362', note: 'Floods & interstate rescue' },
];

export function SosModal({
  isOpen,
  onClose,
  selectedState,
  initialTab = 'sos',
  settings,
  onUpdateSettings,
  voiceStatus,
  voiceTestMode = false,
  onToggleVoiceTestMode,
  arrivalCheckin,
  onStartArrivalCheckin,
  onCancelArrivalCheckin,
  onCompleteArrivalCheckin,
  onReplayAuditTrail,
  triggeredByVoice,
  onClearVoiceTrigger,
  pendingOfflineCount,
  pendingOfflinePingCount = 0,
  offlineTrailCount = 0,
  liveGps,
  autoSmsAlert,
  onClearAutoSmsAlert,
  isOffline,
  onPushCheckinSos,
  hasActiveCheckin,
  activeCheckinContact,
}: SosModalProps) {
  const [tab, setTab] = useState<'sos' | 'settings'>(initialTab);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [testSent, setTestSent] = useState(false);
  const [showPassphraseInput, setShowPassphraseInput] = useState(false);
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [decryptOpen, setDecryptOpen] = useState(false);
  const [checkinMinutes, setCheckinMinutes] = useState(30);
  const [checkinLabel, setCheckinLabel] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const siren = useEmergencySiren(isOpen);

  useEffect(() => {
    if (!isOpen || !arrivalCheckin) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen, arrivalCheckin]);

  if (!isOpen) return null;

  const totalEncryptedLogs = loadEncryptedBreadcrumbs().length;
  const pendingEncryptedLogs = countPendingEncryptedBreadcrumbs();

  const handleExportEncryptedAudit = async () => {
    setExporting(true);
    setExportNotice(null);
    setError(null);
    try {
      const trimmed = exportPassphrase.trim();
      if (showPassphraseInput && trimmed.length > 0 && trimmed.length < 6) {
        setError('Passphrase must be at least 6 characters (or leave blank to use your device key).');
        setExporting(false);
        return;
      }
      const result = await downloadEncryptedAuditExport({
        passphrase: showPassphraseInput && trimmed.length >= 6 ? trimmed : undefined,
        travelerLabel: settings.emergencyContactName ? `Sentrya (${targetName})` : 'Sentrya Traveler',
      });
      setExportNotice(
        `Downloaded ${result.filename} (${result.stats.gpsPointCount} GPS pts, ${result.stats.encryptedBreadcrumbCount} audit logs, ${result.algorithm}).`,
      );
    } catch {
      setError('Could not export the encrypted audit file on this browser.');
    } finally {
      setExporting(false);
    }
  };

  const orderedContacts = sortTrustedContactsByPriority(settings.trustedContacts ?? []);
  const primaryTrusted = orderedContacts[0];
  const fallback = findStateByName(selectedState) ?? { lat: 6.5244, lng: 3.3792 };
  const activeLat = coords?.lat ?? liveGps?.lat ?? fallback.lat;
  const activeLng = coords?.lng ?? liveGps?.lng ?? fallback.lng;
  const targetPhone =
    primaryTrusted?.phone?.trim() ||
    settings.emergencyContactPhone.trim() ||
    activeCheckinContact?.phone ||
    '';
  const targetName =
    primaryTrusted?.name?.trim() ||
    settings.emergencyContactName.trim() ||
    activeCheckinContact?.name ||
    'Emergency Contact';
  const mapsLink = `https://maps.google.com/?q=${activeLat.toFixed(5)},${activeLng.toFixed(5)}`;
  const shareMessage =
    autoSmsAlert?.body ||
    `SOS from Sentrya: I need urgent assistance near ${
      selectedState === 'All Nigeria' ? 'Nigeria' : selectedState
    }. My location: ${mapsLink}`;
  const smsHref = buildSmsHref(targetPhone, shareMessage);
  const waHref = buildWhatsAppHref(targetPhone, shareMessage);
  const remainingSec = arrivalCheckin ? Math.max(0, Math.ceil((arrivalCheckin.targetTime - nowMs) / 1000)) : 0;
  const countdownText = `${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(remainingSec % 60).padStart(2, '0')}`;

  const handleTrustedContactsChange = (nextContacts: TrustedContact[]) => {
    const sorted = sortTrustedContactsByPriority(nextContacts);
    const primary = sorted[0];
    onUpdateSettings({
      trustedContacts: sorted,
      emergencyContactName: primary?.name ?? '',
      emergencyContactPhone: primary?.phone ?? '',
    });
  };

  const handleGetGps = () => {
    if (!navigator.geolocation) {
      setError('Location services are unavailable on this device.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError('Could not read GPS. Enable location permission and retry.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareMessage);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Unable to copy automatically. Select and copy the link manually.');
    }
  };

  const handleEnableNotifications = async () => {
    const perm = await requestPushPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      onUpdateSettings({ proximityEnabled: true });
      await sendSafetyNotification(
        'Sentrya Alerts Enabled',
        `You will receive automatic alerts for incidents within ${settings.proximityRadiusKm} km.`,
        { tag: 'sentrya-test', urgent: false },
      );
    }
  };

  const handleTestPush = async () => {
    if (notifPerm !== 'granted') {
      await handleEnableNotifications();
    } else {
      await sendSafetyNotification(
        'Test Proximity Alert (2.4 km away)',
        'Sample alert: Incident reported within your 5 km safety radius.',
        { tag: 'sentrya-test', urgent: true },
      );
    }
    setTestSent(true);
    window.setTimeout(() => setTestSent(false), 2200);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 transition-colors duration-75 ${
        siren.strobeOn
          ? siren.strobePhase
            ? 'bg-red-600/95'
            : 'bg-white/95'
          : 'bg-slate-950/75 backdrop-blur-sm'
      }`}
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/70 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div
          className={`flex items-center justify-between px-5 py-4 text-white shrink-0 transition-colors duration-75 ${
            siren.strobeOn && siren.strobePhase ? 'bg-slate-950' : 'bg-rose-600'
          }`}
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5" />
            <div>
              <h2 className="text-base font-bold leading-tight">Sentrya Emergency SOS</h2>
              {siren.isActive ? (
                <p className="text-[11px] text-rose-100 font-semibold">
                  Distress beacon active · Tap Stop below anytime
                </p>
              ) : (
                voiceStatus.isListening && (
                  <p className="text-[11px] text-rose-100">
                    Voice guard active · Listening for secret phrase
                  </p>
                )
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              siren.stopAll();
              onClearVoiceTrigger?.();
              onClose();
            }}
            aria-label="Close SOS panel"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-white/15"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {siren.isActive && (
          <div className="bg-slate-950 text-white px-4 py-2 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-extrabold inline-flex items-center gap-1.5">
              <Volume2 className="w-4 h-4 text-rose-400 animate-pulse" />
              {siren.sirenOn && siren.strobeOn
                ? 'Siren & Strobe Active'
                : siren.sirenOn
                  ? 'Emergency Siren Active'
                  : 'Flashing Strobe Active'}
            </span>
            <button
              type="button"
              onClick={siren.stopAll}
              className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1 text-[11px] font-extrabold whitespace-nowrap"
            >
              STOP NOW
            </button>
          </div>
        )}

        {/* Tab switcher */}
        <div className="grid grid-cols-2 border-b border-slate-100 dark:border-slate-800 shrink-0 bg-slate-50 dark:bg-slate-950/50 p-1.5 gap-1">
          <button
            type="button"
            onClick={() => setTab('sos')}
            className={`min-h-[36px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'sos'
                ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <PhoneCall className="w-3.5 h-3.5" />
            Instant SOS
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`min-h-[36px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'settings'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Emergency Settings
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {(triggeredByVoice || autoSmsAlert) && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 p-3.5 text-xs text-rose-800 dark:text-rose-200 space-y-2.5">
              <div className="space-y-0.5">
                <p className="font-bold">
                  {autoSmsAlert?.reason === 'offline_drop'
                    ? 'Internet lost — Offline SMS prepared immediately'
                    : 'Secret voice phrase detected — Immediate SOS message sent'}
                </p>
                <p className="opacity-90">
                  {autoSmsAlert
                    ? `Dispatched for ${autoSmsAlert.recipientName || 'Emergency Contact'}${autoSmsAlert.phone ? ` (${autoSmsAlert.phone})` : ''}. If your SMS app did not open automatically, tap below to send immediately.`
                    : 'Tap 112 below or push your live location immediately.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={autoSmsAlert?.smsHref || smsHref}
                  className="flex-1 min-h-[38px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center justify-center gap-1.5"
                >
                  Send SMS Immediately
                </a>
                {onClearAutoSmsAlert && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearVoiceTrigger?.();
                      onClearAutoSmsAlert();
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-rose-300 dark:border-rose-700 font-semibold"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'sos' ? (
            <>
              {/* Optional High-Decibel Siren & Flashing Strobe Distress Beacon */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                      <span>Audible Siren & Strobe Beacon</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Draw immediate attention nearby (off by default · flashing light warning)
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={siren.toggleSiren}
                    className={`min-h-[38px] rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 border transition-colors ${
                      siren.sirenOn
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {siren.sirenOn ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    <span>{siren.sirenOn ? 'Stop Siren' : 'Siren'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={siren.toggleStrobe}
                    className={`min-h-[38px] rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 border transition-colors ${
                      siren.strobeOn
                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{siren.strobeOn ? 'Stop Strobe' : 'Strobe'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={siren.toggleBoth}
                    className={`min-h-[38px] rounded-xl text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors ${
                      siren.isActive
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                        : 'bg-rose-600 hover:bg-rose-500 text-white'
                    }`}
                  >
                    <span>{siren.isActive ? 'Stop All' : 'Activate Both'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Offline-Ready Emergency Numbers (Nigeria)
                  </h3>
                  {isOffline && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      <WifiOff className="w-3 h-3" />
                      Works without data
                    </span>
                  )}
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {EMERGENCY_LINES.map((line) => (
                    <a
                      key={line.number}
                      href={`tel:${line.number}`}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{line.label}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{line.note}</p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-sm font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400 shrink-0">
                        <PhoneCall className="w-4 h-4" />
                        {line.number}
                      </span>
                    </a>
                  ))}
                </div>
              </div>

              {hasActiveCheckin && onPushCheckinSos && (
                <button
                  type="button"
                  onClick={onPushCheckinSos}
                  className="w-full min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-2"
                >
                  <ShieldAlert className="w-4 h-4" />
                  Broadcast SOS to Family Live Tracking Link
                </button>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Share Your Live Coordinates
                  </h3>
                  <button
                    type="button"
                    onClick={handleGetGps}
                    disabled={locating}
                    className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 hover:underline"
                  >
                    <LocateFixed className={`w-3.5 h-3.5 ${locating ? 'animate-pulse' : ''}`} />
                    {locating ? 'Updating GPS…' : coords ? 'GPS Updated' : 'Use Exact GPS'}
                  </button>
                </div>

                {/* Live Hardware GPS Status (stays active offline) */}
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0">
                    <p className="font-bold text-emerald-800 dark:text-emerald-300">
                      {liveGps
                        ? `Live GPS Active ${isOffline ? '(Offline Recording)' : '(Online)'}`
                        : 'Hardware GPS standby'}
                    </p>
                    <p className="font-mono tabular-nums text-emerald-700/90 dark:text-emerald-400 truncate">
                      {activeLat.toFixed(5)}, {activeLng.toFixed(5)}
                      {liveGps?.accuracy ? ` · ±${Math.round(liveGps.accuracy)}m` : ''}
                      {offlineTrailCount > 0 ? ` · ${offlineTrailCount} saved pts` : ''}
                      {pendingOfflinePingCount > 0 ? ` · ${pendingOfflinePingCount} queued` : ''}
                    </p>
                  </div>
                  {liveGps && (
                    <span className="text-[10px] font-mono tabular-nums text-emerald-700 dark:text-emerald-300 shrink-0">
                      {new Date(liveGps.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  )}
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-xs text-slate-700 dark:text-slate-200 break-words font-mono tabular-nums">
                  {shareMessage}
                </div>

                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={smsHref}
                    className="min-h-[42px] rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-200 text-xs font-bold flex items-center justify-center gap-1 hover:bg-rose-100 dark:hover:bg-rose-900/50 truncate px-2"
                  >
                    SMS {targetPhone ? targetName.split(' ')[0] : 'Now'}
                  </a>
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-200 text-xs font-bold flex items-center justify-center gap-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                </div>

                {/* Trusted Safety Circle 1-Tap Dispatch */}
                <TrustedCircleDispatch
                  contacts={settings.trustedContacts ?? []}
                  shareMessage={shareMessage}
                  onOpenSettings={() => setTab('settings')}
                />

                {/* Scheduled Trip Arrival Check-In Timer */}
                {onStartArrivalCheckin && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>Scheduled Arrival Check-In</span>
                      </p>
                      {arrivalCheckin && (
                        <span
                          className={`text-xs font-mono font-extrabold tabular-nums ${
                            arrivalCheckin.escalated || remainingSec < 60
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {arrivalCheckin.escalated ? 'OVERDUE' : countdownText}
                        </span>
                      )}
                    </div>

                    {arrivalCheckin ? (
                      <div className="space-y-2">
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {arrivalCheckin.escalated
                            ? `Missed check-in for "${arrivalCheckin.label}". Auto-escalation fired for your Safety Circle.`
                            : `Watching "${arrivalCheckin.label}". Confirm arrival before timer ends or Priority #1 is alerted.`}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => onCompleteArrivalCheckin?.()}
                            className="min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                          >
                            I’ve Arrived Safely
                          </button>
                          <button
                            type="button"
                            onClick={() => onCancelArrivalCheckin?.()}
                            className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                          >
                            Cancel Timer
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={checkinLabel}
                            onChange={(e) => setCheckinLabel(e.target.value)}
                            placeholder="Trip note (e.g. Home from VI)"
                            className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                          />
                          <select
                            value={checkinMinutes}
                            onChange={(e) => setCheckinMinutes(Number(e.target.value))}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white shrink-0"
                          >
                            <option value={1}>1 min (Test)</option>
                            <option value={15}>15 min</option>
                            <option value={30}>30 min</option>
                            <option value={45}>45 min</option>
                            <option value={60}>60 min</option>
                            <option value={120}>2 hrs</option>
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onStartArrivalCheckin(
                              checkinMinutes,
                              checkinLabel.trim() || `Trip to ${selectedState === 'All Nigeria' ? 'destination' : selectedState}`,
                            );
                            setCheckinLabel('');
                          }}
                          className="w-full min-h-[36px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                        >
                          Start Auto-Escalating Check-In Timer
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Encrypted Offline Audit & GPS Breadcrumb Export + Decrypt/Replay */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Encrypted GPS & Audit Logs</span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {offlineTrailCount} GPS pts · {totalEncryptedLogs} encrypted logs
                        {pendingEncryptedLogs > 0 ? ` (${pendingEncryptedLogs} pending)` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassphraseInput((v) => !v)}
                      className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      {showPassphraseInput ? 'Use device key' : 'Add passphrase'}
                    </button>
                  </div>

                  {showPassphraseInput && (
                    <input
                      type="password"
                      value={exportPassphrase}
                      onChange={(e) => setExportPassphrase(e.target.value)}
                      placeholder="Optional passphrase (6+ chars, PBKDF2-SHA256)"
                      className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-white"
                    />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => void handleExportEncryptedAudit()}
                      className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60 text-xs font-bold text-slate-900 dark:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{exporting ? 'Encrypting…' : 'Export JSON'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecryptOpen(true)}
                      className="min-h-[40px] rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-bold text-emerald-800 dark:text-emerald-200 inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <FileKey2 className="w-3.5 h-3.5" />
                      <span>Decrypt & Replay</span>
                    </button>
                  </div>

                  {exportNotice && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-snug break-all">
                      {exportNotice}
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {/* 0. Trusted Safety Circle (Priority-ordered up to 5 contacts) */}
              <TrustedCircleEditor
                contacts={settings.trustedContacts ?? []}
                onChange={handleTrustedContactsChange}
              />

              {/* 1. Secret Voice Phrase Trigger */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {voiceStatus.isListening ? (
                      <Mic className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <MicOff className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Secret Voice Phrase SOS
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Speak your phrase to trigger SOS hands-free
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!voiceStatus.isSupported}
                    onClick={() => onUpdateSettings({ voiceEnabled: !settings.voiceEnabled })}
                    className={`min-h-[32px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 ${
                      settings.voiceEnabled
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {settings.voiceEnabled ? 'Listening' : 'Off'}
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Your secret phrase (stored locally on this device)
                  </label>
                  <input
                    type="text"
                    value={settings.voicePhrase}
                    onChange={(e) => onUpdateSettings({ voicePhrase: e.target.value })}
                    placeholder="e.g. red pepper, emerald sky, call my auntie"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>

                {/* Matching Sensitivity & Safe Test Mode */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Phrase Sensitivity
                    </span>
                    <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 gap-0.5">
                      {(['strict', 'balanced', 'sensitive'] as const).map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => onUpdateSettings({ voiceSensitivity: level })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize transition-colors ${
                            (settings.voiceSensitivity ?? 'balanced') === level
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Strict: exact final match · Balanced: fast substring · Sensitive: fuzzy word match for noisy roads.
                  </p>
                  {onToggleVoiceTestMode && (
                    <label className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                      <span>Safe Test Mode (detect phrase without sending SOS)</span>
                      <input
                        type="checkbox"
                        checked={voiceTestMode}
                        onChange={(e) => onToggleVoiceTestMode(e.target.checked)}
                        className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                      />
                    </label>
                  )}
                  {voiceTestMode && voiceStatus.lastTestMatch && (
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Test match detected at{' '}
                      {new Date(voiceStatus.lastTestMatch.at).toLocaleTimeString()} (“{voiceStatus.lastTestMatch.transcript}”) — no SOS sent.
                    </p>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.autoSmsOnVoiceSos}
                      onChange={(e) => onUpdateSettings({ autoSmsOnVoiceSos: e.target.checked })}
                      className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>Immediately dispatch message & SMS when secret phrase is spoken</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.autoSmsOnOffline}
                      onChange={(e) => onUpdateSettings({ autoSmsOnOffline: e.target.checked })}
                      className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>Immediately trigger offline SMS when internet is lost</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.offlineGpsGuardEnabled}
                      onChange={(e) => onUpdateSettings({ offlineGpsGuardEnabled: e.target.checked })}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Keep live hardware GPS recording active even offline</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.autoEscalateOnMissedCheckin ?? true}
                      onChange={(e) =>
                        onUpdateSettings({ autoEscalateOnMissedCheckin: e.target.checked })
                      }
                      className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                    />
                    <span>Auto-escalate to Priority #1 contact if arrival check-in expires</span>
                  </label>
                </div>

                {voiceStatus.error && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">{voiceStatus.error}</p>
                )}

                {voiceStatus.isListening && voiceStatus.lastTranscript && (
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    Heard: “{voiceStatus.lastTranscript}”
                  </p>
                )}

                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {voiceStatus.wakeLockActive
                    ? 'Screen Wake Lock is active so hands-free listening stays ready. '
                    : ''}
                  Tip: Hardware GPS keeps tracking with zero internet and saves breadcrumbs to sync once signal returns.
                </p>
              </section>

              {/* 2. Automated 5 km Proximity Push Alerts */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-sky-500 shrink-0" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {settings.proximityRadiusKm} km Proximity Push Alerts
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Automatic alert when an incident happens nearby
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ proximityEnabled: !settings.proximityEnabled })}
                    className={`min-h-[32px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 ${
                      settings.proximityEnabled
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {settings.proximityEnabled ? 'On' : 'Off'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    Alert Radius
                  </label>
                  <select
                    value={settings.proximityRadiusKm}
                    onChange={(e) => onUpdateSettings({ proximityRadiusKm: Number(e.target.value) })}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option value={2}>2 km</option>
                    <option value={5}>5 km (Default)</option>
                    <option value={10}>10 km</option>
                    <option value={20}>20 km</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  {notifPerm !== 'granted' ? (
                    <button
                      type="button"
                      onClick={() => void handleEnableNotifications()}
                      className="flex-1 min-h-[38px] rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      Allow Push Notifications
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex-1">
                      Phone notifications permitted
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleTestPush()}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    {testSent ? 'Sent!' : 'Test Alert'}
                  </button>
                </div>
              </section>

              {/* 3. Intelligent Trip Monitoring */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Navigation className="w-4 h-4 text-amber-500 shrink-0" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Intelligent Trip Monitoring
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Detects route deviation & unexpected long stops
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ tripMonitorEnabled: !settings.tripMonitorEnabled })}
                    className={`min-h-[32px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 ${
                      settings.tripMonitorEnabled
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {settings.tripMonitorEnabled ? 'Active' : 'Off'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Deviation Limit</span>
                    <select
                      value={settings.deviationKm}
                      onChange={(e) => onUpdateSettings({ deviationKm: Number(e.target.value) })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      <option value={0.5}>0.5 km</option>
                      <option value={1.2}>1.2 km (Recommended)</option>
                      <option value={2.5}>2.5 km</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Long Stop Alert</span>
                    <select
                      value={settings.stopAlertMinutes}
                      onChange={(e) => onUpdateSettings({ stopAlertMinutes: Number(e.target.value) })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      <option value={2}>After 2 min</option>
                      <option value={3}>After 3 min</option>
                      <option value={5}>After 5 min</option>
                    </select>
                  </label>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoSosOnAnomaly}
                    onChange={(e) => onUpdateSettings({ autoSosOnAnomaly: e.target.checked })}
                    className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span>Auto-push SOS alert to live check-in link on anomaly</span>
                </label>
              </section>

              {/* 4. Offline Readiness & PWA Install */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">Offline Readiness</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    {isOffline ? 'Offline Mode Active' : 'Cache Synced'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Cached alerts, click-to-call (112/122/767), encrypted local logs, and incident queueing work offline and sync when signal returns.
                  {pendingOfflineCount > 0 ? ` (${pendingOfflineCount} report(s) queued to sync.)` : ''}{' '}
                  Browser limit: live GPS, voice detection, and check-in escalation run only while Sentrya stays open; SMS opens your native app for you to tap Send. True background tracking and silent SMS require a future native/Capacitor app.
                </p>
                <PWAInstallButton />
              </section>
            </div>
          )}
        </div>
      </div>
      <AuditDecryptModal
        isOpen={decryptOpen}
        onClose={() => setDecryptOpen(false)}
        onReplayOnMap={(trail, label) => {
          onReplayAuditTrail?.(trail, label);
          onClose();
        }}
      />
    </div>
  );
}
