import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  CarFront,
  CheckCircle2,
  MapPin,
  Navigation,
  Power,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import {
  formatNgn,
  haversineKm,
  isNightTimeWAT,
  NIGERIAN_STATES,
  RIDE_HUB_PRESETS,
  RIDE_SERVICE_CITIES,
  type RideServiceCity,
} from '../lib/nigeria';
import type { DriverProfile, RideRecord } from '../types';

interface RidesViewProps {
  firebaseUser: User | null;
  selectedState: string;
  driver: DriverProfile | null;
  passengerRides: RideRecord[];
  onlineDriversCount: number;
  initialMode?: 'passenger' | 'driver';
  onRequireAuth: () => void;
  onRefreshMe: () => Promise<void>;
  onOpenTravel: () => void;
  onTrackOnMap: (ride: RideRecord) => void;
}

const RIDE_TYPES = [
  {
    id: 'Standard Safe',
    label: 'Standard Safe',
    desc: 'Verified driver & live trip sharing',
    multiplier: 1.0,
    safety: 86,
  },
  {
    id: 'Executive Shield',
    label: 'Executive Shield',
    desc: 'Newer SUV/sedan, top-rated driver',
    multiplier: 1.35,
    safety: 92,
  },
  {
    id: 'Night Escort',
    label: 'Night Escort',
    desc: 'Security-trained driver, lit corridors',
    multiplier: 1.55,
    safety: 96,
  },
] as const;

