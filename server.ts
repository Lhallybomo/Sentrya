import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomBytes } from 'crypto';
import { and, count, desc, eq, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  drivers,
  hotels,
  incidents,
  notifications,
  planInquiries,
  rides,
  travelOptions,
  tripCheckins,
  users,
  type FavoriteRoute,
} from './src/db/schema.ts';
import {
  SEED_HOTELS,
  SEED_INCIDENTS,
  SEED_TRAVEL_OPTIONS,
} from './src/db/seed-data.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { extractSearchSources, gemini } from './src/lib/gemini.ts';
import {
  findStateByName,
  haversineKm,
  isNightTimeWAT,
  RIDE_SERVICE_CITIES,
} from './src/lib/nigeria.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env['PORT']) || 3000;

app.use(express.json({ limit: '5mb' }));

// --- Lightweight In-Memory Rate Limiter ---
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(windowMs: number, maxRequests: number, label: string) {
  return (req: Request, res: Response, next: () => void) => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : '') ||
      req.socket.remoteAddress ||
      'unknown';
    const key = `${label}:${ip}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      if (rateLimitBuckets.size > 2000) {
        for (const [k, v] of rateLimitBuckets.entries()) {
          if (now >= v.resetAt) rateLimitBuckets.delete(k);
        }
      }
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retrySec}s before trying again.`,
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// --- Smart 15-Minute Alert Cache & Verification Threshold ---
const ALERT_CACHE_TTL_MS = 15 * 60 * 1000;
const MANUAL_SYNC_COOLDOWN_MS = 60 * 1000;
const VERIFICATION_THRESHOLD = 3;
const HIGH_SEVERITY_CATEGORIES = new Set(['kidnapping', 'fight', 'security', 'protest', 'roadblock']);

interface AlertCacheState {
  lastSyncedAt: number | null;
  summary: string | null;
  sources: Array<{ url: string; title?: string }>;
}

const alertCache: AlertCacheState = {
  lastSyncedAt: null,
  summary: null,
  sources: [],
};

function getAlertCacheMeta() {
  return {
    lastSyncedAt: alertCache.lastSyncedAt ? new Date(alertCache.lastSyncedAt).toISOString() : null,
    nextRefreshAt: alertCache.lastSyncedAt
      ? new Date(alertCache.lastSyncedAt + ALERT_CACHE_TTL_MS).toISOString()
      : null,
    cacheTtlMinutes: Math.round(ALERT_CACHE_TTL_MS / 60000),
    summary: alertCache.summary,
    sources: alertCache.sources,
  };
}

// --- Server-Sent Events (Realtime updates) ---
const sseClients = new Set<Response>();

function broadcastEvent(event: string, payload: unknown): void {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

app.get('/api/events', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// --- Lazy One-Time Seed ---
let seedPromise: Promise<void> | null = null;

async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    try {
      const existingHotels = await db.select({ name: hotels.name }).from(hotels);
      const existingHotelNames = new Set(existingHotels.map((h) => h.name));
      const missingHotels = SEED_HOTELS.filter((h) => !existingHotelNames.has(h.name));
      if (missingHotels.length > 0) {
        await db.insert(hotels).values(missingHotels);
      }

      const [{ value: travelCount }] = await db.select({ value: count() }).from(travelOptions);
      if (Number(travelCount) === 0) {
        await db.insert(travelOptions).values(SEED_TRAVEL_OPTIONS);
      }

      const existingIncidents = await db.select({ title: incidents.title }).from(incidents);
      const existingIncidentTitles = new Set(existingIncidents.map((i) => i.title));
      const missingIncidents = SEED_INCIDENTS.filter((i) => !existingIncidentTitles.has(i.title));
      if (missingIncidents.length > 0) {
        const inserted = await db.insert(incidents).values(missingIncidents).returning();
        await db.insert(notifications).values(
          inserted.map((inc) => ({
            alertType:
              inc.category === 'traffic'
                ? 'traffic'
                : inc.category === 'kidnapping' || inc.category === 'security'
                  ? 'travel_warning'
                  : 'incident',
            state: inc.state,
            location: `${inc.city}, ${inc.state}`,
            title: inc.title,
            message: inc.description,
            severity: inc.severity,
            sourceUrl: inc.sourceUrl ?? null,
          })),
        );
      }
    } catch (error) {
      seedPromise = null;
      console.error('Database seed failed:', error);
      throw new Error('Unable to initialize database records.', { cause: error });
    }
  })();
  return seedPromise;
}

async function getOrCreateUser(uid: string, email: string, fullName?: string) {
  try {
    const [row] = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName: fullName || email.split('@')[0] || 'Traveler',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

// --- Public Bootstrap & Data Reads ---
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    await db.select({ value: count() }).from(incidents);
    res.json({ ok: true, service: 'sentrya', uptimeSeconds: Math.round(process.uptime()) });
  } catch (error) {
    console.error('Health check failed:', error);
    res.status(503).json({ ok: false, service: 'sentrya' });
  }
});

app.get('/api/bootstrap', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const [incidentRows, hotelRows, travelRows, notifRows, onlineDrivers] = await Promise.all([
      db
        .select()
        .from(incidents)
        .where(ne(incidents.moderationStatus, 'rejected'))
        .orderBy(desc(incidents.createdAt))
        .limit(100),
      db.select().from(hotels).orderBy(desc(hotels.safetyScore)),
      db.select().from(travelOptions).orderBy(desc(travelOptions.safetyScore)),
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.isDismissed, false), ne(notifications.alertType, 'personal_sos')))
        .orderBy(desc(notifications.createdAt))
        .limit(80),
      db.select({ value: count() }).from(drivers).where(eq(drivers.isOnline, true)),
    ]);

    res.json({
      incidents: incidentRows,
      hotels: hotelRows,
      travelOptions: travelRows,
      notifications: notifRows,
      onlineDriversCount: Number(onlineDrivers[0]?.value ?? 0),
      isNightTime: isNightTimeWAT(),
      alertCache: getAlertCacheMeta(),
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    res.status(500).json({ error: 'Failed to load Sentrya data. Please try again.' });
  }
});

app.get('/api/incidents', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const state = typeof req.query['state'] === 'string' ? req.query['state'].trim() : '';
    const category = typeof req.query['category'] === 'string' ? req.query['category'].trim() : '';
    const rows = await db
      .select()
      .from(incidents)
      .where(
        and(
          ne(incidents.moderationStatus, 'rejected'),
          state && state !== 'All Nigeria' ? eq(incidents.state, state) : undefined,
          category && category !== 'all' ? eq(incidents.category, category) : undefined,
        ),
      )
      .orderBy(desc(incidents.createdAt))
      .limit(120);
    res.json({ incidents: rows });
  } catch (error) {
    console.error('GET /api/incidents failed:', error);
    res.status(500).json({ error: 'Failed to load incidents.' });
  }
});

const createIncidentSchema = z.object({
  state: z.string().min(2).max(60),
  city: z.string().min(2).max(80),
  category: z.enum([
    'accident',
    'traffic',
    'bad_road',
    'security',
    'fight',
    'kidnapping',
    'protest',
    'roadblock',
    'safe_clear',
  ]),
  severity: z.enum(['danger', 'caution', 'safe']),
  title: z.string().min(4).max(160),
  description: z.string().min(5).max(800),
  lat: z.number().min(3.5).max(14.5),
  lng: z.number().min(2.2).max(15.0),
  photoUrl: z.string().max(1_800_000).optional().nullable(),
  reporterName: z.string().max(80).optional(),
});

app.post(
  '/api/incidents',
  rateLimit(60 * 1000, 6, 'incidents'),
  optionalAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      await ensureSeeded();
      const parsed = createIncidentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please complete all required incident details.' });
        return;
      }

      const d = parsed.data;
      const safePhoto =
        d.photoUrl && (d.photoUrl.startsWith('data:image/') || d.photoUrl.startsWith('https://'))
          ? d.photoUrl
          : null;

      const reporterUid = req.user?.uid ?? null;
      const reporterName =
        req.user?.name || req.user?.email?.split('@')[0] || d.reporterName?.trim() || 'Community Reporter';

      // Require confirmation threshold (or moderator approval) before high-severity community reports trigger danger pins
      const needsReview =
        HIGH_SEVERITY_CATEGORIES.has(d.category) && d.severity === 'danger';
      const moderationStatus = needsReview ? 'pending_review' : 'verified';
      const effectiveSeverity = needsReview ? 'caution' : d.severity;

      const [created] = await db
        .insert(incidents)
        .values({
          reporterUid,
          reporterName,
          state: d.state,
          city: d.city,
          category: d.category,
          severity: effectiveSeverity,
          title: d.title.trim(),
          description: d.description.trim(),
          lat: d.lat,
          lng: d.lng,
          photoUrl: safePhoto,
          sourceType: 'community',
          verifiedCount: 1,
          moderationStatus,
        })
        .returning();

      let notif = null;
      if (!needsReview) {
        const [insertedNotif] = await db
          .insert(notifications)
          .values({
            alertType:
              d.category === 'traffic'
                ? 'traffic'
                : d.category === 'security' || d.category === 'kidnapping' || d.category === 'fight'
                  ? 'travel_warning'
                  : 'incident',
            state: d.state,
            location: `${d.city}, ${d.state}`,
            title: d.title.trim(),
            message: d.description.trim(),
            severity: effectiveSeverity,
          })
          .returning();
        notif = insertedNotif;
        broadcastEvent('notification_created', notif);
      }

      broadcastEvent('incident_created', created);

      res.status(201).json({
        incident: created,
        notification: notif,
        pendingVerification: needsReview,
        verificationThreshold: VERIFICATION_THRESHOLD,
      });
    } catch (error) {
      console.error('POST /api/incidents failed:', error);
      res.status(500).json({ error: 'Unable to save incident report right now.' });
    }
  },
);

