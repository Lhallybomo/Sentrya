import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { findStateByName, INCIDENT_CATEGORIES, NIGERIAN_STATES } from '../lib/nigeria';
import type { IncidentRecord, SafetySeverity } from '../types';

interface IncidentReportModalProps {
  isOpen: boolean;
  initialState: string;
  initialCoords?: { lat: number; lng: number };
  onClose: () => void;
  onSubmitted: (incident: IncidentRecord) => void;
}

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 900;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function IncidentReportModal({
  isOpen,
  initialState,
  initialCoords,
  onClose,
  onSubmitted,
}: IncidentReportModalProps) {
  const defaultState =
    initialState && initialState !== 'All Nigeria' ? initialState : 'Lagos';
  const [stateName, setStateName] = useState(defaultState);
  const [city, setCity] = useState(findStateByName(defaultState)?.capital ?? 'Lagos');
  const [category, setCategory] = useState<string>('security');
  const [severity, setSeverity] = useState<SafetySeverity>('danger');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (!isOpen) return null;

  const handleStateChange = (val: string) => {
    setStateName(val);
    const info = findStateByName(val);
    if (info) setCity(info.capital);
  };

  const handleCategoryPick = (val: string, defaultSev: SafetySeverity) => {
    setCategory(val);
    setSeverity(defaultSev);
  };

  const handlePhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file);
      setPhotoUrl(compressed);
    } catch {
      setError('Could not process that photo. Try a smaller image.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setError('Please enter a short headline and description.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const stInfo = findStateByName(stateName);
    const lat = initialCoords?.lat ?? (stInfo?.lat ?? 6.5244) + (Math.random() - 0.5) * 0.02;
    const lng = initialCoords?.lng ?? (stInfo?.lng ?? 3.3792) + (Math.random() - 0.5) * 0.02;

    const payload = {
      state: stateName,
      city: city.trim() || stInfo?.capital || stateName,
      category,
      severity,
      title: title.trim(),
      description: description.trim(),
      lat,
      lng,
      photoUrl,
    };

    const queueOffline = () => {
      try {
        const raw = localStorage.getItem('sentrya_offline_report_queue');
        const queue = raw ? (JSON.parse(raw) as unknown[]) : [];
        queue.push({ ...payload, queuedAt: new Date().toISOString() });
        localStorage.setItem('sentrya_offline_report_queue', JSON.stringify(queue));
        window.dispatchEvent(new CustomEvent('sentrya-offline-queue-changed'));
      } catch {
        // ignore storage errors
      }
      const localRecord: IncidentRecord = {
        id: -Date.now(),
        reporterUid: null,
        reporterName: 'You (Queued Offline)',
        state: payload.state,
        city: payload.city,
        category: payload.category,
        severity: payload.severity === 'danger' ? 'caution' : payload.severity,
        title: `${payload.title} (Queued Offline)`,
        description: payload.description,
        lat: payload.lat,
        lng: payload.lng,
        photoUrl: payload.photoUrl,
        sourceType: 'community',
        sourceUrl: null,
        verifiedCount: 1,
        moderationStatus: 'pending_review',
        createdAt: new Date().toISOString(),
      };
      onSubmitted(localRecord);
      setDone(true);
      setSubmitting(false);
      window.setTimeout(() => {
        setDone(false);
        setTitle('');
        setDescription('');
        setPhotoUrl(null);
        onClose();
      }, 1400);
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      queueOffline();
      return;
    }

    try {
      const res = await authFetch('/api/incidents', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { incident?: IncidentRecord; error?: string };
      if (!res.ok || !data.incident) {
        setError(data.error ?? 'Failed to submit report.');
        setSubmitting(false);
        return;
      }

      onSubmitted(data.incident);
      setDone(true);
      setSubmitting(false);
      window.setTimeout(() => {
        setDone(false);
        setTitle('');
        setDescription('');
        setPhotoUrl(null);
        onClose();
      }, 1400);
    } catch {
      queueOffline();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Report Incident (Nationwide)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report form"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="p-10 text-center space-y-3 animate-pin-drop">
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Incident reported successfully!
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Your report is now live on the Nigeria safety map and alert feed.
            </p>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4 overflow-y-auto">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>State</span>
                <select
                  value={stateName}
                  onChange={(e) => handleStateChange(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {NIGERIAN_STATES.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>City / Corridor</span>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Rumuokoro"
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </label>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Incident Type
              </span>
              <div className="grid grid-cols-3 gap-2">
                {INCIDENT_CATEGORIES.map((cat) => {
                  const active = category === cat.value;
                  const ring =
                    cat.defaultSeverity === 'danger'
                      ? 'border-rose-500 bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                      : cat.defaultSeverity === 'caution'
                        ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                        : 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200';
                  return (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => handleCategoryPick(cat.value, cat.defaultSeverity)}
                      className={`min-h-[42px] px-2 py-2 rounded-xl border text-[11px] font-semibold transition-colors ${
                        active
                          ? ring
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Risk Indicator
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'danger', label: 'Danger (Red)', icon: ShieldAlert },
                    { id: 'caution', label: 'Caution (Yellow)', icon: AlertTriangle },
                    { id: 'safe', label: 'Safe (Green)', icon: ShieldCheck },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = severity === item.id;
                  const activeCls =
                    item.id === 'danger'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : item.id === 'caution'
                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                        : 'bg-emerald-600 text-white border-emerald-600';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSeverity(item.id)}
                      className={`min-h-[42px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? activeCls
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {item.label.split(' ')[0]}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>Headline</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Roadblock near Mile 1 flyover"
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>

            <label className="block space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>What is happening?</span>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Share clear details to help other travelers avoid danger or delays…"
                className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>

            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Camera className="w-4 h-4 text-sky-500" />
                {photoUrl ? 'Change Photo' : 'Optional Photo'}
                <input type="file" accept="image/*" onChange={(e) => void handlePhoto(e)} className="hidden" />
              </label>

              <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                <MapPin className="w-3.5 h-3.5" />
                {stateName}
              </span>
            </div>

            {photoUrl && (
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                <img src={photoUrl} alt="Report preview" className="w-full h-36 object-cover" />
                <button
                  type="button"
                  onClick={() => setPhotoUrl(null)}
                  className="absolute top-2 right-2 p-1.5 rounded-full bg-slate-900/80 text-white"
                  aria-label="Remove photo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl px-3.5 py-2.5">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors"
            >
              {submitting ? 'Submitting Report…' : 'Publish Live Report'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
