import { useCallback, useEffect, useRef, useState } from 'react';
import { haversineKm } from '../lib/nigeria';
import { distanceToPathKm } from '../lib/notifications';

export interface TripAnomalyAlert {
  id: string;
  type: 'deviation' | 'long_stop';
  title: string;
  message: string;
  timestamp: string;
  lat: number;
  lng: number;
  simulated?: boolean;
}

interface UseTripMonitorOptions {
  enabled: boolean;
  plannedPath: Array<{ lat: number; lng: number }>;
  deviationKm: number;
  stopAlertMinutes: number;
  onAnomaly: (alert: TripAnomalyAlert) => void;
}

export function useTripMonitor({
  enabled,
  plannedPath,
  deviationKm,
  stopAlertMinutes,
  onAnomaly,
}: UseTripMonitorOptions) {
  const [status, setStatus] = useState<'idle' | 'watching' | 'alert'>('idle');
  const [lastDeviationKm, setLastDeviationKm] = useState<number>(0);
  const [stoppedSeconds, setStoppedSeconds] = useState<number>(0);
  const [activeAlert, setActiveAlert] = useState<TripAnomalyAlert | null>(null);
  const [lastCoords, setLastCoords] = useState<{ lat: number; lng: number } | null>(null);

  const anchorRef = useRef<{ lat: number; lng: number; since: number } | null>(null);
  const lastAlertAtRef = useRef<Record<string, number>>({});
  const onAnomalyRef = useRef(onAnomaly);
  const pathRef = useRef(plannedPath);

  useEffect(() => {
    onAnomalyRef.current = onAnomaly;
    pathRef.current = plannedPath;
  }, [onAnomaly, plannedPath]);

  const emitAnomaly = useCallback((alert: TripAnomalyAlert) => {
    const now = Date.now();
    const prev = lastAlertAtRef.current[alert.type] ?? 0;
    if (!alert.simulated && now - prev < 90_000) return;
    lastAlertAtRef.current[alert.type] = now;
    setActiveAlert(alert);
    setStatus('alert');
    onAnomalyRef.current(alert);
  }, []);

  const clearAlert = useCallback(() => {
    setActiveAlert(null);
    setStatus(enabled ? 'watching' : 'idle');
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      setStoppedSeconds(0);
      anchorRef.current = null;
      return;
    }

    setStatus((cur) => (cur === 'alert' ? 'alert' : 'watching'));

    if (!navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const pt = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLastCoords(pt);

        // 1. Check route deviation against planned corridor path
        if (pathRef.current.length >= 2) {
          const dist = distanceToPathKm(pt, pathRef.current);
          setLastDeviationKm(Number(dist.toFixed(2)));
          if (dist > deviationKm) {
            emitAnomaly({
              id: `dev-${Date.now()}`,
              type: 'deviation',
              title: 'Driver Route Deviation Detected',
              message: `Vehicle is ${dist.toFixed(1)} km off your planned route (limit ${deviationKm} km). Check in or trigger SOS.`,
              timestamp: new Date().toISOString(),
              lat: pt.lat,
              lng: pt.lng,
            });
          }
        }

        // 2. Check unexpected long stop (displacement < 80m)
        const now = Date.now();
        if (!anchorRef.current) {
          anchorRef.current = { lat: pt.lat, lng: pt.lng, since: now };
          setStoppedSeconds(0);
        } else {
          const movedKm = haversineKm(anchorRef.current, pt);
          if (movedKm > 0.08) {
            anchorRef.current = { lat: pt.lat, lng: pt.lng, since: now };
            setStoppedSeconds(0);
          } else {
            const elapsedSec = Math.round((now - anchorRef.current.since) / 1000);
            setStoppedSeconds(elapsedSec);
            if (elapsedSec >= stopAlertMinutes * 60) {
              emitAnomaly({
                id: `stop-${Date.now()}`,
                type: 'long_stop',
                title: 'Unexpected Long Stop Detected',
                message: `No movement beyond 80m for ${Math.floor(elapsedSec / 60)} min. Confirm you are safe.`,
                timestamp: new Date().toISOString(),
                lat: pt.lat,
                lng: pt.lng,
              });
            }
          }
        }
      },
      () => {
        // Keep idle monitoring gracefully without crashing if GPS signal drops
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 },
    );

    const stopTick = window.setInterval(() => {
      if (!anchorRef.current) return;
      const elapsedSec = Math.round((Date.now() - anchorRef.current.since) / 1000);
      setStoppedSeconds(elapsedSec);
      if (elapsedSec >= stopAlertMinutes * 60) {
        emitAnomaly({
          id: `stop-${Date.now()}`,
          type: 'long_stop',
          title: 'Unexpected Long Stop Detected',
          message: `Stationary for ${Math.floor(elapsedSec / 60)} min. Confirm you are safe.`,
          timestamp: new Date().toISOString(),
          lat: anchorRef.current.lat,
          lng: anchorRef.current.lng,
        });
      }
    }, 10000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(stopTick);
    };
  }, [enabled, deviationKm, stopAlertMinutes, emitAnomaly]);

  const simulateDeviation = useCallback(() => {
    const base = lastCoords ?? pathRef.current[0] ?? { lat: 6.5244, lng: 3.3792 };
    const simulatedDist = Math.max(deviationKm + 0.9, 2.1);
    setLastDeviationKm(Number(simulatedDist.toFixed(1)));
    emitAnomaly({
      id: `sim-dev-${Date.now()}`,
      type: 'deviation',
      title: 'Test Alert: Driver Off Planned Route',
      message: `Simulated ${simulatedDist.toFixed(1)} km deviation from planned route. Real trips alert automatically.`,
      timestamp: new Date().toISOString(),
      lat: base.lat,
      lng: base.lng,
      simulated: true,
    });
  }, [deviationKm, emitAnomaly, lastCoords]);

  const simulateLongStop = useCallback(() => {
    const base = lastCoords ?? pathRef.current[0] ?? { lat: 6.5244, lng: 3.3792 };
    setStoppedSeconds(stopAlertMinutes * 60 + 25);
    emitAnomaly({
      id: `sim-stop-${Date.now()}`,
      type: 'long_stop',
      title: 'Test Alert: Unexpected Long Stop',
      message: `Simulated ${stopAlertMinutes}m+ unscheduled stop with zero movement. Real trips alert automatically.`,
      timestamp: new Date().toISOString(),
      lat: base.lat,
      lng: base.lng,
      simulated: true,
    });
  }, [emitAnomaly, lastCoords, stopAlertMinutes]);

  return {
    status,
    lastDeviationKm,
    stoppedSeconds,
    activeAlert,
    clearAlert,
    simulateDeviation,
    simulateLongStop,
  };
}