app.post(
  '/api/incidents/:id/confirm',
  rateLimit(60 * 1000, 15, 'confirm'),
  async (req: Request, res: Response) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid incident ID.' });
        return;
      }

      const [existing] = await db.select().from(incidents).where(eq(incidents.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Incident not found.' });
        return;
      }

      const nextCount = existing.verifiedCount + 1;
      const shouldPromote =
        existing.moderationStatus === 'pending_review' && nextCount >= VERIFICATION_THRESHOLD;
      const nextModerationStatus = shouldPromote ? 'verified' : existing.moderationStatus;
      const nextSeverity =
        shouldPromote && HIGH_SEVERITY_CATEGORIES.has(existing.category)
          ? 'danger'
          : existing.severity;

      const [updated] = await db
        .update(incidents)
        .set({
          verifiedCount: nextCount,
          moderationStatus: nextModerationStatus,
          severity: nextSeverity,
          reviewedBy: shouldPromote ? 'Community Threshold (3/3)' : existing.reviewedBy,
        })
        .where(eq(incidents.id, id))
        .returning();

      let notif = null;
      if (shouldPromote) {
        const [insertedNotif] = await db
          .insert(notifications)
          .values({
            alertType: 'travel_warning',
            state: updated.state,
            location: `${updated.city}, ${updated.state}`,
            title: updated.title,
            message: `${updated.description} (Confirmed by ${nextCount} travelers)`,
            severity: updated.severity,
          })
          .returning();
        notif = insertedNotif;
        broadcastEvent('notification_created', notif);
      }

      broadcastEvent('incident_updated', updated);
      res.json({ incident: updated, promoted: shouldPromote, notification: notif });
    } catch (error) {
      console.error('POST /api/incidents/:id/confirm failed:', error);
      res.status(500).json({ error: 'Failed to confirm incident.' });
    }
  },
);

// --- Moderation Queue Endpoints ---
app.get('/api/moderation/incidents', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const rows = await db
      .select()
      .from(incidents)
      .where(
        or(
          eq(incidents.moderationStatus, 'pending_review'),
          eq(incidents.sourceType, 'community'),
        ),
      )
      .orderBy(desc(incidents.createdAt))
      .limit(60);
    res.json({ incidents: rows, threshold: VERIFICATION_THRESHOLD });
  } catch (error) {
    console.error('GET /api/moderation/incidents failed:', error);
    res.status(500).json({ error: 'Failed to load moderation queue.' });
  }
});

app.post('/api/moderation/:id/approve', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid incident ID.' });
      return;
    }

    const [existing] = await db.select().from(incidents).where(eq(incidents.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }

    const reviewer = req.user?.name || req.user?.email || 'Safety Moderator';
    const promotedSeverity = HIGH_SEVERITY_CATEGORIES.has(existing.category)
      ? 'danger'
      : existing.severity;

    const [updated] = await db
      .update(incidents)
      .set({
        moderationStatus: 'verified',
        severity: promotedSeverity,
        reviewedBy: reviewer,
      })
      .where(eq(incidents.id, id))
      .returning();

    const [notif] = await db
      .insert(notifications)
      .values({
        alertType: HIGH_SEVERITY_CATEGORIES.has(existing.category) ? 'travel_warning' : 'incident',
        state: updated.state,
        location: `${updated.city}, ${updated.state}`,
        title: updated.title,
        message: `${updated.description} (Verified by ${reviewer})`,
        severity: updated.severity,
      })
      .returning();

    broadcastEvent('incident_updated', updated);
    broadcastEvent('notification_created', notif);
    res.json({ incident: updated, notification: notif });
  } catch (error) {
    console.error('POST /api/moderation/:id/approve failed:', error);
    res.status(500).json({ error: 'Failed to approve report.' });
  }
});

app.post('/api/moderation/:id/reject', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid incident ID.' });
      return;
    }

    const reviewer = req.user?.name || req.user?.email || 'Safety Moderator';
    const [updated] = await db
      .update(incidents)
      .set({
        moderationStatus: 'rejected',
        reviewedBy: reviewer,
      })
      .where(eq(incidents.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }

    broadcastEvent('incident_updated', updated);
    res.json({ incident: updated });
  } catch (error) {
    console.error('POST /api/moderation/:id/reject failed:', error);
    res.status(500).json({ error: 'Failed to reject report.' });
  }
});

app.get('/api/alerts', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const state = typeof req.query['state'] === 'string' ? req.query['state'].trim() : '';
    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.isDismissed, false),
          ne(notifications.alertType, 'personal_sos'),
          state && state !== 'All Nigeria' ? eq(notifications.state, state) : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(100);
    res.json({ notifications: rows });
  } catch (error) {
    console.error('GET /api/alerts failed:', error);
    res.status(500).json({ error: 'Failed to load alerts.' });
  }
});

app.post('/api/alerts/:id/dismiss', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid alert ID.' });
      return;
    }
    const [updated] = await db
      .update(notifications)
      .set({ isDismissed: true })
      .where(eq(notifications.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    res.json({ dismissedId: id });
  } catch (error) {
    console.error('POST /api/alerts/:id/dismiss failed:', error);
    res.status(500).json({ error: 'Failed to dismiss alert.' });
  }
});

// --- Live Google Search Grounded Nigeria Happenings Sync ---

interface LiveParsedItem {
  state: string;
  city: string;
  category:
    | 'accident'
    | 'traffic'
    | 'bad_road'
    | 'security'
    | 'fight'
    | 'kidnapping'
    | 'protest'
    | 'roadblock'
    | 'safe_clear';
  severity: 'danger' | 'caution' | 'safe';
  title: string;
  description: string;
  sourceUrl?: string;
}

const VALID_CATEGORIES = new Set([
  'accident',
  'traffic',
  'bad_road',
  'security',
  'fight',
  'kidnapping',
  'protest',
  'roadblock',
  'safe_clear',
]);

const liveAlertSyncSchema = z.object({
  focusState: z.string().max(60).optional(),
  force: z.boolean().optional(),
});

app.get('/api/alerts/cache-status', (_req: Request, res: Response) => {
  res.json({ cache: getAlertCacheMeta() });
});

