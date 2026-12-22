import {
  findStateByName,
  haversineKm,
  isNightTimeWAT,
  MAJOR_HIGHWAYS,
  NIGERIAN_STATES,
} from './nigeria';
import type { IncidentRecord } from '../types';

export type RiskLevel = 'low' | 'moderate' | 'high';

export interface CorridorIncidentHit {
  incident: IncidentRecord;
  distanceFromCorridorKm: number;
}

export interface CorridorRiskReport {
  riskIndex: number; // 0 (safest) to 100 (highest risk)
  safetyScore: number; // 100 - riskIndex
  riskLevel: RiskLevel;
  riskLabel: 'Low Risk' | 'Moderate Risk' | 'High Risk';
  distanceKm: number;
  isNightTime: boolean;
  nightPenalty: number;
  statesCrossed: string[];
  dangerCount: number;
  cautionCount: number;
  safeCount: number;
  totalActiveCount: number;
  matchedHighwayName: string | null;
  categoryBreakdown: Array<{ category: string; count: number }>;
  hits: CorridorIncidentHit[];
  summary: string;
}

const CITY_COORD_OVERRIDES: Record<string, { lat: number; lng: number; state: string }> = {
  lagos: { lat: 6.5244, lng: 3.3792, state: 'Lagos' },
  ikeja: { lat: 6.6018, lng: 3.3515, state: 'Lagos' },
  abuja: { lat: 9.0765, lng: 7.3986, state: 'Abuja (FCT)' },
  'abuja (fct)': { lat: 9.0765, lng: 7.3986, state: 'Abuja (FCT)' },
  'port harcourt': { lat: 4.8156, lng: 7.0498, state: 'Rivers' },
  ph: { lat: 4.8156, lng: 7.0498, state: 'Rivers' },
  'bonny island': { lat: 4.4488, lng: 7.1707, state: 'Rivers' },
  ibadan: { lat: 7.3775, lng: 3.947, state: 'Oyo' },
  'benin city': { lat: 6.335, lng: 5.6037, state: 'Edo' },
  warri: { lat: 5.5167, lng: 5.75, state: 'Delta' },
  kaduna: { lat: 10.5105, lng: 7.4165, state: 'Kaduna' },
  enugu: { lat: 6.4584, lng: 7.5464, state: 'Enugu' },
  kano: { lat: 12.0022, lng: 8.592, state: 'Kano' },
};

const CATEGORY_WEIGHTS: Record<string, number> = {
  kidnapping: 22,
  security: 17,
  fight: 15,
  protest: 11,
  roadblock: 10,
  accident: 9,
  bad_road: 7,
  traffic: 4,
};

export function resolvePlaceCoords(name: string): { lat: number; lng: number; state: string } | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  if (CITY_COORD_OVERRIDES[key]) return CITY_COORD_OVERRIDES[key];

  const byState = findStateByName(name);
  if (byState) return { lat: byState.lat, lng: byState.lng, state: byState.name };

  const byCapital = NIGERIAN_STATES.find((s) => s.capital.toLowerCase() === key);
  if (byCapital) return { lat: byCapital.lat, lng: byCapital.lng, state: byCapital.name };

  const partial = NIGERIAN_STATES.find(
    (s) => s.name.toLowerCase().includes(key) || s.capital.toLowerCase().includes(key),
  );
  if (partial) return { lat: partial.lat, lng: partial.lng, state: partial.name };

  return null;
}

/**
 * Shortest distance in km from point P to line segment A-B using local equirectangular projection.
 */
export function distancePointToSegmentKm(
  p: { lat: number; lng: number },
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const meanLatRad = (((a.lat + b.lat + p.lat) / 3) * Math.PI) / 180;
  const kmPerLat = 111.32;
  const kmPerLng = 111.32 * Math.cos(meanLatRad);

  const ax = a.lng * kmPerLng;
  const ay = a.lat * kmPerLat;
  const bx = b.lng * kmPerLng;
  const by = b.lat * kmPerLat;
  const px = p.lng * kmPerLng;
  const py = p.lat * kmPerLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return haversineKm(p, a);

  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;

  return Math.hypot(px - projX, py - projY);
}

