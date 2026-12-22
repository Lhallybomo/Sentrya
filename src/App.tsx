import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BedDouble,
  Bell,
  CarFront,
  Compass,
  Map as MapIcon,
  Mic,
  Moon,
  PhoneCall,
  Sparkles,
  Sun,
  UserRound,
} from 'lucide-react';
import { SentryaLogo } from './components/SentryaLogo';
import { SentryaIntroExperience } from './components/SentryaIntroExperience';
import { SentryaMapView } from './components/SentryaMapView';
import { AlertsView } from './components/AlertsView';
import { RidesView } from './components/RidesView';
import { TravelView } from './components/TravelView';
import { HotelsView } from './components/HotelsView';
import { PlansAndOfflineView } from './components/PlansAndOfflineView';
import { IncidentReportModal } from './components/IncidentReportModal';
import { TripCheckinModal, PublicTripTracker } from './components/TripCheckinModal';
import { ModerationDrawer } from './components/ModerationDrawer';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  SosModal,
  type ArrivalCheckinTimerState,
  type AutoSmsAlertState,
  type EmergencySettingsState,
} from './components/SosModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useVoiceSosTrigger } from './hooks/useVoiceSosTrigger';
import { useTripMonitor } from './hooks/useTripMonitor';
import { sendSafetyNotification } from './lib/notifications';
import { resolvePlaceCoords } from './lib/corridorRisk';
import {
  buildSmsHref,
  composeEmergencySms,
  countPendingEncryptedBreadcrumbs,
  decryptPendingEncryptedBreadcrumbs,
  enqueueEncryptedBreadcrumb,
  enqueueOfflinePing,
  launchNativeSms,
  loadLastKnownGps,
  loadOfflineGpsTrail,
  loadPendingOfflinePings,
  markEncryptedBreadcrumbsSynced,
  markTrailSynced,
  playEmergencyAlertTone,
  saveOfflineGpsPoint,
  savePendingOfflinePings,
  type OfflineGpsPoint,
} from './lib/offlineEmergency';
import { auth, authFetch } from './lib/firebase';
import { findStateByName, haversineKm, NIGERIAN_STATES } from './lib/nigeria';
import type {
  AlertCacheMeta,
  AlertNotification,
  AppTab,
  DriverProfile,
  HotelRecord,
  IncidentRecord,
  RideRecord,
  TripCheckinRecord,
  UserProfile,
} from './types';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