app.post(
  '/api/alerts/sync-live',
  rateLimit(60 * 1000, 8, 'sync-live'),
  async (req: Request, res: Response) => {
    try {
      await ensureSeeded();
      if (!process.env['GEMINI_API_KEY']) {
        res.status(503).json({
          error: 'Live news search is currently unavailable. Please check API configuration.',
        });
        return;
      }

      const parsed = liveAlertSyncSchema.safeParse(req.body ?? {});
      const focusState =
        parsed.success && parsed.data.focusState && parsed.data.focusState !== 'All Nigeria'
          ? parsed.data.focusState
          : '';
      const force = parsed.success ? Boolean(parsed.data.force) : false;

      const now = Date.now();
      const cacheAgeMs = alertCache.lastSyncedAt ? now - alertCache.lastSyncedAt : Infinity;
      const cacheValid = cacheAgeMs < ALERT_CACHE_TTL_MS;
      const withinCooldown = cacheAgeMs < MANUAL_SYNC_COOLDOWN_MS;

      if (cacheValid && (!force || withinCooldown)) {
        const [latestIncidents, latestNotifs] = await Promise.all([
          db
            .select()
            .from(incidents)
            .where(ne(incidents.moderationStatus, 'rejected'))
            .orderBy(desc(incidents.createdAt))
            .limit(100),
          db
            .select()
            .from(notifications)
            .where(and(eq(notifications.isDismissed, false), ne(notifications.alertType, 'personal_sos')))
            .orderBy(desc(notifications.createdAt))
            .limit(80),
        ]);
        res.json({
          added: 0,
          cached: true,
          summary: alertCache.summary ?? 'Showing cached live safety alerts (refreshes every 15 min).',
          sources: alertCache.sources,
          cache: getAlertCacheMeta(),
          incidents: latestIncidents,
          notifications: latestNotifs,
        });
        return;
      }

    const focusLine = focusState
      ? `Focus heavily on ${focusState} plus Port Harcourt (Rivers), Lagos, and Abuja (FCT).`
      : 'Cover Port Harcourt (Rivers), Lagos, Abuja (FCT), and major Nigerian highways/states (e.g. Kaduna, Edo, Ogun, Enugu, Delta, Kano, Benue, Plateau).';

    const prompt = `Search Google News and Nigerian news outlets for the latest real incidents affecting travel and public safety in Nigeria right now (accidents, traffic gridlock, bad roads, protests, fights/clashes, kidnapping reports, security alerts, roadblocks, highway warnings).
${focusLine}

Return ONLY a valid JSON object (no markdown fences, no commentary outside JSON) with this shape:
{
  "summary": "1-2 sentence overview of current travel safety conditions across Nigeria",
  "alerts": [
    {
      "state": "Exact Nigerian state name such as Rivers, Lagos, Abuja (FCT), Kaduna, Ogun, Oyo, Enugu, Delta, Edo, Kano",
      "city": "City or corridor name",
      "category": "one of: accident | traffic | bad_road | security | fight | kidnapping | protest | roadblock | safe_clear",
      "severity": "one of: danger | caution | safe",
      "title": "Concise factual headline under 12 words",
      "description": "Concise 1-2 sentence summary with practical traveler advice",
      "sourceUrl": "Optional URL from search results"
    }
  ]
}
Include 6 to 8 distinct, verified, factual items grounded in search results.`;

    const interaction = await gemini.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      tools: [{ type: 'google_search' }],
      store: false,
      generation_config: { thinking_level: 'low' },
    });

    const rawText = interaction.output_text ?? '';
    const sources = extractSearchSources(interaction.steps);

    let summary = 'Live safety alerts refreshed from recent Nigerian news reports.';
    let parsedAlerts: LiveParsedItem[] = [];

    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const obj = JSON.parse(jsonMatch[0]) as {
          summary?: string;
          alerts?: Array<Partial<LiveParsedItem>>;
        };
        if (typeof obj.summary === 'string' && obj.summary.trim()) {
          summary = obj.summary.trim();
        }
        if (Array.isArray(obj.alerts)) {
          parsedAlerts = obj.alerts
            .filter((a) => typeof a.title === 'string' && typeof a.state === 'string')
            .slice(0, 10)
            .map((a, idx) => {
              const cat = VALID_CATEGORIES.has(String(a.category))
                ? (a.category as LiveParsedItem['category'])
                : 'security';
              const sev =
                a.severity === 'danger' || a.severity === 'caution' || a.severity === 'safe'
                  ? a.severity
                  : 'caution';
              const rawUrl =
                typeof a.sourceUrl === 'string' && a.sourceUrl.startsWith('http')
                  ? a.sourceUrl
                  : sources[idx % Math.max(sources.length, 1)]?.url;
              return {
                state: normalizeStateName(String(a.state)),
                city: String(a.city || a.state).slice(0, 80),
                category: cat,
                severity: sev,
                title: String(a.title).slice(0, 160),
                description: String(a.description || a.title).slice(0, 600),
                sourceUrl: rawUrl,
              };
            });
        }
      } catch (parseErr) {
        console.warn('Could not parse live alerts JSON:', parseErr);
      }
    }

    // Deduplicate against recent incident titles
    const recent = await db
      .select({ title: incidents.title })
      .from(incidents)
      .orderBy(desc(incidents.createdAt))
      .limit(80);
    const existingTitles = new Set(recent.map((r) => r.title.toLowerCase().trim()));

    const addedIncidents = [];
    for (const item of parsedAlerts) {
      if (existingTitles.has(item.title.toLowerCase().trim())) continue;
      const st = findStateByName(item.state);
      const jitterLat = (Math.random() - 0.5) * 0.045;
      const jitterLng = (Math.random() - 0.5) * 0.045;
      const lat = (st?.lat ?? 9.082) + jitterLat;
      const lng = (st?.lng ?? 8.6753) + jitterLng;

      const [inc] = await db
        .insert(incidents)
        .values({
          reporterName: 'Live Nigeria News',
          state: st?.name ?? item.state,
          city: item.city,
          category: item.category,
          severity: item.severity,
          title: item.title,
          description: item.description,
          lat,
          lng,
          sourceType: 'google_news',
          sourceUrl: item.sourceUrl ?? null,
          verifiedCount: 1,
        })
        .returning();

      const [notif] = await db
        .insert(notifications)
        .values({
          alertType:
            item.category === 'traffic'
              ? 'traffic'
              : item.category === 'kidnapping' || item.category === 'security' || item.category === 'fight'
                ? 'travel_warning'
                : 'incident',
          state: st?.name ?? item.state,
          location: `${item.city}, ${st?.name ?? item.state}`,
          title: item.title,
          message: item.description,
          severity: item.severity,
          sourceUrl: item.sourceUrl ?? null,
        })
        .returning();

      addedIncidents.push({ incident: inc, notification: notif });
      existingTitles.add(item.title.toLowerCase().trim());
    }

    alertCache.lastSyncedAt = Date.now();
    alertCache.summary = summary;
    alertCache.sources = sources;

    if (addedIncidents.length > 0) {
      broadcastEvent('alerts_synced', {
        added: addedIncidents.length,
        summary,
        sources,
        cache: getAlertCacheMeta(),
      });
    }

    const [latestIncidents, latestNotifs] = await Promise.all([
      db
        .select()
        .from(incidents)
        .where(ne(incidents.moderationStatus, 'rejected'))
        .orderBy(desc(incidents.createdAt))
        .limit(100),
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.isDismissed, false), ne(notifications.alertType, 'personal_sos')))
        .orderBy(desc(notifications.createdAt))
        .limit(80),
    ]);

    res.json({
      added: addedIncidents.length,
      cached: false,
      summary,
      sources,
      cache: getAlertCacheMeta(),
      incidents: latestIncidents,
      notifications: latestNotifs,
    });
  } catch (error) {
    console.error('POST /api/alerts/sync-live failed:', error);
    res.status(500).json({
      error: 'Could not refresh live Nigeria alerts right now. Please try again in a moment.',
    });
  }
});

function normalizeStateName(raw: string): string {
  const s = raw.toLowerCase().trim();
  if (s.includes('abuja') || s.includes('fct') || s.includes('federal capital')) return 'Abuja (FCT)';
  if (s.includes('port harcourt') || s.includes('rivers')) return 'Rivers';
  if (s.includes('lagos')) return 'Lagos';
  const exact = findStateByName(raw);
  return exact ? exact.name : raw;
}

// --- "Should I Travel?" Grounded Safety Advisor ---
const travelCheckSchema = z.object({
  origin: z.string().min(2).max(60),
  destination: z.string().min(2).max(60),
  departureTime: z.string().max(40).optional(),
});