export function RidesView({
  firebaseUser,
  selectedState,
  driver,
  passengerRides,
  onlineDriversCount,
  initialMode = 'passenger',
  onRequireAuth,
  onRefreshMe,
  onOpenTravel,
  onTrackOnMap,
}: RidesViewProps) {
  const [mode, setMode] = useState<'passenger' | 'driver'>(initialMode);
  const [cityChoice, setCityChoice] = useState<string>(
    selectedState === 'Abuja (FCT)'
      ? 'Abuja'
      : selectedState === 'Rivers'
        ? 'Port Harcourt'
        : selectedState === 'All Nigeria'
          ? 'Lagos'
          : selectedState,
  );

  const isServiceCity = RIDE_SERVICE_CITIES.includes(cityChoice as RideServiceCity);
  const activeHubCity: RideServiceCity = isServiceCity ? (cityChoice as RideServiceCity) : 'Lagos';
  const hubs = RIDE_HUB_PRESETS[activeHubCity];

  const [pickupIdx, setPickupIdx] = useState(0);
  const [destIdx, setDestIdx] = useState(2);
  const [rideType, setRideType] = useState<(typeof RIDE_TYPES)[number]['id']>('Standard Safe');
  const [booking, setBooking] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Driver form + queue
  const [licenseNumber, setLicenseNumber] = useState(driver?.licenseNumber ?? '');
  const [vehicleMake, setVehicleMake] = useState(driver?.vehicleMake ?? '');
  const [vehicleModel, setVehicleModel] = useState(driver?.vehicleModel ?? '');
  const [plateNumber, setPlateNumber] = useState(driver?.plateNumber ?? '');
  const [driverCity, setDriverCity] = useState<RideServiceCity>(
    (driver?.serviceCity as RideServiceCity) ?? 'Lagos',
  );
  const [driverPending, setDriverPending] = useState<RideRecord[]>([]);
  const [driverRides, setDriverRides] = useState<RideRecord[]>([]);
  const [driverBusy, setDriverBusy] = useState(false);

  useEffect(() => {
    setPickupIdx(0);
    setDestIdx(Math.min(2, hubs.length - 1));
  }, [activeHubCity, hubs.length]);

  const loadDriverQueue = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      const res = await authFetch('/api/driver/queue');
      if (!res.ok) return;
      const data = (await res.json()) as {
        pendingRides?: RideRecord[];
        myRides?: RideRecord[];
      };
      setDriverPending(data.pendingRides ?? []);
      setDriverRides(data.myRides ?? []);
    } catch (err) {
      console.error('Failed to load driver queue:', err);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (mode === 'driver' && firebaseUser && driver) {
      void loadDriverQueue();
    }
  }, [mode, firebaseUser, driver, loadDriverQueue]);

  const estimate = useMemo(() => {
    const p = hubs[pickupIdx] ?? hubs[0];
    const d = hubs[destIdx] ?? hubs[1] ?? hubs[0];
    const km = Math.max(2, haversineKm({ lat: p.lat, lng: p.lng }, { lat: d.lat, lng: d.lng }));
    const meta = RIDE_TYPES.find((r) => r.id === rideType) ?? RIDE_TYPES[0];
    const nightBoost = isNightTimeWAT() ? 1.15 : 1.0;
    const fare = Math.round(((1800 + km * 420) * meta.multiplier * nightBoost) / 100) * 100;
    return { km: km.toFixed(1), fare, safety: meta.safety, pickup: p, dest: d };
  }, [hubs, pickupIdx, destIdx, rideType]);

  const activePassengerRide = passengerRides.find(
    (r) => r.status === 'requested' || r.status === 'accepted' || r.status === 'en_route',
  );

  const handleBookRide = async () => {
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    if (!isServiceCity) {
      setFeedback({
        type: 'err',
        text: 'Ride service not yet available in this area. Choose Lagos, Abuja, or Port Harcourt.',
      });
      return;
    }
    if (pickupIdx === destIdx) {
      setFeedback({ type: 'err', text: 'Pickup and destination must be different locations.' });
      return;
    }

    setBooking(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/rides/book', {
        method: 'POST',
        body: JSON.stringify({
          serviceCity: activeHubCity,
          pickupLabel: estimate.pickup.label,
          pickupLat: estimate.pickup.lat,
          pickupLng: estimate.pickup.lng,
          destLabel: estimate.dest.label,
          destLat: estimate.dest.lat,
          destLng: estimate.dest.lng,
          rideType,
        }),
      });
      const data = (await res.json()) as { ride?: RideRecord; error?: string };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Could not book ride.' });
      } else {
        setFeedback({
          type: 'ok',
          text:
            data.ride?.status === 'accepted'
              ? `Driver matched! ${data.ride.driverVehicle ?? 'Heading to pickup.'}`
              : 'Ride requested! Waiting for a verified driver to accept.',
        });
        await onRefreshMe();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while booking ride.' });
    } finally {
      setBooking(false);
    }
  };

  const handleRideAction = async (rideId: number, action: 'accept' | 'advance' | 'cancel') => {
    setDriverBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/rides/${rideId}/${action}`, { method: 'POST' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Action failed.' });
      }
      await Promise.all([onRefreshMe(), loadDriverQueue()]);
    } finally {
      setDriverBusy(false);
    }
  };

  const handleRegisterDriver = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    setDriverBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/driver/register', {
        method: 'POST',
        body: JSON.stringify({
          licenseNumber,
          vehicleMake,
          vehicleModel,
          plateNumber,
          serviceCity: driverCity,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Registration failed.' });
      } else {
        setFeedback({ type: 'ok', text: `Driver profile verified for ${driverCity}!` });
        await onRefreshMe();
        await loadDriverQueue();
      }
    } finally {
      setDriverBusy(false);
    }
  };

  const handleToggleOnline = async () => {
    if (!driver) return;
    setDriverBusy(true);
    try {
      await authFetch('/api/driver/status', {
        method: 'PATCH',
        body: JSON.stringify({ isOnline: !driver.isOnline }),
      });
      await onRefreshMe();
    } finally {
      setDriverBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-5xl mx-auto px-4 py-4 sm:px-6 sm:py-5 space-y-5 pb-20 lg:pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Safe Ride-Hailing
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Verified rides active in Lagos, Abuja, and Port Harcourt · {onlineDriversCount} driver(s) online.
            </p>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 self-start">
            <button
              type="button"
              onClick={() => setMode('passenger')}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'passenger'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Passenger
            </button>
            <button
              type="button"
              onClick={() => setMode('driver')}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'driver'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Driver Console
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-2xl px-4 py-3 text-sm border flex items-center justify-between gap-3 ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-100'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-900 dark:text-rose-100'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss notice">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {mode === 'passenger' ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
              {/* City Selector */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Service Area
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {RIDE_SERVICE_CITIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCityChoice(c)}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                        cityChoice === c
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                  <select
                    aria-label="Check another Nigerian state"
                    value={isServiceCity ? '' : cityChoice}
                    onChange={(e) => {
                      if (e.target.value) setCityChoice(e.target.value);
                    }}
                    className="min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    <option value="">Other state…</option>
                    {NIGERIAN_STATES.filter(
                      (s) => !['Lagos', 'Abuja (FCT)', 'Rivers'].includes(s.name),
                    ).map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!isServiceCity ? (
                <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 p-6 space-y-3 text-center">
                  <MapPin className="w-8 h-8 mx-auto text-amber-600 dark:text-amber-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Ride service not yet available in this area
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                    On-demand rides in Sentrya are currently live in Lagos, Abuja, and Port Harcourt.
                    You can still check live alerts or compare Road, Air, Train, and Sea options for {cityChoice}.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenTravel}
                    className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    Compare Transport Options
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <span>Pickup Location</span>
                      <select
                        value={pickupIdx}
                        onChange={(e) => setPickupIdx(Number(e.target.value))}
                        className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
                      >
                        {hubs.map((h, i) => (
                          <option key={h.label} value={i}>
                            {h.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <span>Destination</span>
                      <select
                        value={destIdx}
                        onChange={(e) => setDestIdx(Number(e.target.value))}
                        className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
                      >
                        {hubs.map((h, i) => (
                          <option key={h.label} value={i}>
                            {h.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Ride Option
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {RIDE_TYPES.map((rt) => {
                        const active = rideType === rt.id;
                        return (
                          <button
                            key={rt.id}
                            type="button"
                            onClick={() => setRideType(rt.id)}
                            className={`text-left rounded-2xl p-3.5 border transition-colors ${
                              active
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-500 dark:text-slate-950 dark:border-emerald-400'
                                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold">{rt.label}</span>
                              <span className="text-[11px] font-mono-tabular opacity-85">
                                {rt.safety}%
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] opacity-80 leading-snug">{rt.desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Estimated fare · {estimate.km} km
                        {isNightTimeWAT() ? ' · Night safety rate' : ''}
                      </p>
                      <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {formatNgn(estimate.fare)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={booking}
                      onClick={() => void handleBookRide()}
                      className="min-h-[48px] px-6 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-sm"
                    >
                      <CarFront className="w-4 h-4" />
                      {booking
                        ? 'Matching Driver…'
                        : firebaseUser
                          ? 'Confirm Ride Booking'
                          : 'Sign In to Book Ride'}
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Right Column: Live Active Ride & History */}
            <div className="space-y-4">
              {activePassengerRide ? (
                <div className="rounded-3xl bg-slate-900 text-white p-5 space-y-4 shadow-lg">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wide">
                      {activePassengerRide.status.replace('_', ' ')}
                    </span>
                    <span className="text-xs font-mono-tabular text-slate-300">
                      Safety {activePassengerRide.safetyScore}%
                    </span>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold">{activePassengerRide.pickupLabel}</p>
                    <p className="text-xs text-slate-400">to {activePassengerRide.destLabel}</p>
                  </div>
                  {activePassengerRide.driverVehicle && (
                    <p className="text-xs text-slate-300 border-t border-slate-800 pt-2.5">
                      {activePassengerRide.driverName ?? 'Verified Driver'} ·{' '}
                      {activePassengerRide.driverVehicle}
                    </p>
                  )}
                  <div className="flex items-center justify-between text-sm font-bold tabular-nums">
                    <span>{activePassengerRide.rideType}</span>
                    <span>{formatNgn(activePassengerRide.fareNgn)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onTrackOnMap(activePassengerRide)}
                      className="flex-1 min-h-[40px] rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      Track Live
                    </button>
                    <button
                      type="button"
                      disabled={driverBusy}
                      onClick={() => void handleRideAction(activePassengerRide.id, 'cancel')}
                      className="min-h-[40px] px-4 rounded-xl bg-slate-800 hover:bg-rose-700 text-white text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
                    <ShieldCheck className="w-4 h-4" />
                    Ride Protection
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    No active trip right now
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Every matched ride displays vehicle plate details, live GPS updates on the map, and corridor safety scoring.
                  </p>
                </div>
              )}

              {passengerRides.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">Recent Trips</h3>
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {passengerRides.slice(0, 4).map((r) => (
                      <li key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {r.destLabel}
                          </p>
                          <p className="text-slate-500 capitalize">
                            {r.serviceCity} · {r.status.replace('_', ' ')}
                          </p>
                        </div>
                        <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                          {formatNgn(r.fareNgn)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ) : !firebaseUser ? (
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-4">
            <CarFront className="w-10 h-10 mx-auto text-emerald-500" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Sign in to access the Driver Console
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Register your driver license and vehicle details to receive ride requests across Lagos, Abuja, or Port Harcourt and track earnings.
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="min-h-[46px] px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
            >
              Sign In as Driver
            </button>
          </div>
        ) : !driver ? (
          <form
            onSubmit={(e) => void handleRegisterDriver(e)}
            className="max-w-xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Driver Verification & Vehicle Setup
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Complete your profile to accept safe ride requests in Lagos, Abuja, or Port Harcourt.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Service City</span>
                <select
                  value={driverCity}
                  onChange={(e) => setDriverCity(e.target.value as RideServiceCity)}
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
                >
                  {RIDE_SERVICE_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Driver License Number</span>
                <input
                  required
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="e.g. FKJ12345AA"
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Vehicle Make</span>
                <input
                  required
                  value={vehicleMake}
                  onChange={(e) => setVehicleMake(e.target.value)}
                  placeholder="e.g. Toyota"
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Vehicle Model</span>
                <input
                  required
                  value={vehicleModel}
                  onChange={(e) => setVehicleModel(e.target.value)}
                  placeholder="e.g. Corolla 2019"
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>License Plate Number</span>
              <input
                required
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="e.g. LND-492-KH"
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white"
              />
            </label>
            <button
              type="submit"
              disabled={driverBusy}
              className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-sm"
            >
              {driverBusy ? 'Registering…' : 'Complete Driver Registration'}
            </button>
          </form>
        ) : (
          <div className="space-y-6">
            {/* Driver Stats & Online Toggle */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5" /> Earnings
                </p>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatNgn(driver.earningsNgn)}
                </p>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <p className="text-xs text-slate-500">Completed Trips</p>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {driver.completedTrips}
                </p>
              </div>
              <button
                type="button"
                disabled={driverBusy}
                onClick={() => void handleToggleOnline()}
                className={`rounded-2xl p-4 flex items-center justify-between border transition-colors ${
                  driver.isOnline
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                <div className="text-left">
                  <p className="text-xs opacity-80">{driver.serviceCity}</p>
                  <p className="text-lg font-bold">{driver.isOnline ? 'Online' : 'Offline'}</p>
                </div>
                <Power className="w-6 h-6" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Incoming Requests ({driver.serviceCity})
                </h2>
                {driverPending.length === 0 ? (
                  <p className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-xs text-slate-500">
                    No open ride requests right now in {driver.serviceCity}.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {driverPending.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                      >
                        <div className="flex justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              {r.pickupLabel} → {r.destLabel}
                            </p>
                            <p className="text-xs text-slate-500">
                              {r.rideType} · Safety {r.safetyScore}%
                            </p>
                          </div>
                          <span className="text-base font-extrabold text-emerald-600 tabular-nums">
                            {formatNgn(r.fareNgn)}
                          </span>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={driverBusy}
                            onClick={() => void handleRideAction(r.id, 'accept')}
                            className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                          >
                            Accept Ride
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDriverPending((prev) => prev.filter((item) => item.id !== r.id))
                            }
                            className="min-h-[42px] px-4 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Your Assigned Rides</h2>
                {driverRides.length === 0 ? (
                  <p className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-xs text-slate-500">
                    Accept a ride request to begin tracking and earning.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {driverRides.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-sky-600 dark:text-sky-400 capitalize">
                            {r.status.replace('_', ' ')}
                          </span>
                          <span className="font-mono-tabular font-semibold">
                            {formatNgn(r.fareNgn)}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {r.pickupLabel} → {r.destLabel}
                        </p>
                        {(r.status === 'accepted' || r.status === 'en_route') && (
                          <button
                            type="button"
                            disabled={driverBusy}
                            onClick={() => void handleRideAction(r.id, 'advance')}
                            className="w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {r.status === 'accepted' ? 'Start Trip' : 'Complete Trip & Collect'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
