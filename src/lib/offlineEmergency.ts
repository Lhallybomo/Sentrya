export interface OfflineGpsPoint {
  lat: number;
  lng: number;
  accuracy?: number | null;
  speed?: number | null;
  timestamp: number;
  synced: boolean;
}

export interface PendingOfflinePing {
  shareToken: string;
  lat: number;
  lng: number;
  status: 'active' | 'sos';
  note: string;
  recordedAt: number;
}

const TRAIL_KEY = 'sentrya_offline_location_trail';
const LAST_GPS_KEY = 'sentrya_last_known_gps';
const PING_QUEUE_KEY = 'sentrya_offline_ping_queue';
const MAX_TRAIL_POINTS = 120;

export function saveOfflineGpsPoint(point: Omit<OfflineGpsPoint, 'synced'>, synced: boolean): OfflineGpsPoint[] {
  const entry: OfflineGpsPoint = { ...point, synced };
  try {
    localStorage.setItem(LAST_GPS_KEY, JSON.stringify(entry));
    const existing = loadOfflineGpsTrail();
    const last = existing[existing.length - 1];
    // Avoid duplicating near-identical stationary pings within 5 seconds
    if (last && Math.abs(entry.timestamp - last.timestamp) < 5000 && Math.abs(entry.lat - last.lat) < 0.00005 && Math.abs(entry.lng - last.lng) < 0.00005) {
      return existing;
    }
    const next = [...existing, entry].slice(-MAX_TRAIL_POINTS);
    localStorage.setItem(TRAIL_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [entry];
  }
}

export function loadLastKnownGps(): OfflineGpsPoint | null {
  try {
    const raw = localStorage.getItem(LAST_GPS_KEY);
    return raw ? (JSON.parse(raw) as OfflineGpsPoint) : null;
  } catch {
    return null;
  }
}

export function loadOfflineGpsTrail(): OfflineGpsPoint[] {
  try {
    const raw = localStorage.getItem(TRAIL_KEY);
    return raw ? (JSON.parse(raw) as OfflineGpsPoint[]) : [];
  } catch {
    return [];
  }
}

export function markTrailSynced(): void {
  try {
    const next = loadOfflineGpsTrail().map((p) => ({ ...p, synced: true }));
    localStorage.setItem(TRAIL_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function enqueueOfflinePing(ping: PendingOfflinePing): PendingOfflinePing[] {
  try {
    const queue = loadPendingOfflinePings();
    const next = [...queue, ping].slice(-50);
    localStorage.setItem(PING_QUEUE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [ping];
  }
}

export function loadPendingOfflinePings(): PendingOfflinePing[] {
  try {
    const raw = localStorage.getItem(PING_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as PendingOfflinePing[]) : [];
  } catch {
    return [];
  }
}

export function savePendingOfflinePings(pings: PendingOfflinePing[]): void {
  try {
    localStorage.setItem(PING_QUEUE_KEY, JSON.stringify(pings));
  } catch {
    // ignore storage errors
  }
}

export function sanitizePhoneForSms(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

export interface TrustedContact {
  id: string;
  name: string;
  phone: string;
  relationship: string;
  priority: number;
}

export function sortTrustedContactsByPriority(contacts: TrustedContact[]): TrustedContact[] {
  return [...contacts]
    .sort((a, b) => a.priority - b.priority)
    .map((c, idx) => ({ ...c, priority: idx + 1 }));
}

export function buildSmsHref(phone: string, body: string): string {
  const cleanPhone = sanitizePhoneForSms(phone);
  const encodedBody = encodeURIComponent(body);
  // iOS Safari expects "&body=" while Android/standard RFC 5724 prefers "?body="
  const isIos =
    typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
  const sep = isIos && cleanPhone ? '&' : '?';
  return cleanPhone ? `sms:${cleanPhone}${sep}body=${encodedBody}` : `sms:?body=${encodedBody}`;
}

export function buildBulkSmsHref(phones: string[], body: string): string {
  const seen = new Set<string>();
  const cleaned = phones
    .map((p) => sanitizePhoneForSms(p))
    .filter((p) => {
      if (!p || seen.has(p)) return false;
      seen.add(p);
      return true;
    });
  if (cleaned.length === 0) return buildSmsHref('', body);
  if (cleaned.length === 1) return buildSmsHref(cleaned[0], body);
  const encodedBody = encodeURIComponent(body);
  const isIos =
    typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
  // iOS supports sms:/open?addresses=a,b&body=... or sms:a,b&body=...; Android uses comma + ?body=
  if (isIos) {
    return `sms:/open?addresses=${cleaned.join(',')}&body=${encodedBody}`;
  }
  return `sms:${cleaned.join(',')}?body=${encodedBody}`;
}

export function buildWhatsAppHref(phone: string, body: string): string {
  const digitsOnly = phone.replace(/[^\d]/g, '');
  const normalized = digitsOnly.startsWith('0') && digitsOnly.length === 11
    ? `234${digitsOnly.slice(1)}`
    : digitsOnly;
  const encodedBody = encodeURIComponent(body);
  return normalized ? `https://wa.me/${normalized}?text=${encodedBody}` : `https://wa.me/?text=${encodedBody}`;
}

export function composeEmergencySms(options: {
  reason: 'voice_sos' | 'offline_drop' | 'manual_sos';
  travelerName?: string;
  locationLabel: string;
  lat: number;
  lng: number;
  accuracyMeters?: number | null;
  shareToken?: string | null;
  routeLabel?: string | null;
}): string {
  const mapsLink = `https://maps.google.com/?q=${options.lat.toFixed(5)},${options.lng.toFixed(5)}`;
  const timeWat = new Date().toLocaleTimeString('en-NG', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Lagos',
  });
  const accText = options.accuracyMeters ? ` (±${Math.round(options.accuracyMeters)}m)` : '';
  const originUrl =
    options.shareToken && typeof window !== 'undefined'
      ? ` Live link: ${window.location.origin}/track/${options.shareToken}`
      : '';
  const who = options.travelerName?.trim() || 'Sentrya traveler';
  const routeNote = options.routeLabel ? ` Route: ${options.routeLabel}.` : '';

  if (options.reason === 'voice_sos') {
    return `URGENT VOICE SOS (${timeWat} WAT): ${who} triggered secret voice SOS near ${options.locationLabel}.${routeNote} GPS: ${options.lat.toFixed(5)}, ${options.lng.toFixed(5)}${accText} ${mapsLink}${originUrl}`;
  }
  if (options.reason === 'offline_drop') {
    return `SENTRYA OFFLINE ALERT (${timeWat} WAT): ${who} lost internet signal near ${options.locationLabel}.${routeNote} Last live GPS: ${options.lat.toFixed(5)}, ${options.lng.toFixed(5)}${accText} ${mapsLink}${originUrl}`;
  }
  return `SOS from Sentrya (${timeWat} WAT): ${who} needs urgent assistance near ${options.locationLabel}.${routeNote} GPS: ${options.lat.toFixed(5)}, ${options.lng.toFixed(5)}${accText} ${mapsLink}${originUrl}`;
}

/**
 * Triggers the native SMS composer immediately with pre-filled recipient and body.
 * Note: Web browsers cannot silently transmit carrier SMS without opening the device SMS app.
 */
export function launchNativeSms(phone: string, body: string): string {
  const href = buildSmsHref(phone, body);
  try {
    const a = document.createElement('a');
    a.href = href;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => a.remove(), 250);
  } catch {
    // caller still displays clickable fallback button with returned href
  }
  return href;
}

export function playEmergencyAlertTone(): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([250, 100, 250, 100, 400]);
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.14);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.28);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.46);
  } catch {
    // audio may be blocked before user gesture
  }
}

