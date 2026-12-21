import React, { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  ColorScheme,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  recommendChargingStops,
  RIDE_MODE_PROFILES,
  simulateRouteBatteryProfile,
} from '../data/fox350Physics';
import { INDONESIA_POIS } from '../data/indonesiaTouringData';
import { interpolateElevationM } from '../services/routingEngine';
import {
  Fox350State,
  GoogleMapTypeOption,
  GooglePlaceResult,
  GpsPositionState,
  PlannedRoute,
  PoiItem,
  RouteCorridorPowerPoint,
  RouteWaypoint,
  TurnInstruction,
} from '../types/navigation';
import { checkAndNotifyGmpQuotaError } from '../utils/gmpQuota';

const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

interface GoogleMapViewProps {
  darkMode: boolean;
  mapTypeId: GoogleMapTypeOption;
  showTrafficLayer: boolean;
  showBatteryHalo: boolean;
  safeRangeKm: number;
  maxRangeKm: number;
  gps: GpsPositionState;
  isNavigating: boolean;
  tiltMode: boolean;
  recenterSignal: number;
  foxState: Fox350State;
  waypoints: RouteWaypoint[];
  routeRequestNonce: number;
  activeRoute: PlannedRoute | null;
  selectedRouteIndex?: number;
  onSelectRouteIndex?: (idx: number) => void;
  onGoogleRouteOptions?: (routes: PlannedRoute[], selectedIdx: number) => void;
  onGoogleRouteComputed: (route: PlannedRoute) => void;
  onGoogleRouteFailed: () => void;
  googlePlaces: GooglePlaceResult[];
  selectedGooglePlace: GooglePlaceResult | null;
  onSelectGooglePlaceResult: (place: GooglePlaceResult) => void;
  onClickMapPlaceId: (placeId: string) => void;
  curatedPois: PoiItem[];
  selectedCuratedPoi: PoiItem | null;
  onSelectCuratedPoi: (poi: PoiItem) => void;
  customPin: { lat: number; lng: number } | null;
  onMapTapPin: (lat: number, lng: number) => void;
  onViewportCenterChange?: (center: { lat: number; lng: number }) => void;
  showChargingPins?: boolean;
  routePowerPoints?: RouteCorridorPowerPoint[];
  showRoutePowerPoints?: boolean;
  selectedRoutePowerPointId?: string | null;
  onSelectRoutePowerPoint?: (pt: RouteCorridorPowerPoint) => void;
  isRouteOverview?: boolean;
  onUserMapDragWhileNav?: () => void;
}

function readLatLng(
  pt:
    | google.maps.LatLng
    | google.maps.LatLngLiteral
    | google.maps.LatLngAltitude
    | google.maps.LatLngAltitudeLiteral
): { lat: number; lng: number } {
  const rawLat = (pt as { lat: number | (() => number) }).lat;
  const rawLng = (pt as { lng: number | (() => number) }).lng;
  return {
    lat: typeof rawLat === 'function' ? rawLat.call(pt) : rawLat,
    lng: typeof rawLng === 'function' ? rawLng.call(pt) : rawLng,
  };
}

function mapGoogleManeuver(maneuver?: string | null): TurnInstruction['maneuver'] {
  const m = (maneuver ?? '').toUpperCase();
  if (m.includes('SLIGHT_LEFT') || m.includes('FORK_LEFT')) return 'slight-left';
  if (m.includes('SLIGHT_RIGHT') || m.includes('FORK_RIGHT')) return 'slight-right';
  if (m.includes('LEFT') || m.includes('UTURN_LEFT')) return 'left';
  if (m.includes('RIGHT') || m.includes('UTURN_RIGHT')) return 'right';
  if (m.includes('DEPART')) return 'depart';
  if (m.includes('DESTINATION')) return 'arrive';
  return 'straight';
}

interface CachedGoogleGeometry {
  requestKey: string;
  title: string;
  description: string;
  totalDistanceKm: number;
  estimatedDurationMin: number;
  coordinates: [number, number][];
  elevSamples: { lat: number; lng: number; elevationM: number }[];
  rawSteps: {
    distanceFromStartKm: number;
    segmentDistanceKm: number;
    instruction: string;
    maneuver: TurnInstruction['maneuver'];
    lat: number;
    lng: number;
  }[];
  waypoints: RouteWaypoint[];
}

