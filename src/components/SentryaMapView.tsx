import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  BedDouble,
  CarFront,
  ChevronDown,
  ChevronUp,
  Clock,
  LocateFixed,
  Lock,
  Navigation,
  Share2,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { PlacesSearchInput } from './PlacesSearchInput';
import {
  findStateByName,
  formatNgn,
  getCategoryLabel,
  isNightTimeWAT,
  MAJOR_HIGHWAYS,
  NIGERIA_CENTER,
  NIGERIAN_STATES,
} from '../lib/nigeria';
import { calculatePolylineRiskIndex, type RiskLevel } from '../lib/corridorRisk';
import type { HotelRecord, IncidentRecord, RideRecord } from '../types';

export type RoutePreference = 'safest' | 'balanced' | 'fastest';

interface ComputedRouteSummary {
  mode: RoutePreference;
  label: string;
  durationMin: number;
  distanceKm: number;
  safetyScore: number;
  riskIndex: number;
  riskLevel: RiskLevel;
  riskLabel: 'Low Risk' | 'Moderate Risk' | 'High Risk';
  nearbyRisks: number;
  dangerCount: number;
  cautionCount: number;
  topHazard: { title: string; category: string; distanceKm: number; severity: string } | null;
  statesCrossed: string[];
  color: string;
  note: string;
}

interface SentryaMapViewProps {
  incidents: IncidentRecord[];
  hotels: HotelRecord[];
  selectedState: string;
  onSelectState: (state: string) => void;
  focusCoords: { lat: number; lng: number; zoom?: number } | null;
  presetDestination?: { label: string; lat: number; lng: number; origin?: { lat: number; lng: number } } | null;
  onClearPresetDestination?: () => void;
  activeAlertsCount: number;
  activeRide: RideRecord | null;
  isDark: boolean;
  onOpenAlerts: (stateFilter?: string) => void;
  onOpenReport: (presetCoords?: { lat: number; lng: number }) => void;
  onOpenRides: () => void;
  onOpenTravelCheck: () => void;
  onOpenCheckin: () => void;
  onConfirmIncident: (id: number) => void;
  isOffline?: boolean;
  encryptedQueueCount?: number;
  lastPanicSmsHref?: string | null;
  lastPanicAt?: number | null;
  onTriggerOfflinePanic?: () => void;
  onClearPanicBanner?: () => void;
  onOpenSosModal?: () => void;
  auditReplayTrail?: Array<{ lat: number; lng: number; timestamp: number }> | null;
  auditReplayLabel?: string | null;
  onClearAuditReplay?: () => void;
}

interface CachedHighwayForecast {
  highways: Array<{
    id: 'lagos-ibadan' | 'abuja-kaduna' | 'east-west' | 'benin-ore';
    name: string;
    peakWindowWat: string;
    safestWindowWat: string;
    peakRiskScore: number;
    avgRiskScore: number;
    recommendedMode: string;
  }>;
  hourlyPoints: Array<{
    hourWat: string;
    lagosIbadan: number;
    abujaKaduna: number;
    eastWest: number;
    beninOre: number;
  }>;
}

function AuditReplayOverlay({
  trail,
}: {
  trail: Array<{ lat: number; lng: number; timestamp: number }> | null | undefined;
}) {
  const map = useMap();
  const polyRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (polyRef.current) {
      polyRef.current.setMap(null);
      polyRef.current = null;
    }
    if (!map || !trail || trail.length === 0) return;

    const path = trail.map((p) => ({ lat: p.lat, lng: p.lng }));
    if (path.length >= 2) {
      polyRef.current = new google.maps.Polyline({
        path,
        map,
        geodesic: true,
        strokeColor: '#10b981',
        strokeOpacity: 0.9,
        strokeWeight: 4,
        icons: [
          {
            icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 2.5, strokeColor: '#059669' },
            offset: '50%',
            repeat: '120px',
          },
        ],
      });
      const bounds = new google.maps.LatLngBounds();
      path.forEach((pt) => bounds.extend(pt));
      map.fitBounds(bounds, 72);
    } else {
      map.panTo(path[0]);
      map.setZoom(14);
    }

    return () => {
      if (polyRef.current) {
        polyRef.current.setMap(null);
        polyRef.current = null;
      }
    };
  }, [map, trail]);

  return null;
}

function HighwayCorridorsOverlay({ visible }: { visible: boolean }) {
  const map = useMap();
  const linesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    linesRef.current.forEach((p) => p.setMap(null));
    linesRef.current = [];
    if (!map || !visible) return;

    linesRef.current = MAJOR_HIGHWAYS.map((hw) => {
      const color =
        hw.status === 'danger' ? '#ef4444' : hw.status === 'caution' ? '#f59e0b' : '#10b981';
      return new google.maps.Polyline({
        path: hw.path,
        map,
        strokeColor: color,
        strokeOpacity: 0.48,
        strokeWeight: 4,
        geodesic: true,
      });
    });

    return () => {
      linesRef.current.forEach((p) => p.setMap(null));
      linesRef.current = [];
    };
  }, [map, visible]);

  return null;
}