app.post(
  '/api/travel-check',
  rateLimit(60 * 1000, 6, 'travel-check'),
  async (req: Request, res: Response) => {
    try {
      if (!process.env['GEMINI_API_KEY']) {
        res.status(503).json({ error: 'Travel safety check is currently unavailable.' });
        return;
      }

    const parsed = travelCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select both an origin and destination.' });
      return;
    }

    const { origin, destination, departureTime } = parsed.data;
    const isNight = isNightTimeWAT();

    const prompt = `Search Google for current road conditions, security incidents, traffic, protests, accidents, flights, train, and ferry status between ${origin} and ${destination} in Nigeria.
Departure preference: ${departureTime || (isNight ? 'Nighttime (WAT)' : 'Daytime (WAT)')}.

Return ONLY a valid JSON object (no markdown fences) with this structure:
{
  "verdict": "Safe | Caution | Not Safe",
  "recommendedMode": "road | air | train | sea",
  "safetyScore": 0-100,
  "headline": "Short clear verdict under 12 words",
  "advice": "3-4 sentences of actionable travel guidance specific to this Nigerian corridor",
  "riskFactors": ["short risk bullet 1", "short risk bullet 2", "short risk bullet 3"],
  "bestDepartureWindow": "e.g. 06:30–14:00 WAT (daylight)"
}`;

    const interaction = await gemini.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      tools: [{ type: 'google_search' }],
      store: false,
      generation_config: { thinking_level: 'low' },
    });

    const rawText = interaction.output_text ?? '';
    const sources = extractSearchSources(interaction.steps);
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);

    if (!jsonMatch) {
      res.json({
        verdict: isNight ? 'Caution' : 'Safe',
        recommendedMode: 'air',
        safetyScore: isNight ? 62 : 74,
        headline: `Check latest corridor conditions before departing ${origin}`,
        advice: rawText.trim() || 'Always verify real-time alerts and avoid night highway travel across Nigeria.',
        riskFactors: ['Verify road alerts prior to departure', 'Avoid night-time interstate driving'],
        bestDepartureWindow: '06:30–15:00 WAT',
        sources,
      });
      return;
    }

    const obj = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    res.json({
      verdict:
        obj['verdict'] === 'Safe' || obj['verdict'] === 'Caution' || obj['verdict'] === 'Not Safe'
          ? obj['verdict']
          : 'Caution',
      recommendedMode:
        obj['recommendedMode'] === 'road' ||
        obj['recommendedMode'] === 'air' ||
        obj['recommendedMode'] === 'train' ||
        obj['recommendedMode'] === 'sea'
          ? obj['recommendedMode']
          : 'air',
      safetyScore: Math.min(100, Math.max(0, Number(obj['safetyScore'] ?? 70))),
      headline: String(obj['headline'] ?? `${origin} to ${destination} Travel Advisory`),
      advice: String(obj['advice'] ?? ''),
      riskFactors: Array.isArray(obj['riskFactors'])
        ? obj['riskFactors'].map(String).slice(0, 5)
        : [],
      bestDepartureWindow: String(obj['bestDepartureWindow'] ?? '06:30–15:00 WAT'),
      sources,
    });
  } catch (error) {
    console.error('POST /api/travel-check failed:', error);
    res.status(500).json({ error: 'Unable to run safety check right now. Please try again.' });
  }
});

// --- Hotels & Travel Options ---
app.get('/api/hotels', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const state = typeof req.query['state'] === 'string' ? req.query['state'].trim() : '';
    const rows = await db
      .select()
      .from(hotels)
      .where(state && state !== 'All Nigeria' ? eq(hotels.state, state) : undefined)
      .orderBy(desc(hotels.safetyScore));
    res.json({ hotels: rows });
  } catch (error) {
    console.error('GET /api/hotels failed:', error);
    res.status(500).json({ error: 'Failed to load hotels.' });
  }
});

app.get('/api/travel-options', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const origin = typeof req.query['origin'] === 'string' ? req.query['origin'].trim() : '';
    const dest = typeof req.query['dest'] === 'string' ? req.query['dest'].trim() : '';
    const rows = await db
      .select()
      .from(travelOptions)
      .where(
        origin && dest
          ? or(
              and(eq(travelOptions.originCity, origin), eq(travelOptions.destCity, dest)),
              and(eq(travelOptions.originCity, dest), eq(travelOptions.destCity, origin)),
            )
          : undefined,
      )
      .orderBy(desc(travelOptions.safetyScore));
    res.json({ travelOptions: rows });
  } catch (error) {
    console.error('GET /api/travel-options failed:', error);
    res.status(500).json({ error: 'Failed to load travel options.' });
  }
});

// --- Authenticated User Profile & Favorite Routes ---
app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const user = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name,
    );
    const [driver] = await db.select().from(drivers).where(eq(drivers.userId, user.id));
    const userRides = await db
      .select()
      .from(rides)
      .where(eq(rides.passengerUserId, user.id))
      .orderBy(desc(rides.createdAt))
      .limit(20);
    res.json({ user, driver: driver ?? null, rides: userRides });
  } catch (error) {
    console.error('GET /api/me failed:', error);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

const updateMeSchema = z.object({
  fullName: z.string().min(2).max(80).optional(),
  phone: z.string().max(30).optional(),
  role: z.enum(['passenger', 'driver']).optional(),
  preferredState: z.string().max(60).optional(),
  addFavoriteRoute: z
    .object({
      origin: z.string().min(2).max(80),
      destination: z.string().min(2).max(80),
      mode: z.string().max(30),
    })
    .optional(),
  removeFavoriteRouteId: z.string().optional(),
});

app.patch('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = updateMeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update.' });
      return;
    }
    const existing = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name,
    );

    let nextFavorites: FavoriteRoute[] = Array.isArray(existing.favoriteRoutes)
      ? [...existing.favoriteRoutes]
      : [];

    if (parsed.data.addFavoriteRoute) {
      nextFavorites = [
        {
          id: `${Date.now()}`,
          origin: parsed.data.addFavoriteRoute.origin,
          destination: parsed.data.addFavoriteRoute.destination,
          mode: parsed.data.addFavoriteRoute.mode,
          savedAt: new Date().toISOString(),
        },
        ...nextFavorites.slice(0, 14),
      ];
    }
    if (parsed.data.removeFavoriteRouteId) {
      nextFavorites = nextFavorites.filter((r) => r.id !== parsed.data.removeFavoriteRouteId);
    }

    const [updated] = await db
      .update(users)
      .set({
        fullName: parsed.data.fullName ?? existing.fullName,
        phone: parsed.data.phone ?? existing.phone,
        role: parsed.data.role ?? existing.role,
        preferredState: parsed.data.preferredState ?? existing.preferredState,
        favoriteRoutes: nextFavorites,
      })
      .where(eq(users.id, existing.id))
      .returning();

    res.json({ user: updated });
  } catch (error) {
    console.error('PATCH /api/me failed:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// --- Driver System ---
const driverRegisterSchema = z.object({
  licenseNumber: z.string().min(4).max(40),
  vehicleMake: z.string().min(2).max(40),
  vehicleModel: z.string().min(1).max(40),
  plateNumber: z.string().min(4).max(20),
  serviceCity: z.enum(RIDE_SERVICE_CITIES),
});

app.post('/api/driver/register', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = driverRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all driver verification fields.' });
      return;
    }

    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const cityDefaults =
      parsed.data.serviceCity === 'Abuja'
        ? { lat: 9.0765, lng: 7.3986 }
        : parsed.data.serviceCity === 'Port Harcourt'
          ? { lat: 4.8156, lng: 7.0498 }
          : { lat: 6.5244, lng: 3.3792 };

    await db.update(users).set({ role: 'driver' }).where(eq(users.id, user.id));

    const [driver] = await db
      .insert(drivers)
      .values({
        userId: user.id,
        licenseNumber: parsed.data.licenseNumber.trim().toUpperCase(),
        vehicleMake: parsed.data.vehicleMake.trim(),
        vehicleModel: parsed.data.vehicleModel.trim(),
        plateNumber: parsed.data.plateNumber.trim().toUpperCase(),
        serviceCity: parsed.data.serviceCity,
        isOnline: true,
        currentLat: cityDefaults.lat,
        currentLng: cityDefaults.lng,
        verificationStatus: 'verified',
      })
      .onConflictDoUpdate({
        target: drivers.userId,
        set: {
          licenseNumber: parsed.data.licenseNumber.trim().toUpperCase(),
          vehicleMake: parsed.data.vehicleMake.trim(),
          vehicleModel: parsed.data.vehicleModel.trim(),
          plateNumber: parsed.data.plateNumber.trim().toUpperCase(),
          serviceCity: parsed.data.serviceCity,
          currentLat: cityDefaults.lat,
          currentLng: cityDefaults.lng,
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json({ driver });
  } catch (error) {
    console.error('POST /api/driver/register failed:', error);
    res.status(500).json({ error: 'Failed to register driver profile.' });
  }
});

app.patch('/api/driver/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      isOnline: z.boolean().optional(),
      currentLat: z.number().optional(),
      currentLng: z.number().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status update.' });
      return;
    }

    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [existing] = await db.select().from(drivers).where(eq(drivers.userId, user.id));
    if (!existing) {
      res.status(404).json({ error: 'Register as a driver first.' });
      return;
    }

    const [updated] = await db
      .update(drivers)
      .set({
        isOnline: parsed.data.isOnline ?? existing.isOnline,
        currentLat: parsed.data.currentLat ?? existing.currentLat,
        currentLng: parsed.data.currentLng ?? existing.currentLng,
        updatedAt: new Date(),
      })
      .where(eq(drivers.id, existing.id))
      .returning();

    res.json({ driver: updated });
  } catch (error) {
    console.error('PATCH /api/driver/status failed:', error);
    res.status(500).json({ error: 'Failed to update driver status.' });
  }
});

app.get('/api/driver/queue', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [driver] = await db.select().from(drivers).where(eq(drivers.userId, user.id));
    if (!driver) {
      res.json({ driver: null, pendingRides: [], myRides: [] });
      return;
    }

    const [pendingRides, myRides] = await Promise.all([
      db
        .select()
        .from(rides)
        .where(
          and(
            eq(rides.serviceCity, driver.serviceCity),
            eq(rides.status, 'requested'),
          ),
        )
        .orderBy(desc(rides.createdAt))
        .limit(15),
      db
        .select()
        .from(rides)
        .where(eq(rides.driverId, driver.id))
        .orderBy(desc(rides.updatedAt))
        .limit(20),
    ]);

    res.json({ driver, pendingRides, myRides });
  } catch (error) {
    console.error('GET /api/driver/queue failed:', error);
    res.status(500).json({ error: 'Failed to load driver queue.' });
  }
});