// --- AES-256-GCM Encrypted Offline Emergency Breadcrumb & SMS Vault ---
export interface EmergencyBreadcrumbPayload {
  reason: 'offline_panic' | 'voice_sos' | 'offline_drop' | 'gps_breadcrumb';
  lat: number;
  lng: number;
  accuracy?: number | null;
  speed?: number | null;
  locationLabel: string;
  recipientName?: string;
  recipientPhone?: string;
  smsBody?: string;
  smsHref?: string;
  shareToken?: string | null;
  recordedAt: number;
}

export interface EncryptedEmergencyBreadcrumb {
  id: string;
  iv: string;
  ciphertext: string;
  alg: 'AES-GCM-256' | 'PLAIN-FALLBACK';
  reason: EmergencyBreadcrumbPayload['reason'];
  hasSms: boolean;
  recordedAt: number;
  synced: boolean;
}

const ENC_KEY_STORAGE = 'sentrya_enc_key_v1';
const ENC_QUEUE_STORAGE = 'sentrya_encrypted_breadcrumbs_v1';
const MAX_ENC_BREADCRUMBS = 100;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function getOrCreateDeviceKey(): Promise<CryptoKey | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
  try {
    const existingB64 = localStorage.getItem(ENC_KEY_STORAGE);
    if (existingB64) {
      const raw = base64ToBytes(existingB64);
      const rawBuf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
      return await window.crypto.subtle.importKey('raw', rawBuf, { name: 'AES-GCM' }, false, [
        'encrypt',
        'decrypt',
      ]);
    }
    const key = await window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
      'encrypt',
      'decrypt',
    ]);
    const exported = new Uint8Array(await window.crypto.subtle.exportKey('raw', key));
    localStorage.setItem(ENC_KEY_STORAGE, bytesToBase64(exported));
    return key;
  } catch {
    return null;
  }
}

