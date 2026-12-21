import { haversineKm } from '../data/fox350Physics';
import {
  PlannedRoute,
  RouteCorridorPowerPoint,
  RoutePowerPointKind,
} from '../types/navigation';

export interface CorridorAnchor {
  lat: number;
  lng: number;
  radiusM: number;
}

/**
 * Deterministic key for a route's physical geometry so battery/ride-mode tweaks
 * do not re-trigger Google Places corridor searches.
 */
export function buildRouteCorridorKey(route: PlannedRoute | null): string {
  if (!route || route.coordinates.length < 2) return '';
  const coords = route.coordinates;
  const pick = (idx: number) => {
    const c = coords[Math.max(0, Math.min(coords.length - 1, idx))];
    return `${c[1].toFixed(4)},${c[0].toFixed(4)}`;
  };
  return [
    coords.length,
    pick(0),
    pick(Math.floor(coords.length * 0.25)),
    pick(Math.floor(coords.length * 0.5)),
    pick(Math.floor(coords.length * 0.75)),
    pick(coords.length - 1),
    route.totalDistanceKm.toFixed(1),
  ].join('|');
}

/**
 * Samples 1 to 3 evenly distributed corridor circles (radius <= 45 km) along a route.
 */
export function sampleRouteCorridorAnchors(
  coordinates: [number, number][],
  totalDistanceKm: number
): CorridorAnchor[] {
  if (coordinates.length === 0) return [];
  if (coordinates.length === 1) {
    return [{ lat: coordinates[0][1], lng: coordinates[0][0], radiusM: 25000 }];
  }

  const cumKm: number[] = [0];
  for (let i = 1; i < coordinates.length; i++) {
    cumKm.push(
      cumKm[i - 1] +
        haversineKm(
          coordinates[i - 1][1],
          coordinates[i - 1][0],
          coordinates[i][1],
          coordinates[i][0]
        )
    );
  }
  const actualTotal = Math.max(totalDistanceKm, cumKm[cumKm.length - 1], 1);

  const fractions =
    actualTotal <= 55 ? [0.5] : actualTotal <= 140 ? [0.25, 0.75] : [0.18, 0.5, 0.82];

  const radiusM =
    actualTotal <= 55
      ? Math.min(45000, Math.max(15000, Math.round((actualTotal * 1000) / 2) + 8000))
      : actualTotal <= 140
        ? 40000
        : 45000;

  return fractions.map((f) => {
    const target = cumKm[cumKm.length - 1] * f;
    let idx = cumKm.findIndex((d) => d >= target);
    if (idx < 0) idx = coordinates.length - 1;
    return {
      lat: coordinates[idx][1],
      lng: coordinates[idx][0],
      radiusM,
    };
  });
}

/**
 * Computes shortest distance from (lat, lng) to a route polyline and
 * cumulative km along the route at the closest projection.
 */
export function measurePointAlongRoute(
  lat: number,
  lng: number,
  coordinates: [number, number][]
): { offRouteKm: number; alongKm: number } {
  if (coordinates.length === 0) return { offRouteKm: Infinity, alongKm: 0 };
  if (coordinates.length === 1) {
    return {
      offRouteKm: haversineKm(lat, lng, coordinates[0][1], coordinates[0][0]),
      alongKm: 0,
    };
  }

  let bestDistKm = Infinity;
  let bestAlongKm = 0;
  let cumKm = 0;
  const cosLat = Math.cos((lat * Math.PI) / 180) || 1;

  for (let i = 1; i < coordinates.length; i++) {
    const aLng = coordinates[i - 1][0];
    const aLat = coordinates[i - 1][1];
    const bLng = coordinates[i][0];
    const bLat = coordinates[i][1];
    const segLenKm = haversineKm(aLat, aLng, bLat, bLng);

    // Local equirectangular projection for fast segment projection
    const ax = (aLng - lng) * cosLat;
    const ay = aLat - lat;
    const bx = (bLng - lng) * cosLat;
    const by = bLat - lat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let t = 0;
    if (lenSq > 1e-14) {
      t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lenSq));
    }

    const projLat = aLat + t * (bLat - aLat);
    const projLng = aLng + t * (bLng - aLng);
    const dKm = haversineKm(lat, lng, projLat, projLng);

    if (dKm < bestDistKm) {
      bestDistKm = dKm;
      bestAlongKm = cumKm + t * segLenKm;
    }

    cumKm += segLenKm;
  }

  return {
    offRouteKm: Number(bestDistKm.toFixed(2)),
    alongKm: Number(bestAlongKm.toFixed(1)),
  };
}

/**
 * Classifies a Google Place / POI into SPKLU, SPLU, or Kantor PLN, rejecting unrelated noise.
 */
export function classifyRoutePowerPlace(
  name: string,
  primaryType: string | undefined,
  evConnectorSummary: string | null | undefined,
  queryKind: 'ev' | 'pln'
): RoutePowerPointKind | null {
  const n = name.toLowerCase();
  const pt = (primaryType ?? '').toLowerCase();

  if (n.includes('splu')) {
    return 'splu';
  }

  if (
    n.includes('spklu') ||
    Boolean(evConnectorSummary) ||
    pt.includes('charging') ||
    pt.includes('pengisian')
  ) {
    return 'spklu';
  }

  const isPlnOffice =
    n.includes('pln') &&
    (n.includes('kantor') ||
      n.includes('ulp') ||
      n.includes('up3') ||
      n.includes('uid') ||
      n.includes('uiw') ||
      n.includes('rayon') ||
      n.includes('unit') ||
      n.includes('pt pln') ||
      n.includes('pln ') ||
      n.endsWith('pln'));

  if (isPlnOffice) {
    return 'kantor_pln';
  }

  if (
    queryKind === 'ev' &&
    (n.includes('ev charging') ||
      n.includes('charging station') ||
      n.includes('stasiun pengisian') ||
      n.includes('cas listrik'))
  ) {
    return 'spklu';
  }

  if (queryKind === 'pln' && n.includes('pln')) {
    return 'kantor_pln';
  }

  return null;
}

export function sortAndDedupeCorridorPoints(
  points: RouteCorridorPowerPoint[]
): RouteCorridorPowerPoint[] {
  const byId = new Map<string, RouteCorridorPowerPoint>();
  for (const pt of points) {
    const existing = byId.get(pt.id);
    if (!existing) {
      byId.set(pt.id, pt);
    } else {
      // Prefer more specific SPKLU/SPLU classification if matched by both queries
      const rank = (k: RoutePowerPointKind) =>
        k === 'splu' ? 3 : k === 'spklu' ? 2 : 1;
      if (rank(pt.kind) > rank(existing.kind)) {
        byId.set(pt.id, pt);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.alongKm - b.alongKm);
}
