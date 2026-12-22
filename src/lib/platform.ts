/**
 * Platform & Native-Adapter Layer
 *
 * Isolates browser/PWA capabilities from UI components so future Android/iOS
 * builds (via Capacitor or native wrappers) can swap in native plugins without
 * rewriting SENTRYA screens.
 */

export type SentryaRuntime = 'web' | 'pwa' | 'capacitor';

export interface PlatformCapabilities {
  runtime: SentryaRuntime;
  isStandalone: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  geolocation: boolean;
  notifications: boolean;
  serviceWorker: boolean;
  webCrypto: boolean;
  vibration: boolean;
  wakeLock: boolean;
  speechRecognition: boolean;
  webShare: boolean;
  smsUriHandoff: boolean;
  /** True only when wrapped in a native runtime (e.g. Capacitor foreground service). */
  backgroundGps: boolean;
  /** True only on native Android/iOS wrappers with user-granted SMS permissions. */
  silentBackgroundSms: boolean;
  /** True only when OS-level background scheduling / native push backend is active. */
  backgroundAutoEscalation: boolean;
}

export interface LocationAdapter {
  getCurrentPosition(options?: PositionOptions): Promise<{ lat: number; lng: number; accuracy: number | null }>;
}

export interface EmergencyDispatchAdapter {
  openPhoneDialer(phoneNumber: string): void;
  openSmsComposer(href: string): void;
}

function getCapacitorGlobal(): { isNativePlatform?: () => boolean } | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return cap ?? null;
}

export function detectRuntime(): SentryaRuntime {
  const cap = getCapacitorGlobal();
  if (cap?.isNativePlatform?.()) return 'capacitor';
  if (isStandaloneMode()) return 'pwa';
  return 'web';
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function getPlatformCapabilities(): PlatformCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      runtime: 'web',
      isStandalone: false,
      isIOS: false,
      isAndroid: false,
      geolocation: false,
      notifications: false,
      serviceWorker: false,
      webCrypto: false,
      vibration: false,
      wakeLock: false,
      speechRecognition: false,
      webShare: false,
      smsUriHandoff: false,
      backgroundGps: false,
      silentBackgroundSms: false,
      backgroundAutoEscalation: false,
    };
  }

  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const runtime = detectRuntime();
  const isNative = runtime === 'capacitor';
  const win = window as unknown as Record<string, unknown>;

  return {
    runtime,
    isStandalone: isStandaloneMode(),
    isIOS,
    isAndroid,
    geolocation: 'geolocation' in navigator,
    notifications: 'Notification' in window,
    serviceWorker: 'serviceWorker' in navigator,
    webCrypto: Boolean(window.crypto?.subtle),
    vibration: 'vibrate' in navigator,
    wakeLock: 'wakeLock' in navigator,
    speechRecognition: Boolean(win.SpeechRecognition || win.webkitSpeechRecognition),
    webShare: 'share' in navigator,
    smsUriHandoff: true,
    // Web browsers & PWAs cannot guarantee true background GPS, silent SMS, or killed-app escalation.
    backgroundGps: isNative,
    silentBackgroundSms: isNative && isAndroid,
    backgroundAutoEscalation: isNative,
  };
}

export const webLocationAdapter: LocationAdapter = {
  getCurrentPosition(options) {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(new Error('Geolocation unavailable on this device.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          }),
        (err) => reject(err),
        options ?? { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 },
      );
    });
  },
};

export const webEmergencyDispatchAdapter: EmergencyDispatchAdapter = {
  openPhoneDialer(phoneNumber: string) {
    const clean = phoneNumber.replace(/[^\d+]/g, '');
    if (clean) window.location.href = `tel:${clean}`;
  },
  openSmsComposer(href: string) {
    const a = document.createElement('a');
    a.href = href;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => a.remove(), 250);
  },
};