// --- Ride Booking & Matching ---
const bookRideSchema = z.object({
  serviceCity: z.string(),
  pickupLabel: z.string().min(2).max(120),
  pickupLat: z.number(),
  pickupLng: z.number(),
  destLabel: z.string().min(2).max(120),
  destLat: z.number(),
  destLng: z.number(),
  rideType: z.enum(['Standard Safe', 'Executive Shield', 'Night Escort']).default('Standard Safe'),
});

app.post('/api/rides/book', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = bookRideSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter pickup and destination details.' });
      return;
    }

    const { serviceCity, pickupLabel, pickupLat, pickupLng, destLabel, destLat, destLng, rideType } =
      parsed.data;

    if (!RIDE_SERVICE_CITIES.includes(serviceCity as (typeof RIDE_SERVICE_CITIES)[number])) {
      res.status(400).json({
        error: 'Ride service not yet available in this area. Available in Lagos, Abuja, and Port Harcourt.',
      });
      return;
    }

    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const distanceKm = Math.max(2, haversineKm({ lat: pickupLat, lng: pickupLng }, { lat: destLat, lng: destLng }));
    const baseFare = 1800;
    const perKm = 420;
    const multiplier = rideType === 'Night Escort' ? 1.55 : rideType === 'Executive Shield' ? 1.35 : 1.0;
    const nightBoost = isNightTimeWAT() ? 1.15 : 1.0;
    const fareNgn = Math.round(((baseFare + distanceKm * perKm) * multiplier * nightBoost) / 100) * 100;
    const safetyScore = rideType === 'Night Escort' ? 96 : rideType === 'Executive Shield' ? 92 : 86;

    // Look for an online driver in the requested city
    const availableDrivers = await db
      .select()
      .from(drivers)
      .where(and(eq(drivers.serviceCity, serviceCity), eq(drivers.isOnline, true)))
      .limit(10);

    let matchedDriver: typeof availableDrivers[number] | undefined;
    if (availableDrivers.length > 0) {
      matchedDriver = availableDrivers.sort(
        (a, b) =>
          haversineKm({ lat: a.currentLat, lng: a.currentLng }, { lat: pickupLat, lng: pickupLng }) -
          haversineKm({ lat: b.currentLat, lng: b.currentLng }, { lat: pickupLat, lng: pickupLng }),
      )[0];
    }

    const [created] = await db
      .insert(rides)
      .values({
        passengerUserId: user.id,
        driverId: matchedDriver?.id ?? null,
        serviceCity,
        pickupLabel,
        pickupLat,
        pickupLng,
        destLabel,
        destLat,
        destLng,
        rideType,
        fareNgn,
        safetyScore,
        status: matchedDriver ? 'accepted' : 'requested',
        driverLat: matchedDriver?.currentLat ?? pickupLat + 0.012,
        driverLng: matchedDriver?.currentLng ?? pickupLng + 0.01,
        driverName: matchedDriver ? `${matchedDriver.vehicleMake} Driver` : null,
        driverVehicle: matchedDriver
          ? `${matchedDriver.vehicleMake} ${matchedDriver.vehicleModel} · ${matchedDriver.plateNumber}`
          : null,
      })
      .returning();

    broadcastEvent('ride_updated', created);
    res.status(201).json({ ride: created });
  } catch (error) {
    console.error('POST /api/rides/book failed:', error);
    res.status(500).json({ error: 'Unable to book ride right now.' });
  }
});

app.post('/api/rides/:id/accept', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rideId = Number(req.params['id']);
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [driver] = await db.select().from(drivers).where(eq(drivers.userId, user.id));
    if (!driver) {
      res.status(403).json({ error: 'Only registered drivers can accept rides.' });
      return;
    }

    const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
    if (!ride || ride.status !== 'requested') {
      res.status(400).json({ error: 'This ride is no longer available.' });
      return;
    }

    const [updated] = await db
      .update(rides)
      .set({
        driverId: driver.id,
        status: 'accepted',
        driverLat: driver.currentLat,
        driverLng: driver.currentLng,
        driverName: user.fullName,
        driverVehicle: `${driver.vehicleMake} ${driver.vehicleModel} · ${driver.plateNumber}`,
        updatedAt: new Date(),
      })
      .where(eq(rides.id, rideId))
      .returning();

    broadcastEvent('ride_updated', updated);
    res.json({ ride: updated });
  } catch (error) {
    console.error('POST /api/rides/:id/accept failed:', error);
    res.status(500).json({ error: 'Failed to accept ride.' });
  }
});

app.post('/api/rides/:id/advance', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rideId = Number(req.params['id']);
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
    if (!ride) {
      res.status(404).json({ error: 'Ride not found.' });
      return;
    }

    const [driver] = await db.select().from(drivers).where(eq(drivers.userId, user.id));
    const isOwnerPassenger = ride.passengerUserId === user.id;
    const isAssignedDriver = driver && ride.driverId === driver.id;
    if (!isOwnerPassenger && !isAssignedDriver) {
      res.status(403).json({ error: 'Not authorized to update this ride.' });
      return;
    }

    let nextStatus = ride.status;
    let nextLat = ride.driverLat ?? ride.pickupLat;
    let nextLng = ride.driverLng ?? ride.pickupLng;

    if (ride.status === 'accepted') {
      nextStatus = 'en_route';
      nextLat = (ride.pickupLat + ride.destLat) / 2;
      nextLng = (ride.pickupLng + ride.destLng) / 2;
    } else if (ride.status === 'en_route') {
      nextStatus = 'completed';
      nextLat = ride.destLat;
      nextLng = ride.destLng;
    }

    const [updated] = await db
      .update(rides)
      .set({
        status: nextStatus,
        driverLat: nextLat,
        driverLng: nextLng,
        updatedAt: new Date(),
      })
      .where(eq(rides.id, rideId))
      .returning();

    if (nextStatus === 'completed' && ride.driverId) {
      const [assigned] = await db.select().from(drivers).where(eq(drivers.id, ride.driverId));
      if (assigned) {
        await db
          .update(drivers)
          .set({
            earningsNgn: assigned.earningsNgn + Math.round(ride.fareNgn * 0.85),
            completedTrips: assigned.completedTrips + 1,
            currentLat: nextLat,
            currentLng: nextLng,
            updatedAt: new Date(),
          })
          .where(eq(drivers.id, assigned.id));
      }
    }

    broadcastEvent('ride_updated', updated);
    res.json({ ride: updated });
  } catch (error) {
    console.error('POST /api/rides/:id/advance failed:', error);
    res.status(500).json({ error: 'Failed to update ride progress.' });
  }
});

app.post('/api/rides/:id/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rideId = Number(req.params['id']);
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
    if (!ride) {
      res.status(404).json({ error: 'Ride not found.' });
      return;
    }

    const [driver] = await db.select().from(drivers).where(eq(drivers.userId, user.id));
    if (ride.passengerUserId !== user.id && (!driver || ride.driverId !== driver.id)) {
      res.status(403).json({ error: 'Not authorized to cancel this ride.' });
      return;
    }

    const [updated] = await db
      .update(rides)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(rides.id, rideId))
      .returning();

    broadcastEvent('ride_updated', updated);
    res.json({ ride: updated });
  } catch (error) {
    console.error('POST /api/rides/:id/cancel failed:', error);
    res.status(500).json({ error: 'Failed to cancel ride.' });
  }
});

// --- Family Live Trip Check-In & Shareable Tracking ---
const createCheckinSchema = z.object({
  travelerName: z.string().min(2).max(80),
  contactName: z.string().min(2).max(80),
  contactPhone: z.string().min(5).max(30),
  originLabel: z.string().min(2).max(120),
  destLabel: z.string().min(2).max(120),
  transportMode: z.enum(['road', 'air', 'train', 'sea', 'ride']).default('road'),
  expectedMinutes: z.number().int().min(10).max(1440).default(60),
  lat: z.number().min(3.5).max(14.5).default(6.5244),
  lng: z.number().min(2.2).max(15.0).default(3.3792),
});

