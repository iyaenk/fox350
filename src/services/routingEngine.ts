import {
  haversineKm,
  recommendChargingStops,
  RIDE_MODE_PROFILES,
  simulateRouteBatteryProfile,
} from '../data/fox350Physics';
import {
  INDONESIA_POIS,
  ROAD_EDGES,
  ROAD_NODES,
  RoadNode,
} from '../data/indonesiaTouringData';
import {
  Fox350State,
  PlannedRoute,
  RouteWaypoint,
  TurnInstruction,
} from '../types/navigation';

/**
 * Estimates terrain elevation (mdpl) for any coordinate on Java/Bali
 * using inverse-distance weighting from known topographic road nodes
 */
export function interpolateElevationM(lat: number, lng: number): number {
  let weightSum = 0;
  let elevSum = 0;

  for (const node of ROAD_NODES) {
    const d = haversineKm(lat, lng, node.lat, node.lng);
    if (d < 0.8) return node.elevationM;
    if (d < 55) {
      const w = 1 / Math.pow(d, 1.8);
      weightSum += w;
      elevSum += w * node.elevationM;
    }
  }

  if (weightSum === 0) return 35;
  return Math.round(elevSum / weightSum);
}

function findNearestRoadNode(lat: number, lng: number): RoadNode {
  let best = ROAD_NODES[0];
  let bestDist = Infinity;
  for (const node of ROAD_NODES) {
    const d = haversineKm(lat, lng, node.lat, node.lng);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

interface GraphNeighbor {
  nodeId: string;
  distKm: number;
  roadName: string;
  coords: [number, number][]; // [lng, lat] from source -> target
}

function buildAdjacencyList(): Map<string, GraphNeighbor[]> {
  const nodeMap = new Map(ROAD_NODES.map((n) => [n.id, n]));
  const adj = new Map<string, GraphNeighbor[]>();

  for (const n of ROAD_NODES) adj.set(n.id, []);

  for (const edge of ROAD_EDGES) {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;

    const forwardCoords: [number, number][] = [
      [a.lng, a.lat],
      ...(edge.via ?? []),
      [b.lng, b.lat],
    ];
    let dist = 0;
    for (let i = 1; i < forwardCoords.length; i++) {
      dist += haversineKm(
        forwardCoords[i - 1][1],
        forwardCoords[i - 1][0],
        forwardCoords[i][1],
        forwardCoords[i][0]
      );
    }

    adj.get(edge.from)!.push({
      nodeId: edge.to,
      distKm: dist,
      roadName: edge.roadName,
      coords: forwardCoords,
    });

    adj.get(edge.to)!.push({
      nodeId: edge.from,
      distKm: dist,
      roadName: edge.roadName,
      coords: [...forwardCoords].reverse(),
    });
  }

  return adj;
}

function dijkstraPath(
  startId: string,
  endId: string,
  adj: Map<string, GraphNeighbor[]>
): {
  nodeIds: string[];
  edges: GraphNeighbor[];
} | null {
  const dist = new Map<string, number>();
  const prev = new Map<string, { from: string; edge: GraphNeighbor }>();
  const unvisited = new Set<string>(ROAD_NODES.map((n) => n.id));

  for (const n of ROAD_NODES) dist.set(n.id, Infinity);
  dist.set(startId, 0);

  while (unvisited.size > 0) {
    let curr: string | null = null;
    let currDist = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < currDist) {
        currDist = d;
        curr = id;
      }
    }

    if (!curr || currDist === Infinity) break;
    if (curr === endId) break;
    unvisited.delete(curr);

    for (const neighbor of adj.get(curr) ?? []) {
      if (!unvisited.has(neighbor.nodeId)) continue;
      const alt = currDist + neighbor.distKm;
      if (alt < (dist.get(neighbor.nodeId) ?? Infinity)) {
        dist.set(neighbor.nodeId, alt);
        prev.set(neighbor.nodeId, { from: curr, edge: neighbor });
      }
    }
  }

  if (!prev.has(endId) && startId !== endId) return null;

  const nodeIds: string[] = [endId];
  const edges: GraphNeighbor[] = [];
  let trace = endId;

  while (trace !== startId) {
    const step = prev.get(trace);
    if (!step) break;
    edges.unshift(step.edge);
    nodeIds.unshift(step.from);
    trace = step.from;
  }

  return { nodeIds, edges };
}

function computeBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function bearingTurnType(
  prevBearing: number,
  nextBearing: number
): TurnInstruction['maneuver'] {
  let diff = ((nextBearing - prevBearing + 540) % 360) - 180;
  if (Math.abs(diff) < 18) return 'straight';
  if (diff >= 18 && diff < 60) return 'slight-right';
  if (diff >= 60) return 'right';
  if (diff <= -18 && diff > -60) return 'slight-left';
  return 'left';
}

function maneuverLabel(m: TurnInstruction['maneuver'], roadName: string): string {
  switch (m) {
    case 'depart':
      return `Mulai perjalanan menuju ${roadName}`;
    case 'straight':
      return `Lurus terus mengikuti ${roadName}`;
    case 'slight-right':
      return `Serong kanan ke ${roadName}`;
    case 'right':
      return `Belok kanan ke ${roadName}`;
    case 'slight-left':
      return `Serong kiri ke ${roadName}`;
    case 'left':
      return `Belok kiri ke ${roadName}`;
    case 'charge':
      return `Berhenti isi baterai di ${roadName}`;
    case 'arrive':
      return `Tiba di tujuan: ${roadName}`;
  }
}

/**
 * Samples polyline evenly every ~2.5km for elevation & battery computation
 */
function samplePolylineWithElevation(
  coords: [number, number][]
): { lat: number; lng: number; elevationM: number }[] {
  if (coords.length === 0) return [];
  const samples: { lat: number; lng: number; elevationM: number }[] = [];

  for (let i = 0; i < coords.length; i++) {
    const [lng, lat] = coords[i];
    if (i === 0) {
      samples.push({ lat, lng, elevationM: interpolateElevationM(lat, lng) });
      continue;
    }
    const [pLng, pLat] = coords[i - 1];
    const segKm = haversineKm(pLat, pLng, lat, lng);
    const subdivisions = Math.max(1, Math.min(12, Math.ceil(segKm / 2.5)));
    for (let s = 1; s <= subdivisions; s++) {
      const t = s / subdivisions;
      const iLat = pLat + (lat - pLat) * t;
      const iLng = pLng + (lng - pLng) * t;
      samples.push({
        lat: iLat,
        lng: iLng,
        elevationM: interpolateElevationM(iLat, iLng),
      });
    }
  }
  return samples;
}

/**
 * Plans a touring route using OSRM when online, or seamlessly falls back to Offline Dijkstra Graph
 */
