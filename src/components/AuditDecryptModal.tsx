import { useState, type ChangeEvent } from 'react';
import {
  FileKey2,
  LockOpen,
  Map as MapIcon,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import {
  decryptAuditExportFile,
  type DecryptedAuditContents,
  type EncryptedAuditExportFile,
} from '../lib/offlineEmergency';

interface AuditDecryptPanelProps {
  onReplayOnMap: (trail: Array<{ lat: number; lng: number; timestamp: number }>, label: string) => void;
  onAfterReplay?: () => void;
}

export function AuditDecryptPanel({ onReplayOnMap, onAfterReplay }: AuditDecryptPanelProps) {
  const [rawFile, setRawFile] = useState<EncryptedAuditExportFile | null>(null);
  const [filename, setFilename] = useState<string>('');
  const [passphrase, setPassphrase] = useState('');
  const [decrypting, setDecrypting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<DecryptedAuditContents | null>(null);

  const needsPassphrase = rawFile?.encryption?.keyDerivation === 'PBKDF2-SHA256-150000';

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setDecoded(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EncryptedAuditExportFile;
      if (parsed.format !== 'sentrya-encrypted-audit-v1') {
        setRawFile(null);
        setFilename('');
        setError('Not a valid sentrya-encrypted-audit-v1 JSON file.');
        return;
      }
      setRawFile(parsed);
      setFilename(file.name);
      if (parsed.encryption?.keyDerivation !== 'PBKDF2-SHA256-150000') {
        setDecrypting(true);
        try {
          const result = await decryptAuditExportFile(parsed);
          setDecoded(result);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to decrypt export.');
        } finally {
          setDecrypting(false);
        }
      }
    } catch {
      setRawFile(null);
      setFilename('');
      setError('Could not read file. Make sure it is a valid JSON export.');
    }
  };

  const handleUnlock = async () => {
    if (!rawFile) return;
    setDecrypting(true);
    setError(null);
    try {
      const result = await decryptAuditExportFile(rawFile, passphrase);
      setDecoded(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decryption failed.');
    } finally {
      setDecrypting(false);
    }
  };

  const handleReplay = () => {
    if (!decoded) return;
    const pts = decoded.gpsTrail
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map((p) => ({ lat: p.lat, lng: p.lng, timestamp: p.timestamp }));
    if (pts.length === 0 && decoded.lastKnownGps) {
      pts.push({
        lat: decoded.lastKnownGps.lat,
        lng: decoded.lastKnownGps.lng,
        timestamp: decoded.lastKnownGps.timestamp,
      });
    }
    if (pts.length === 0) {
      setError('No GPS coordinates inside this export to replay on the map.');
      return;
    }
    onReplayOnMap(pts, filename || 'Encrypted Audit Trail');
    onAfterReplay?.();
  };

  return (
    <div className="space-y-4 text-xs">
      <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-5 cursor-pointer hover:border-emerald-500 transition-colors">
        <Upload className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        <span className="font-bold text-slate-900 dark:text-white text-center">
          {filename || 'Select a sentrya-encrypted-audit-*.json file'}
        </span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {rawFile
            ? `${rawFile.encryption.algorithm} · ${rawFile.encryption.keyDerivation}`
            : 'Files decrypt 100% locally — never uploaded to any server'}
        </span>
        <input type="file" accept=".json,application/json" onChange={handleFileChange} className="hidden" />
      </label>

      {rawFile && needsPassphrase && !decoded && (
        <div className="space-y-2">
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            Export Passphrase (PBKDF2-SHA256)
          </label>
          <div className="flex gap-2">
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleUnlock();
              }}
              placeholder="Enter passphrase used during export"
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="button"
              disabled={decrypting || !passphrase.trim()}
              onClick={() => void handleUnlock()}
              className="px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5"
            >
              <LockOpen className="w-3.5 h-3.5" />
              {decrypting ? 'Unlocking…' : 'Unlock'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-2.5 text-rose-700 dark:text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {decoded && (
        <div className="space-y-3">
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-emerald-900 dark:text-emerald-200">
                Unlocked: {decoded.travelerLabel}
              </p>
              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-300">
                {decoded.algorithm}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 p-2">
                <p className="text-base font-extrabold font-mono text-slate-900 dark:text-white">
                  {decoded.gpsTrail.length}
                </p>
                <p className="text-[10px] text-slate-500">GPS Pts</p>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 p-2">
                <p className="text-base font-extrabold font-mono text-slate-900 dark:text-white">
                  {decoded.encryptedBreadcrumbs.length}
                </p>
                <p className="text-[10px] text-slate-500">Audit Logs</p>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 p-2">
                <p className="text-base font-extrabold font-mono text-slate-900 dark:text-white">
                  {decoded.pendingOfflinePings.length}
                </p>
                <p className="text-[10px] text-slate-500">Queued Pings</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleReplay}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-bold inline-flex items-center justify-center gap-2"
            >
              <MapIcon className="w-4 h-4" />
              Replay GPS Trail on Map
            </button>
          </div>

          {decoded.decodedBreadcrumbs.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-semibold text-slate-500 dark:text-slate-400">
                Decoded Emergency Events ({decoded.decodedBreadcrumbs.length})
              </p>
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800">
                {decoded.decodedBreadcrumbs.map(({ id, payload }) => (
                  <div key={id} className="p-2.5 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white capitalize">
                        {payload.reason.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {new Date(payload.recordedAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                      {payload.lat.toFixed(5)}, {payload.lng.toFixed(5)} · {payload.locationLabel}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {decoded.gpsTrail.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-semibold text-slate-500 dark:text-slate-400">
                Recent Trail Points
              </p>
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                {decoded.gpsTrail
                  .slice(-10)
                  .reverse()
                  .map((p, idx) => (
                    <div
                      key={`${p.timestamp}-${idx}`}
                      className="px-3 py-1.5 flex items-center justify-between gap-2"
                    >
                      <span className="text-slate-700 dark:text-slate-200">
                        {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                      </span>
                      <span className="text-slate-400 text-[10px]">
                        {new Date(p.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface AuditDecryptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onReplayOnMap: (trail: Array<{ lat: number; lng: number; timestamp: number }>, label: string) => void;
}

export function AuditDecryptModal({ isOpen, onClose, onReplayOnMap }: AuditDecryptModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-2">
            <FileKey2 className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-bold leading-tight">Decrypt & Replay Audit Export</h2>
              <p className="text-[11px] text-slate-300">Runs 100% locally in your browser</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close decryptor"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          <AuditDecryptPanel onReplayOnMap={onReplayOnMap} onAfterReplay={onClose} />
        </div>
      </div>
    </div>
  );
}