export default function App() {
  const trackMatch =
    typeof window !== 'undefined' ? window.location.pathname.match(/^\/track\/([A-Za-z0-9_-]+)$/) : null;
  const publicTrackToken = trackMatch?.[1] ?? null;

  const [showOnboarding, setShowOnboarding] = useState(() => {
    if (publicTrackToken) return false;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('action') === 'sos' || params.get('tab')) return false;
    }
    try {
      return localStorage.getItem('sentrya_onboarding_done') !== '1';
    } catch {
      return true;
    }
  });
  const [isDark, setIsDark] = useState(() => {
    try {
      const saved = localStorage.getItem('sentrya_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (typeof window === 'undefined') return 'map';
    const tab = new URLSearchParams(window.location.search).get('tab');
    const allowed: AppTab[] = ['map', 'alerts', 'travel', 'rides', 'hotels', 'plans'];
    return tab && allowed.includes(tab as AppTab) ? (tab as AppTab) : 'map';
  });
  const [selectedState, setSelectedState] = useState('All Nigeria');
  const [focusCoords, setFocusCoords] = useState<{ lat: number; lng: number; zoom?: number } | null>(
    null,
  );
  const [reportOpen, setReportOpen] = useState(false);
  const [reportPresetCoords, setReportPresetCoords] = useState<
    { lat: number; lng: number } | undefined
  >(undefined);
  const [authOpen, setAuthOpen] = useState(false);
  const [sosOpen, setSosOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('action') === 'sos';
  });
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [moderationOpen, setModerationOpen] = useState(false);
  const [activeCheckin, setActiveCheckin] = useState<TripCheckinRecord | null>(null);
  const [ridesInitialMode, setRidesInitialMode] = useState<'passenger' | 'driver'>('passenger');
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'warning' | 'success' } | null>(
    null,
  );

  // Data state (hydrated from offline cache first for low-connectivity resilience)
  const [incidents, setIncidents] = useState<IncidentRecord[]>(() => {
    try {
      const raw = localStorage.getItem('sentrya_offline_incidents');
      return raw ? (JSON.parse(raw) as IncidentRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [hotels, setHotels] = useState<HotelRecord[]>([]);
  const [travelOptions, setTravelOptions] = useState<
    import('./types').TravelOptionRecord[]
  >([]);
  const [notifications, setNotifications] = useState<AlertNotification[]>(() => {
    try {
      const raw = localStorage.getItem('sentrya_offline_alerts');
      return raw ? (JSON.parse(raw) as AlertNotification[]) : [];
    } catch {
      return [];
    }
  });
  const [alertCacheMeta, setAlertCacheMeta] = useState<AlertCacheMeta | null>(() => {
    try {
      const raw = localStorage.getItem('sentrya_cache_meta');
      return raw ? (JSON.parse(raw) as AlertCacheMeta) : null;
    } catch {
      return null;
    }
  });
  const [onlineDriversCount, setOnlineDriversCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Auth & user state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [passengerRides, setPassengerRides] = useState<RideRecord[]>([]);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(() => {
    const cached = loadLastKnownGps();
    return cached ? { lat: cached.lat, lng: cached.lng } : null;
  });
  const [liveGps, setLiveGps] = useState<OfflineGpsPoint | null>(() => loadLastKnownGps());
  const [offlineTrailCount, setOfflineTrailCount] = useState<number>(() => loadOfflineGpsTrail().length);
  const [pendingOfflinePingCount, setPendingOfflinePingCount] = useState<number>(
    () => loadPendingOfflinePings().length,
  );
  const [encryptedQueueCount, setEncryptedQueueCount] = useState<number>(() =>
    countPendingEncryptedBreadcrumbs(),
  );
  const [lastPanicAt, setLastPanicAt] = useState<number | null>(null);
  const [lastPanicSmsHref, setLastPanicSmsHref] = useState<string | null>(null);
  const [autoSmsAlert, setAutoSmsAlert] = useState<AutoSmsAlertState | null>(null);
  const [presetMapDestination, setPresetMapDestination] = useState<{
    label: string;
    lat: number;
    lng: number;
    origin?: { lat: number; lng: number };
  } | null>(null);
  const [triggeredByVoice, setTriggeredByVoice] = useState<string | null>(null);
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('sentrya_offline_report_queue');
      return raw ? (JSON.parse(raw) as unknown[]).length : 0;
    } catch {
      return 0;
    }
  });
  const [voiceTestMode, setVoiceTestMode] = useState(false);
  const [auditReplay, setAuditReplay] = useState<{
    trail: Array<{ lat: number; lng: number; timestamp: number }>;
    label: string;
  } | null>(null);
  const [arrivalCheckin, setArrivalCheckin] = useState<ArrivalCheckinTimerState | null>(() => {
    try {
      const raw = localStorage.getItem('sentrya_arrival_checkin_v1');
      return raw ? (JSON.parse(raw) as ArrivalCheckinTimerState) : null;
    } catch {
      return null;
    }
  });
  const [emergencySettings, setEmergencySettings] = useState<EmergencySettingsState>(() => {
    const defaults: EmergencySettingsState = {
      voiceEnabled: false,
      voicePhrase: 'emerald sky',
      voiceSensitivity: 'balanced',
      proximityEnabled: true,
      proximityRadiusKm: 5,
      tripMonitorEnabled: false,
      deviationKm: 1.2,
      stopAlertMinutes: 3,
      autoSosOnAnomaly: true,
      autoEscalateOnMissedCheckin: true,
      emergencyContactName: '',
      emergencyContactPhone: '',
      trustedContacts: [],
      autoSmsOnVoiceSos: true,
      autoSmsOnOffline: true,
      offlineGpsGuardEnabled: true,
    };
    try {
      const raw = localStorage.getItem('sentrya_emergency_settings');
      if (!raw) return defaults;
      const merged = { ...defaults, ...(JSON.parse(raw) as Partial<EmergencySettingsState>) };
      // Auto-migrate legacy single contact into Priority #1 of trustedContacts
      if (
        (!Array.isArray(merged.trustedContacts) || merged.trustedContacts.length === 0) &&
        merged.emergencyContactPhone?.trim()
      ) {
        merged.trustedContacts = [
          {
            id: 'tc_migrated_1',
            name: merged.emergencyContactName?.trim() || 'Emergency Contact',
            phone: merged.emergencyContactPhone.trim(),
            relationship: 'Primary',
            priority: 1,
          },
        ];
      }
      return merged;
    } catch {
      return defaults;
    }
  });

  const userCoordsRef = useRef<{ lat: number; lng: number } | null>(userCoords);
  const liveGpsRef = useRef<OfflineGpsPoint | null>(liveGps);
  const activeCheckinRef = useRef<TripCheckinRecord | null>(null);
  const emergencySettingsRef = useRef<EmergencySettingsState>(emergencySettings);
  const selectedStateRef = useRef<string>(selectedState);
  const profileNameRef = useRef<string>('');
  const notifiedIncidentIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    userCoordsRef.current = userCoords;
  }, [userCoords]);

  useEffect(() => {
    liveGpsRef.current = liveGps;
  }, [liveGps]);

  useEffect(() => {
    activeCheckinRef.current = activeCheckin;
  }, [activeCheckin]);

  useEffect(() => {
    emergencySettingsRef.current = emergencySettings;
  }, [emergencySettings]);

  useEffect(() => {
    selectedStateRef.current = selectedState;
  }, [selectedState]);

  useEffect(() => {
    profileNameRef.current = profile?.fullName || firebaseUser?.displayName || '';
  }, [profile, firebaseUser]);

  const updateEmergencySettings = useCallback((patch: Partial<EmergencySettingsState>) => {
    setEmergencySettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem('sentrya_emergency_settings', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const showToast = useCallback(
    (message: string, tone: 'info' | 'warning' | 'success' = 'info') => {
      setToast({ message, tone });
      window.setTimeout(() => {
        setToast((cur) => (cur?.message === message ? null : cur));
      }, 3600);
    },
    [],
  );

  const pushCheckinSos = useCallback(
    async (note: string) => {
      const cur = activeCheckinRef.current;
      const gps = liveGpsRef.current ?? userCoordsRef.current;
      if (!cur || cur.status === 'safe_arrived') return;
      const lat = gps?.lat ?? cur.lastLat;
      const lng = gps?.lng ?? cur.lastLng;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const nextQueue = enqueueOfflinePing({
          shareToken: cur.shareToken,
          lat,
          lng,
          status: 'sos',
          note,
          recordedAt: Date.now(),
        });
        setPendingOfflinePingCount(nextQueue.length);
        return;
      }
      try {
        const res = await fetch(`/api/checkins/${cur.shareToken}/ping`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat, lng, status: 'sos', note }),
        });
        if (res.ok) {
          const data = (await res.json()) as { checkin: TripCheckinRecord };
          setActiveCheckin(data.checkin);
        } else {
          const nextQueue = enqueueOfflinePing({
            shareToken: cur.shareToken,
            lat,
            lng,
            status: 'sos',
            note,
            recordedAt: Date.now(),
          });
          setPendingOfflinePingCount(nextQueue.length);
        }
      } catch {
        const nextQueue = enqueueOfflinePing({
          shareToken: cur.shareToken,
          lat,
          lng,
          status: 'sos',
          note,
          recordedAt: Date.now(),
        });
        setPendingOfflinePingCount(nextQueue.length);
      }
    },
    [],
  );

  const triggerImmediateEmergencySms = useCallback(
    (reason: 'voice_sos' | 'offline_drop', autoLaunch: boolean) => {
      const cur = activeCheckinRef.current;
      const settingsNow = emergencySettingsRef.current;
      const stateNow = selectedStateRef.current;
      const fallback = findStateByName(stateNow) ?? { lat: 6.5244, lng: 3.3792 };
      const gps = liveGpsRef.current;
      const lat = gps?.lat ?? userCoordsRef.current?.lat ?? cur?.lastLat ?? fallback.lat;
      const lng = gps?.lng ?? userCoordsRef.current?.lng ?? cur?.lastLng ?? fallback.lng;
      const locationLabel = stateNow === 'All Nigeria' ? 'Nigeria' : stateNow;
      const routeLabel = cur ? `${cur.originLabel} to ${cur.destLabel}` : null;
      const recipientPhone = settingsNow.emergencyContactPhone.trim() || cur?.contactPhone || '';
      const recipientName = settingsNow.emergencyContactName.trim() || cur?.contactName || 'Emergency Contact';

      const body = composeEmergencySms({
        reason,
        travelerName: profileNameRef.current || cur?.travelerName,
        locationLabel,
        lat,
        lng,
        accuracyMeters: gps?.accuracy,
        shareToken: cur?.shareToken ?? null,
        routeLabel,
      });

      const smsHref = autoLaunch ? launchNativeSms(recipientPhone, body) : buildSmsHref(recipientPhone, body);
      setAutoSmsAlert({
        reason,
        recipientName,
        phone: recipientPhone,
        body,
        smsHref,
        dispatchedAt: Date.now(),
      });

      // Best effort copy to clipboard for instant WhatsApp/SMS paste
      try {
        void navigator.clipboard?.writeText(body).catch(() => {});
      } catch {
        // ignore
      }

      // Immediately dispatch online server alert & update live tracking link
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void fetch('/api/sos/dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason,
            state: locationLabel,
            lat,
            lng,
            message: body,
            shareToken: cur?.shareToken ?? null,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.checkin) setActiveCheckin(d.checkin as TripCheckinRecord);
          })
          .catch(() => {
            // Queue locally if request fails mid-flight
            if (cur) {
              const nextQueue = enqueueOfflinePing({
                shareToken: cur.shareToken,
                lat,
                lng,
                status: 'sos',
                note: body.slice(0, 240),
                recordedAt: Date.now(),
              });
              setPendingOfflinePingCount(nextQueue.length);
            }
          });
      } else if (cur) {
        const nextQueue = enqueueOfflinePing({
          shareToken: cur.shareToken,
          lat,
          lng,
          status: 'sos',
          note: body.slice(0, 240),
          recordedAt: Date.now(),
        });
        setPendingOfflinePingCount(nextQueue.length);
      }

      return { body, smsHref };
    },
    [],
  );

  const handleInstantOfflinePanic = useCallback(() => {
    const cur = activeCheckinRef.current;
    const settingsNow = emergencySettingsRef.current;
    const stateNow = selectedStateRef.current;
    const fallback = findStateByName(stateNow) ?? { lat: 6.5244, lng: 3.3792 };
    const gps = liveGpsRef.current;
    const lat = gps?.lat ?? userCoordsRef.current?.lat ?? cur?.lastLat ?? fallback.lat;
    const lng = gps?.lng ?? userCoordsRef.current?.lng ?? cur?.lastLng ?? fallback.lng;
    const locationLabel = stateNow === 'All Nigeria' ? 'Nigeria' : stateNow;
    const routeLabel = cur ? `${cur.originLabel} to ${cur.destLabel}` : null;
    const recipientPhone = settingsNow.emergencyContactPhone.trim() || cur?.contactPhone || '';
    const recipientName =
      settingsNow.emergencyContactName.trim() || cur?.contactName || 'Emergency Contact';
    const now = Date.now();

    const body = composeEmergencySms({
      reason: 'manual_sos',
      travelerName: profileNameRef.current || cur?.travelerName,
      locationLabel,
      lat,
      lng,
      accuracyMeters: gps?.accuracy,
      shareToken: cur?.shareToken ?? null,
      routeLabel,
    });

    const smsHref = launchNativeSms(recipientPhone, body);
    setLastPanicAt(now);
    setLastPanicSmsHref(smsHref);
    setAutoSmsAlert({
      reason: 'offline_drop',
      recipientName,
      phone: recipientPhone,
      body,
      smsHref,
      dispatchedAt: now,
    });
    playEmergencyAlertTone();

    try {
      void navigator.clipboard?.writeText(body).catch(() => {});
    } catch {
      // ignore clipboard errors
    }

    // Immediately save AES-256-GCM encrypted breadcrumb + SMS payload locally
    const queuedPromise = enqueueEncryptedBreadcrumb({
      reason: 'offline_panic',
      lat,
      lng,
      accuracy: gps?.accuracy ?? null,
      speed: gps?.speed ?? null,
      locationLabel,
      recipientName,
      recipientPhone,
      smsBody: body,
      smsHref,
      shareToken: cur?.shareToken ?? null,
      recordedAt: now,
    }).then(({ record }) => {
      setEncryptedQueueCount(countPendingEncryptedBreadcrumbs());
      return record.id;
    });

    // Save raw trail entry and offline check-in ping too
    saveOfflineGpsPoint(
      { lat, lng, accuracy: gps?.accuracy ?? null, speed: gps?.speed ?? null, timestamp: now },
      typeof navigator !== 'undefined' ? navigator.onLine : false,
    );
    if (cur && cur.status !== 'safe_arrived') {
      const q = enqueueOfflinePing({
        shareToken: cur.shareToken,
        lat,
        lng,
        status: 'sos',
        note: body.slice(0, 240),
        recordedAt: now,
      });
      setPendingOfflinePingCount(q.length);
    }

    // Opportunistically grab a fresh hardware GPS fix while offline and encrypt it too
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const freshLat = pos.coords.latitude;
          const freshLng = pos.coords.longitude;
          const freshTs = pos.timestamp || Date.now();
          setUserCoords({ lat: freshLat, lng: freshLng });
          setLiveGps({
            lat: freshLat,
            lng: freshLng,
            accuracy: pos.coords.accuracy ?? null,
            speed: pos.coords.speed ?? null,
            timestamp: freshTs,
            synced: navigator.onLine,
          });
          void enqueueEncryptedBreadcrumb({
            reason: 'gps_breadcrumb',
            lat: freshLat,
            lng: freshLng,
            accuracy: pos.coords.accuracy ?? null,
            speed: pos.coords.speed ?? null,
            locationLabel,
            shareToken: cur?.shareToken ?? null,
            recordedAt: freshTs,
          }).then(() => setEncryptedQueueCount(countPendingEncryptedBreadcrumbs()));
        },
        () => {
          // keep previously queued breadcrumb if GPS fix times out
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
      );
    }

    // If online, also dispatch immediately to backend and mark encrypted copy synced
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void fetch('/api/sos/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: 'manual_sos',
          state: locationLabel,
          lat,
          lng,
          message: body,
          shareToken: cur?.shareToken ?? null,
        }),
      })
        .then(async (r) => {
          if (!r.ok) return null;
          const id = await queuedPromise;
          markEncryptedBreadcrumbsSynced([id]);
          setEncryptedQueueCount(countPendingEncryptedBreadcrumbs());
          return r.json();
        })
        .then((d) => {
          if (d?.checkin) setActiveCheckin(d.checkin as TripCheckinRecord);
        })
        .catch(() => {
          // already safely queued encrypted offline
        });
    }

    showToast(
      typeof navigator !== 'undefined' && !navigator.onLine
        ? 'Offline Panic queued (encrypted) & SMS composer opened!'
        : 'Panic SOS encrypted, dispatched & SMS composer opened!',
      'warning',
    );
  }, [showToast]);

  // Persistent hardware GPS tracking (keeps running even after internet is lost)
  const shouldTrackGps =
    !publicTrackToken &&
    (emergencySettings.offlineGpsGuardEnabled ||
      emergencySettings.proximityEnabled ||
      emergencySettings.tripMonitorEnabled ||
      emergencySettings.voiceEnabled ||
      Boolean(activeCheckin && activeCheckin.status !== 'safe_arrived'));

  useEffect(() => {
    if (!shouldTrackGps || !navigator.geolocation) return;
    let lastPingSentAt = 0;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = pos.coords.accuracy ?? null;
        const speed = pos.coords.speed ?? null;
        const ts = pos.timestamp || Date.now();
        const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

        setUserCoords({ lat, lng });
        const trail = saveOfflineGpsPoint({ lat, lng, accuracy, speed, timestamp: ts }, online);
        const latestPoint: OfflineGpsPoint = {
          lat,
          lng,
          accuracy,
          speed,
          timestamp: ts,
          synced: online,
        };
        setLiveGps(latestPoint);
        setOfflineTrailCount(trail.length);

        // Keep active check-in synced every 20s online, or queue breadcrumbs offline
        const cur = activeCheckinRef.current;
        if (cur && cur.status !== 'safe_arrived' && ts - lastPingSentAt >= 20000) {
          lastPingSentAt = ts;
          if (online) {
            void fetch(`/api/checkins/${cur.shareToken}/ping`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ lat, lng, status: cur.status === 'sos' ? 'sos' : 'active' }),
            }).catch(() => {
              const q = enqueueOfflinePing({
                shareToken: cur.shareToken,
                lat,
                lng,
                status: cur.status === 'sos' ? 'sos' : 'active',
                note: 'Live GPS breadcrumb (recorded offline).',
                recordedAt: ts,
              });
              setPendingOfflinePingCount(q.length);
            });
          } else {
            const q = enqueueOfflinePing({
              shareToken: cur.shareToken,
              lat,
              lng,
              status: cur.status === 'sos' ? 'sos' : 'active',
              note: 'Live GPS breadcrumb (recorded offline).',
              recordedAt: ts,
            });
            setPendingOfflinePingCount(q.length);
            void enqueueEncryptedBreadcrumb({
              reason: 'gps_breadcrumb',
              lat,
              lng,
              accuracy,
              speed,
              locationLabel: selectedStateRef.current === 'All Nigeria' ? 'Nigeria' : selectedStateRef.current,
              shareToken: cur.shareToken,
              recordedAt: ts,
            }).then(() => setEncryptedQueueCount(countPendingEncryptedBreadcrumbs()));
          }
        }
      },
      () => {
        // Keep last cached GPS coordinates available if a single fix fails
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [shouldTrackGps]);

  // Hands-free secret voice phrase SOS trigger — immediately sends message & SMS (unless in Safe Test Mode)
  const voiceStatus = useVoiceSosTrigger({
    enabled: !publicTrackToken && emergencySettings.voiceEnabled,
    phrase: emergencySettings.voicePhrase,
    sensitivity: emergencySettings.voiceSensitivity ?? 'balanced',
    testMode: voiceTestMode,
    onTestMatch: (transcript) => {
      showToast(`Voice test matched “${transcript}” — no SOS sent.`, 'success');
    },
    onTrigger: (transcript) => {
      playEmergencyAlertTone();
      setTriggeredByVoice(transcript);
      setSosOpen(true);
      triggerImmediateEmergencySms('voice_sos', emergencySettingsRef.current.autoSmsOnVoiceSos);
      void sendSafetyNotification(
        'Sentrya Voice SOS Dispatched',
        'Secret phrase detected. Emergency message & GPS sent immediately.',
        { tag: 'sentrya-voice-sos', urgent: true },
      );
      showToast('Secret voice phrase detected — emergency message & SMS dispatched!', 'warning');
    },
  });

  // Persist scheduled arrival check-in timer & auto-escalate if overdue
  const saveArrivalCheckin = useCallback((next: ArrivalCheckinTimerState | null) => {
    setArrivalCheckin(next);
    try {
      if (next) {
        localStorage.setItem('sentrya_arrival_checkin_v1', JSON.stringify(next));
      } else {
        localStorage.removeItem('sentrya_arrival_checkin_v1');
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!arrivalCheckin || arrivalCheckin.escalated || publicTrackToken) return;
    const id = window.setInterval(() => {
      if (Date.now() >= arrivalCheckin.targetTime) {
        const escalatedState: ArrivalCheckinTimerState = { ...arrivalCheckin, escalated: true };
        saveArrivalCheckin(escalatedState);
        playEmergencyAlertTone();
        void sendSafetyNotification(
          'Missed Arrival Check-In!',
          `Timer expired for "${arrivalCheckin.label}". Open SOS to notify your Trusted Circle.`,
          { tag: 'sentrya-arrival-overdue', urgent: true },
        );
        showToast(`Missed arrival check-in: "${arrivalCheckin.label}"`, 'warning');
        setSosOpen(true);
        if (emergencySettingsRef.current.autoEscalateOnMissedCheckin ?? true) {
          triggerImmediateEmergencySms('offline_drop', true);
          if (activeCheckinRef.current && activeCheckinRef.current.status !== 'safe_arrived') {
            void pushCheckinSos(`Missed scheduled arrival check-in: ${arrivalCheckin.label}`);
          }
        }
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [arrivalCheckin, publicTrackToken, saveArrivalCheckin, showToast, triggerImmediateEmergencySms]);

  // Planned route path for intelligent trip monitor
  const plannedMonitorPath = useMemo(() => {
    if (!activeCheckin) return [];
    const orig = findStateByName(activeCheckin.originLabel) ?? {
      lat: activeCheckin.lastLat,
      lng: activeCheckin.lastLng,
    };
    const dest = findStateByName(activeCheckin.destLabel) ?? {
      lat: orig.lat + 0.05,
      lng: orig.lng + 0.05,
    };
    return [
      { lat: orig.lat, lng: orig.lng },
      { lat: dest.lat, lng: dest.lng },
    ];
  }, [activeCheckin]);

  const tripMonitor = useTripMonitor({
    enabled:
      !publicTrackToken &&
      emergencySettings.tripMonitorEnabled &&
      Boolean(activeCheckin && activeCheckin.status !== 'safe_arrived'),
    plannedPath: plannedMonitorPath,
    deviationKm: emergencySettings.deviationKm,
    stopAlertMinutes: emergencySettings.stopAlertMinutes,
    onAnomaly: (alert) => {
      void sendSafetyNotification(alert.title, alert.message, {
        tag: `sentrya-anomaly-${alert.type}`,
        urgent: true,
      });
      showToast(alert.title, 'warning');
      if (emergencySettings.autoSosOnAnomaly && !alert.simulated) {
        void pushCheckinSos(`${alert.title}: ${alert.message}`);
      }
    },
  });

  const checkProximityAlert = useCallback(
    (inc: IncidentRecord) => {
      if (!emergencySettings.proximityEnabled) return;
      if (inc.moderationStatus === 'rejected' || inc.severity === 'safe') return;
      if (notifiedIncidentIdsRef.current.has(inc.id)) return;
      const fallback = findStateByName(selectedState) ?? null;
      const refCoords = userCoordsRef.current ?? (fallback ? { lat: fallback.lat, lng: fallback.lng } : null);
      if (!refCoords) return;
      const distKm = haversineKm(refCoords, { lat: inc.lat, lng: inc.lng });
      if (distKm <= emergencySettings.proximityRadiusKm) {
        notifiedIncidentIdsRef.current.add(inc.id);
        void sendSafetyNotification(
          `Nearby Incident · ${distKm.toFixed(1)} km away`,
          `${inc.title} (${inc.city}, ${inc.state})`,
          { tag: `sentrya-inc-${inc.id}`, urgent: inc.severity === 'danger' },
        );
        showToast(`Alert ${distKm.toFixed(1)} km away: ${inc.title}`, 'warning');
      }
    },
    [emergencySettings.proximityEnabled, emergencySettings.proximityRadiusKm, selectedState, showToast],
  );

  // Apply dark class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('sentrya_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Listen to Google Maps quota exceeded event
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Sync offline queued incident reports AND offline GPS/SOS pings when connectivity returns
  const flushOfflineQueue = useCallback(async () => {
    try {
      const raw = localStorage.getItem('sentrya_offline_report_queue');
      if (raw) {
        const queue = JSON.parse(raw) as Array<Record<string, unknown>>;
        setPendingOfflineCount(queue.length);
        if (queue.length > 0 && navigator.onLine) {
          const remaining: Array<Record<string, unknown>> = [];
          let synced = 0;
          for (const item of queue) {
            try {
              const res = await authFetch('/api/incidents', {
                method: 'POST',
                body: JSON.stringify(item),
              });
              if (res.ok) synced += 1;
              else remaining.push(item);
            } catch {
              remaining.push(item);
            }
          }
          localStorage.setItem('sentrya_offline_report_queue', JSON.stringify(remaining));
          setPendingOfflineCount(remaining.length);
          if (synced > 0) {
            showToast(`Synced ${synced} offline report${synced === 1 ? '' : 's'} now that you are back online.`, 'success');
          }
        }
      } else {
        setPendingOfflineCount(0);
      }

      // Flush offline GPS breadcrumbs / SOS pings recorded without internet
      const pingQueue = loadPendingOfflinePings();
      if (pingQueue.length > 0 && navigator.onLine) {
        const remainingPings = [];
        let syncedPings = 0;
        for (const p of pingQueue) {
          try {
            const res = await fetch(`/api/checkins/${p.shareToken}/ping`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                lat: p.lat,
                lng: p.lng,
                status: p.status,
                note: p.note,
              }),
            });
            if (res.ok) {
              syncedPings += 1;
              const d = (await res.json()) as { checkin?: TripCheckinRecord };
              if (d?.checkin) setActiveCheckin(d.checkin);
            } else {
              remainingPings.push(p);
            }
          } catch {
            remainingPings.push(p);
          }
        }
        savePendingOfflinePings(remainingPings);
        setPendingOfflinePingCount(remainingPings.length);
        if (remainingPings.length === 0) markTrailSynced();
        if (syncedPings > 0) {
          showToast(`Synced ${syncedPings} offline live-location update(s).`, 'success');
        }
      }

      // Decrypt & flush AES-256-GCM encrypted offline emergency breadcrumbs when back online
      if (navigator.onLine) {
        const pendingEnc = await decryptPendingEncryptedBreadcrumbs();
        if (pendingEnc.length > 0) {
          const syncedIds: string[] = [];
          for (const entry of pendingEnc) {
            const p = entry.payload;
            try {
              if (p.reason === 'offline_panic' && p.smsBody) {
                const res = await fetch('/api/sos/dispatch', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    reason: 'manual_sos',
                    state: p.locationLabel || 'Nigeria',
                    lat: p.lat,
                    lng: p.lng,
                    message: p.smsBody,
                    shareToken: p.shareToken ?? null,
                  }),
                });
                if (res.ok) syncedIds.push(entry.id);
              } else if (p.shareToken) {
                const res = await fetch(`/api/checkins/${p.shareToken}/ping`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    lat: p.lat,
                    lng: p.lng,
                    status: 'active',
                    note: 'Encrypted offline GPS breadcrumb synced.',
                  }),
                });
                if (res.ok) syncedIds.push(entry.id);
              } else {
                // Local-only GPS fix with no active shareToken: keep locally, mark synced once online
                syncedIds.push(entry.id);
              }
            } catch {
              // retry on next reconnect
            }
          }
          if (syncedIds.length > 0) {
            markEncryptedBreadcrumbsSynced(syncedIds);
            setEncryptedQueueCount(countPendingEncryptedBreadcrumbs());
            showToast(`Synced ${syncedIds.length} encrypted offline emergency breadcrumb(s).`, 'success');
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [showToast]);

  // Listen to online/offline connectivity changes & auto-trigger Offline SMS when signal drops
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      void flushOfflineQueue();
    };
    const onOffline = () => {
      setIsOffline(true);
      const settingsNow = emergencySettingsRef.current;
      const hasRecipient = Boolean(
        settingsNow.emergencyContactPhone.trim() || activeCheckinRef.current?.contactPhone,
      );
      if (settingsNow.autoSmsOnOffline && hasRecipient) {
        playEmergencyAlertTone();
        triggerImmediateEmergencySms('offline_drop', true);
        void sendSafetyNotification(
          'Internet Lost — Offline SMS Ready',
          'Live hardware GPS remains active. Tap to send your emergency SMS immediately.',
          { tag: 'sentrya-offline-sms', urgent: true },
        );
        showToast('Signal lost — Offline SMS triggered & live GPS stays active!', 'warning');
      } else if (settingsNow.autoSmsOnOffline) {
        triggerImmediateEmergencySms('offline_drop', false);
        showToast('Signal lost — live GPS stays active & SMS message prepared.', 'warning');
      }
    };
    const onQueueChanged = () => {
      try {
        const raw = localStorage.getItem('sentrya_offline_report_queue');
        setPendingOfflineCount(raw ? (JSON.parse(raw) as unknown[]).length : 0);
      } catch {
        // ignore
      }
    };
    const onSwOfflineReady = () => {
      showToast('Sentrya is cached and ready for offline access.', 'success');
    };
    const onSwUpdate = () => {
      showToast('A newer version of Sentrya is ready — reload anytime to update.', 'info');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('sentrya-offline-queue-changed', onQueueChanged);
    window.addEventListener('sentrya-sw-offline-ready', onSwOfflineReady);
    window.addEventListener('sentrya-sw-update-available', onSwUpdate);
    if (navigator.onLine) void flushOfflineQueue();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('sentrya-offline-queue-changed', onQueueChanged);
      window.removeEventListener('sentrya-sw-offline-ready', onSwOfflineReady);
      window.removeEventListener('sentrya-sw-update-available', onSwUpdate);
    };
  }, [flushOfflineQueue, triggerImmediateEmergencySms, showToast]);

  // Capture saved active trip check-in token on startup
  useEffect(() => {
    if (publicTrackToken) return;
    try {
      const savedToken = localStorage.getItem('sentrya_active_checkin_token');
      if (!savedToken) return;
      fetch(`/api/checkins/${savedToken}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.checkin && d.checkin.status !== 'safe_arrived') {
            setActiveCheckin(d.checkin as TripCheckinRecord);
          }
        })
        .catch(() => {
          // ignore network failures on startup
        });
    } catch {
      // ignore storage errors
    }
  }, [publicTrackToken]);

  const fetchBootstrap = useCallback(async () => {
    if (publicTrackToken) return;
    try {
      const res = await fetch('/api/bootstrap');
      if (!res.ok) throw new Error('Failed to load safety data.');
      const data = (await res.json()) as {
        incidents: IncidentRecord[];
        hotels: HotelRecord[];
        travelOptions: import('./types').TravelOptionRecord[];
        notifications: AlertNotification[];
        onlineDriversCount: number;
        alertCache?: AlertCacheMeta;
      };
      setIncidents(data.incidents);
      setHotels(data.hotels);
      setTravelOptions(data.travelOptions);
      setNotifications(data.notifications);
      setOnlineDriversCount(data.onlineDriversCount);
      if (data.alertCache) setAlertCacheMeta(data.alertCache);
      setLoadError(null);
      try {
        localStorage.setItem('sentrya_offline_incidents', JSON.stringify(data.incidents.slice(0, 60)));
        localStorage.setItem('sentrya_offline_alerts', JSON.stringify(data.notifications.slice(0, 40)));
        if (data.alertCache) {
          localStorage.setItem('sentrya_cache_meta', JSON.stringify(data.alertCache));
        }
      } catch {
        // ignore quota errors
      }
    } catch (err) {
      console.error('Bootstrap failed:', err);
      setLoadError('Showing saved offline data — unable to reach Sentrya services right now.');
    } finally {
      setLoading(false);
    }
  }, [publicTrackToken]);

  useEffect(() => {
    void fetchBootstrap();
  }, [fetchBootstrap]);

  // Real-time Server-Sent Events stream (incidents, alerts, rides)
  useEffect(() => {
    const es = new EventSource('/api/events');

    es.addEventListener('incident_created', (evt) => {
      try {
        const inc = JSON.parse((evt as MessageEvent).data) as IncidentRecord;
        setIncidents((prev) => (prev.some((i) => i.id === inc.id) ? prev : [inc, ...prev]));
        checkProximityAlert(inc);
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener('incident_updated', (evt) => {
      try {
        const inc = JSON.parse((evt as MessageEvent).data) as IncidentRecord;
        setIncidents((prev) =>
          inc.moderationStatus === 'rejected'
            ? prev.filter((i) => i.id !== inc.id)
            : prev.some((i) => i.id === inc.id)
              ? prev.map((i) => (i.id === inc.id ? inc : i))
              : [inc, ...prev],
        );
        if (inc.severity === 'danger' && inc.moderationStatus === 'verified') {
          checkProximityAlert(inc);
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('checkin_updated', (evt) => {
      try {
        const updated = JSON.parse((evt as MessageEvent).data) as TripCheckinRecord;
        setActiveCheckin((cur) => (cur && cur.shareToken === updated.shareToken ? updated : cur));
      } catch {
        // ignore
      }
    });

    es.addEventListener('notification_created', (evt) => {
      try {
        const notif = JSON.parse((evt as MessageEvent).data) as AlertNotification;
        setNotifications((prev) =>
          prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev],
        );
      } catch {
        // ignore
      }
    });

    es.addEventListener('alerts_synced', () => {
      void fetchBootstrap();
    });

    es.addEventListener('ride_updated', (evt) => {
      try {
        const updated = JSON.parse((evt as MessageEvent).data) as RideRecord;
        setPassengerRides((prev) => {
          const exists = prev.some((r) => r.id === updated.id);
          return exists ? prev.map((r) => (r.id === updated.id ? updated : r)) : prev;
        });
      } catch {
        // ignore
      }
    });

    return () => {
      es.close();
    };
  }, [fetchBootstrap, checkProximityAlert]);

  const fetchMe = useCallback(async () => {
    try {
      const res = await authFetch('/api/me');
      if (!res.ok) return;
      const data = (await res.json()) as {
        user: UserProfile;
        driver: DriverProfile | null;
        rides: RideRecord[];
      };
      setProfile(data.user);
      setDriver(data.driver);
      setPassengerRides(data.rides);
    } catch (err) {
      console.error('Failed to sync profile:', err);
    }
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      if (u) {
        u.getIdToken()
          .then((tok) => setAuthToken(tok))
          .catch(() => setAuthToken(null));
        void fetchMe();
      } else {
        setAuthToken(null);
        setProfile(null);
        setDriver(null);
        setPassengerRides([]);
      }
    });
  }, [fetchMe]);

  const handleCompleteOnboarding = useCallback(() => {
    setShowOnboarding(false);
    try {
      localStorage.setItem('sentrya_onboarding_done', '1');
    } catch {
      // ignore
    }
  }, []);

  const handleReplayIntro = useCallback(() => {
    setAuthOpen(false);
    setShowOnboarding(true);
  }, []);

  const handleConfirmIncident = async (id: number) => {
    try {
      const res = await fetch(`/api/incidents/${id}/confirm`, { method: 'POST' });
      if (!res.ok) return;
      const data = (await res.json()) as { incident: IncidentRecord; promoted?: boolean };
      setIncidents((prev) => prev.map((i) => (i.id === id ? data.incident : i)));
      if (data.promoted) {
        showToast('Report reached 3 confirmations and is now live on the map.', 'success');
      } else {
        showToast('Confirmation recorded. Thank you for helping keep Nigeria safe.', 'info');
      }
    } catch (err) {
      console.error('Confirm incident failed:', err);
    }
  };

  const handleDismissNotification = async (id: number) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    try {
      await fetch(`/api/alerts/${id}/dismiss`, { method: 'POST' });
    } catch (err) {
      console.error('Dismiss alert failed:', err);
    }
  };

  const handleSyncLiveNews = async (focusState?: string, force = false) => {
    const res = await fetch('/api/alerts/sync-live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ focusState, force }),
    });
    const data = (await res.json()) as {
      added: number;
      cached?: boolean;
      summary: string;
      sources: Array<{ url: string; title?: string }>;
      cache?: AlertCacheMeta;
      incidents: IncidentRecord[];
      notifications: AlertNotification[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to fetch live alerts.');
    }
    setIncidents(data.incidents);
    setNotifications(data.notifications);
    if (data.cache) setAlertCacheMeta(data.cache);
    return { added: data.added, cached: data.cached, summary: data.summary, sources: data.sources };
  };

  const handleSaveFavoriteRoute = async (origin: string, destination: string, mode: string) => {
    if (!firebaseUser) {
      setAuthOpen(true);
      return;
    }
    const res = await authFetch('/api/me', {
      method: 'PATCH',
      body: JSON.stringify({ addFavoriteRoute: { origin, destination, mode } }),
    });
    if (res.ok) {
      const data = (await res.json()) as { user: UserProfile };
      setProfile(data.user);
    }
  };

  const handleRemoveFavoriteRoute = async (removeFavoriteRouteId: string) => {
    if (!firebaseUser) return;
    const res = await authFetch('/api/me', {
      method: 'PATCH',
      body: JSON.stringify({ removeFavoriteRouteId }),
    });
    if (res.ok) {
      const data = (await res.json()) as { user: UserProfile };
      setProfile(data.user);
    }
  };

  const activeAlertsCount = notifications.length;
  const activeRide =
    passengerRides.find(
      (r) => r.status === 'requested' || r.status === 'accepted' || r.status === 'en_route',
    ) ?? null;

  const navItems: Array<{ id: AppTab; label: string; icon: typeof MapIcon }> = [
    { id: 'map', label: 'Map', icon: MapIcon },
    { id: 'alerts', label: 'Alerts', icon: Bell },
    { id: 'travel', label: 'Travel', icon: Compass },
    { id: 'rides', label: 'Rides', icon: CarFront },
    { id: 'hotels', label: 'Stays', icon: BedDouble },
    { id: 'plans', label: 'Plans', icon: Sparkles },
  ];

  const handleSelectState = (state: string) => {
    setSelectedState(state);
    setFocusCoords(null);
  };

  const handleClearPresetDestination = useCallback(() => {
    setPresetMapDestination(null);
  }, []);

  if (publicTrackToken) {
    return (
      <ErrorBoundary>
        <PublicTripTracker token={publicTrackToken} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <APIProvider apiKey={MAPS_API_KEY} language="en" region="NG" libraries={['marker', 'places', 'routes']}>
      <div className="h-dvh w-full flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {/* Demo Key Quota Banner (top-level so it persists across tab switches) */}
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* First-Visit 15s SENTRYA Storytelling Introduction */}
        {!publicTrackToken && showOnboarding && (
          <SentryaIntroExperience onComplete={handleCompleteOnboarding} />
        )}

        {/* Compact Top Bar */}
        <header className="min-h-14 pt-safe shrink-0 px-3 sm:px-5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-4 z-30">
          <div className="flex items-center gap-6 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('map')}
              aria-label="SENTRYA Home"
              className="flex items-center shrink-0 whitespace-nowrap"
            >
              <SentryaLogo size="sm" />
            </button>

            <nav className="hidden lg:flex items-center gap-1">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`min-h-[38px] px-3.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                    {item.id === 'alerts' && activeAlertsCount > 0 && (
                      <span className="ml-1.5 text-xs font-mono-tabular text-rose-600 dark:text-rose-400">
                        {activeAlertsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Select Nigerian state"
              value={selectedState}
              onChange={(e) => handleSelectState(e.target.value)}
              className="hidden sm:block min-h-[36px] max-w-[160px] rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="All Nigeria">All Nigeria</option>
              {NIGERIAN_STATES.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <div className="hidden md:block">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={() => setSosOpen(true)}
              aria-label="Open Emergency SOS"
              className="relative min-h-[38px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm transition-colors"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>SOS</span>
              {voiceStatus.isListening && (
                <Mic className="w-3 h-3 text-emerald-300 animate-pulse" aria-label="Voice SOS active" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              aria-label="Account"
              className="min-h-[40px] px-3 rounded-xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <UserRound className="w-4 h-4" />
              <span className="hidden sm:inline">
                {firebaseUser
                  ? (profile?.fullName || firebaseUser.displayName || 'Account').split(' ')[0]
                  : 'Sign In'}
              </span>
            </button>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 flex flex-col min-h-0 relative overflow-hidden">
          {tripMonitor.activeAlert && (
            <div className="fixed top-20 right-3 z-40 max-w-sm rounded-2xl bg-rose-600 text-white shadow-2xl border border-rose-400/50 p-3.5 text-xs space-y-2.5">
              <div>
                <p className="font-extrabold leading-tight">{tripMonitor.activeAlert.title}</p>
                <p className="text-rose-100 mt-0.5 leading-snug">{tripMonitor.activeAlert.message}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSosOpen(true)}
                  className="flex-1 rounded-xl bg-white text-rose-700 px-3 py-1.5 text-[11px] font-bold whitespace-nowrap"
                >
                  Open SOS Drawer
                </button>
                <button
                  type="button"
                  onClick={tripMonitor.clearAlert}
                  className="rounded-xl border border-white/40 px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap"
                >
                  I’m Safe
                </button>
              </div>
            </div>
          )}

          {loadError && !loading && (
            <div className="bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 px-4 py-2 text-xs text-center">
              {loadError}{' '}
              <button
                type="button"
                onClick={() => void fetchBootstrap()}
                className="underline font-semibold ml-1"
              >
                Retry
              </button>
            </div>
          )}

          {activeTab === 'map' && (
            <SentryaMapView
              incidents={incidents}
              hotels={hotels}
              selectedState={selectedState}
              onSelectState={handleSelectState}
              focusCoords={focusCoords}
              presetDestination={presetMapDestination}
              onClearPresetDestination={handleClearPresetDestination}
              activeAlertsCount={activeAlertsCount}
              activeRide={activeRide}
              isDark={isDark}
              onOpenAlerts={(stateFilter) => {
                if (stateFilter) setSelectedState(stateFilter);
                setActiveTab('alerts');
              }}
              onOpenReport={(coords) => {
                if (coords) setUserCoords(coords);
                setReportPresetCoords(coords);
                setReportOpen(true);
              }}
              onOpenRides={() => {
                setRidesInitialMode('passenger');
                setActiveTab('rides');
              }}
              onOpenTravelCheck={() => setActiveTab('travel')}
              onOpenCheckin={() => setCheckinOpen(true)}
              onConfirmIncident={(id) => void handleConfirmIncident(id)}
              isOffline={isOffline}
              encryptedQueueCount={encryptedQueueCount}
              lastPanicSmsHref={lastPanicSmsHref}
              lastPanicAt={lastPanicAt}
              onTriggerOfflinePanic={handleInstantOfflinePanic}
              onClearPanicBanner={() => setLastPanicAt(null)}
              onOpenSosModal={() => setSosOpen(true)}
              auditReplayTrail={auditReplay?.trail ?? null}
              auditReplayLabel={auditReplay?.label ?? null}
              onClearAuditReplay={() => setAuditReplay(null)}
            />
          )}

          {activeTab === 'alerts' && (
            <AlertsView
              incidents={incidents}
              notifications={notifications}
              selectedState={selectedState}
              alertCacheMeta={alertCacheMeta}
              isOffline={isOffline}
              onSelectState={handleSelectState}
              onShowOnMap={(inc) => {
                setSelectedState(inc.state);
                setFocusCoords({ lat: inc.lat, lng: inc.lng, zoom: 13 });
                setActiveTab('map');
              }}
              onConfirmIncident={(id) => void handleConfirmIncident(id)}
              onDismissNotification={(id) => void handleDismissNotification(id)}
              onSyncLiveNews={handleSyncLiveNews}
              onOpenReport={() => setReportOpen(true)}
              onOpenModeration={() => setModerationOpen(true)}
              onInspectCorridor={(originState, destState) => {
                const orig = resolvePlaceCoords(originState);
                const dest = resolvePlaceCoords(destState);
                if (dest) {
                  setSelectedState(dest.state);
                  setPresetMapDestination({
                    label: destState,
                    lat: dest.lat,
                    lng: dest.lng,
                    origin: orig ? { lat: orig.lat, lng: orig.lng } : undefined,
                  });
                }
                setActiveTab('map');
              }}
            />
          )}

          {activeTab === 'rides' && (
            <RidesView
              firebaseUser={firebaseUser}
              selectedState={selectedState}
              driver={driver}
              passengerRides={passengerRides}
              onlineDriversCount={onlineDriversCount}
              initialMode={ridesInitialMode}
              onRequireAuth={() => setAuthOpen(true)}
              onRefreshMe={fetchMe}
              onOpenTravel={() => setActiveTab('travel')}
              onTrackOnMap={(ride) => {
                setSelectedState(
                  ride.serviceCity === 'Abuja'
                    ? 'Abuja (FCT)'
                    : ride.serviceCity === 'Port Harcourt'
                      ? 'Rivers'
                      : 'Lagos',
                );
                setFocusCoords({
                  lat: ride.driverLat ?? ride.pickupLat,
                  lng: ride.driverLng ?? ride.pickupLng,
                  zoom: 13,
                });
                setActiveTab('map');
              }}
            />
          )}

          {activeTab === 'travel' && (
            <TravelView
              travelOptions={travelOptions}
              incidents={incidents}
              isOffline={isOffline}
              onSaveFavoriteRoute={(o, d, m) => void handleSaveFavoriteRoute(o, d, m)}
              onViewCorridorOnMap={(originLabel, destLabel) => {
                const orig = resolvePlaceCoords(originLabel);
                const dest = resolvePlaceCoords(destLabel);
                if (dest) {
                  setSelectedState(dest.state);
                  setPresetMapDestination({
                    label: destLabel,
                    lat: dest.lat,
                    lng: dest.lng,
                    origin: orig ? { lat: orig.lat, lng: orig.lng } : undefined,
                  });
                }
                setActiveTab('map');
              }}
            />
          )}

          {activeTab === 'hotels' && (
            <HotelsView
              hotels={hotels}
              selectedState={selectedState}
              onSelectState={handleSelectState}
              onViewOnMap={(hotel) => {
                setSelectedState(hotel.state);
                setFocusCoords({ lat: hotel.lat, lng: hotel.lng, zoom: 14 });
                setActiveTab('map');
              }}
            />
          )}

          {activeTab === 'plans' && (
            <div className="flex-1 overflow-y-auto">
              <PlansAndOfflineView
                incidents={incidents}
                cacheMeta={alertCacheMeta}
                isOffline={isOffline}
                authToken={authToken}
                userName={profile?.fullName || firebaseUser?.displayName || undefined}
                userEmail={firebaseUser?.email || undefined}
                onNotify={showToast}
                onReplayIntro={handleReplayIntro}
                onReplayAuditTrail={(trail, label) => {
                  setAuditReplay({ trail, label });
                  setActiveTab('map');
                  showToast(`Replaying ${trail.length} GPS point(s) on map.`, 'success');
                }}
              />
            </div>
          )}

          {toast && (
            <div className="pointer-events-none fixed bottom-20 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 w-full max-w-md flex justify-center">
              <div
                className={`rounded-2xl px-4 py-2.5 text-xs font-semibold shadow-xl border ${
                  toast.tone === 'success'
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : toast.tone === 'warning'
                      ? 'bg-amber-600 text-white border-amber-500'
                      : 'bg-slate-900 text-white border-slate-700'
                }`}
              >
                {toast.message}
              </div>
            </div>
          )}
        </main>

        {/* Mobile Bottom Tab Bar */}
        <nav
          className="lg:hidden shrink-0 h-16 pb-safe border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md grid grid-cols-6 items-center z-30"
          aria-label="Primary navigation"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                  active
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className="relative">
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 2} />
                  {item.id === 'alerts' && activeAlertsCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {activeAlertsCount > 99 ? '99+' : activeAlertsCount}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Modals */}
        <IncidentReportModal
          isOpen={reportOpen}
          initialState={selectedState}
          initialCoords={reportPresetCoords}
          onClose={() => {
            setReportOpen(false);
            setReportPresetCoords(undefined);
          }}
          onSubmitted={(inc) => {
            setIncidents((prev) => (prev.some((i) => i.id === inc.id) ? prev : [inc, ...prev]));
            void fetchBootstrap();
          }}
        />

        <AuthModal
          isOpen={authOpen}
          onClose={() => setAuthOpen(false)}
          firebaseUser={firebaseUser}
          profile={profile}
          driver={driver}
          onSignedIn={(preferredRole) => {
            void fetchMe();
            if (preferredRole === 'driver') {
              setRidesInitialMode('driver');
              setActiveTab('rides');
            }
          }}
          onRemoveFavoriteRoute={(id) => void handleRemoveFavoriteRoute(id)}
          onOpenDriverSetup={() => {
            setRidesInitialMode('driver');
            setActiveTab('rides');
          }}
          onReplayIntro={handleReplayIntro}
        />
        <SosModal
          isOpen={sosOpen}
          onClose={() => setSosOpen(false)}
          selectedState={selectedState}
          settings={emergencySettings}
          onUpdateSettings={updateEmergencySettings}
          voiceStatus={voiceStatus}
          voiceTestMode={voiceTestMode}
          onToggleVoiceTestMode={setVoiceTestMode}
          arrivalCheckin={arrivalCheckin}
          onStartArrivalCheckin={(minutes, label) => {
            saveArrivalCheckin({
              label,
              targetTime: Date.now() + minutes * 60_000,
              escalated: false,
            });
            showToast(`Arrival check-in timer set for ${minutes} min.`, 'success');
          }}
          onCancelArrivalCheckin={() => {
            saveArrivalCheckin(null);
            showToast('Arrival check-in timer cancelled.', 'info');
          }}
          onCompleteArrivalCheckin={() => {
            saveArrivalCheckin(null);
            showToast('Marked safe — arrival check-in cleared!', 'success');
          }}
          onReplayAuditTrail={(trail, label) => {
            setAuditReplay({ trail, label });
            setActiveTab('map');
            showToast(`Replaying ${trail.length} GPS point(s) on map.`, 'success');
          }}
          triggeredByVoice={triggeredByVoice}
          onClearVoiceTrigger={() => setTriggeredByVoice(null)}
          pendingOfflineCount={pendingOfflineCount}
          pendingOfflinePingCount={pendingOfflinePingCount}
          offlineTrailCount={offlineTrailCount}
          liveGps={liveGps}
          autoSmsAlert={autoSmsAlert}
          onClearAutoSmsAlert={() => setAutoSmsAlert(null)}
          isOffline={isOffline}
          hasActiveCheckin={Boolean(activeCheckin && activeCheckin.status !== 'safe_arrived')}
          activeCheckinContact={
            activeCheckin
              ? { name: activeCheckin.contactName, phone: activeCheckin.contactPhone }
              : null
          }
          onPushCheckinSos={() => void pushCheckinSos('Manual SOS triggered by traveler.')}
        />

        <TripCheckinModal
          isOpen={checkinOpen}
          onClose={() => setCheckinOpen(false)}
          userName={profile?.fullName || firebaseUser?.displayName || undefined}
          selectedState={selectedState}
          userCoords={userCoords}
          activeCheckin={activeCheckin}
          onCheckinChange={setActiveCheckin}
          authToken={authToken}
          onNotify={showToast}
          tripMonitor={{
            enabled: emergencySettings.tripMonitorEnabled,
            status: tripMonitor.status,
            lastDeviationKm: tripMonitor.lastDeviationKm,
            stoppedSeconds: tripMonitor.stoppedSeconds,
            deviationKm: emergencySettings.deviationKm,
            stopAlertMinutes: emergencySettings.stopAlertMinutes,
            onToggle: (next) => updateEmergencySettings({ tripMonitorEnabled: next }),
            onSimulateDeviation: tripMonitor.simulateDeviation,
            onSimulateLongStop: tripMonitor.simulateLongStop,
          }}
        />

        <ModerationDrawer
          isOpen={moderationOpen}
          onClose={() => setModerationOpen(false)}
          authToken={authToken}
          onRequireAuth={() => {
            setModerationOpen(false);
            setAuthOpen(true);
          }}
          onModerated={(updated) => {
            setIncidents((prev) =>
              updated.moderationStatus === 'rejected'
                ? prev.filter((i) => i.id !== updated.id)
                : prev.some((i) => i.id === updated.id)
                  ? prev.map((i) => (i.id === updated.id ? updated : i))
                  : [updated, ...prev],
            );
          }}
          onNotify={showToast}
        />
      </div>
    </APIProvider>
    </ErrorBoundary>
  );
}