function TrafficLayerBridge({ enabled }: { enabled: boolean }) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const layerRef = useRef<google.maps.TrafficLayer | null>(null);

  useEffect(() => {
    if (!map || !mapsLib) return;
    if (enabled) {
      if (!layerRef.current) {
        layerRef.current = new mapsLib.TrafficLayer();
      }
      layerRef.current.setMap(map);
    } else if (layerRef.current) {
      layerRef.current.setMap(null);
    }

    return () => {
      if (layerRef.current) {
        layerRef.current.setMap(null);
      }
    };
  }, [map, mapsLib, enabled]);

  return null;
}

function CameraAndHaloBridge({
  gps,
  isNavigating,
  isRouteOverview,
  activeRoute,
  tiltMode,
  recenterSignal,
  showBatteryHalo,
  safeRangeKm,
  maxRangeKm,
  selectedGooglePlace,
  selectedCuratedPoi,
  onViewportCenterChange,
  onUserMapDragWhileNav,
}: {
  gps: GpsPositionState;
  isNavigating: boolean;
  isRouteOverview: boolean;
  activeRoute: PlannedRoute | null;
  tiltMode: boolean;
  recenterSignal: number;
  showBatteryHalo: boolean;
  safeRangeKm: number;
  maxRangeKm: number;
  selectedGooglePlace: GooglePlaceResult | null;
  selectedCuratedPoi: PoiItem | null;
  onViewportCenterChange?: (center: { lat: number; lng: number }) => void;
  onUserMapDragWhileNav?: () => void;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const safeCircleRef = useRef<google.maps.Circle | null>(null);
  const maxCircleRef = useRef<google.maps.Circle | null>(null);
  const hasCenteredRealGpsRef = useRef(false);
  const cameraPausedRef = useRef(false);
  const onCenterRef = useRef(onViewportCenterChange);
  const onDragNavRef = useRef(onUserMapDragWhileNav);

  useEffect(() => {
    onCenterRef.current = onViewportCenterChange;
    onDragNavRef.current = onUserMapDragWhileNav;
  });

  // Notify parent of viewport center on idle & pause follow on user drag during navigation
  useEffect(() => {
    if (!map) return;
    const idleListener = map.addListener('idle', () => {
      const c = map.getCenter();
      if (c && onCenterRef.current) {
        onCenterRef.current({ lat: c.lat(), lng: c.lng() });
      }
    });
    const dragListener = map.addListener('dragstart', () => {
      if (isNavigating) {
        cameraPausedRef.current = true;
        onDragNavRef.current?.();
      }
    });
    return () => {
      idleListener.remove();
      dragListener.remove();
    };
  }, [map, isNavigating]);

  // Reset camera lock when navigation starts or exits overview
  useEffect(() => {
    if (!isNavigating || !isRouteOverview) {
      cameraPausedRef.current = false;
    }
  }, [isNavigating, isRouteOverview]);

  // Auto-center once when first real GPS fix arrives
  useEffect(() => {
    if (
      !map ||
      gps.source !== 'real-gps' ||
      hasCenteredRealGpsRef.current ||
      isNavigating
    ) {
      return;
    }
    hasCenteredRealGpsRef.current = true;
    map.panTo({ lat: gps.lat, lng: gps.lng });
    map.setZoom(13);
  }, [map, gps.source, gps.lat, gps.lng, isNavigating]);

  // Recenter button trigger ("Pusatkan")
  useEffect(() => {
    if (!map || recenterSignal === 0) return;
    cameraPausedRef.current = false;
    map.moveCamera({
      center: { lat: gps.lat, lng: gps.lng },
      zoom: isNavigating ? 17.5 : 14,
      tilt: tiltMode || isNavigating ? 52 : 0,
      heading: isNavigating ? (gps.headingDeg ?? 0) : 0,
    });
  }, [map, recenterSignal]);

  // Overview whole route while driving when toggled
  useEffect(() => {
    if (!map || !coreLib || !isNavigating || !isRouteOverview || !activeRoute?.coordinates.length) {
      return;
    }
    const bounds = new coreLib.LatLngBounds();
    activeRoute.coordinates.forEach(([lng, lat]) => bounds.extend({ lat, lng }));
    map.setTilt(0);
    map.setHeading(0);
    map.fitBounds(bounds, { top: 120, bottom: 180, left: 48, right: 48 });
  }, [map, coreLib, isNavigating, isRouteOverview, activeRoute?.id]);

  // Google Maps 3D heading-up navigation camera follow
  useEffect(() => {
    if (!map || !isNavigating || isRouteOverview || cameraPausedRef.current) return;
    map.moveCamera({
      center: { lat: gps.lat, lng: gps.lng },
      zoom: 17.5,
      tilt: 52,
      heading: gps.headingDeg ?? 0,
    });
  }, [map, isNavigating, isRouteOverview, gps.lat, gps.lng, gps.headingDeg]);

  // 3D tilt toggle when not navigating
  useEffect(() => {
    if (!map || isNavigating) return;
    map.setTilt(tiltMode ? 45 : 0);
    if (!tiltMode) {
      map.setHeading(0);
    }
  }, [map, tiltMode, isNavigating]);

  // Pan to selected place
  useEffect(() => {
    if (!map || isNavigating) return;
    const target = selectedGooglePlace ?? selectedCuratedPoi;
    if (!target) return;
    map.panTo({ lat: target.lat, lng: target.lng });
    if ((map.getZoom() ?? 11) < 14) {
      map.setZoom(14);
    }
  }, [map, selectedGooglePlace?.id, selectedCuratedPoi?.id, isNavigating]);

  // Battery Range Circles (hidden during turn-by-turn driving for clean Google Maps view)
  useEffect(() => {
    if (!map || !mapsLib) return;

    if (!showBatteryHalo || isNavigating) {
      safeCircleRef.current?.setMap(null);
      maxCircleRef.current?.setMap(null);
      return;
    }

    if (!maxCircleRef.current) {
      maxCircleRef.current = new mapsLib.Circle({
        strokeColor: '#F59E0B',
        strokeOpacity: 0.55,
        strokeWeight: 1.5,
        fillColor: '#F59E0B',
        fillOpacity: 0.04,
        clickable: false,
      });
    }
    maxCircleRef.current.setCenter({ lat: gps.lat, lng: gps.lng });
    maxCircleRef.current.setRadius(Math.max(2000, maxRangeKm * 1000));
    maxCircleRef.current.setMap(map);

    if (!safeCircleRef.current) {
      safeCircleRef.current = new mapsLib.Circle({
        strokeColor: '#10B981',
        strokeOpacity: 0.75,
        strokeWeight: 2,
        fillColor: '#10B981',
        fillOpacity: 0.07,
        clickable: false,
      });
    }
    safeCircleRef.current.setCenter({ lat: gps.lat, lng: gps.lng });
    safeCircleRef.current.setRadius(Math.max(1500, safeRangeKm * 1000));
    safeCircleRef.current.setMap(map);

    return () => {
      safeCircleRef.current?.setMap(null);
      maxCircleRef.current?.setMap(null);
    };
  }, [map, mapsLib, showBatteryHalo, isNavigating, gps.lat, gps.lng, safeRangeKm, maxRangeKm]);

  return null;
}

function GoogleRoutesBridge({
  waypoints,
  foxState,
  routeRequestNonce,
  selectedRouteIndex = 0,
  onSelectRouteIndex,
  onGoogleRouteOptions,
  isNavigating,
  onGoogleRouteComputed,
  onGoogleRouteFailed,
}: {
  waypoints: RouteWaypoint[];
  foxState: Fox350State;
  routeRequestNonce: number;
  selectedRouteIndex?: number;
  onSelectRouteIndex?: (idx: number) => void;
  onGoogleRouteOptions?: (routes: PlannedRoute[], selectedIdx: number) => void;
  isNavigating: boolean;
  onGoogleRouteComputed: (route: PlannedRoute) => void;
  onGoogleRouteFailed: () => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const elevationLib = useMapsLibrary('elevation');

  const polylinesByRouteRef = useRef<google.maps.Polyline[][]>([]);
  const listenersRef = useRef<google.maps.MapsEventListener[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;
  } | null>(null);
  const cachedGeometriesRef = useRef<CachedGoogleGeometry[]>([]);

  const waypointsRef = useRef(waypoints);
  const foxStateRef = useRef(foxState);
  const selectedIdxRef = useRef(selectedRouteIndex);
  const onSelectRouteIndexRef = useRef(onSelectRouteIndex);
  const onOptionsRef = useRef(onGoogleRouteOptions);
  const onComputedRef = useRef(onGoogleRouteComputed);
  const onFailedRef = useRef(onGoogleRouteFailed);

  useEffect(() => {
    waypointsRef.current = waypoints;
    foxStateRef.current = foxState;
    selectedIdxRef.current = selectedRouteIndex;
    onSelectRouteIndexRef.current = onSelectRouteIndex;
    onOptionsRef.current = onGoogleRouteOptions;
    onComputedRef.current = onGoogleRouteComputed;
    onFailedRef.current = onGoogleRouteFailed;
  });

  const waypointsKey = waypoints
    .map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`)
    .join('->');
  const avoidTolls = foxState.avoidTolls;

  const buildPlannedRoute = (
    geom: CachedGoogleGeometry,
    state: Fox350State,
    idx: number
  ): PlannedRoute => {
    const physics = simulateRouteBatteryProfile(geom.elevSamples, state);
    const totalDist = geom.totalDistanceKm > 0 ? geom.totalDistanceKm : physics.totalDistanceKm;
    const avgModeKmh = RIDE_MODE_PROFILES[state.rideMode].avgCruiseKmh;
    const durationMin =
      geom.estimatedDurationMin > 0
        ? geom.estimatedDurationMin
        : Math.max(2, Math.round((totalDist / avgModeKmh) * 60));

    const instructions: TurnInstruction[] = geom.rawSteps.map((s, stepIdx) => {
      const nearest =
        physics.profile.find((p) => p.distanceKm >= s.distanceFromStartKm) ??
        physics.profile[physics.profile.length - 1];
      return {
        id: `gstep-${idx}-${stepIdx}`,
        distanceFromStartKm: Number(s.distanceFromStartKm.toFixed(1)),
        segmentDistanceKm: Number(s.segmentDistanceKm.toFixed(1)),
        instruction: s.instruction,
        roadName: geom.description || 'Rute Google Maps',
        maneuver: s.maneuver,
        lat: s.lat,
        lng: s.lng,
        expectedSocPercent: Math.max(0, Math.round(nearest?.socPercent ?? physics.arrivalSocPercent)),
      };
    });

    if (instructions.length === 0) {
      instructions.push({
        id: `gstep-depart-${idx}`,
        distanceFromStartKm: 0,
        segmentDistanceKm: totalDist,
        instruction: `Berangkat dari ${geom.waypoints[0].name} menuju ${geom.waypoints[geom.waypoints.length - 1].name}`,
        roadName: geom.description || 'Google Routes',
        maneuver: 'depart',
        lat: geom.waypoints[0].lat,
        lng: geom.waypoints[0].lng,
        expectedSocPercent: state.socPercent,
      });
    }

    const suggestedChargingStops = recommendChargingStops(
      physics.profile,
      INDONESIA_POIS,
      state
    );

    return {
      id: `groute-${idx}-${Date.now()}`,
      title: geom.title,
      source: 'google-routes',
      routeDescription: geom.description,
      hasTrafficData: true,
      waypoints: geom.waypoints,
      coordinates: geom.coordinates,
      totalDistanceKm: Number(totalDist.toFixed(1)),
      estimatedDurationMin: durationMin,
      totalAscentM: physics.totalAscentM,
      totalDescentM: physics.totalDescentM,
      totalEnergyUsedWh: physics.totalEnergyUsedWh,
      totalRegenWh: physics.totalRegenWh,
      arrivalSocPercent: physics.arrivalSocPercent,
      minSocAlongRoutePercent: physics.minSocAlongRoutePercent,
      isReachableWithoutCharge: physics.minSocAlongRoutePercent >= state.reserveMinPercent,
      suggestedChargingStops,
      elevationProfile: physics.profile,
      instructions,
    };
  };

  const applyPolylineStyles = (activeIdx: number) => {
    polylinesByRouteRef.current.forEach((lines, rIdx) => {
      const isSelected = rIdx === activeIdx;
      lines.forEach((pl) => {
        pl.setOptions({
          strokeColor: isSelected ? '#1A73E8' : '#9AA0A6',
          strokeOpacity: isSelected ? 0.96 : 0.78,
          strokeWeight: isSelected ? 7 : 5,
          zIndex: isSelected ? 25 : 10,
        });
      });
    });
  };

  const emitRoutesFromCache = (geoms: CachedGoogleGeometry[], state: Fox350State, idx: number) => {
    if (geoms.length === 0) return;
    const safeIdx = Math.max(0, Math.min(idx, geoms.length - 1));
    const plannedList = geoms.map((g, i) => buildPlannedRoute(g, state, i));
    applyPolylineStyles(safeIdx);
    onOptionsRef.current?.(plannedList, safeIdx);
    onComputedRef.current(plannedList[safeIdx]);
  };

  // Re-simulate battery profile or switch selected route locally without re-calling Google Routes API
  useEffect(() => {
    const reqKey = `${waypointsKey}::tolls=${avoidTolls}::${routeRequestNonce}`;
    if (
      cachedGeometriesRef.current.length > 0 &&
      cachedGeometriesRef.current[0].requestKey === reqKey
    ) {
      emitRoutesFromCache(cachedGeometriesRef.current, foxState, selectedRouteIndex);
    }
  }, [
    selectedRouteIndex,
    foxState.socPercent,
    foxState.sohPercent,
    foxState.rideMode,
    foxState.riderAndCargoKg,
    foxState.reserveMinPercent,
    foxState.regenLevel,
    foxState.chargerType,
  ]);

  // Fetch route from Google Routes API (using primitive keys & inFlightRef deduplication)
  useEffect(() => {
    if (!routesLib || !map || waypoints.length < 2) {
      return;
    }

    const requestKey = `${waypointsKey}::tolls=${avoidTolls}::${routeRequestNonce}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesByRouteRef.current.flat().forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const wps = waypointsRef.current;
    const origin = { lat: wps[0].lat, lng: wps[0].lng };
    const destination = { lat: wps[wps.length - 1].lat, lng: wps[wps.length - 1].lng };
    const intermediates = wps.slice(1, -1).map((w) => ({
      location: { lat: w.lat, lng: w.lng },
    }));

    const executeCompute = async (): ReturnType<typeof google.maps.routes.Route.computeRoutes> => {
      const baseReq: google.maps.routes.ComputeRoutesRequest = {
        origin,
        destination,
        ...(intermediates.length > 0 ? { intermediates } : {}),
        travelMode: 'TWO_WHEELER',
        routingPreference: 'TRAFFIC_AWARE',
        computeAlternativeRoutes: intermediates.length === 0,
        routeModifiers: { avoidTolls },
        language: 'id',
        region: 'id',
        fields: [
          'path',
          'distanceMeters',
          'durationMillis',
          'viewport',
          'legs',
          'description',
        ],
        internalUsageAttributionIds: ATTRIBUTION_IDS,
      };

      try {
        const res = await routesLib.Route.computeRoutes(baseReq);
        if (res.routes && res.routes.length > 0) return res;
      } catch (err: unknown) {
        if (checkAndNotifyGmpQuotaError(err)) {
          throw err;
        }
        // Fallback to DRIVING if TWO_WHEELER is unavailable on a specific corridor (never on quota error)
      }

      return routesLib.Route.computeRoutes({
        ...baseReq,
        travelMode: 'DRIVING',
      });
    };

    const reusesInFlight = inFlightRef.current?.key === requestKey;
    const activePromise = reusesInFlight && inFlightRef.current
      ? inFlightRef.current.promise
      : executeCompute();

    const clearPolylines = () => {
      listenersRef.current.forEach((l) => l.remove());
      listenersRef.current = [];
      polylinesByRouteRef.current.flat().forEach((p) => p.setMap(null));
      polylinesByRouteRef.current = [];
    };

    if (!reusesInFlight) {
      clearPolylines();
      lastFetchedKeyRef.current = null;
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(async (response) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        const routes = response.routes;
        if (!routes || routes.length === 0) {
          onFailedRef.current();
          return;
        }

        clearPolylines();
        const activeIdx = Math.max(0, Math.min(selectedIdxRef.current, routes.length - 1));
        const groupedPolylines: google.maps.Polyline[][] = [];

        routes.forEach((rObj, rIdx) => {
          const isSelected = rIdx === activeIdx;
          const lines = rObj.createPolylines();
          lines.forEach((pl) => {
            pl.setOptions({
              strokeColor: isSelected ? '#1A73E8' : '#9AA0A6',
              strokeOpacity: isSelected ? 0.96 : 0.78,
              strokeWeight: isSelected ? 7 : 5,
              zIndex: isSelected ? 25 : 10,
              clickable: true,
            });
            pl.setMap(map);
            const listener = pl.addListener('click', () => {
              onSelectRouteIndexRef.current?.(rIdx);
            });
            listenersRef.current.push(listener);
          });
          groupedPolylines.push(lines);
        });
        polylinesByRouteRef.current = groupedPolylines;

        const primaryRoute = routes[activeIdx] ?? routes[0];
        if (primaryRoute.viewport && !isNavigating) {
          map.fitBounds(primaryRoute.viewport, {
            top: 120,
            bottom: 240,
            left: 48,
            right: 48,
          });
        }

        const buildGeomForRoute = async (
          routeObj: google.maps.routes.Route,
          withElevationService: boolean
        ): Promise<CachedGoogleGeometry> => {
          const rawPath = (routeObj.path ?? []).map((pt) => readLatLng(pt));
          const coordinates: [number, number][] = rawPath.map((p) => [p.lng, p.lat]);

          const maxSamples = 36;
          const stepSize = Math.max(1, Math.floor(rawPath.length / maxSamples));
          const sampledCoords: { lat: number; lng: number }[] = [];
          for (let i = 0; i < rawPath.length; i += stepSize) {
            sampledCoords.push(rawPath[i]);
          }
          if (
            rawPath.length > 0 &&
            (sampledCoords.length === 0 ||
              sampledCoords[sampledCoords.length - 1] !== rawPath[rawPath.length - 1])
          ) {
            sampledCoords.push(rawPath[rawPath.length - 1]);
          }

          let elevSamples: { lat: number; lng: number; elevationM: number }[] =
            sampledCoords.map((p) => ({
              lat: p.lat,
              lng: p.lng,
              elevationM: interpolateElevationM(p.lat, p.lng),
            }));

          if (withElevationService && elevationLib && sampledCoords.length >= 2) {
            try {
              const elevator = new elevationLib.ElevationService();
              const elevRes = await elevator.getElevationAlongPath({
                path: sampledCoords,
                samples: Math.min(36, Math.max(8, sampledCoords.length)),
              });
              if (!cancelled && elevRes.results?.length) {
                elevSamples = elevRes.results.map((r) => ({
                  lat: r.location?.lat() ?? sampledCoords[0].lat,
                  lng: r.location?.lng() ?? sampledCoords[0].lng,
                  elevationM: Math.round(r.elevation),
                }));
              }
            } catch (err: unknown) {
              checkAndNotifyGmpQuotaError(err);
            }
          }

          const rawSteps: CachedGoogleGeometry['rawSteps'] = [];
          let cumDistKm = 0;
          (routeObj.legs ?? []).forEach((leg) => {
            (leg.steps ?? []).forEach((step) => {
              const segKm = (step.distanceMeters ?? 0) / 1000;
              const loc = step.startLocation
                ? readLatLng(step.startLocation)
                : rawPath[0] ?? origin;
              rawSteps.push({
                distanceFromStartKm: cumDistKm,
                segmentDistanceKm: segKm,
                instruction: (step.instructions || 'Lanjutkan perjalanan').replace(/\n+/g, ' '),
                maneuver: mapGoogleManeuver(step.maneuver),
                lat: loc.lat,
                lng: loc.lng,
              });
              cumDistKm += segKm;
            });
          });

          const title = `${wps[0].name} → ${wps[wps.length - 1].name}`;
          return {
            requestKey,
            title,
            description: routeObj.description || 'Rute Terbaik Google Maps',
            totalDistanceKm: (routeObj.distanceMeters ?? 0) / 1000,
            estimatedDurationMin: Math.max(
              1,
              Math.round((routeObj.durationMillis ?? 0) / 60000)
            ),
            coordinates:
              coordinates.length >= 2
                ? coordinates
                : wps.map((w) => [w.lng, w.lat] as [number, number]),
            elevSamples:
              elevSamples.length >= 2
                ? elevSamples
                : wps.map((w) => ({
                    lat: w.lat,
                    lng: w.lng,
                    elevationM: w.elevationM ?? interpolateElevationM(w.lat, w.lng),
                  })),
            rawSteps,
            waypoints: wps,
          };
        };

        const geoms = await Promise.all(
          routes.slice(0, 3).map((rObj, rIdx) => buildGeomForRoute(rObj, rIdx === activeIdx))
        );
        if (cancelled) return;

        cachedGeometriesRef.current = geoms;
        emitRoutesFromCache(geoms, foxStateRef.current, activeIdx);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        checkAndNotifyGmpQuotaError(err);
        onFailedRef.current();
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, elevationLib, map, waypointsKey, avoidTolls, routeRequestNonce]);

  useEffect(() => {
    return () => {
      listenersRef.current.forEach((l) => l.remove());
      listenersRef.current = [];
      polylinesByRouteRef.current.flat().forEach((p) => p.setMap(null));
      polylinesByRouteRef.current = [];
    };
  }, []);

  return null;
}

export const GoogleMapView: React.FC<GoogleMapViewProps> = ({
  darkMode,
  mapTypeId,
  showTrafficLayer,
  showBatteryHalo,
  safeRangeKm,
  maxRangeKm,
  gps,
  isNavigating,
  tiltMode,
  recenterSignal,
  foxState,
  waypoints,
  routeRequestNonce,
  activeRoute,
  selectedRouteIndex = 0,
  onSelectRouteIndex,
  onGoogleRouteOptions,
  onGoogleRouteComputed,
  onGoogleRouteFailed,
  googlePlaces,
  selectedGooglePlace,
  onSelectGooglePlaceResult,
  onClickMapPlaceId,
  curatedPois,
  selectedCuratedPoi,
  onSelectCuratedPoi,
  customPin,
  onMapTapPin,
  onViewportCenterChange,
  showChargingPins = false,
  routePowerPoints = [],
  showRoutePowerPoints = true,
  selectedRoutePowerPointId = null,
  onSelectRoutePowerPoint,
  isRouteOverview = false,
  onUserMapDragWhileNav,
}) => {
  const handleMapClick = (ev: MapMouseEvent) => {
    if (ev.detail.placeId) {
      ev.stop();
      onClickMapPlaceId(ev.detail.placeId);
      return;
    }
    if (!isNavigating && ev.detail.latLng) {
      onMapTapPin(ev.detail.latLng.lat, ev.detail.latLng.lng);
    }
  };

  return (
    <div className="relative w-full h-full">
      <GoogleMap
        defaultCenter={{ lat: gps.lat, lng: gps.lng }}
        defaultZoom={12}
        mapId="DEMO_MAP_ID"
        mapTypeId={mapTypeId}
        colorScheme={darkMode ? ColorScheme.DARK : ColorScheme.LIGHT}
        gestureHandling="greedy"
        disableDefaultUI={true}
        clickableIcons={true}
        onClick={handleMapClick}
        internalUsageAttributionIds={ATTRIBUTION_IDS}
        style={{ width: '100%', height: '100%' }}
      >
        <TrafficLayerBridge enabled={showTrafficLayer} />

        <CameraAndHaloBridge
          gps={gps}
          isNavigating={isNavigating}
          isRouteOverview={isRouteOverview}
          activeRoute={activeRoute}
          tiltMode={tiltMode}
          recenterSignal={recenterSignal}
          showBatteryHalo={showBatteryHalo}
          safeRangeKm={safeRangeKm}
          maxRangeKm={maxRangeKm}
          selectedGooglePlace={selectedGooglePlace}
          selectedCuratedPoi={selectedCuratedPoi}
          onViewportCenterChange={onViewportCenterChange}
          onUserMapDragWhileNav={onUserMapDragWhileNav}
        />

        <GoogleRoutesBridge
          waypoints={waypoints}
          foxState={foxState}
          routeRequestNonce={routeRequestNonce}
          selectedRouteIndex={selectedRouteIndex}
          onSelectRouteIndex={onSelectRouteIndex}
          onGoogleRouteOptions={onGoogleRouteOptions}
          isNavigating={isNavigating}
          onGoogleRouteComputed={onGoogleRouteComputed}
          onGoogleRouteFailed={onGoogleRouteFailed}
        />

        {/* Google Maps Blue Location Puck / Driving Mode Navigation Arrow */}
        <AdvancedMarker
          position={{ lat: gps.lat, lng: gps.lng }}
          zIndex={1200}
          title="Posisi GPS Saya"
        >
          {isNavigating ? (
            <div className="relative flex items-center justify-center">
              <div className="w-14 h-14 rounded-full bg-[#1A73E8]/20 animate-pulse" />
              <div
                className="absolute w-11 h-11 rounded-full bg-white shadow-xl border-2 border-[#1A73E8]/20 flex items-center justify-center"
                style={{
                  transform: `rotate(${gps.headingDeg ?? 0}deg)`,
                }}
              >
                <svg viewBox="0 0 24 24" className="w-7 h-7 fill-[#1A73E8]">
                  <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" />
                </svg>
              </div>
            </div>
          ) : (
            <div className="relative flex items-center justify-center">
              <div className="w-8 h-8 rounded-full bg-[#1A73E8]/25 animate-pulse" />
              <div
                className="absolute w-4 h-4 rounded-full bg-[#1A73E8] border-[2.5px] border-white shadow-md"
                style={{
                  transform: `rotate(${gps.headingDeg ?? 0}deg)`,
                }}
              />
            </div>
          )}
        </AdvancedMarker>

        {/* Live Google Places Search / Category Results */}
        {googlePlaces.map((place) => {
          const isSelected = selectedGooglePlace?.id === place.id;
          const isEv =
            Boolean(place.evConnectorSummary) ||
            place.name.toLowerCase().includes('spklu') ||
            place.name.toLowerCase().includes('charging');
          return (
            <AdvancedMarker
              key={`gp-${place.id}`}
              position={{ lat: place.lat, lng: place.lng }}
              zIndex={isSelected ? 1100 : 800}
              title={place.name}
              onClick={() => onSelectGooglePlaceResult(place)}
            >
              <Pin
                background={isSelected ? '#1A73E8' : isEv ? '#059669' : '#EA4335'}
                borderColor="#FFFFFF"
                glyphColor="#FFFFFF"
                scale={isSelected ? 1.25 : 1.0}
              />
            </AdvancedMarker>
          );
        })}

        {/* Curated SPKLU & EV Markers hidden by default and always hidden while navigating */}
        {showChargingPins &&
          !isNavigating &&
          googlePlaces.length === 0 &&
          curatedPois.map((poi) => {
            const isSelected = selectedCuratedPoi?.id === poi.id;
            const bg =
              poi.category === 'spklu'
                ? '#059669'
                : poi.category === 'bengkel_ev'
                  ? '#D97706'
                  : poi.category === 'touring'
                    ? '#2563EB'
                    : '#475569';
            return (
              <AdvancedMarker
                key={`cpoi-${poi.id}`}
                position={{ lat: poi.lat, lng: poi.lng }}
                zIndex={isSelected ? 1050 : 600}
                title={poi.name}
                onClick={() => onSelectCuratedPoi(poi)}
              >
                <Pin
                  background={bg}
                  borderColor="#FFFFFF"
                  glyphColor="#FFFFFF"
                  scale={isSelected ? 1.22 : 0.9}
                />
              </AdvancedMarker>
            );
          })}

        {/* Active Route Waypoints (A, 1..N persinggahan, B) */}
        {(waypoints.length > 0 ? waypoints : activeRoute?.waypoints ?? []).map((wp, idx, arr) => {
          const isStart = idx === 0;
          const isEnd = idx === arr.length - 1;
          return (
            <AdvancedMarker
              key={`wp-${wp.id}-${idx}`}
              position={{ lat: wp.lat, lng: wp.lng }}
              zIndex={950}
              title={wp.name}
            >
              <Pin
                background={isStart ? '#1A73E8' : isEnd ? '#EA4335' : '#10B981'}
                borderColor="#FFFFFF"
                glyphColor="#FFFFFF"
                glyphText={isStart ? 'A' : isEnd ? 'B' : String(idx)}
              />
            </AdvancedMarker>
          );
        })}

        {showChargingPins &&
          !isNavigating &&
          activeRoute?.suggestedChargingStops.map((stop) => (
            <AdvancedMarker
              key={`chg-${stop.poi.id}`}
              position={{ lat: stop.poi.lat, lng: stop.poi.lng }}
              zIndex={980}
              title={`Cas: ${stop.poi.name} (${stop.chargeMinutes} mnt)`}
              onClick={() => onSelectCuratedPoi(stop.poi)}
            >
              <Pin
                background="#F59E0B"
                borderColor="#FFFFFF"
                glyphColor="#FFFFFF"
                glyphText="⚡"
              />
            </AdvancedMarker>
          ))}

        {/* SPKLU, SPLU & Kantor PLN Points Along the Active Route */}
        {showRoutePowerPoints &&
          activeRoute &&
          routePowerPoints.map((pt) => {
            const isSelected = selectedRoutePowerPointId === pt.id;
            const bgClass =
              pt.kind === 'spklu'
                ? 'bg-emerald-600'
                : pt.kind === 'splu'
                  ? 'bg-teal-600'
                  : 'bg-amber-500';
            const shortTag =
              pt.kind === 'spklu'
                ? 'SPKLU'
                : pt.kind === 'splu'
                  ? 'SPLU'
                  : 'PLN';
            return (
              <AdvancedMarker
                key={`rpow-${pt.kind}-${pt.id}`}
                position={{ lat: pt.lat, lng: pt.lng }}
                zIndex={isSelected ? 1090 : 880}
                title={`${shortTag}: ${pt.name} (KM ${pt.alongKm})`}
                onClick={() => onSelectRoutePowerPoint?.(pt)}
              >
                {isNavigating ? (
                  <div
                    className={`w-7 h-7 rounded-full ${bgClass} border-2 border-white shadow-lg flex items-center justify-center text-[10px] font-extrabold text-white transition-transform ${
                      isSelected ? 'scale-125 ring-2 ring-[#1A73E8]' : ''
                    }`}
                  >
                    {pt.kind === 'kantor_pln' ? 'PLN' : '⚡'}
                  </div>
                ) : (
                  <div
                    className={`px-2 py-1 rounded-full ${bgClass} border-2 border-white shadow-lg flex items-center gap-1 text-[10px] font-extrabold text-white tracking-tight transition-transform cursor-pointer ${
                      isSelected ? 'scale-115 ring-2 ring-[#1A73E8]' : 'hover:scale-105'
                    }`}
                  >
                    <span>{pt.kind === 'kantor_pln' ? '🏢' : '⚡'}</span>
                    <span>{shortTag}</span>
                  </div>
                )}
              </AdvancedMarker>
            );
          })}

        {/* Dropped Map Pin */}
        {customPin && (
          <AdvancedMarker
            position={{ lat: customPin.lat, lng: customPin.lng }}
            zIndex={1080}
            title="Pin Terpilih"
          >
            <Pin background="#EA4335" borderColor="#FFFFFF" glyphColor="#FFFFFF" scale={1.15} />
          </AdvancedMarker>
        )}
      </GoogleMap>
    </div>
  );
};