function minDistanceToPolylineKm(
  pt: { lat: number; lng: number },
  path: Array<{ lat: number; lng: number }>,
): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return haversineKm(pt, path[0]);
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = distancePointToSegmentKm(pt, path[i], path[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

function computePathLengthKm(path: Array<{ lat: number; lng: number }>): number {
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    total += haversineKm(path[i], path[i + 1]);
  }
  return total;
}

function findMatchingHighway(
  originLabel: string,
  destLabel: string,
): (typeof MAJOR_HIGHWAYS)[number] | null {
  const o = originLabel.toLowerCase();
  const d = destLabel.toLowerCase();
  const pair = `${o} ${d}`;

  if ((pair.includes('lagos') || pair.includes('ikeja')) && pair.includes('ibadan')) {
    return MAJOR_HIGHWAYS.find((h) => h.id === 'lagos-ibadan') ?? null;
  }
  if (pair.includes('abuja') && pair.includes('kaduna')) {
    return MAJOR_HIGHWAYS.find((h) => h.id === 'abuja-kaduna') ?? null;
  }
  if (pair.includes('port harcourt') && (pair.includes('warri') || pair.includes('yenagoa'))) {
    return MAJOR_HIGHWAYS.find((h) => h.id === 'east-west') ?? null;
  }
  if ((pair.includes('lagos') || pair.includes('ikeja')) && (pair.includes('benin') || pair.includes('ore') || pair.includes('port harcourt'))) {
    return MAJOR_HIGHWAYS.find((h) => h.id === 'ore-benin') ?? null;
  }
  return null;
}

function buildRiskLevel(riskIndex: number): {
  riskLevel: RiskLevel;
  riskLabel: 'Low Risk' | 'Moderate Risk' | 'High Risk';
} {
  if (riskIndex >= 60) return { riskLevel: 'high', riskLabel: 'High Risk' };
  if (riskIndex >= 30) return { riskLevel: 'moderate', riskLabel: 'Moderate Risk' };
  return { riskLevel: 'low', riskLabel: 'Low Risk' };
}

/**
 * Core live risk calculator shared by both Google Maps polylines and inter-state TravelView corridors.
 */
export function calculatePolylineRiskIndex(
  path: Array<{ lat: number; lng: number }>,
  incidents: IncidentRecord[],
  options?: {
    bufferKm?: number;
    nightTime?: boolean;
    highwayStatus?: 'safe' | 'caution' | 'danger' | null;
    matchedHighwayName?: string | null;
  },
): CorridorRiskReport {
  const night = options?.nightTime ?? isNightTimeWAT();
  const distanceKm = Number(computePathLengthKm(path).toFixed(1));
  const bufferKm = options?.bufferKm ?? (distanceKm > 120 ? 32 : 8);

  if (path.length === 0) {
    const baseRisk = night ? 26 : 12;
    return {
      riskIndex: baseRisk,
      safetyScore: 100 - baseRisk,
      ...buildRiskLevel(baseRisk),
      distanceKm: 0,
      isNightTime: night,
      nightPenalty: night ? 14 : 0,
      statesCrossed: [],
      dangerCount: 0,
      cautionCount: 0,
      safeCount: 0,
      totalActiveCount: 0,
      matchedHighwayName: options?.matchedHighwayName ?? null,
      categoryBreakdown: [],
      hits: [],
      summary: night
        ? 'Nighttime WAT travel adds baseline visibility and security risk.'
        : 'Baseline daytime risk with no corridor geometry yet.',
    };
  }

  // Downsample long polylines for crisp O(n) scoring
  const maxSegments = 48;
  const step = Math.max(1, Math.floor(path.length / maxSegments));
  const sampled = path.filter((_, i) => i % step === 0 || i === path.length - 1);

  const hits: CorridorIncidentHit[] = [];
  const categoryCounts: Record<string, number> = {};
  const stateSet: Record<string, true> = {};
  let dangerCount = 0;
  let cautionCount = 0;
  let safeCount = 0;
  let weightedPoints = 0;

  for (const inc of incidents) {
    if (inc.moderationStatus === 'rejected') continue;
    const dist = minDistanceToPolylineKm({ lat: inc.lat, lng: inc.lng }, sampled);
    if (dist > bufferKm) continue;

    stateSet[inc.state] = true;
    if (inc.severity === 'safe' || inc.category === 'safe_clear') {
      safeCount += 1;
      continue;
    }

    hits.push({ incident: inc, distanceFromCorridorKm: Number(dist.toFixed(1)) });
    categoryCounts[inc.category] = (categoryCounts[inc.category] ?? 0) + 1;

    const baseWeight = CATEGORY_WEIGHTS[inc.category] ?? (inc.severity === 'danger' ? 14 : 7);
    const proximityMultiplier = dist <= bufferKm * 0.25 ? 1.25 : dist <= bufferKm * 0.6 ? 1.0 : 0.72;
    const severityMultiplier = inc.severity === 'danger' ? 1.2 : 0.85;
    const verificationBoost = inc.moderationStatus === 'pending_review' ? 0.6 : 1.0;

    weightedPoints += baseWeight * proximityMultiplier * severityMultiplier * verificationBoost;
    if (inc.severity === 'danger') dangerCount += 1;
    else cautionCount += 1;
  }

  // Detect states whose centers lie along the corridor
  for (const st of NIGERIAN_STATES) {
    const d = minDistanceToPolylineKm({ lat: st.lat, lng: st.lng }, sampled);
    if (d <= Math.max(40, bufferKm * 1.6)) {
      stateSet[st.name] = true;
    }
  }

  // Baseline corridor highway modifier (if known major highway)
  const highwayPenalty =
    options?.highwayStatus === 'danger' ? 20 : options?.highwayStatus === 'caution' ? 9 : 0;

  const nightPenalty = night ? (dangerCount > 0 ? 18 : 12) : 0;
  const clearanceOffset = Math.min(8, safeCount * 3);

  // Soft-saturating mapping so multiple reports visibly elevate risk without pinning everything at 100
  const rawScore = 10 + highwayPenalty + nightPenalty + weightedPoints * 0.72 - clearanceOffset;
  const riskIndex = Math.round(Math.max(6, Math.min(96, rawScore)));
  const safetyScore = 100 - riskIndex;
  const { riskLevel, riskLabel } = buildRiskLevel(riskIndex);

  hits.sort((a, b) => {
    const sevA = a.incident.severity === 'danger' ? 0 : 1;
    const sevB = b.incident.severity === 'danger' ? 0 : 1;
    if (sevA !== sevB) return sevA - sevB;
    return a.distanceFromCorridorKm - b.distanceFromCorridorKm;
  });

  const categoryBreakdown = Object.entries(categoryCounts)
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  const statesCrossed = Object.keys(stateSet);
  const totalActiveCount = dangerCount + cautionCount;

  let summary = '';
  if (riskLevel === 'high') {
    summary = `${dangerCount} high-severity incident(s) detected along this corridor${night ? ' with active nighttime risk' : ''}. Strongly consider air/rail or delaying until daylight.`;
  } else if (riskLevel === 'moderate') {
    summary = `${totalActiveCount} active report(s) near this route. Travel in daylight, share your live check-in link, and stay alert around hotspot junctions.`;
  } else {
    summary = totalActiveCount > 0
      ? `Low overall corridor risk with ${totalActiveCount} minor advisory report(s). Continue standard travel precautions.`
      : `Clear corridor with no active hazard reports along this segment.`;
  }

  return {
    riskIndex,
    safetyScore,
    riskLevel,
    riskLabel,
    distanceKm,
    isNightTime: night,
    nightPenalty,
    statesCrossed,
    dangerCount,
    cautionCount,
    safeCount,
    totalActiveCount,
    matchedHighwayName: options?.matchedHighwayName ?? null,
    categoryBreakdown,
    hits: hits.slice(0, 8),
    summary,
  };
}

/**
 * Computes live inter-state safety risk index for TravelView origin -> destination corridors.
 */
export function calculateInterStateCorridorRisk(
  originLabel: string,
  destLabel: string,
  incidents: IncidentRecord[],
  nightTime?: boolean,
): CorridorRiskReport {
  const origin = resolvePlaceCoords(originLabel);
  const dest = resolvePlaceCoords(destLabel);
  const highway = findMatchingHighway(originLabel, destLabel);

  if (!origin || !dest) {
    return calculatePolylineRiskIndex([], incidents, {
      nightTime,
      highwayStatus: highway?.status ?? null,
      matchedHighwayName: highway?.name ?? null,
    });
  }

  // Build interpolated corridor path (using highway waypoints when available)
  const path: Array<{ lat: number; lng: number }> = highway
    ? [{ lat: origin.lat, lng: origin.lng }, ...highway.path, { lat: dest.lat, lng: dest.lng }]
    : [
        { lat: origin.lat, lng: origin.lng },
        { lat: (origin.lat + dest.lat) / 2, lng: (origin.lng + dest.lng) / 2 },
        { lat: dest.lat, lng: dest.lng },
      ];

  const report = calculatePolylineRiskIndex(path, incidents, {
    bufferKm: 42,
    nightTime,
    highwayStatus: highway?.status ?? null,
    matchedHighwayName: highway?.name ?? null,
  });

  // Always include origin and destination states in statesCrossed
  const mergedStates = Array.from(new Set([origin.state, ...report.statesCrossed, dest.state]));
  return {
    ...report,
    statesCrossed: mergedStates,
  };
}

/**
 * Adjusts a transport option's static base score using the live corridor risk index.
 */
export function adjustModeSafetyScore(
  baseScore: number,
  mode: string,
  corridorReport: CorridorRiskReport,
): { adjustedScore: number; delta: number } {
  const normalizedMode = mode.toLowerCase();
  const exposure =
    normalizedMode === 'road'
      ? 0.55
      : normalizedMode === 'sea'
        ? 0.25
        : normalizedMode === 'train'
          ? 0.2
          : 0.08; // air has lowest exposure to highway incidents

  const penalty = Math.round(corridorReport.riskIndex * exposure * 0.48);
  const adjustedScore = Math.max(18, Math.min(98, baseScore - penalty + (corridorReport.riskLevel === 'low' ? 2 : 0)));
  return { adjustedScore, delta: adjustedScore - baseScore };
}
