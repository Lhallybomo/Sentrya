import { useMemo, useState } from 'react';
import { BedDouble, MapPin, Phone, Search, ShieldCheck, X } from 'lucide-react';
import { formatNgn, NIGERIAN_STATES } from '../lib/nigeria';
import type { HotelRecord } from '../types';

interface HotelsViewProps {
  hotels: HotelRecord[];
  selectedState: string;
  onSelectState: (state: string) => void;
  onViewOnMap: (hotel: HotelRecord) => void;
}

export function HotelsView({
  hotels,
  selectedState,
  onSelectState,
  onViewOnMap,
}: HotelsViewProps) {
  const [safetyFilter, setSafetyFilter] = useState<'all' | 'safe' | 'caution'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeHotel, setActiveHotel] = useState<HotelRecord | null>(null);

  const statesCovered = useMemo(
    () => new Set(hotels.map((h) => h.state)).size,
    [hotels],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return hotels.filter((h) => {
      if (selectedState !== 'All Nigeria' && h.state !== selectedState) return false;
      if (safetyFilter !== 'all' && h.safetyLevel !== safetyFilter) return false;
      if (
        q &&
        !h.name.toLowerCase().includes(q) &&
        !h.city.toLowerCase().includes(q) &&
        !h.state.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [hotels, selectedState, safetyFilter, searchQuery]);

  const quickStates = [
    { label: 'All Nigeria', value: 'All Nigeria' },
    { label: 'Lagos', value: 'Lagos' },
    { label: 'Abuja (FCT)', value: 'Abuja (FCT)' },
    { label: 'Port Harcourt', value: 'Rivers' },
  ];

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto px-4 py-4 sm:px-6 sm:py-5 space-y-5 pb-20 lg:pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Safe Hotels & Accommodations
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {hotels.length} vetted stays across {statesCovered} Nigerian states with security ratings and backup power.
            </p>
          </div>
          <label className="relative w-full sm:w-64 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search city, state, or hotel…"
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {quickStates.map((st) => (
              <button
                key={st.value}
                type="button"
                onClick={() => onSelectState(st.value)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedState === st.value
                    ? 'bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {st.label}
              </button>
            ))}
            <select
              aria-label="Filter hotels by state"
              value={selectedState}
              onChange={(e) => onSelectState(e.target.value)}
              className="min-h-[38px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <option value="All Nigeria">All States</option>
              {NIGERIAN_STATES.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 self-start">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'safe', label: 'Safe Only' },
                { id: 'caution', label: 'Caution' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSafetyFilter(opt.id)}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  safetyFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
            <BedDouble className="w-8 h-8 mx-auto text-slate-400" />
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              No listed hotels match {selectedState} yet
            </p>
            <button
              type="button"
              onClick={() => onSelectState('All Nigeria')}
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Show all safe stays across Nigeria
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((hotel) => {
              const safetyColor =
                hotel.safetyLevel === 'safe'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400';

              return (
                <article
                  key={hotel.id}
                  className="flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="relative aspect-[4/3] bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <img
                      src={hotel.imageUrl}
                      alt={hotel.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 flex flex-col justify-between p-4 sm:p-5 space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {hotel.city}, {hotel.state}
                        </span>
                        <span className={`font-semibold inline-flex items-center gap-1 tabular-nums ${safetyColor}`}>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {hotel.safetyScore}/100
                        </span>
                      </div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {hotel.name}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {hotel.address}
                      </p>
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatNgn(hotel.priceMinNgn)} – {formatNgn(hotel.priceMaxNgn)}{' '}
                        <span className="text-xs font-normal text-slate-500">/ night</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveHotel(hotel)}
                          className="flex-1 min-h-[40px] rounded-xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-xs font-semibold"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewOnMap(hotel)}
                          aria-label={`View ${hotel.name} on map`}
                          className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <MapPin className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Hotel Details Drawer / Modal */}
      {activeHotel && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
            <div className="relative h-48 bg-slate-200 dark:bg-slate-800">
              <img
                src={activeHotel.imageUrl}
                alt={activeHotel.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={() => setActiveHotel(null)}
                aria-label="Close hotel details"
                className="absolute top-3 right-3 p-2 rounded-full bg-slate-950/70 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Safety Score {activeHotel.safetyScore}/100 · {activeHotel.state}
                </p>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                  {activeHotel.name}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">{activeHotel.address}</p>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {activeHotel.amenities.map((a) => (
                  <span key={a} className="inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    {a}
                  </span>
                ))}
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500">Nightly Range</p>
                  <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatNgn(activeHotel.priceMinNgn)} – {formatNgn(activeHotel.priceMaxNgn)}
                  </p>
                </div>
                <a
                  href={`tel:${activeHotel.contactPhone}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  <Phone className="w-4 h-4" />
                  {activeHotel.contactPhone}
                </a>
              </div>
              <button
                type="button"
                onClick={() => {
                  const h = activeHotel;
                  setActiveHotel(null);
                  onViewOnMap(h);
                }}
                className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <MapPin className="w-4 h-4" />
                Show Location on Map
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