app.post(
  '/api/checkins',
  rateLimit(60 * 1000, 8, 'checkins'),
  optionalAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createCheckinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please complete traveler, contact, and route details.' });
        return;
      }
      const d = parsed.data;
      const shareToken = randomBytes(12).toString('base64url');
      const [created] = await db
        .insert(tripCheckins)
        .values({
          shareToken,
          ownerUid: req.user?.uid ?? null,
          travelerName: d.travelerName.trim(),
          contactName: d.contactName.trim(),
          contactPhone: d.contactPhone.trim(),
          originLabel: d.originLabel.trim(),
          destLabel: d.destLabel.trim(),
          transportMode: d.transportMode,
          expectedMinutes: d.expectedMinutes,
          lastLat: d.lat,
          lastLng: d.lng,
          status: 'active',
          lastNote: `Departing ${d.originLabel.trim()} toward ${d.destLabel.trim()}.`,
        })
        .returning();

      broadcastEvent('checkin_updated', created);
      res.status(201).json({ checkin: created });
    } catch (error) {
      console.error('POST /api/checkins failed:', error);
      res.status(500).json({ error: 'Unable to start live trip check-in.' });
    }
  },
);

app.get('/api/checkins/mine/list', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(tripCheckins)
      .where(eq(tripCheckins.ownerUid, req.user!.uid))
      .orderBy(desc(tripCheckins.createdAt))
      .limit(15);
    res.json({ checkins: rows });
  } catch (error) {
    console.error('GET /api/checkins/mine/list failed:', error);
    res.status(500).json({ error: 'Failed to load your trip check-ins.' });
  }
});

app.get('/api/checkins/:token', async (req: Request, res: Response) => {
  try {
    const token = String(req.params['token'] ?? '').trim();
    if (!token || token.length < 8 || token.length > 64) {
      res.status(400).json({ error: 'Invalid tracking link.' });
      return;
    }
    const [row] = await db
      .select()
      .from(tripCheckins)
      .where(eq(tripCheckins.shareToken, token));
    if (!row) {
      res.status(404).json({ error: 'Trip check-in link not found or expired.' });
      return;
    }
    res.json({ checkin: row });
  } catch (error) {
    console.error('GET /api/checkins/:token failed:', error);
    res.status(500).json({ error: 'Failed to load trip check-in.' });
  }
});

const pingCheckinSchema = z.object({
  lat: z.number().min(3.5).max(14.5).optional(),
  lng: z.number().min(2.2).max(15.0).optional(),
  note: z.string().max(240).optional(),
  status: z.enum(['active', 'sos']).optional(),
});

app.post('/api/checkins/:token/ping', async (req: Request, res: Response) => {
  try {
    const token = String(req.params['token'] ?? '').trim();
    const parsed = pingCheckinSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid check-in update.' });
      return;
    }
    const [existing] = await db
      .select()
      .from(tripCheckins)
      .where(eq(tripCheckins.shareToken, token));
    if (!existing) {
      res.status(404).json({ error: 'Trip check-in not found.' });
      return;
    }

    const nextStatus = parsed.data.status ?? (existing.status === 'sos' ? 'sos' : 'active');
    const [updated] = await db
      .update(tripCheckins)
      .set({
        lastLat: parsed.data.lat ?? existing.lastLat,
        lastLng: parsed.data.lng ?? existing.lastLng,
        lastNote:
          parsed.data.note?.trim() ||
          (nextStatus === 'sos'
            ? 'SOS alert triggered — traveler needs urgent assistance.'
            : 'Checked in safe on route.'),
        status: nextStatus,
        lastPingAt: new Date(),
      })
      .where(eq(tripCheckins.id, existing.id))
      .returning();

    broadcastEvent('checkin_updated', updated);
    res.json({ checkin: updated });
  } catch (error) {
    console.error('POST /api/checkins/:token/ping failed:', error);
    res.status(500).json({ error: 'Failed to update check-in.' });
  }
});

app.post('/api/checkins/:token/end', async (req: Request, res: Response) => {
  try {
    const token = String(req.params['token'] ?? '').trim();
    const [existing] = await db
      .select()
      .from(tripCheckins)
      .where(eq(tripCheckins.shareToken, token));
    if (!existing) {
      res.status(404).json({ error: 'Trip check-in not found.' });
      return;
    }

    const [updated] = await db
      .update(tripCheckins)
      .set({
        status: 'safe_arrived',
        lastNote: `Arrived safely at ${existing.destLabel}.`,
        lastPingAt: new Date(),
      })
      .where(eq(tripCheckins.id, existing.id))
      .returning();

    broadcastEvent('checkin_updated', updated);
    res.json({ checkin: updated });
  } catch (error) {
    console.error('POST /api/checkins/:token/end failed:', error);
    res.status(500).json({ error: 'Failed to close trip check-in.' });
  }
});

// --- Immediate Voice & Offline SOS Dispatch ---
const sosDispatchSchema = z.object({
  reason: z.enum(['voice_sos', 'offline_drop', 'manual_sos']).default('voice_sos'),
  state: z.string().min(2).max(60).default('Nigeria'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  message: z.string().min(5).max(500),
  shareToken: z.string().max(64).optional().nullable(),
});

app.post(
  '/api/sos/dispatch',
  rateLimit(60 * 1000, 12, 'sos-dispatch'),
  optionalAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = sosDispatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid SOS payload.' });
        return;
      }
      const d = parsed.data;
      let updatedCheckin = null;

      if (d.shareToken && d.shareToken.length >= 8) {
        const [existing] = await db
          .select()
          .from(tripCheckins)
          .where(eq(tripCheckins.shareToken, d.shareToken));
        if (existing && existing.status !== 'safe_arrived') {
          const [updated] = await db
            .update(tripCheckins)
            .set({
              lastLat: d.lat,
              lastLng: d.lng,
              status: 'sos',
              lastNote: d.message.slice(0, 240),
              lastPingAt: new Date(),
            })
            .where(eq(tripCheckins.id, existing.id))
            .returning();
          updatedCheckin = updated;
          broadcastEvent('checkin_updated', updated);
        }
      }

      const [notif] = await db
        .insert(notifications)
        .values({
          userUid: req.user?.uid ?? null,
          alertType: 'personal_sos',
          state: d.state,
          location: `${d.lat.toFixed(4)}, ${d.lng.toFixed(4)}`,
          title:
            d.reason === 'voice_sos'
              ? 'Voice-Activated SOS Dispatched'
              : d.reason === 'offline_drop'
                ? 'Offline Signal-Loss SOS Logged'
                : 'Emergency SOS Dispatched',
          message: d.message,
          severity: 'danger',
        })
        .returning();

      res.status(201).json({ dispatched: true, checkin: updatedCheckin, notification: notif });
    } catch (error) {
      console.error('POST /api/sos/dispatch failed:', error);
      res.status(500).json({ error: 'Could not dispatch SOS right now.' });
    }
  },
);

// --- AI-Powered Community Threat Prediction Engine ---
const threatPredictSchema = z.object({
  focusState: z.string().max(60).optional(),
  force: z.boolean().optional(),
});

interface ThreatForecastPayload {
  summary: string;
  generatedForScope: string;
  generatedAt: string;
  sampleSize: number;
  cached?: boolean;
  peakRiskWindow: string;
  safestTravelWindow: string;
  confidenceNote: string;
  corridorForecasts: Array<{
    corridor: string;
    states: string[];
    riskLevel: 'high' | 'moderate' | 'low';
    predictedRiskScore: number;
    peakHoursWat: string;
    primaryThreats: string[];
    safestAlternative: string;
    historicalSignal: string;
  }>;
  timeWindowBreakdown: Array<{
    label: string;
    windowWat: string;
    riskLevel: 'high' | 'moderate' | 'low';
    riskScore: number;
    guidance: string;
  }>;
}

const threatForecastCache = new Map<string, { expiresAt: number; payload: ThreatForecastPayload }>();
const THREAT_CACHE_TTL_MS = 10 * 60 * 1000;