export function loadEncryptedBreadcrumbs(): EncryptedEmergencyBreadcrumb[] {
  try {
    const raw = localStorage.getItem(ENC_QUEUE_STORAGE);
    return raw ? (JSON.parse(raw) as EncryptedEmergencyBreadcrumb[]) : [];
  } catch {
    return [];
  }
}

export function saveEncryptedBreadcrumbs(items: EncryptedEmergencyBreadcrumb[]): void {
  try {
    localStorage.setItem(ENC_QUEUE_STORAGE, JSON.stringify(items.slice(-MAX_ENC_BREADCRUMBS)));
  } catch {
    // ignore storage quota errors
  }
}

export function countPendingEncryptedBreadcrumbs(): number {
  return loadEncryptedBreadcrumbs().filter((item) => !item.synced).length;
}

export function countPendingEncryptedSms(): number {
  return loadEncryptedBreadcrumbs().filter((item) => !item.synced && item.hasSms).length;
}

export async function enqueueEncryptedBreadcrumb(
  payload: EmergencyBreadcrumbPayload,
): Promise<{
  record: EncryptedEmergencyBreadcrumb;
  queue: EncryptedEmergencyBreadcrumb[];
}> {
  const id = `enc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const key = await getOrCreateDeviceKey();

  let record: EncryptedEmergencyBreadcrumb;
  if (key && window.crypto?.getRandomValues) {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    record = {
      id,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encBuf)),
      alg: 'AES-GCM-256',
      reason: payload.reason,
      hasSms: Boolean(payload.smsBody),
      recordedAt: payload.recordedAt,
      synced: false,
    };
  } else {
    record = {
      id,
      iv: '',
      ciphertext: bytesToBase64(encoded),
      alg: 'PLAIN-FALLBACK',
      reason: payload.reason,
      hasSms: Boolean(payload.smsBody),
      recordedAt: payload.recordedAt,
      synced: false,
    };
  }

  const next = [...loadEncryptedBreadcrumbs(), record].slice(-MAX_ENC_BREADCRUMBS);
  saveEncryptedBreadcrumbs(next);
  return { record, queue: next };
}

export async function decryptPendingEncryptedBreadcrumbs(): Promise<
  Array<{ id: string; payload: EmergencyBreadcrumbPayload }>
> {
  const pending = loadEncryptedBreadcrumbs().filter((item) => !item.synced);
  if (pending.length === 0) return [];
  const key = await getOrCreateDeviceKey();
  const decoded: Array<{ id: string; payload: EmergencyBreadcrumbPayload }> = [];

  for (const item of pending) {
    try {
      let jsonBytes: Uint8Array;
      if (item.alg === 'AES-GCM-256') {
        if (!key) continue;
        const iv = base64ToBytes(item.iv);
        const cipher = base64ToBytes(item.ciphertext);
        const ivBuf = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
        const cipherBuf = cipher.buffer.slice(
          cipher.byteOffset,
          cipher.byteOffset + cipher.byteLength,
        ) as ArrayBuffer;
        const plain = await window.crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: ivBuf },
          key,
          cipherBuf,
        );
        jsonBytes = new Uint8Array(plain);
      } else {
        jsonBytes = base64ToBytes(item.ciphertext);
      }
      const payload = JSON.parse(new TextDecoder().decode(jsonBytes)) as EmergencyBreadcrumbPayload;
      decoded.push({ id: item.id, payload });
    } catch {
      // skip corrupted record without blocking queue flush
    }
  }
  return decoded;
}

export function markEncryptedBreadcrumbsSynced(ids: string[]): EncryptedEmergencyBreadcrumb[] {
  const idSet = new Set(ids);
  const next = loadEncryptedBreadcrumbs().map((item) =>
    idSet.has(item.id) ? { ...item, synced: true } : item,
  );
  saveEncryptedBreadcrumbs(next);
  return next;
}

// --- Encrypted Downloadable Audit Log Export (GPS Trail + Encrypted Breadcrumbs + Pending Pings) ---
export interface EncryptedAuditExportFile {
  format: 'sentrya-encrypted-audit-v1';
  exportedAt: string;
  encryption: {
    algorithm: 'AES-GCM-256' | 'PLAIN-FALLBACK';
    keyDerivation: 'PBKDF2-SHA256-150000' | 'device-aes-key' | 'none';
    salt?: string;
    iv: string;
  };
  stats: {
    gpsPointCount: number;
    encryptedBreadcrumbCount: number;
    pendingOfflinePingCount: number;
    pendingSmsAlertCount: number;
  };
  ciphertext: string;
}

async function deriveKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  usages: KeyUsage[] = ['encrypt', 'decrypt'],
): Promise<CryptoKey> {
  const enc = new TextEncoder().encode(passphrase);
  const baseKey = await window.crypto.subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveKey']);
  const saltBuf = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer;
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBuf,
      iterations: 150000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export async function buildEncryptedAuditExport(options?: {
  passphrase?: string;
  travelerLabel?: string;
}): Promise<{ fileData: EncryptedAuditExportFile; filename: string }> {
  const gpsTrail = loadOfflineGpsTrail();
  const encryptedBreadcrumbs = loadEncryptedBreadcrumbs();
  const pendingPings = loadPendingOfflinePings();
  const lastKnownGps = loadLastKnownGps();
  const pendingSmsAlertCount = encryptedBreadcrumbs.filter((e) => !e.synced && e.hasSms).length;
  const now = new Date();

  const innerPayload = {
    app: 'SENTRYA',
    exportedAt: now.toISOString(),
    travelerLabel: options?.travelerLabel?.trim() || 'Sentrya Traveler',
    lastKnownGps,
    gpsTrail,
    encryptedBreadcrumbs,
    pendingOfflinePings: pendingPings,
  };

  const encoded = new TextEncoder().encode(JSON.stringify(innerPayload));
  const passphrase = options?.passphrase?.trim() ?? '';

  let algorithm: EncryptedAuditExportFile['encryption']['algorithm'] = 'PLAIN-FALLBACK';
  let keyDerivation: EncryptedAuditExportFile['encryption']['keyDerivation'] = 'none';
  let saltB64: string | undefined;
  let ivB64 = '';
  let ciphertextB64 = bytesToBase64(encoded);

  if (typeof window !== 'undefined' && window.crypto?.subtle && window.crypto?.getRandomValues) {
    let key: CryptoKey | null = null;
    if (passphrase.length >= 6) {
      const salt = window.crypto.getRandomValues(new Uint8Array(16));
      saltB64 = bytesToBase64(salt);
      key = await deriveKeyFromPassphrase(passphrase, salt, ['encrypt']);
      keyDerivation = 'PBKDF2-SHA256-150000';
    } else {
      key = await getOrCreateDeviceKey();
      keyDerivation = key ? 'device-aes-key' : 'none';
    }

    if (key) {
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const encBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
      algorithm = 'AES-GCM-256';
      ivB64 = bytesToBase64(iv);
      ciphertextB64 = bytesToBase64(new Uint8Array(encBuf));
    }
  }

  const fileData: EncryptedAuditExportFile = {
    format: 'sentrya-encrypted-audit-v1',
    exportedAt: now.toISOString(),
    encryption: {
      algorithm,
      keyDerivation,
      ...(saltB64 ? { salt: saltB64 } : {}),
      iv: ivB64,
    },
    stats: {
      gpsPointCount: gpsTrail.length,
      encryptedBreadcrumbCount: encryptedBreadcrumbs.length,
      pendingOfflinePingCount: pendingPings.length,
      pendingSmsAlertCount,
    },
    ciphertext: ciphertextB64,
  };

  const stamp = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(
    now.getUTCDate(),
  ).padStart(2, '0')}-${String(now.getUTCHours()).padStart(2, '0')}${String(
    now.getUTCMinutes(),
  ).padStart(2, '0')}`;
  const filename = `sentrya-encrypted-audit-${stamp}.json`;

  return { fileData, filename };
}