export async function planTouringRoute(
  waypoints: RouteWaypoint[],
  foxState: Fox350State,
  options: { forceOffline?: boolean; title?: string } = {}
): Promise<PlannedRoute> {
  if (waypoints.length < 2) {
    throw new Error('Minimal diperlukan titik asal dan tujuan.');
  }

  const canTryOnline =
    !options.forceOffline &&
    typeof navigator !== 'undefined' &&
    navigator.onLine;

  let coordinates: [number, number][] = [];
  let source: 'osrm' | 'offline-graph' = 'offline-graph';
  let rawInstructions: Omit<TurnInstruction, 'expectedSocPercent'>[] = [];

  if (canTryOnline) {
    try {
      const coordParam = waypoints.map((w) => `${w.lng},${w.lat}`).join(';');
      const excludeParam = foxState.avoidTolls ? '&exclude=motorway' : '';
      const url = `https://router.project-osrm.org/route/v1/driving/${coordParam}?overview=full&geometries=geojson&steps=true${excludeParam}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3800);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const route = data?.routes?.[0];
        if (route?.geometry?.coordinates?.length >= 2) {
          coordinates = route.geometry.coordinates;
          source = 'osrm';

          let accKm = 0;
          const legs = route.legs ?? [];
          let stepIdx = 0;
          for (const leg of legs) {
            for (const step of leg.steps ?? []) {
              const loc = step.maneuver?.location as [number, number] | undefined;
              const road = step.name || 'Jalan Arteri';
              const stepDistKm = (step.distance ?? 0) / 1000;
              const type = step.maneuver?.type;
              const mod = step.maneuver?.modifier ?? '';
              let maneuver: TurnInstruction['maneuver'] = 'straight';
              if (type === 'depart') maneuver = 'depart';
              else if (type === 'arrive') maneuver = 'arrive';
              else if (mod.includes('slight right')) maneuver = 'slight-right';
              else if (mod.includes('right')) maneuver = 'right';
              else if (mod.includes('slight left')) maneuver = 'slight-left';
              else if (mod.includes('left')) maneuver = 'left';

              if (loc) {
                rawInstructions.push({
                  id: `step-${stepIdx++}`,
                  distanceFromStartKm: Number(accKm.toFixed(1)),
                  segmentDistanceKm: Number(stepDistKm.toFixed(1)),
                  instruction: maneuverLabel(
                    maneuver,
                    maneuver === 'arrive'
                      ? waypoints[waypoints.length - 1].name
                      : road
                  ),
                  roadName: road,
                  maneuver,
                  lng: loc[0],
                  lat: loc[1],
                });
              }
              accKm += stepDistKm;
            }
          }
        }
      }
    } catch {
      // Fallback to local offline graph router seamlessly
    }
  }

  // Offline Graph Router (when offline or OSRM unavailable)
  if (coordinates.length < 2) {
    const adj = buildAdjacencyList();
    const combinedCoords: [number, number][] = [];
    const offlineSteps: Omit<TurnInstruction, 'expectedSocPercent'>[] = [];
    let runningKm = 0;

    for (let wIdx = 0; wIdx < waypoints.length - 1; wIdx++) {
      const fromWp = waypoints[wIdx];
      const toWp = waypoints[wIdx + 1];
      const startNode = findNearestRoadNode(fromWp.lat, fromWp.lng);
      const endNode = findNearestRoadNode(toWp.lat, toWp.lng);

      const path = dijkstraPath(startNode.id, endNode.id, adj);
      const legCoords: [number, number][] = [];

      if (haversineKm(fromWp.lat, fromWp.lng, startNode.lat, startNode.lng) > 0.3) {
        legCoords.push([fromWp.lng, fromWp.lat]);
      }

      if (path && path.edges.length > 0) {
        for (let eIdx = 0; eIdx < path.edges.length; eIdx++) {
          const edge = path.edges[eIdx];
          for (const pt of edge.coords) {
            const last = legCoords[legCoords.length - 1];
            if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
              legCoords.push(pt);
            }
          }

          let maneuver: TurnInstruction['maneuver'] = 'straight';
          if (wIdx === 0 && eIdx === 0) {
            maneuver = 'depart';
          } else if (eIdx > 0) {
            const prevEdge = path.edges[eIdx - 1];
            const p0 = prevEdge.coords[0];
            const p1 = prevEdge.coords[prevEdge.coords.length - 1];
            const n0 = edge.coords[0];
            const n1 = edge.coords[edge.coords.length - 1];
            maneuver = bearingTurnType(
              computeBearingDeg(p0[1], p0[0], p1[1], p1[0]),
              computeBearingDeg(n0[1], n0[0], n1[1], n1[0])
            );
          }

          offlineSteps.push({
            id: `off-${wIdx}-${eIdx}`,
            distanceFromStartKm: Number(runningKm.toFixed(1)),
            segmentDistanceKm: Number(edge.distKm.toFixed(1)),
            instruction: maneuverLabel(maneuver, edge.roadName),
            roadName: edge.roadName,
            maneuver,
            lng: edge.coords[0][0],
            lat: edge.coords[0][1],
          });

          runningKm += edge.distKm;
        }
      } else {
        // Direct fallback connector if outside Java/Bali graph
        const directKm = haversineKm(fromWp.lat, fromWp.lng, toWp.lat, toWp.lng);
        legCoords.push([fromWp.lng, fromWp.lat], [toWp.lng, toWp.lat]);
        offlineSteps.push({
          id: `direct-${wIdx}`,
          distanceFromStartKm: Number(runningKm.toFixed(1)),
          segmentDistanceKm: Number(directKm.toFixed(1)),
          instruction: maneuverLabel(wIdx === 0 ? 'depart' : 'straight', toWp.name),
          roadName: `Jalur menuju ${toWp.name}`,
          maneuver: wIdx === 0 ? 'depart' : 'straight',
          lng: fromWp.lng,
          lat: fromWp.lat,
        });
        runningKm += directKm;
      }

      if (haversineKm(toWp.lat, toWp.lng, endNode.lat, endNode.lng) > 0.3) {
        legCoords.push([toWp.lng, toWp.lat]);
      }

      for (const pt of legCoords) {
        const last = combinedCoords[combinedCoords.length - 1];
        if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
          combinedCoords.push(pt);
        }
      }
    }

    const lastWp = waypoints[waypoints.length - 1];
    offlineSteps.push({
      id: 'off-arrive',
      distanceFromStartKm: Number(runningKm.toFixed(1)),
      segmentDistanceKm: 0,
      instruction: maneuverLabel('arrive', lastWp.name),
      roadName: lastWp.name,
      maneuver: 'arrive',
      lng: lastWp.lng,
      lat: lastWp.lat,
    });

    coordinates = combinedCoords;
    rawInstructions = offlineSteps;
    source = 'offline-graph';
  }

  // Run Polytron Fox 350 physics & elevation simulation
  const elevSamples = samplePolylineWithElevation(coordinates);
  const sim = simulateRouteBatteryProfile(elevSamples, foxState);
  const chargingStops = recommendChargingStops(sim.profile, INDONESIA_POIS, foxState);

  // Attach expected SoC at each maneuver
  const instructions: TurnInstruction[] = rawInstructions.map((step) => {
    const closest = sim.profile.reduce((best, curr) =>
      Math.abs(curr.distanceKm - step.distanceFromStartKm) <
      Math.abs(best.distanceKm - step.distanceFromStartKm)
        ? curr
        : best
    , sim.profile[0]);
    return {
      ...step,
      expectedSocPercent: closest ? Math.max(0, Math.round(closest.socPercent)) : foxState.socPercent,
    };
  });

  // Estimated ride time factoring Polytron Fox 350 mode speed & mountain elevation penalty
  const avgKmh = RIDE_MODE_PROFILES[foxState.rideMode].avgCruiseKmh;
  const climbHoursPenalty = sim.totalAscentM / 3200;
  const rideMinutes = Math.round((sim.totalDistanceKm / avgKmh + climbHoursPenalty) * 60);

  const originName = waypoints[0].name;
  const destName = waypoints[waypoints.length - 1].name;

  return {
    id: `route-${Date.now()}`,
    title: options.title ?? `${originName} → ${destName}`,
    source,
    waypoints,
    coordinates,
    totalDistanceKm: sim.totalDistanceKm,
    estimatedDurationMin: Math.max(5, rideMinutes),
    totalAscentM: sim.totalAscentM,
    totalDescentM: sim.totalDescentM,
    totalEnergyUsedWh: sim.totalEnergyUsedWh,
    totalRegenWh: sim.totalRegenWh,
    arrivalSocPercent: sim.arrivalSocPercent,
    minSocAlongRoutePercent: sim.minSocAlongRoutePercent,
    isReachableWithoutCharge: sim.minSocAlongRoutePercent >= foxState.reserveMinPercent,
    suggestedChargingStops: chargingStops,
    elevationProfile: sim.profile,
    instructions,
  };
}
