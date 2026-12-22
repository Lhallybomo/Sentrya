import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search, X } from 'lucide-react';

interface PlaceSelection {
  label: string;
  lat: number;
  lng: number;
}

interface PlacesSearchInputProps {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSelect: (selection: PlaceSelection) => void;
  className?: string;
}

export function PlacesSearchInput({
  placeholder,
  value,
  onChange,
  onSelect,
  className = '',
}: PlacesSearchInputProps) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = value.trim();

  useEffect(() => {
    if (!placesLib || !isOpen || trimmed.length < 3) {
      if (trimmed.length < 3) {
        setSuggestions([]);
        setError(null);
      }
      return;
    }

    const requestKey = trimmed;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      setLoading(true);
      setError(null);

      placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        includedRegionCodes: ['ng'],
        language: 'en',
        region: 'NG',
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          setSuggestions(res.suggestions ?? []);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setLoading(false);
          setSuggestions([]);
          const msg = String(err);
          if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setError('Unable to load place suggestions.');
          console.error('Places autocomplete failed:', err);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, trimmed, isOpen]);

  const handlePick = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      const pred = suggestion.placePrediction;
      if (!pred) return;
      const place = pred.toPlace();
      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        const loc = place.location;
        if (loc) {
          const label = pred.text.text || place.displayName || place.formattedAddress || '';
          onChange(label);
          onSelect({ label, lat: loc.lat(), lng: loc.lng() });
        }
      } catch (err) {
        const msg = String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Place fetchFields failed:', err);
        setError('Could not retrieve selected location.');
      } finally {
        sessionTokenRef.current = null;
        lastFetchedKeyRef.current = null;
        setSuggestions([]);
        setIsOpen(false);
      }
    },
    [onChange, onSelect],
  );

  return (
    <div className={`relative ${className}`}>
      <div className="flex items-center gap-2 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-lg shadow-slate-900/10 px-3.5 min-h-[46px]">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={value}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            lastFetchedKeyRef.current = null;
            onChange(e.target.value);
            setIsOpen(true);
          }}
          placeholder={placeholder}
          className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
        />
        {loading && <Loader2 className="w-4 h-4 animate-spin text-emerald-500 shrink-0" />}
        {value && !loading && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setSuggestions([]);
              lastFetchedKeyRef.current = null;
              setIsOpen(false);
            }}
            aria-label="Clear search"
            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {isOpen && (suggestions.length > 0 || error) && (
        <div className="absolute left-0 right-0 top-full mt-2 z-40 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden">
          {error && (
            <p className="px-4 py-3 text-xs text-rose-600 dark:text-rose-400">{error}</p>
          )}
          <ul className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {suggestions.map((s) => {
              const pred = s.placePrediction;
              if (!pred) return null;
              return (
                <li key={pred.placeId || pred.text.text}>
                  <button
                    type="button"
                    onClick={() => void handlePick(s)}
                    className="w-full text-left flex items-center gap-3 px-4 py-3 text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors"
                  >
                    <MapPin className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="truncate">{pred.text.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