export async function downloadEncryptedAuditExport(options?: {
  passphrase?: string;
  travelerLabel?: string;
}): Promise<{ filename: string; stats: EncryptedAuditExportFile['stats']; algorithm: string; keyDerivation: string }> {
  const { fileData, filename } = await buildEncryptedAuditExport(options);
  const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 300);
  return {
    filename,
    stats: fileData.stats,
    algorithm: fileData.encryption.algorithm,
    keyDerivation: fileData.encryption.keyDerivation,
  };
}

export interface DecryptedAuditContents {
  app: string;
  exportedAt: string;
  travelerLabel: string;
  algorithm: EncryptedAuditExportFile['encryption']['algorithm'];
  keyDerivation: EncryptedAuditExportFile['encryption']['keyDerivation'];
  lastKnownGps: OfflineGpsPoint | null;
  gpsTrail: OfflineGpsPoint[];
  encryptedBreadcrumbs: EncryptedEmergencyBreadcrumb[];
  decodedBreadcrumbs: Array<{ id: string; payload: EmergencyBreadcrumbPayload }>;
  pendingOfflinePings: PendingOfflinePing[];
}

export async function decryptAuditExportFile(
  rawFile: unknown,
  passphrase?: string,
): Promise<DecryptedAuditContents> {
  if (!rawFile || typeof rawFile !== 'object') {
    throw new Error('Invalid JSON file. Expected a Sentrya encrypted audit export.');
  }
  const file = rawFile as Partial<EncryptedAuditExportFile>;
  if (file.format !== 'sentrya-encrypted-audit-v1' || !file.encryption || typeof file.ciphertext !== 'string') {
    throw new Error('Unsupported file format. Please select a sentrya-encrypted-audit-v1 JSON file.');
  }

  let plainBytes: Uint8Array;
  const { algorithm, keyDerivation, iv, salt } = file.encryption;

  if (algorithm === 'AES-GCM-256') {
    if (typeof window === 'undefined' || !window.crypto?.subtle) {
      throw new Error('Web Crypto decryption is unavailable in this browser.');
    }
    let key: CryptoKey | null = null;
    if (keyDerivation === 'PBKDF2-SHA256-150000') {
      const pw = passphrase?.trim() ?? '';
      if (!pw) {
        throw new Error('This file is passphrase-protected. Enter the export passphrase to decrypt.');
      }
      if (!salt) {
        throw new Error('Missing encryption salt in file header.');
      }
      key = await deriveKeyFromPassphrase(pw, base64ToBytes(salt), ['decrypt']);
    } else if (keyDerivation === 'device-aes-key') {
      key = await getOrCreateDeviceKey();
      if (!key) {
        throw new Error('No local device key found on this browser to unlock this export.');
      }
    } else {
      throw new Error('Unsupported key derivation mode in export file.');
    }

    try {
      const ivBytes = base64ToBytes(iv);
      const cipherBytes = base64ToBytes(file.ciphertext);
      const ivBuf = ivBytes.buffer.slice(ivBytes.byteOffset, ivBytes.byteOffset + ivBytes.byteLength) as ArrayBuffer;
      const cipherBuf = cipherBytes.buffer.slice(
        cipherBytes.byteOffset,
        cipherBytes.byteOffset + cipherBytes.byteLength,
      ) as ArrayBuffer;
      const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBuf }, key, cipherBuf);
      plainBytes = new Uint8Array(plainBuf);
    } catch {
      throw new Error(
        keyDerivation === 'PBKDF2-SHA256-150000'
          ? 'Incorrect passphrase or corrupted export file.'
          : 'Unable to decrypt with this device key. Exports without a passphrase can only be unlocked on the same device.',
      );
    }
  } else {
    plainBytes = base64ToBytes(file.ciphertext);
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(new TextDecoder().decode(plainBytes)) as Record<string, unknown>;
  } catch {
    throw new Error('Decrypted payload could not be parsed as valid JSON.');
  }

  const gpsTrail = Array.isArray(parsed.gpsTrail) ? (parsed.gpsTrail as OfflineGpsPoint[]) : [];
  const encryptedBreadcrumbs = Array.isArray(parsed.encryptedBreadcrumbs)
    ? (parsed.encryptedBreadcrumbs as EncryptedEmergencyBreadcrumb[])
    : [];
  const pendingOfflinePings = Array.isArray(parsed.pendingOfflinePings)
    ? (parsed.pendingOfflinePings as PendingOfflinePing[])
    : [];

  // Attempt best-effort decryption of nested emergency breadcrumb records using this device's key
  const decodedBreadcrumbs: Array<{ id: string; payload: EmergencyBreadcrumbPayload }> = [];
  const deviceKey = await getOrCreateDeviceKey();
  for (const item of encryptedBreadcrumbs) {
    try {
      let itemBytes: Uint8Array;
      if (item.alg === 'AES-GCM-256') {
        if (!deviceKey) continue;
        const ivB = base64ToBytes(item.iv);
        const cB = base64ToBytes(item.ciphertext);
        const ivAB = ivB.buffer.slice(ivB.byteOffset, ivB.byteOffset + ivB.byteLength) as ArrayBuffer;
        const cAB = cB.buffer.slice(cB.byteOffset, cB.byteOffset + cB.byteLength) as ArrayBuffer;
        const plain = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivAB }, deviceKey, cAB);
        itemBytes = new Uint8Array(plain);
      } else {
        itemBytes = base64ToBytes(item.ciphertext);
      }
      const payload = JSON.parse(new TextDecoder().decode(itemBytes)) as EmergencyBreadcrumbPayload;
      decodedBreadcrumbs.push({ id: item.id, payload });
    } catch {
      // nested entry locked to original device key; still listed as encrypted metadata
    }
  }

  return {
    app: typeof parsed.app === 'string' ? parsed.app : 'SENTRYA',
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : file.exportedAt || new Date().toISOString(),
    travelerLabel: typeof parsed.travelerLabel === 'string' ? parsed.travelerLabel : 'Sentrya Traveler',
    algorithm,
    keyDerivation,
    lastKnownGps: (parsed.lastKnownGps as OfflineGpsPoint | null) ?? null,
    gpsTrail,
    encryptedBreadcrumbs,
    decodedBreadcrumbs,
    pendingOfflinePings,
  };
}