app.post(
  '/api/threats/predict',
  rateLimit(60 * 1000, 8, 'threat-predict'),
  async (req: Request, res: Response) => {
    try {
      const parsed = threatPredictSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid forecast request.' });
        return;
      }

      const rawState = parsed.data.focusState?.trim() || 'All Nigeria';
      const scope = rawState === 'All Nigeria' ? 'All Nigeria' : normalizeStateName(rawState);
      const cacheKey = scope.toLowerCase();
      const now = Date.now();

      if (!parsed.data.force) {
        const hit = threatForecastCache.get(cacheKey);
        if (hit && hit.expiresAt > now) {
          res.json({ ...hit.payload, cached: true });
          return;
        }
      }

      if (!process.env['GEMINI_API_KEY']) {
        res.status(503).json({
          error: 'AI threat forecasting is currently unavailable. Please configure the Gemini API key in Settings > Secrets.',
        });
        return;
      }

      await ensureSeeded();
      const allRows = await db
        .select()
        .from(incidents)
        .where(ne(incidents.moderationStatus, 'rejected'))
        .orderBy(desc(incidents.createdAt))
        .limit(120);

      const scopedRows =
        scope === 'All Nigeria'
          ? allRows
          : allRows.filter((r) => r.state.toLowerCase() === scope.toLowerCase());
      const analysisRows = scopedRows.length >= 3 ? scopedRows : allRows;

      // Aggregate real historical patterns from database records
      const stateCounts = new Map<string, { total: number; danger: number; caution: number }>();
      const categoryCounts = new Map<string, number>();
      const hourBuckets = { morning: 0, midday: 0, dusk: 0, night: 0 };

      for (const row of analysisRows) {
        const st = stateCounts.get(row.state) ?? { total: 0, danger: 0, caution: 0 };
        st.total += 1;
        if (row.severity === 'danger') st.danger += 1;
        if (row.severity === 'caution') st.caution += 1;
        stateCounts.set(row.state, st);

        categoryCounts.set(row.category, (categoryCounts.get(row.category) ?? 0) + 1);

        const created = row.createdAt ? new Date(row.createdAt) : new Date();
        const watHour = (created.getUTCHours() + 1) % 24;
        if (watHour >= 5 && watHour < 9) hourBuckets.morning += 1;
        else if (watHour >= 9 && watHour < 16) hourBuckets.midday += 1;
        else if (watHour >= 16 && watHour < 20) hourBuckets.dusk += 1;
        else hourBuckets.night += 1;
      }

      const topStates = [...stateCounts.entries()]
        .sort((a, b) => b[1].danger * 3 + b[1].total - (a[1].danger * 3 + a[1].total))
        .slice(0, 10)
        .map(([state, counts]) => `${state}: ${counts.total} total (${counts.danger} danger, ${counts.caution} caution)`);

      const topCategories = [...categoryCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([cat, cnt]) => `${cat}: ${cnt}`);

      const sampleSnippets = analysisRows.slice(0, 28).map((r) => ({
        state: r.state,
        city: r.city,
        category: r.category,
        severity: r.severity,
        status: r.moderationStatus,
        title: r.title.slice(0, 90),
      }));

      const forecastSchema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          peakRiskWindow: { type: 'string' },
          safestTravelWindow: { type: 'string' },
          confidenceNote: { type: 'string' },
          corridorForecasts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                corridor: { type: 'string' },
                states: { type: 'array', items: { type: 'string' } },
                riskLevel: { type: 'string', enum: ['high', 'moderate', 'low'] },
                predictedRiskScore: { type: 'integer' },
                peakHoursWat: { type: 'string' },
                primaryThreats: { type: 'array', items: { type: 'string' } },
                safestAlternative: { type: 'string' },
                historicalSignal: { type: 'string' },
              },
              required: [
                'corridor',
                'states',
                'riskLevel',
                'predictedRiskScore',
                'peakHoursWat',
                'primaryThreats',
                'safestAlternative',
                'historicalSignal',
              ],
            },
          },
          timeWindowBreakdown: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                windowWat: { type: 'string' },
                riskLevel: { type: 'string', enum: ['high', 'moderate', 'low'] },
                riskScore: { type: 'integer' },
                guidance: { type: 'string' },
              },
              required: ['label', 'windowWat', 'riskLevel', 'riskScore', 'guidance'],
            },
          },
        },
        required: [
          'summary',
          'peakRiskWindow',
          'safestTravelWindow',
          'confidenceNote',
          'corridorForecasts',
          'timeWindowBreakdown',
        ],
      };

      const prompt = `Analyze these real historical and active Nigerian travel safety incident records from our community database to forecast high-risk travel corridors and travel times (West Africa Time, WAT).

Scope requested: ${scope}
Matched records in ${scope}: ${scopedRows.length} (analyzing ${analysisRows.length} total non-rejected records)
Top affected states: ${topStates.join('; ') || 'No records yet'}
Category breakdown: ${topCategories.join(', ') || 'None'}
Recorded timestamp distribution (WAT): morning(05-09)=${hourBuckets.morning}, midday(09-16)=${hourBuckets.midday}, dusk(16-20)=${hourBuckets.dusk}, night(20-05)=${hourBuckets.night}
Recent incident samples: ${JSON.stringify(sampleSnippets)}

Provide:
- A concise 2-sentence summary grounded directly in the incident counts above.
- 4 to 6 corridorForecasts ordered from highest to lowest predictedRiskScore (0-100) using realistic Nigerian highway corridors tied to the affected states. Reference exact counts in historicalSignal.
- Exactly 4 timeWindowBreakdown entries: Early Morning (05:00–09:00 WAT), Midday (09:00–16:00 WAT), Dusk Rush (16:00–20:00 WAT), Night (20:00–05:00 WAT).
- Honest confidenceNote citing the sample size (${analysisRows.length} records).
- Keep guidance practical, concise, and tailored to Nigerian road, rail, air, and ferry travelers.`;

      const interaction = await gemini.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'You are Sentrya’s Nigerian travel risk analyst. Forecast travel corridor risks and safe departure windows using only the supplied historical incident data plus established Nigerian geography. Be factual, concise, and never fabricate statistics beyond the provided records.',
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: forecastSchema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'The threat forecast engine returned an empty response. Please try again.' });
        return;
      }

      const parsedJson = JSON.parse(rawText) as Omit<
        ThreatForecastPayload,
        'generatedForScope' | 'generatedAt' | 'sampleSize' | 'cached'
      >;

      const payload: ThreatForecastPayload = {
        summary: parsedJson.summary,
        generatedForScope: scope,
        generatedAt: new Date().toISOString(),
        sampleSize: analysisRows.length,
        cached: false,
        peakRiskWindow: parsedJson.peakRiskWindow,
        safestTravelWindow: parsedJson.safestTravelWindow,
        confidenceNote: parsedJson.confidenceNote,
        corridorForecasts: (parsedJson.corridorForecasts ?? [])
          .slice(0, 6)
          .map((c) => ({
            ...c,
            predictedRiskScore: Math.max(0, Math.min(100, Math.round(Number(c.predictedRiskScore) || 0))),
          })),
        timeWindowBreakdown: (parsedJson.timeWindowBreakdown ?? [])
          .slice(0, 4)
          .map((w) => ({
            ...w,
            riskScore: Math.max(0, Math.min(100, Math.round(Number(w.riskScore) || 0))),
          })),
      };

      threatForecastCache.set(cacheKey, { expiresAt: now + THREAT_CACHE_TTL_MS, payload });
      res.json(payload);
    } catch (error) {
      console.error('POST /api/threats/predict failed:', error);
      const status =
        typeof (error as { status?: unknown })?.status === 'number'
          ? (error as { status: number }).status
          : 500;
      if (status === 429) {
        res.status(429).json({
          error: 'Forecast quota reached right now. Please try again shortly.',
        });
        return;
      }
      if (status === 403 || status === 401) {
        res.status(status).json({
          error: 'Gemini API key permission denied. Check your key in Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to generate the AI corridor threat forecast right now. Please try again.',
      });
    }
  },
);

// --- AI-Powered 24-Hour Interstate Highway Risk Forecast Chart ---
const highwayForecastSchema = z.object({
  force: z.boolean().optional(),
});

interface HighwayForecastPayload {
  summary: string;
  generatedAt: string;
  sampleSize: number;
  cached?: boolean;
  highways: Array<{
    id: 'lagos-ibadan' | 'abuja-kaduna' | 'east-west' | 'benin-ore';
    name: string;
    corridor: string;
    peakWindowWat: string;
    safestWindowWat: string;
    peakRiskScore: number;
    avgRiskScore: number;
    recommendedMode: string;
    driverTip: string;
    incidentCount: number;
  }>;
  hourlyPoints: Array<{
    hourWat: string;
    lagosIbadan: number;
    abujaKaduna: number;
    eastWest: number;
    beninOre: number;
  }>;
}

let highwayForecastCache: { expiresAt: number; payload: HighwayForecastPayload } | null = null;
const HIGHWAY_FORECAST_TTL_MS = 10 * 60 * 1000;

