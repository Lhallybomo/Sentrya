// Local notification, alert chime, and vibration helpers for Sentrya safety alerts.

export function playAlertChime(urgent = false): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = urgent ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(urgent ? 880 : 620, ctx.currentTime);
    if (urgent) {
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.16);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.32);
    }
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (urgent ? 0.55 : 0.25));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (urgent ? 0.58 : 0.28));
  } catch {
    // Ignore autoplay or Web Audio restrictions
  }
}

export function triggerVibration(urgent = false): void {
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate(urgent ? [250, 120, 250, 120, 350] : [150, 80, 150]);
    }
  } catch {
    // Ignore unsupported vibration API
  }
}

export async function requestPushPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function sendSafetyNotification(
  title: string,
  body: string,
  options?: { tag?: string; urgent?: boolean; url?: string },
): Promise<boolean> {
  triggerVibration(options?.urgent);
  playAlertChime(options?.urgent);

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: options?.tag || 'sentrya-alert',
          requireInteraction: Boolean(options?.urgent),
          data: { url: options?.url || '/' },
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: options?.tag || 'sentrya-alert',
    });
    return true;
  } catch {
    return false;
  }
}

// Compute minimum perpendicular distance in kilometers from a point to a polyline path.
export function distanceToPathKm(
  point: { lat: number; lng: number },
  path: Array<{ lat: number; lng: number }>,
): number {
  if (path.length === 0) return Infinity;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const cosLat = Math.cos(toRad(point.lat));

  const toXY = (p: { lat: number; lng: number }) => ({
    x: R * toRad(p.lng - point.lng) * cosLat,
    y: R * toRad(p.lat - point.lat),
  });

  if (path.length === 1) {
    const a = toXY(path[0]);
    return Math.hypot(a.x, a.y);
  }

  let minDist = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const a = toXY(path[i]);
    const b = toXY(path[i + 1]);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, (-a.x * dx + -a.y * dy) / lenSq));
    const px = a.x + t * dx;
    const py = a.y + t * dy;
    const d = Math.hypot(px, py);
    if (d < minDist) minDist = d;
  }
  return minDist;
}