function CameraController({
  target,
  fallbackState,
}: {
  target: { lat: number; lng: number; zoom?: number } | null;
  fallbackState: string;
}) {
  const map = useMap();
  const prevKeyRef = useRef('');

  useEffect(() => {
    if (!map) return;
    let nextLat = NIGERIA_CENTER.lat;
    let nextLng = NIGERIA_CENTER.lng;
    let nextZoom = 6;

    if (target) {
      nextLat = target.lat;
      nextLng = target.lng;
      nextZoom = target.zoom ?? 13;
    } else if (fallbackState && fallbackState !== 'All Nigeria') {
      const st = findStateByName(fallbackState);
      if (st) {
        nextLat = st.lat;
        nextLng = st.lng;
        nextZoom = st.zoom;
      }
    }

    const key = `${nextLat.toFixed(4)},${nextLng.toFixed(4)},${nextZoom}`;
    if (prevKeyRef.current === key) return;
    prevKeyRef.current = key;
    map.panTo({ lat: nextLat, lng: nextLng });
    map.setZoom(nextZoom);
  }, [map, target, fallbackState]);

  return null;
}

function RouteCalculatorOverlay({
  origin,
  destination,
  incidents,
  selectedMode,
  onComputed,
  onError,
  onLoading,
}: {
  origin: { lat: number; lng: number } | null;
  destination: { lat: number; lng: number } | null;
  incidents: IncidentRecord[];
  selectedMode: RoutePreference;
  onComputed: (routes: ComputedRouteSummary[]) => void;
  onError: (msg: string | null) => void;
  onLoading: (loading: boolean) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const routesRef = useRef<google.maps.routes.Route[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const onComputedRef = useRef(onComputed);
  const onErrorRef = useRef(onError);
  const onLoadingRef = useRef(onLoading);
  const incidentsRef = useRef(incidents);
  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const selectedModeRef = useRef(selectedMode);

  useEffect(() => {
    onComputedRef.current = onComputed;
    onErrorRef.current = onError;
    onLoadingRef.current = onLoading;
    incidentsRef.current = incidents;
    originRef.current = origin;
    destinationRef.current = destination;
    selectedModeRef.current = selectedMode;
  });

  const originKey = origin ? `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}` : '';
  const destKey = destination ? `${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}` : '';

  const drawSelectedRoute = useCallback(
    (mode: RoutePreference) => {
      if (!map) return;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      const available = routesRef.current;
      if (available.length === 0) return;

      const idx =
        mode === 'fastest'
          ? 0
          : mode === 'safest'
            ? Math.min(available.length - 1, available.length > 2 ? 2 : available.length - 1)
            : Math.min(available.length - 1, 1);

      const chosen = available[idx] ?? available[0];
      const strokeColor =
        mode === 'safest' ? '#10b981' : mode === 'balanced' ? '#2563eb' : '#f59e0b';

      const newLines = chosen.createPolylines();
      newLines.forEach((line: google.maps.Polyline) => {
        line.setOptions({
          strokeColor,
          strokeWeight: 6,
          strokeOpacity: 0.92,
        });
        line.setMap(map);
      });
      polylinesRef.current = newLines;
    },
    [map],
  );

  useEffect(() => {
    drawSelectedRoute(selectedMode);
  }, [selectedMode, drawSelectedRoute]);

  useEffect(() => {
    if (!originKey || !destKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      routesRef.current = [];
      lastKeyRef.current = null;
      onComputedRef.current([]);
      onErrorRef.current(null);
      return;
    }

    if (!routesLib || !map || !originRef.current || !destinationRef.current) return;
    const key = `${originKey}->${destKey}`;
    if (lastKeyRef.current === key) return;

    let cancelled = false;
    lastKeyRef.current = key;
    onLoadingRef.current(true);
    onErrorRef.current(null);

    const request: google.maps.routes.ComputeRoutesRequest = {
      origin: originRef.current,
      destination: destinationRef.current,
      travelMode: 'DRIVING' as google.maps.TravelMode,
      computeAlternativeRoutes: true,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    routesLib.Route.computeRoutes(request)
      .then(({ routes }) => {
        if (cancelled) return;
        onLoadingRef.current(false);
        if (!routes || routes.length === 0) {
          onErrorRef.current('No driving route found between these points.');
          onComputedRef.current([]);
          return;
        }

        routesRef.current = routes;
        const night = isNightTimeWAT();
        const fastestRaw = routes[0];
        const balancedRaw = routes[1] ?? routes[0];
        const safestRaw = routes[2] ?? routes[1] ?? routes[0];

        const toPath = (r: google.maps.routes.Route) =>
          (r.path ?? []).map((p) => ({
            lat: Number(typeof p.lat === 'number' ? p.lat : (p as unknown as google.maps.LatLng).lat()),
            lng: Number(typeof p.lng === 'number' ? p.lng : (p as unknown as google.maps.LatLng).lng()),
          }));

        const fastReport = calculatePolylineRiskIndex(toPath(fastestRaw), incidentsRef.current, { nightTime: night });
        const balReport = calculatePolylineRiskIndex(toPath(balancedRaw), incidentsRef.current, { nightTime: night });
        const safeReport = calculatePolylineRiskIndex(toPath(safestRaw), incidentsRef.current, { nightTime: night });

        const toHazard = (rep: typeof safeReport) =>
          rep.hits[0]
            ? {
                title: rep.hits[0].incident.title,
                category: getCategoryLabel(rep.hits[0].incident.category),
                distanceKm: rep.hits[0].distanceFromCorridorKm,
                severity: rep.hits[0].incident.severity,
              }
            : null;

        const safeIndex = Math.max(6, Math.min(safeReport.riskIndex, balReport.riskIndex - (routes.length > 1 ? 0 : 4)));

        const options: ComputedRouteSummary[] = [
          {
            mode: 'safest',
            label: 'Safest Route',
            durationMin: Math.max(1, Math.round((safestRaw.durationMillis ?? 0) / 60000) + (routes.length === 1 ? 6 : 0)),
            distanceKm: Number(((safestRaw.distanceMeters ?? 0) / 1000).toFixed(1)),
            safetyScore: 100 - safeIndex,
            riskIndex: safeIndex,
            riskLevel: safeIndex >= 60 ? 'high' : safeIndex >= 30 ? 'moderate' : 'low',
            riskLabel: safeIndex >= 60 ? 'High Risk' : safeIndex >= 30 ? 'Moderate Risk' : 'Low Risk',
            nearbyRisks: safeReport.totalActiveCount,
            dangerCount: safeReport.dangerCount,
            cautionCount: safeReport.cautionCount,
            topHazard: toHazard(safeReport),
            statesCrossed: safeReport.statesCrossed,
            color: '#10b981',
            note: safeReport.summary,
          },
          {
            mode: 'balanced',
            label: 'Balanced Route',
            durationMin: Math.max(1, Math.round((balancedRaw.durationMillis ?? 0) / 60000)),
            distanceKm: Number(((balancedRaw.distanceMeters ?? 0) / 1000).toFixed(1)),
            safetyScore: balReport.safetyScore,
            riskIndex: balReport.riskIndex,
            riskLevel: balReport.riskLevel,
            riskLabel: balReport.riskLabel,
            nearbyRisks: balReport.totalActiveCount,
            dangerCount: balReport.dangerCount,
            cautionCount: balReport.cautionCount,
            topHazard: toHazard(balReport),
            statesCrossed: balReport.statesCrossed,
            color: '#2563eb',
            note: balReport.summary,
          },
          {
            mode: 'fastest',
            label: 'Fastest Route',
            durationMin: Math.max(1, Math.round((fastestRaw.durationMillis ?? 0) / 60000)),
            distanceKm: Number(((fastestRaw.distanceMeters ?? 0) / 1000).toFixed(1)),
            safetyScore: fastReport.safetyScore,
            riskIndex: fastReport.riskIndex,
            riskLevel: fastReport.riskLevel,
            riskLabel: fastReport.riskLabel,
            nearbyRisks: fastReport.totalActiveCount,
            dangerCount: fastReport.dangerCount,
            cautionCount: fastReport.cautionCount,
            topHazard: toHazard(fastReport),
            statesCrossed: fastReport.statesCrossed,
            color: '#f59e0b',
            note: fastReport.summary,
          },
        ];

        onComputedRef.current(options);
        drawSelectedRoute(selectedModeRef.current);
        if (fastestRaw.viewport) {
          map.fitBounds(fastestRaw.viewport, 64);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        onLoadingRef.current(false);
        const msg = String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Route.computeRoutes failed:', err);
        onErrorRef.current('Unable to compute live route. Try another Nigerian destination.');
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, drawSelectedRoute]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

export function SentryaMapView({
  incidents,
  hotels,
  selectedState,
  onSelectState,
  focusCoords,
  presetDestination,
  onClearPresetDestination,
  activeAlertsCount,
  activeRide,
  isDark,
  onOpenAlerts,
  onOpenReport,
  onOpenRides,
  onOpenTravelCheck,
  onOpenCheckin,
  onConfirmIncident,
  isOffline = false,
  encryptedQueueCount = 0,
  lastPanicSmsHref = null,
  lastPanicAt = null,
  onTriggerOfflinePanic,
  onClearPanicBanner,
  onOpenSosModal,
  auditReplayTrail = null,
  auditReplayLabel = null,
  onClearAuditReplay,
}: SentryaMapViewProps) {
  const [searchValue, setSearchValue] = useState('');
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [destination, setDestination] = useState<{ label: string; lat: number; lng: number } | null>(null);
  const [customOrigin, setCustomOrigin] = useState<{ lat: number; lng: number } | null>(null);
  const [routeMode, setRouteMode] = useState<RoutePreference>('safest');
  const [routesSummary, setRoutesSummary] = useState<ComputedRouteSummary[]>([]);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [showHotels, setShowHotels] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState<IncidentRecord | null>(null);
  const [selectedHotel, setSelectedHotel] = useState<HotelRecord | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [highwayForecast, setHighwayForecast] = useState<CachedHighwayForecast | null>(() => {
    try {
      const raw = localStorage.getItem('sentrya_highway_forecast_v1');
      return raw ? (JSON.parse(raw) as CachedHighwayForecast) : null;
    } catch {
      return null;
    }
  });

  // Silently hydrate AI highway forecast once when planning a route if not cached yet
  useEffect(() => {
    if (!destination || highwayForecast || isOffline) return;
    let cancelled = false;
    fetch('/api/threats/highway-forecast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: false }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.highways) && Array.isArray(data.hourlyPoints)) {
          setHighwayForecast(data as CachedHighwayForecast);
          try {
            localStorage.setItem('sentrya_highway_forecast_v1', JSON.stringify(data));
          } catch {
            // ignore storage errors
          }
        }
      })
      .catch(() => {
        // silent fail — corridor risk index still works from local incident records
      });
    return () => {
      cancelled = true;
    };
  }, [destination, highwayForecast, isOffline]);

  const routeRiskWindow = useMemo(() => {
    if (!destination || !highwayForecast) return null;
    const text = `${destination.label} ${selectedState}`.toLowerCase();
    const matchRules: Array<{
      id: 'lagos-ibadan' | 'abuja-kaduna' | 'east-west' | 'benin-ore';
      key: 'lagosIbadan' | 'abujaKaduna' | 'eastWest' | 'beninOre';
      keywords: string[];
    }> = [
      { id: 'abuja-kaduna', key: 'abujaKaduna', keywords: ['kaduna', 'abuja', 'zaria', 'fct', 'niger'] },
      { id: 'lagos-ibadan', key: 'lagosIbadan', keywords: ['ibadan', 'oyo', 'ogun', 'sagamu', 'lagos'] },
      { id: 'benin-ore', key: 'beninOre', keywords: ['benin', 'edo', 'ore', 'ondo', 'akure'] },
      { id: 'east-west', key: 'eastWest', keywords: ['port harcourt', 'rivers', 'warri', 'delta', 'bayelsa', 'yenagoa'] },
    ];
    const matched = matchRules.find((r) => r.keywords.some((kw) => text.includes(kw)));
    if (!matched) return null;
    const hw = highwayForecast.highways.find((h) => h.id === matched.id);
    if (!hw) return null;
    const watHour = (new Date().getUTCHours() + 1) % 24;
    const slot = `${String(Math.floor(watHour / 2) * 2).padStart(2, '0')}:00`;
    const pt = highwayForecast.hourlyPoints.find((p) => p.hourWat === slot);
    const currentScore = pt ? pt[matched.key] : hw.avgRiskScore;
    return {
      ...hw,
      currentSlot: slot,
      currentScore,
    };
  }, [destination, highwayForecast, selectedState]);

  useEffect(() => {
    if (!presetDestination) return;
    setDestination({
      label: presetDestination.label,
      lat: presetDestination.lat,
      lng: presetDestination.lng,
    });
    setSearchValue(presetDestination.label);
    setCustomOrigin(presetDestination.origin ?? null);
    setRouteMode('safest');
    onClearPresetDestination?.();
  }, [presetDestination, onClearPresetDestination]);

  const visibleIncidents = useMemo(
    () =>
      incidents.filter(
        (i) =>
          i.moderationStatus !== 'rejected' &&
          (selectedState === 'All Nigeria' || i.state === selectedState),
      ),
    [incidents, selectedState],
  );

  const visibleHotels = useMemo(
    () =>
      !showHotels
        ? []
        : selectedState === 'All Nigeria'
          ? hotels
          : hotels.filter((h) => h.state === selectedState),
    [hotels, selectedState, showHotels],
  );

  const routeOrigin = useMemo(() => {
    if (customOrigin) return customOrigin;
    if (userLocation) return userLocation;
    const st = findStateByName(selectedState);
    if (st) return { lat: st.lat, lng: st.lng };
    return { lat: 6.5244, lng: 3.3792 }; // Lagos fallback
  }, [customOrigin, userLocation, selectedState]);

  const selectedRouteSummary = useMemo(
    () => routesSummary.find((r) => r.mode === routeMode) ?? routesSummary[0] ?? null,
    [routesSummary, routeMode],
  );

  const handleLocate = () => {
    if (!navigator.geolocation) {
      setGeoMessage('Location services unavailable on this browser.');
      return;
    }
    setLocating(true);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setGeoMessage('Enable location access to center on your GPS position.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const quickCities = [
    { label: 'All Nigeria', state: 'All Nigeria' },
    { label: 'Lagos', state: 'Lagos' },
    { label: 'Abuja', state: 'Abuja (FCT)' },
    { label: 'Port Harcourt', state: 'Rivers' },
  ];

  const night = isNightTimeWAT();

  return (
    <div className="relative flex-1 h-full w-full overflow-hidden bg-slate-200 dark:bg-slate-900">
      <GoogleMap
        defaultCenter={NIGERIA_CENTER}
        defaultZoom={6}
        mapId="DEMO_MAP_ID"
        colorScheme={isDark ? 'DARK' : 'LIGHT'}
        gestureHandling="greedy"
        disableDefaultUI
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="h-full w-full"
        onClick={() => {
          setSelectedIncident(null);
          setSelectedHotel(null);
        }}
      >
        <CameraController
          target={
            focusCoords ?? (destination ? { lat: destination.lat, lng: destination.lng, zoom: 12 } : null)
          }
          fallbackState={selectedState}
        />
        <HighwayCorridorsOverlay visible={selectedState === 'All Nigeria' && !destination && !auditReplayTrail} />
        <AuditReplayOverlay trail={auditReplayTrail} />
        {auditReplayTrail && auditReplayTrail.length > 0 && (
          <>
            <AdvancedMarker position={{ lat: auditReplayTrail[0].lat, lng: auditReplayTrail[0].lng }} title="Replay Start">
              <Pin background="#059669" borderColor="#ffffff" glyphColor="#ffffff" scale={0.9} />
            </AdvancedMarker>
            {auditReplayTrail.length > 1 && (
              <AdvancedMarker
                position={{
                  lat: auditReplayTrail[auditReplayTrail.length - 1].lat,
                  lng: auditReplayTrail[auditReplayTrail.length - 1].lng,
                }}
                title="Replay End"
              >
                <Pin background="#e11d48" borderColor="#ffffff" glyphColor="#ffffff" scale={0.9} />
              </AdvancedMarker>
            )}
          </>
        )}
        <RouteCalculatorOverlay
          origin={destination ? routeOrigin : null}
          destination={destination ? { lat: destination.lat, lng: destination.lng } : null}
          incidents={incidents}
          selectedMode={routeMode}
          onComputed={setRoutesSummary}
          onError={setRouteError}
          onLoading={setRouteLoading}
        />

        {/* User live location */}
        {userLocation && (
          <AdvancedMarker position={userLocation} title="Your location">
            <div className="w-5 h-5 rounded-full bg-sky-500 border-2 border-white shadow-lg" />
          </AdvancedMarker>
        )}

        {/* Destination pin */}
        {destination && (
          <AdvancedMarker position={{ lat: destination.lat, lng: destination.lng }} title={destination.label}>
            <Pin background="#0f172a" borderColor="#10b981" glyphColor="#10b981" scale={1.15} />
          </AdvancedMarker>
        )}

        {/* Active Ride Approaching Driver Pin */}
        {activeRide && activeRide.driverLat && activeRide.driverLng && (
          <AdvancedMarker
            position={{ lat: activeRide.driverLat, lng: activeRide.driverLng }}
            title={`Driver: ${activeRide.driverName ?? 'Assigned'}`}
          >
            <div className="flex items-center justify-center w-9 h-9 rounded-full bg-sky-600 text-white border-2 border-white shadow-xl">
              <CarFront className="w-4 h-4" />
            </div>
          </AdvancedMarker>
        )}

        {/* Incident Pins */}
        {visibleIncidents.map((inc) => {
          const isPending = inc.moderationStatus === 'pending_review';
          const bg = isPending
            ? '#94a3b8'
            : inc.severity === 'danger'
              ? '#dc2626'
              : inc.severity === 'caution'
                ? '#d97706'
                : '#16a34a';
          const border = isPending
            ? '#d97706'
            : inc.severity === 'danger'
              ? '#7f1d1d'
              : inc.severity === 'caution'
                ? '#78350f'
                : '#14532d';
          return (
            <AdvancedMarker
              key={`inc-${inc.id}`}
              position={{ lat: inc.lat, lng: inc.lng }}
              title={isPending ? `${inc.title} (Pending verification)` : inc.title}
              onClick={() => {
                setSelectedHotel(null);
                setSelectedIncident(inc);
              }}
            >
              <Pin
                background={bg}
                borderColor={border}
                glyphColor="#ffffff"
                scale={isPending ? 0.8 : 0.95}
              />
            </AdvancedMarker>
          );
        })}

        {/* Safe Hotel Pins */}
        {visibleHotels.map((hotel) => (
          <AdvancedMarker
            key={`hotel-${hotel.id}`}
            position={{ lat: hotel.lat, lng: hotel.lng }}
            title={hotel.name}
            onClick={() => {
              setSelectedIncident(null);
              setSelectedHotel(hotel);
            }}
          >
            <div className="flex items-center justify-center w-8 h-8 rounded-full bg-indigo-600 text-white border-2 border-white shadow-md">
              <BedDouble className="w-4 h-4" />
            </div>
          </AdvancedMarker>
        ))}

        {/* Incident InfoWindow */}
        {selectedIncident && (
          <InfoWindow
            position={{ lat: selectedIncident.lat, lng: selectedIncident.lng }}
            maxWidth={280}
            onCloseClick={() => setSelectedIncident(null)}
          >
            <div className="text-slate-900 space-y-2 p-1">
              <div className="text-xs font-semibold text-slate-600">
                {getCategoryLabel(selectedIncident.category)} · {selectedIncident.city},{' '}
                {selectedIncident.state}
              </div>
              <p className="text-sm font-bold leading-snug">{selectedIncident.title}</p>
              <p className="text-xs leading-relaxed text-slate-600">
                {selectedIncident.description}
              </p>
              {selectedIncident.photoUrl && (
                <img
                  src={selectedIncident.photoUrl}
                  alt={selectedIncident.title}
                  className="w-full h-24 object-cover rounded-lg"
                />
              )}
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onConfirmIncident(selectedIncident.id)}
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  {selectedIncident.moderationStatus === 'pending_review'
                    ? `Confirm (${selectedIncident.verifiedCount}/3 needed)`
                    : `Confirm report (${selectedIncident.verifiedCount})`}
                </button>
                {selectedIncident.sourceUrl && (
                  <a
                    href={selectedIncident.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-sky-700 hover:underline"
                  >
                    Source
                  </a>
                )}
              </div>
            </div>
          </InfoWindow>
        )}

        {/* Hotel InfoWindow */}
        {selectedHotel && (
          <InfoWindow
            position={{ lat: selectedHotel.lat, lng: selectedHotel.lng }}
            maxWidth={260}
            onCloseClick={() => setSelectedHotel(null)}
          >
            <div className="text-slate-900 space-y-1.5 p-1">
              <p className="text-xs font-semibold text-emerald-700">
                Safety {selectedHotel.safetyScore}/100 · {selectedHotel.city}
              </p>
              <p className="text-sm font-bold">{selectedHotel.name}</p>
              <p className="text-xs text-slate-600">{selectedHotel.address}</p>
              <p className="text-xs font-semibold tabular-nums">
                {formatNgn(selectedHotel.priceMinNgn)} – {formatNgn(selectedHotel.priceMaxNgn)} / night
              </p>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {/* Top Floating Search & Quick City Tabs */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-col gap-2.5 max-w-xl">
        <div className="pointer-events-auto">
          <PlacesSearchInput
            placeholder="Where are you going in Nigeria?"
            value={searchValue}
            onChange={setSearchValue}
            onSelect={(sel) => setDestination(sel)}
          />
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {quickCities.map((c) => {
            const active = selectedState === c.state;
            return (
              <button
                key={c.state}
                type="button"
                onClick={() => onSelectState(c.state)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors shadow-sm ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {c.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowHotels((s) => !s)}
            className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 shadow-sm transition-colors ${
              showHotels
                ? 'bg-indigo-600 text-white'
                : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700'
            }`}
          >
            <BedDouble className="w-3.5 h-3.5" />
            Hotels
          </button>

          <select
            aria-label="Jump to any Nigerian state on map"
            value={selectedState}
            onChange={(e) => onSelectState(e.target.value)}
            className="min-h-[36px] rounded-xl bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 px-2.5 text-xs font-semibold shadow-sm shrink-0"
          >
            <option value="All Nigeria">All States</option>
            {NIGERIAN_STATES.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {geoMessage && (
          <div className="pointer-events-auto rounded-xl bg-amber-50 dark:bg-amber-950/90 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 text-xs px-3 py-2 flex items-center justify-between gap-2 shadow">
            <span>{geoMessage}</span>
            <button type="button" onClick={() => setGeoMessage(null)} aria-label="Dismiss message">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Right Side Utility Controls (Locate + Working Active Alerts Trigger) */}
      <div className="absolute right-3 top-28 sm:top-3 z-20 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => onOpenAlerts(selectedState !== 'All Nigeria' ? selectedState : undefined)}
          className="inline-flex items-center gap-2 min-h-[42px] px-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-950/30 transition-colors whitespace-nowrap"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span className="tabular-nums">{activeAlertsCount} Active Alerts</span>
        </button>

        <button
          type="button"
          onClick={handleLocate}
          disabled={locating}
          aria-label="Center on my location"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          <LocateFixed className={`w-5 h-5 ${locating ? 'animate-pulse text-emerald-500' : ''}`} />
        </button>
      </div>

      {/* Persistent Floating Offline Panic Button Widget */}
      {onTriggerOfflinePanic && (
        <div className="absolute right-3 bottom-20 sm:bottom-5 z-30 flex flex-col items-end gap-2 max-w-[260px]">
          {lastPanicAt && (
            <div className="w-full rounded-2xl bg-slate-950/95 text-white border border-rose-500/50 shadow-2xl p-3 space-y-2 backdrop-blur-md">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>Encrypted Panic Queued</span>
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug tabular-nums">
                    {encryptedQueueCount} AES-GCM record{encryptedQueueCount === 1 ? '' : 's'} secured
                    {isOffline ? ' offline.' : ' & syncing.'}
                  </p>
                </div>
                {onClearPanicBanner && (
                  <button
                    type="button"
                    onClick={onClearPanicBanner}
                    aria-label="Dismiss panic confirmation"
                    className="p-1 rounded-lg text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {lastPanicSmsHref && (
                  <a
                    href={lastPanicSmsHref}
                    className="flex-1 min-h-[34px] px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center whitespace-nowrap"
                  >
                    Send SMS
                  </a>
                )}
                {onOpenSosModal && (
                  <button
                    type="button"
                    onClick={onOpenSosModal}
                    className="flex-1 min-h-[34px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold whitespace-nowrap"
                  >
                    SOS Panel
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onTriggerOfflinePanic}
            aria-label="Trigger Offline Panic SOS — queues encrypted GPS breadcrumb and SMS alert"
            className="min-h-[54px] px-4 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-2xl shadow-rose-950/60 ring-2 ring-white/85 dark:ring-slate-900 inline-flex items-center gap-2.5 transition-all"
          >
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <div className="text-left leading-tight">
              <span className="block text-xs font-extrabold tracking-wide whitespace-nowrap">
                PANIC SOS
              </span>
              <span className="block text-[10px] font-medium text-rose-100 whitespace-nowrap tabular-nums">
                {isOffline ? 'Offline · Encrypted' : encryptedQueueCount > 0 ? `${encryptedQueueCount} queued` : 'GPS + SMS Ready'}
              </span>
            </div>
          </button>

          {(isOffline || encryptedQueueCount > 0) && !lastPanicAt && (
            <div className="rounded-xl bg-slate-950/90 text-white border border-white/15 px-2.5 py-1 text-[10px] font-semibold inline-flex items-center gap-1.5 shadow-lg tabular-nums">
              {isOffline ? <WifiOff className="w-3 h-3 text-amber-400" /> : <Lock className="w-3 h-3 text-emerald-400" />}
              <span>
                {encryptedQueueCount > 0
                  ? `${encryptedQueueCount} encrypted queued`
                  : 'Ready offline'}
              </span>
            </div>
          )}
        </div>
      )}

      {auditReplayTrail && auditReplayTrail.length > 0 && (
        <div className="absolute top-16 left-3 z-20 rounded-2xl bg-slate-900/95 text-white border border-emerald-500/50 shadow-xl px-3.5 py-2 flex items-center gap-3 text-xs backdrop-blur-md">
          <div className="min-w-0">
            <p className="font-bold text-emerald-400 leading-tight">Audit Trail Replay</p>
            <p className="text-[11px] text-slate-300 truncate max-w-[200px]">
              {auditReplayLabel || 'Exported GPS trail'} · {auditReplayTrail.length} pts
            </p>
          </div>
          {onClearAuditReplay && (
            <button
              type="button"
              onClick={onClearAuditReplay}
              className="p-1 rounded-lg hover:bg-white/10 text-slate-300"
              aria-label="Clear audit trail replay"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Bottom Collapsible Drawer: keeps the map calm & uncluttered */}
      <div className="absolute bottom-3 left-3 right-3 z-20 max-w-xl lg:left-3">
        {destination ? (
          <div className="rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Route options {night ? '· Night safety prioritized' : ''}
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  To: {destination.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDestination(null);
                  setCustomOrigin(null);
                  setSearchValue('');
                  setRoutesSummary([]);
                }}
                aria-label="Clear route"
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {routeLoading && (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                Calculating safest, balanced, and fastest paths & live risk index…
              </p>
            )}
            {routeError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{routeError}</p>
            )}

            {routesSummary.length > 0 && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  {routesSummary.map((r) => {
                    const active = routeMode === r.mode;
                    const riskColor =
                      r.riskLevel === 'high'
                        ? active
                          ? 'text-rose-300 dark:text-rose-900'
                          : 'text-rose-600 dark:text-rose-400'
                        : r.riskLevel === 'moderate'
                          ? active
                            ? 'text-amber-300 dark:text-amber-900'
                            : 'text-amber-600 dark:text-amber-400'
                          : active
                            ? 'text-emerald-300 dark:text-emerald-900'
                            : 'text-emerald-600 dark:text-emerald-400';
                    return (
                      <button
                        key={r.mode}
                        type="button"
                        onClick={() => setRouteMode(r.mode)}
                        className={`text-left rounded-2xl p-2.5 border transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-500 dark:text-slate-950 dark:border-emerald-400'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-bold capitalize">{r.mode}</span>
                          <span className={`text-[10px] font-mono tabular-nums font-bold ${riskColor}`}>
                            Risk {r.riskIndex}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-bold tabular-nums">{r.durationMin}m</p>
                        <p className="text-[11px] opacity-75 tabular-nums">
                          {r.distanceKm} km · {r.safetyScore}% safe
                        </p>
                      </button>
                    );
                  })}
                </div>

                {selectedRouteSummary && (
                  <div
                    className={`rounded-2xl border p-3 text-xs space-y-1.5 ${
                      selectedRouteSummary.riskLevel === 'high'
                        ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-900 text-rose-900 dark:text-rose-100'
                        : selectedRouteSummary.riskLevel === 'moderate'
                          ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-100'
                          : 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span>
                        Corridor Risk Index: {selectedRouteSummary.riskIndex}/100 ({selectedRouteSummary.riskLabel})
                      </span>
                      <span className="font-mono tabular-nums text-[11px]">
                        {selectedRouteSummary.dangerCount}D · {selectedRouteSummary.cautionCount}C
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90 leading-snug">{selectedRouteSummary.note}</p>
                    {selectedRouteSummary.topHazard && (
                      <p className="text-[11px] font-semibold truncate">
                        Top alert: {selectedRouteSummary.topHazard.title} ({selectedRouteSummary.topHazard.distanceKm} km off route)
                      </p>
                    )}
                  </div>
                )}

                {routeRiskWindow && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 p-2.5 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-2 font-bold text-slate-900 dark:text-white">
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span className="truncate">{routeRiskWindow.name} Forecast</span>
                      </span>
                      <span
                        className={`font-mono tabular-nums shrink-0 ${
                          routeRiskWindow.currentScore >= 70
                            ? 'text-rose-600 dark:text-rose-400'
                            : routeRiskWindow.currentScore >= 45
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        Now ({routeRiskWindow.currentSlot}): {routeRiskWindow.currentScore}/100
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-snug">
                      Peak risk: <span className="font-semibold text-rose-600 dark:text-rose-400">{routeRiskWindow.peakWindowWat} WAT</span> · Safest: <span className="font-semibold text-emerald-600 dark:text-emerald-400">{routeRiskWindow.safestWindowWat} WAT</span> · Best mode: {routeRiskWindow.recommendedMode}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenCheckin}
                className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Share2 className="w-4 h-4" />
                Trip Check-In
              </button>
              <button
                type="button"
                onClick={onOpenTravelCheck}
                className="flex-1 min-h-[42px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Navigation className="w-4 h-4" />
                Safety Check
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            {/* Compact handle bar when drawer closed */}
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenReport(userLocation ?? undefined)}
                className="min-h-[38px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold px-3 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Report
              </button>

              <button
                type="button"
                onClick={onOpenCheckin}
                className="min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                Check-In
              </button>

              <button
                type="button"
                onClick={() => setDrawerOpen((v) => !v)}
                className="flex-1 min-h-[38px] rounded-xl px-2.5 flex items-center justify-end gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <span className="truncate">
                  {selectedState === 'All Nigeria' ? 'Nigeria' : selectedState} · {visibleIncidents.length} pins
                </span>
                {drawerOpen ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronUp className="w-4 h-4 shrink-0" />}
              </button>
            </div>

            {/* Expandable drawer details */}
            {drawerOpen && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    {night ? 'Nighttime caution active · Avoid unlit highways' : 'Daylight travel window active'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenAlerts(selectedState !== 'All Nigeria' ? selectedState : undefined)}
                    className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    All Alerts
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={onOpenTravelCheck}
                    className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-xs font-semibold px-2 flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    Should I Go?
                  </button>
                  <button
                    type="button"
                    onClick={onOpenRides}
                    className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold px-2 flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <CarFront className="w-3.5 h-3.5 shrink-0" />
                    Book Ride
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHotels((s) => !s)}
                    className={`min-h-[42px] rounded-xl border text-xs font-semibold px-2 flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      showHotels
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <BedDouble className="w-3.5 h-3.5 shrink-0" />
                    {showHotels ? 'Hide Stays' : 'Safe Stays'}
                  </button>
                </div>

                <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-600" />Danger</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" />Caution</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-400 ring-1 ring-amber-500" />Pending (3x)</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-600" />Safe</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