app.post(
  '/api/threats/highway-forecast',
  rateLimit(60 * 1000, 8, 'highway-forecast'),
  async (req: Request, res: Response) => {
    try {
      const parsed = highwayForecastSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid forecast request.' });
        return;
      }

      const now = Date.now();
      if (!parsed.data.force && highwayForecastCache && highwayForecastCache.expiresAt > now) {
        res.json({ ...highwayForecastCache.payload, cached: true });
        return;
      }

      if (!process.env['GEMINI_API_KEY']) {
        res.status(503).json({
          error:
            'AI highway forecasting is currently unavailable. Please configure the Gemini API key in Settings > Secrets.',
        });
        return;
      }

      await ensureSeeded();
      const rows = await db
        .select()
        .from(incidents)
        .where(ne(incidents.moderationStatus, 'rejected'))
        .orderBy(desc(incidents.createdAt))
        .limit(120);

      const corridorDefs = [
        {
          id: 'lagos-ibadan' as const,
          name: 'Lagos–Ibadan Expressway',
          corridor: 'Lagos → Ogun → Oyo',
          states: ['Lagos', 'Ogun', 'Oyo'],
        },
        {
          id: 'abuja-kaduna' as const,
          name: 'Abuja–Kaduna Highway',
          corridor: 'Abuja (FCT) → Niger → Kaduna',
          states: ['Abuja (FCT)', 'Niger', 'Kaduna'],
        },
        {
          id: 'east-west' as const,
          name: 'East–West Road (PH–Warri)',
          corridor: 'Rivers → Bayelsa → Delta',
          states: ['Rivers', 'Bayelsa', 'Delta'],
        },
        {
          id: 'benin-ore' as const,
          name: 'Benin–Ore–Lagos Expressway',
          corridor: 'Lagos → Ogun → Ondo → Edo',
          states: ['Lagos', 'Ogun', 'Ondo', 'Edo'],
        },
      ];

      const statsByHighway = corridorDefs.map((hw) => {
        const matched = rows.filter((r) => hw.states.includes(r.state));
        const danger = matched.filter((r) => r.severity === 'danger').length;
        const caution = matched.filter((r) => r.severity === 'caution').length;
        const categories = matched.reduce<Record<string, number>>((acc, r) => {
          acc[r.category] = (acc[r.category] ?? 0) + 1;
          return acc;
        }, {});
        return {
          id: hw.id,
          name: hw.name,
          corridor: hw.corridor,
          incidentCount: matched.length,
          danger,
          caution,
          categories,
        };
      });

      const responseSchema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          highways: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                  enum: ['lagos-ibadan', 'abuja-kaduna', 'east-west', 'benin-ore'],
                },
                peakWindowWat: { type: 'string' },
                safestWindowWat: { type: 'string' },
                recommendedMode: { type: 'string' },
                driverTip: { type: 'string' },
              },
              required: ['id', 'peakWindowWat', 'safestWindowWat', 'recommendedMode', 'driverTip'],
            },
          },
          hourlyPoints: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                hourWat: { type: 'string' },
                lagosIbadan: { type: 'integer' },
                abujaKaduna: { type: 'integer' },
                eastWest: { type: 'integer' },
                beninOre: { type: 'integer' },
              },
              required: ['hourWat', 'lagosIbadan', 'abujaKaduna', 'eastWest', 'beninOre'],
            },
          },
        },
        required: ['summary', 'highways', 'hourlyPoints'],
      };

      const prompt = `Using these real historical/active incident counts from our Nigerian community database (${rows.length} total non-rejected records), predict a realistic 24-hour travel risk curve (West Africa Time, WAT) across Nigeria's 4 major interstate highways.

Corridor database stats:
${JSON.stringify(statsByHighway)}

Requirements:
- hourlyPoints MUST contain exactly 12 points in chronological order: "00:00", "02:00", "04:00", "06:00", "08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00", "22:00".
- Each highway score (lagosIbadan, abujaKaduna, eastWest, beninOre) must be an integer 10–98 reflecting realistic Nigerian road patterns combined with the actual incident counts above: lower risk mid-morning/daylight (08:00–14:00), elevated rush/dusk congestion (16:00–19:00), peak security/visibility danger late night (20:00–04:00). Abuja–Kaduna Highway should accurately reflect heightened security risk if danger incidents exist.
- highways must include all 4 IDs: lagos-ibadan, abuja-kaduna, east-west, benin-ore with actionable peakWindowWat, safestWindowWat, recommendedMode (e.g. "Road (daylight)", "NRC Rail / Air", "Daytime convoy/bus"), and 1 concise driverTip.
- summary: concise 2-sentence overview referencing the real sample size (${rows.length} records) and clearest departure advice.`;

      const interaction = await gemini.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'You are Sentrya’s Nigerian highway safety analyst. Produce calibrated 24-hour WAT risk curves across Nigerian interstate highways grounded in the supplied database counts and real corridor patterns.',
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: responseSchema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'The highway forecast engine returned an empty response.' });
        return;
      }

      const parsedJson = JSON.parse(rawText) as {
        summary: string;
        highways: Array<{
          id: 'lagos-ibadan' | 'abuja-kaduna' | 'east-west' | 'benin-ore';
          peakWindowWat: string;
          safestWindowWat: string;
          recommendedMode: string;
          driverTip: string;
        }>;
        hourlyPoints: Array<{
          hourWat: string;
          lagosIbadan: number;
          abujaKaduna: number;
          eastWest: number;
          beninOre: number;
        }>;
      };

      const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
      const hourlyPoints = (parsedJson.hourlyPoints ?? []).slice(0, 12).map((p) => ({
        hourWat: p.hourWat,
        lagosIbadan: clamp(p.lagosIbadan),
        abujaKaduna: clamp(p.abujaKaduna),
        eastWest: clamp(p.eastWest),
        beninOre: clamp(p.beninOre),
      }));

      const seriesKeyFor = (id: string) =>
        id === 'lagos-ibadan'
          ? 'lagosIbadan'
          : id === 'abuja-kaduna'
            ? 'abujaKaduna'
            : id === 'east-west'
              ? 'eastWest'
              : 'beninOre';

      const highways = statsByHighway.map((stat) => {
        const aiMeta = parsedJson.highways?.find((h) => h.id === stat.id);
        const key = seriesKeyFor(stat.id);
        const vals = hourlyPoints.map((pt) => pt[key]);
        const peakRiskScore = vals.length > 0 ? Math.max(...vals) : 0;
        const avgRiskScore =
          vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
        return {
          id: stat.id,
          name: stat.name,
          corridor: stat.corridor,
          peakWindowWat: aiMeta?.peakWindowWat || '20:00–04:00 WAT',
          safestWindowWat: aiMeta?.safestWindowWat || '07:00–14:00 WAT',
          peakRiskScore,
          avgRiskScore,
          recommendedMode: aiMeta?.recommendedMode || 'Daylight transit',
          driverTip: aiMeta?.driverTip || 'Travel in daylight and share your live trip link.',
          incidentCount: stat.incidentCount,
        };
      });

      const payload: HighwayForecastPayload = {
        summary: parsedJson.summary,
        generatedAt: new Date().toISOString(),
        sampleSize: rows.length,
        cached: false,
        highways,
        hourlyPoints,
      };

      highwayForecastCache = { expiresAt: now + HIGHWAY_FORECAST_TTL_MS, payload };
      res.json(payload);
    } catch (error) {
      console.error('POST /api/threats/highway-forecast failed:', error);
      const status =
        typeof (error as { status?: unknown })?.status === 'number'
          ? (error as { status: number }).status
          : 500;
      if (status === 429) {
        res.status(429).json({
          error: 'Forecast quota reached right now. Please try again shortly.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to generate the highway risk forecast chart right now. Please try again.',
      });
    }
  },
);

// --- Sentrya Pro & B2B Plan Inquiries ---
const planInquirySchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  company: z.string().max(120).optional(),
  planTier: z.enum(['pro', 'b2b']),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  fleetSize: z.string().max(40).optional(),
});

app.post(
  '/api/plans/inquire',
  rateLimit(60 * 1000, 6, 'plans'),
  optionalAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = planInquirySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please provide a valid name and email address.' });
        return;
      }
      const d = parsed.data;
      const [saved] = await db
        .insert(planInquiries)
        .values({
          userUid: req.user?.uid ?? null,
          name: d.name.trim(),
          email: d.email.trim().toLowerCase(),
          company: d.company?.trim() ?? '',
          planTier: d.planTier,
          billingCycle: d.billingCycle,
          fleetSize: d.fleetSize?.trim() ?? '',
        })
        .returning();

      res.status(201).json({ inquiry: saved });
    } catch (error) {
      console.error('POST /api/plans/inquire failed:', error);
      res.status(500).json({ error: 'Could not submit inquiry right now.' });
    }
  },
);

async function startServer() {
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    process.env['DISABLE_HMR'] = process.env['DISABLE_HMR'] || 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // When HMR is disabled in preview middleware mode, prevent @vite/client from opening a failing WebSocket.
    if (process.env['DISABLE_HMR'] === 'true') {
      app.get('/@vite/client', async (_req: Request, res: Response, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const patched = transformed.code
            .replace(
              'await wsTransport.connect(handlers);',
              '/* HMR disabled in preview: skipping unused WebSocket connection */',
            )
            .replace(
              'wsTransport.send(data);',
              '/* HMR disabled in preview: ignoring outgoing HMR message */',
            );
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sentrya server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
