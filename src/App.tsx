import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  Battery,
  Check,
  Columns2,
  Compass,
  Crosshair,
  Eye,
  Flag,
  Gauge,
  HardDriveDownload,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Moon,
  Navigation,
  Play,
  Plus,
  Route as RouteIcon,
  Search,
  Star,
  Sun,
  TrafficCone,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { BatteryMonitorPanel } from './components/BatteryMonitorPanel';
import { GoogleMapView } from './components/GoogleMapView';
import { HeadUnitClusterTile } from './components/HeadUnitClusterTile';
import { HeadUnitDock, HeadUnitTab } from './components/HeadUnitDock';
import { NavigationHud } from './components/NavigationHud';
import { OfflineManagerPanel } from './components/OfflineManagerPanel';
import { PlaceDetailSheet } from './components/PlaceDetailSheet';
import {
  estimateInstantPowerKw,
  SpeedometerCockpitPanel,
} from './components/SpeedometerCockpitPanel';
import { SpeedometerGauge } from './components/SpeedometerGauge';
import { StreetViewModal } from './components/StreetViewModal';
import { TouringPlannerPanel } from './components/TouringPlannerPanel';
import { VectorMapCanvas } from './components/VectorMapCanvas';
import {
  estimatePackVoltage,
  estimateRemainingRangeKm,
  estimateSafeTouringRangeKm,
  haversineKm,
} from './data/fox350Physics';
import {
  CURATED_TOURING_ROUTES,
  INDONESIA_POIS,
  ROAD_NODES,
} from './data/indonesiaTouringData';
import { useGooglePlacesSearch } from './hooks/useGooglePlaces';
import { useGpsTracker } from './hooks/useGpsTracker';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useViewportLayout } from './hooks/useViewportLayout';
import {
  deleteOfflineRegion,
  deleteSavedRouteOffline,
  downloadOfflineRegion,
  getAllRegionStatuses,
  getSavedRoutesOffline,
  loadVehicleProfile,
  saveRouteOffline,
  saveVehicleProfile,
} from './services/offlineStorage';
import {
  interpolateElevationM,
  planTouringRoute,
} from './services/routingEngine';
import {
  Fox350State,
  GoogleMapTypeOption,
  GooglePlaceResult,
  OfflineRegionPack,
  OfflineRegionStatus,
  PlannedRoute,
  PoiCategory,
  PoiItem,
  RouteCorridorPowerPoint,
  RouteWaypoint,
} from './types/navigation';
import {
  buildRouteCorridorKey,
  classifyRoutePowerPlace,
  measurePointAlongRoute,
  sortAndDedupeCorridorPoints,
} from './utils/routeCorridor';

type SheetSize = 'peek' | 'half' | 'full';
type GooglePlacesController = ReturnType<typeof useGooglePlacesSearch>;

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

const DEFAULT_FOX_STATE: Fox350State = {
  socPercent: 92,
  sohPercent: 98,
  rideMode: 'normal',
  riderAndCargoKg: 80,
  reserveMinPercent: 15,
  regenLevel: 'high',
  chargerType: 'portable_1500',
  batteryTempC: 31,
  avoidTolls: true,
};

interface AndroidCategoryChip {
  key: string;
  label: string;
  offlineCategory: PoiCategory;
}

const ANDROID_CATEGORY_CHIPS: AndroidCategoryChip[] = [
  { key: 'restaurant', label: 'Restoran', offlineCategory: 'rest_area' },
  { key: 'gas_station', label: 'SPBU', offlineCategory: 'rest_area' },
  { key: 'cafe', label: 'Kafe', offlineCategory: 'rest_area' },
  { key: 'bengkel_ev', label: 'Bengkel', offlineCategory: 'bengkel_ev' },
  { key: 'touring', label: 'Wisata', offlineCategory: 'touring' },
  { key: 'rest_area', label: 'Rest Area', offlineCategory: 'rest_area' },
];

const MAP_TYPE_OPTIONS: { id: GoogleMapTypeOption; label: string }[] = [
  { id: 'roadmap', label: 'Default' },
  { id: 'satellite', label: 'Satelit' },
  { id: 'terrain', label: 'Medan' },
  { id: 'hybrid', label: 'Hibrida' },
];

const TAB_TITLES: Record<HeadUnitTab, string> = {
  explore: 'Jelajah & Lokasi',
  route: 'Perencana Rute',
  speedo: 'Speedometer Kokpit',
  battery: 'Baterai Fox 350',
  offline: 'Peta & Rute Offline',
};

export default function App() {
  const [mapLoadFailed, setMapLoadFailed] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [viewportCenter, setViewportCenter] = useState<{ lat: number; lng: number }>({
    lat: -3.3194,
    lng: 114.5908,
  });

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  if (GOOGLE_MAPS_API_KEY) {
    return (
      <APIProvider
        apiKey={GOOGLE_MAPS_API_KEY}
        version="beta"
        language="id"
        region="ID"
        libraries={['places', 'routes', 'marker', 'elevation', 'streetView', 'maps']}
        onError={() => setMapLoadFailed(true)}
      >
        <GooglePlacesAppBridge
          viewportCenter={viewportCenter}
          onViewportCenterChange={setViewportCenter}
          googleKeyPresent={true}
          mapLoadFailed={mapLoadFailed}
          quotaExceeded={quotaExceeded}
        />
      </APIProvider>
    );
  }

  return (
    <FoxRouteShell
      placesCtrl={null}
      onViewportCenterChange={setViewportCenter}
      googleKeyPresent={false}
      mapLoadFailed={mapLoadFailed}
      quotaExceeded={quotaExceeded}
    />
  );
}

function GooglePlacesAppBridge({
  viewportCenter,
  onViewportCenterChange,
  googleKeyPresent,
  mapLoadFailed,
  quotaExceeded,
}: {
  viewportCenter: { lat: number; lng: number };
  onViewportCenterChange: (center: { lat: number; lng: number }) => void;
  googleKeyPresent: boolean;
  mapLoadFailed: boolean;
  quotaExceeded: boolean;
}) {
  const placesCtrl = useGooglePlacesSearch(viewportCenter);
  return (
    <FoxRouteShell
      placesCtrl={placesCtrl}
      onViewportCenterChange={onViewportCenterChange}
      googleKeyPresent={googleKeyPresent}
      mapLoadFailed={mapLoadFailed}
      quotaExceeded={quotaExceeded}
    />
  );
}

interface FoxRouteShellProps {
  placesCtrl: GooglePlacesController | null;
  onViewportCenterChange: (center: { lat: number; lng: number }) => void;
  googleKeyPresent: boolean;
  mapLoadFailed: boolean;
  quotaExceeded: boolean;
}

function FoxRouteShell({
  placesCtrl,
  onViewportCenterChange,
  googleKeyPresent,
  mapLoadFailed,
  quotaExceeded,
}: FoxRouteShellProps) {
  const isOnline = useOnlineStatus();
  const { isHeadUnitSplit, isCompactLandscape } = useViewportLayout();

  // Head unit defaults to Obsidian Cockpit dark mode (switchable to Day mode anytime)
  const [darkMode, setDarkMode] = useState(true);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isClusterFullscreen, setIsClusterFullscreen] = useState(false);
  const [forceOfflineMode, setForceOfflineMode] = useState(false);
  const [mapTypeId, setMapTypeId] = useState<GoogleMapTypeOption>('roadmap');
  const [showTrafficLayer, setShowTrafficLayer] = useState(true);
  const [showSpkluLayer, setShowSpkluLayer] = useState(false);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<HeadUnitTab>('explore');
  const [sheetSize, setSheetSize] = useState<SheetSize>('peek');

  const [foxState, setFoxState] = useState<Fox350State>(DEFAULT_FOX_STATE);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeChipKey, setActiveChipKey] = useState<string | null>(null);
  const [activeOfflineCategory, setActiveOfflineCategory] = useState<PoiCategory>('all');

  const [selectedPoi, setSelectedPoi] = useState<PoiItem | null>(null);
  const [selectedGooglePlace, setSelectedGooglePlace] = useState<GooglePlaceResult | null>(null);
  const [isLoadingPlaceDetail, setIsLoadingPlaceDetail] = useState(false);
  const [customPin, setCustomPin] = useState<{ lat: number; lng: number } | null>(null);
  const [streetViewTarget, setStreetViewTarget] = useState<{
    lat: number;
    lng: number;
    title: string;
  } | null>(null);

  const [waypoints, setWaypoints] = useState<RouteWaypoint[]>([
    { id: 'n-bjm', name: 'Banjarmasin', lat: -3.3194, lng: 114.5908, elevationM: 4 },
    { id: 'n-bjb', name: 'Banjarbaru', lat: -3.4418, lng: 114.8312, elevationM: 25 },
    { id: 'n-kiram', name: 'Kiram Park', lat: -3.5162, lng: 114.9504, elevationM: 185 },
    {
      id: 'n-tahura',
      name: 'Tahura Sultan Adam (Mandiangin)',
      lat: -3.5042,
      lng: 114.9835,
      elevationM: 420,
    },
  ]);
  const [routeRequestNonce, setRouteRequestNonce] = useState(0);
  const [activeRoute, setActiveRoute] = useState<PlannedRoute | null>(null);
  const [routeOptions, setRouteOptions] = useState<PlannedRoute[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [pickingWaypointIndex, setPickingWaypointIndex] = useState<number | null>(null);
  const [isRouting, setIsRouting] = useState(false);

  const [isNavigating, setIsNavigating] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [showBatteryHalo, setShowBatteryHalo] = useState(true);
  const [tiltMode, setTiltMode] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [isRouteOverview, setIsRouteOverview] = useState(false);
  const [isCameraPausedNav, setIsCameraPausedNav] = useState(false);
  const [showRoutePowerPoints, setShowRoutePowerPoints] = useState(true);
  const [selectedRoutePowerPointId, setSelectedRoutePowerPointId] = useState<string | null>(null);

  const [regionStatuses, setRegionStatuses] = useState<Record<string, OfflineRegionStatus>>({});
  const [savedRoutes, setSavedRoutes] = useState<PlannedRoute[]>([]);

  const pendingDirectNavRef = useRef(false);

  const useGoogleMaps =
    googleKeyPresent && isOnline && !forceOfflineMode && !mapLoadFailed && !quotaExceeded;

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  useEffect(() => {
    (async () => {
      const [profile, regions, routes] = await Promise.all([
        loadVehicleProfile(),
        getAllRegionStatuses(),
        getSavedRoutesOffline(),
      ]);
      if (profile) setFoxState(profile);
      setRegionStatuses(regions);
      setSavedRoutes(routes);
    })();
  }, []);

  useEffect(() => {
    saveVehicleProfile(foxState);
  }, [foxState]);

  const routeCorridorKey = useMemo(() => buildRouteCorridorKey(activeRoute), [activeRoute]);
  const hasPlacesCtrl = Boolean(placesCtrl);
  const activeRouteRef = useRef<PlannedRoute | null>(activeRoute);
  activeRouteRef.current = activeRoute;
  const placesCtrlRef = useRef<GooglePlacesController | null>(placesCtrl);
  placesCtrlRef.current = placesCtrl;

  useEffect(() => {
    setSelectedRoutePowerPointId(null);
    if (!useGoogleMaps || !hasPlacesCtrl || !placesCtrlRef.current) return;
    void placesCtrlRef.current.syncRoutePowerPoints(activeRouteRef.current, routeCorridorKey);
  }, [useGoogleMaps, hasPlacesCtrl, routeCorridorKey]);

  const offlineRoutePowerPoints = useMemo<RouteCorridorPowerPoint[]>(() => {
    if (useGoogleMaps || !activeRoute || activeRoute.coordinates.length < 2) return [];
    const collected: RouteCorridorPowerPoint[] = [];
    for (const poi of INDONESIA_POIS) {
      const isPowerCandidate =
        poi.category === 'spklu' || poi.name.toLowerCase().includes('pln');
      if (!isPowerCandidate) continue;
      const measured = measurePointAlongRoute(poi.lat, poi.lng, activeRoute.coordinates);
      if (measured.offRouteKm > 6.0) continue;
      const kind = classifyRoutePowerPlace(
        poi.name,
        poi.category === 'spklu' ? 'electric_vehicle_charging_station' : undefined,
        undefined,
        poi.name.toLowerCase().includes('pln') && poi.category !== 'spklu' ? 'pln' : 'ev'
      );
      if (!kind) continue;
      collected.push({
        id: poi.id,
        name: poi.name,
        formattedAddress: poi.address || poi.city,
        lat: poi.lat,
        lng: poi.lng,
        kind,
        alongKm: Number(measured.alongKm.toFixed(1)),
        offRouteKm: Number(measured.offRouteKm.toFixed(2)),
        evConnectorSummary:
          poi.powerKw || poi.connectorType
            ? [poi.powerKw ? `${poi.powerKw} kW` : null, poi.connectorType]
                .filter(Boolean)
                .join(' · ')
            : undefined,
        elevationM: poi.elevationM ?? interpolateElevationM(poi.lat, poi.lng),
        source: 'offline-poi',
      });
    }
    return sortAndDedupeCorridorPoints(collected);
  }, [useGoogleMaps, activeRoute]);

  const routePowerPoints =
    useGoogleMaps && placesCtrl ? placesCtrl.routeCorridorPoints : offlineRoutePowerPoints;

  const computeFallbackRoute = useCallback(
    async (wps: RouteWaypoint[], state: Fox350State, customTitle?: string) => {
      if (wps.length < 2) return;
      setIsRouting(true);
      try {
        const result = await planTouringRoute(wps, state, {
          forceOffline: forceOfflineMode || !isOnline || quotaExceeded || mapLoadFailed,
          title: customTitle,
        });
        setActiveRoute(result);
        if (pendingDirectNavRef.current) {
          pendingDirectNavRef.current = false;
          setIsRouteOverview(false);
          setIsCameraPausedNav(false);
          setIsClusterFullscreen(false);
          setIsNavigating(true);
          setIsSimulating(false);
        }
      } finally {
        setIsRouting(false);
      }
    },
    [forceOfflineMode, isOnline, quotaExceeded, mapLoadFailed]
  );

  const routableWaypoints = useMemo(
    () => waypoints.filter((w) => !w.isUnset),
    [waypoints]
  );

  const waypointsKey = routableWaypoints
    .map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`)
    .join('->');

  useEffect(() => {
    setSelectedRouteIndex(0);
    if (routableWaypoints.length < 2) {
      setActiveRoute(null);
      setRouteOptions([]);
      setIsRouting(false);
    }
  }, [waypointsKey, routableWaypoints.length]);

  useEffect(() => {
    if (useGoogleMaps || routableWaypoints.length < 2) return;
    computeFallbackRoute(routableWaypoints, foxState);
  }, [useGoogleMaps, routableWaypoints, foxState, computeFallbackRoute]);

  useEffect(() => {
    if (!useGoogleMaps || routableWaypoints.length < 2) return;
    setIsRouting(true);
  }, [useGoogleMaps, waypointsKey, foxState.avoidTolls, routeRequestNonce, routableWaypoints.length]);

  const { gps, requestRealGps, navMetrics, resetSimulation } = useGpsTracker({
    activeRoute,
    isNavigating,
    isSimulating,
    voiceEnabled,
  });

  const safeRangeKm = useMemo(() => estimateSafeTouringRangeKm(foxState), [foxState]);
  const maxRangeKm = useMemo(() => estimateRemainingRangeKm(foxState), [foxState]);
  const packVoltage = useMemo(() => estimatePackVoltage(foxState.socPercent), [foxState.socPercent]);

  const filteredPois = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const includeSpklu =
      showSpkluLayer || q.includes('spklu') || q.includes('cas') || q.includes('pln');
    return INDONESIA_POIS.filter((p) => {
      if (!includeSpklu && p.category === 'spklu') return false;
      const catMatch =
        activeOfflineCategory === 'all' || p.category === activeOfflineCategory;
      const textMatch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [activeOfflineCategory, searchQuery, showSpkluLayer]);

  const handleGoogleRouteComputed = useCallback(
    (route: PlannedRoute) => {
      setActiveRoute(route);
      setIsRouting(false);
      if (pendingDirectNavRef.current) {
        pendingDirectNavRef.current = false;
        requestRealGps();
        resetSimulation();
        setIsRouteOverview(false);
        setIsCameraPausedNav(false);
        setIsClusterFullscreen(false);
        setIsNavigating(true);
        setIsSimulating(false);
      }
    },
    [requestRealGps, resetSimulation]
  );

  const handleGoogleRouteFailed = useCallback(() => {
    setRouteOptions([]);
    computeFallbackRoute(routableWaypoints, foxState);
  }, [computeFallbackRoute, routableWaypoints, foxState]);

  const assignPickedPointToSlot = useCallback(
    (slotIdx: number, name: string, lat: number, lng: number, elevM?: number) => {
      setWaypoints((prev) => {
        if (slotIdx < 0 || slotIdx >= prev.length) return prev;
        const next = [...prev];
        next[slotIdx] = {
          id: `pick-${slotIdx}-${Date.now()}`,
          name,
          lat,
          lng,
          elevationM: elevM ?? interpolateElevationM(lat, lng),
          isUnset: false,
        };
        return next;
      });
      setPickingWaypointIndex(null);
      setSelectedPoi(null);
      setSelectedGooglePlace(null);
      setCustomPin(null);
      setActiveTab('route');
      setIsMapExpanded(false);
      setSheetSize('half');
    },
    []
  );

  const handleSelectPoi = (poi: PoiItem) => {
    if (pickingWaypointIndex !== null) {
      assignPickedPointToSlot(
        pickingWaypointIndex,
        poi.name,
        poi.lat,
        poi.lng,
        poi.elevationM
      );
      return;
    }
    setSelectedPoi(poi);
    setSelectedGooglePlace(null);
    setCustomPin(null);
    setActiveTab('explore');
    setIsMapExpanded(false);
    setSheetSize('half');
  };

  const handleSelectGooglePlaceResult = async (place: GooglePlaceResult) => {
    if (pickingWaypointIndex !== null) {
      assignPickedPointToSlot(
        pickingWaypointIndex,
        place.name,
        place.lat,
        place.lng,
        place.elevationM
      );
      return;
    }
    setSelectedGooglePlace(place);
    setSelectedPoi(null);
    setCustomPin(null);
    setSearchFocused(false);
    setActiveTab('explore');
    setIsMapExpanded(false);
    setSheetSize('half');

    if (useGoogleMaps && placesCtrl && (!place.reviews || place.isOpenNow === undefined)) {
      setIsLoadingPlaceDetail(true);
      const enriched = await placesCtrl.fetchPlaceById(place.id);
      if (enriched) {
        setSelectedGooglePlace(enriched);
      }
      setIsLoadingPlaceDetail(false);
    }
  };

  const handleClickMapPlaceId = async (placeId: string) => {
    if (!useGoogleMaps || !placesCtrl || isNavigating) return;
    if (pickingWaypointIndex !== null) {
      const slotIdx = pickingWaypointIndex;
      const detail = await placesCtrl.fetchPlaceById(placeId);
      if (detail) {
        assignPickedPointToSlot(
          slotIdx,
          detail.name,
          detail.lat,
          detail.lng,
          detail.elevationM
        );
      }
      return;
    }
    setIsLoadingPlaceDetail(true);
    setSelectedPoi(null);
    setCustomPin(null);
    setActiveTab('explore');
    setIsMapExpanded(false);
    setSheetSize('half');
    const detail = await placesCtrl.fetchPlaceById(placeId);
    if (detail) {
      setSelectedGooglePlace(detail);
    }
    setIsLoadingPlaceDetail(false);
  };

  const handleSelectRoutePowerPoint = async (pt: RouteCorridorPowerPoint) => {
    setSelectedRoutePowerPointId(pt.id);
    if (isNavigating) return;

    if (pt.source === 'google-places') {
      const immediate: GooglePlaceResult = {
        id: pt.id,
        name: pt.name,
        formattedAddress: pt.formattedAddress,
        lat: pt.lat,
        lng: pt.lng,
        elevationM: pt.elevationM ?? interpolateElevationM(pt.lat, pt.lng),
        primaryType:
          pt.kind === 'kantor_pln'
            ? 'electric_utility'
            : 'electric_vehicle_charging_station',
        evConnectorSummary: pt.evConnectorSummary,
        googleMapsURI: pt.googleMapsURI,
        rating: pt.rating,
        userRatingCount: pt.userRatingCount,
      };
      setSelectedGooglePlace(immediate);
      setSelectedPoi(null);
      setCustomPin(null);
      setSearchFocused(false);
      setActiveTab('explore');
      setIsMapExpanded(false);
      setSheetSize('half');

      if (useGoogleMaps && placesCtrl) {
        setIsLoadingPlaceDetail(true);
        const enriched = await placesCtrl.fetchPlaceById(pt.id);
        if (enriched) {
          setSelectedGooglePlace(enriched);
        }
        setIsLoadingPlaceDetail(false);
      }
      return;
    }

    const offlinePoi = INDONESIA_POIS.find((p) => p.id === pt.id);
    if (offlinePoi) {
      handleSelectPoi(offlinePoi);
    }
  };

  const handleMapTapPin = (lat: number, lng: number) => {
    if (isNavigating) return;
    if (pickingWaypointIndex !== null) {
      assignPickedPointToSlot(
        pickingWaypointIndex,
        `Titik Peta (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        lat,
        lng,
        interpolateElevationM(lat, lng)
      );
      return;
    }
    setSelectedPoi(null);
    setSelectedGooglePlace(null);
    setCustomPin({ lat, lng });
    setSearchFocused(false);
    setActiveTab('explore');
    setIsMapExpanded(false);
    setSheetSize('half');
  };

  const handleSearchInputChange = (value: string) => {
    setSearchQuery(value);
    if (placesCtrl) {
      placesCtrl.setInputValue(value);
    }
    if (!value.trim()) {
      setActiveChipKey(null);
      setActiveOfflineCategory('all');
      placesCtrl?.clearResults();
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchFocused(false);
    setActiveTab('explore');
    setIsMapExpanded(false);
    setSheetSize('half');

    if (useGoogleMaps && placesCtrl && searchQuery.trim()) {
      setSelectedGooglePlace(null);
      setSelectedPoi(null);
      setCustomPin(null);
      await placesCtrl.runTextSearch(searchQuery.trim());
    }
  };

  const handlePickSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!placesCtrl) return;
    const text = suggestion.placePrediction?.text?.text || '';
    if (text) setSearchQuery(text);
    setSearchFocused(false);
    setIsLoadingPlaceDetail(true);
    setActiveTab('explore');
    setIsMapExpanded(false);
    setSheetSize('half');
    const place = await placesCtrl.selectSuggestion(suggestion);
    if (place) {
      if (pickingWaypointIndex !== null) {
        assignPickedPointToSlot(
          pickingWaypointIndex,
          place.name,
          place.lat,
          place.lng,
          place.elevationM
        );
      } else {
        setSelectedGooglePlace(place);
        setSelectedPoi(null);
        setCustomPin(null);
      }
    }
    setIsLoadingPlaceDetail(false);
  };

  const handleToggleChip = async (chip: AndroidCategoryChip) => {
    setSearchFocused(false);
    if (activeChipKey === chip.key) {
      setActiveChipKey(null);
      setActiveOfflineCategory('all');
      placesCtrl?.clearResults();
      return;
    }

    setActiveChipKey(chip.key);
    setActiveOfflineCategory(chip.offlineCategory);
    setSelectedGooglePlace(null);
    setSelectedPoi(null);
    setCustomPin(null);
    setActiveTab('explore');
    setIsMapExpanded(false);
    setSheetSize('half');

    if (useGoogleMaps && placesCtrl) {
      await placesCtrl.runCategorySearch(chip.key);
    }
  };

  const handleRouteToPoint = (name: string, lat: number, lng: number, elevM?: number) => {
    const originWp: RouteWaypoint = {
      id: 'gps-origin',
      name: gps.source === 'real-gps' ? 'Lokasi GPS Saya' : 'Titik GPS Awal',
      lat: gps.lat,
      lng: gps.lng,
      elevationM: gps.altitudeM ?? interpolateElevationM(gps.lat, gps.lng),
    };
    const destWp: RouteWaypoint = {
      id: `dest-${Date.now()}`,
      name,
      lat,
      lng,
      elevationM: elevM ?? interpolateElevationM(lat, lng),
    };
    setPickingWaypointIndex(null);
    setWaypoints([originWp, destWp]);
    setActiveTab('route');
    setIsMapExpanded(false);
    setSheetSize('half');
    setSelectedPoi(null);
    setSelectedGooglePlace(null);
    setCustomPin(null);
  };

  const handleAddStopPoint = (name: string, lat: number, lng: number, elevM?: number) => {
    const newStop: RouteWaypoint = {
      id: `stop-${Date.now()}`,
      name,
      lat,
      lng,
      elevationM: elevM ?? interpolateElevationM(lat, lng),
      isUnset: false,
    };
    setWaypoints((prev) => {
      const next = [...prev];
      const unsetStopIdx = next.findIndex(
        (w, i) => i > 0 && i < next.length - 1 && w.isUnset
      );
      if (unsetStopIdx !== -1) {
        next[unsetStopIdx] = newStop;
      } else {
        next.splice(Math.max(1, next.length - 1), 0, newStop);
      }
      return next;
    });
    setPickingWaypointIndex(null);
    setActiveTab('route');
    setIsMapExpanded(false);
    setSheetSize('half');
    setSelectedPoi(null);
    setSelectedGooglePlace(null);
    setCustomPin(null);
  };

  const handleSetStartPoint = (name: string, lat: number, lng: number, elevM?: number) => {
    setWaypoints((prev) => {
      const next = [...prev];
      next[0] = {
        id: `origin-${Date.now()}`,
        name,
        lat,
        lng,
        elevationM: elevM ?? interpolateElevationM(lat, lng),
        isUnset: false,
      };
      return next;
    });
    setPickingWaypointIndex(null);
    setActiveTab('route');
    setIsMapExpanded(false);
    setSheetSize('half');
    setSelectedPoi(null);
    setSelectedGooglePlace(null);
    setCustomPin(null);
  };

  const handleStartDirectNav = (name: string, lat: number, lng: number, elevM?: number) => {
    pendingDirectNavRef.current = true;
    handleRouteToPoint(name, lat, lng, elevM);
  };

  const handleSelectCuratedRoute = (tourId: string) => {
    const tour = CURATED_TOURING_ROUTES.find((t) => t.id === tourId);
    if (!tour) return;
    const wps: RouteWaypoint[] = [];
    for (const id of tour.waypointIds) {
      const node = ROAD_NODES.find((n) => n.id === id);
      if (node) {
        wps.push({
          id: node.id,
          name: node.name,
          lat: node.lat,
          lng: node.lng,
          elevationM: node.elevationM,
        });
      }
    }
    if (wps.length >= 2) {
      setWaypoints(wps);
      setActiveTab('route');
      setSheetSize('half');
    }
  };

  const handleStartNavigation = () => {
    if (!activeRoute) return;
    requestRealGps();
    setIsRouteOverview(false);
    setIsCameraPausedNav(false);
    setIsClusterFullscreen(false);
    setIsNavigating(true);
    setIsSimulating(false);
    resetSimulation();
  };

  const handleExitNavigation = () => {
    pendingDirectNavRef.current = false;
    setIsRouteOverview(false);
    setIsCameraPausedNav(false);
    setIsNavigating(false);
    setIsSimulating(false);
    resetSimulation();
  };

  const handleDownloadRegion = async (
    region: OfflineRegionPack,
    onProgress: (pct: number, detail: string) => void
  ) => {
    const status = await downloadOfflineRegion(region, onProgress);
    setRegionStatuses((prev) => ({ ...prev, [region.id]: status }));
  };

  const handleDeleteRegion = async (regionId: string) => {
    await deleteOfflineRegion(regionId);
    setRegionStatuses((prev) => {
      const next = { ...prev };
      delete next[regionId];
      return next;
    });
  };

  const handleSaveRouteOffline = async (route: PlannedRoute) => {
    await saveRouteOffline(route);
    setSavedRoutes(await getSavedRoutesOffline());
  };

  const handleDeleteSavedRoute = async (id: string) => {
    await deleteSavedRouteOffline(id);
    setSavedRoutes(await getSavedRoutesOffline());
  };

  const handleLoadSavedRoute = (route: PlannedRoute) => {
    setWaypoints(route.waypoints);
    setActiveRoute(route);
    setActiveTab('route');
    setIsMapExpanded(false);
    setSheetSize('half');
  };

  const googleSuggestions = useGoogleMaps && placesCtrl ? placesCtrl.suggestions : [];
  const googleResults = useGoogleMaps && placesCtrl ? placesCtrl.searchResults : [];

  const renderAutocompleteDropdown = () => {
    if (!searchFocused || !useGoogleMaps || !placesCtrl) return null;
    if (!placesCtrl.isSuggesting && googleSuggestions.length === 0) return null;

    return (
      <div className="mt-1.5 rounded-2xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-700/90 shadow-2xl overflow-hidden max-h-72 overflow-y-auto z-40">
        {placesCtrl.isSuggesting && (
          <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1A73E8]" />
            Mencari di Google Maps...
          </div>
        )}
        {googleSuggestions.map((s, idx) => {
          const pred = s.placePrediction;
          if (!pred) return null;
          const mainText = pred.mainText?.text || pred.text?.text || '';
          const secondaryText = pred.secondaryText?.text || '';
          return (
            <button
              key={pred.placeId || idx}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handlePickSuggestion(s);
              }}
              className="w-full min-h-[52px] px-3.5 py-2.5 flex items-start gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 border-b last:border-b-0 border-slate-100 dark:border-slate-800 transition-colors"
            >
              <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                <MapPin className="w-4 h-4 text-[#1A73E8]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {mainText}
                </div>
                {secondaryText && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {secondaryText}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  const renderTabContent = () => {
    if (activeTab === 'route') {
      return (
        <TouringPlannerPanel
          foxState={foxState}
          onChangeFoxState={setFoxState}
          waypoints={waypoints}
          onChangeWaypoints={setWaypoints}
          activeRoute={activeRoute}
          routeOptions={useGoogleMaps ? routeOptions : []}
          selectedRouteIndex={selectedRouteIndex}
          onSelectRouteOption={setSelectedRouteIndex}
          isRouting={isRouting}
          onRecalculateRoute={() => {
            if (routableWaypoints.length < 2) return;
            if (useGoogleMaps) {
              setRouteRequestNonce((n) => n + 1);
            } else {
              computeFallbackRoute(routableWaypoints, foxState);
            }
          }}
          onSelectCuratedRoute={handleSelectCuratedRoute}
          onSaveOffline={handleSaveRouteOffline}
          onStartNavigation={handleStartNavigation}
          gpsLat={gps.lat}
          gpsLng={gps.lng}
          pickingWaypointIndex={pickingWaypointIndex}
          onTogglePickOnMap={(slotIdx) => {
            setPickingWaypointIndex(slotIdx);
            if (slotIdx !== null && !isHeadUnitSplit) {
              setSheetSize('peek');
            }
          }}
          onSearchPlaces={
            useGoogleMaps && placesCtrl ? placesCtrl.quickTextSearch : undefined
          }
          slotSuggestions={useGoogleMaps && placesCtrl ? placesCtrl.slotSuggestions : []}
          isSlotSuggesting={useGoogleMaps && placesCtrl ? placesCtrl.isSlotSuggesting : false}
          slotSearchError={useGoogleMaps && placesCtrl ? placesCtrl.slotPlacesError : null}
          onSlotQueryChange={
            useGoogleMaps && placesCtrl ? placesCtrl.setSlotInputValue : undefined
          }
          onSelectSlotSuggestion={
            useGoogleMaps && placesCtrl ? placesCtrl.selectSlotSuggestion : undefined
          }
          onClearSlotSearch={
            useGoogleMaps && placesCtrl ? placesCtrl.clearSlotAutocomplete : undefined
          }
          routePowerPoints={routePowerPoints}
          isLoadingRoutePower={useGoogleMaps && placesCtrl ? placesCtrl.isLoadingRoutePower : false}
          showRoutePowerPoints={showRoutePowerPoints}
          onToggleShowRoutePowerPoints={() => setShowRoutePowerPoints((v) => !v)}
          onFocusRoutePowerPoint={handleSelectRoutePowerPoint}
        />
      );
    }

    if (activeTab === 'speedo') {
      return (
        <SpeedometerCockpitPanel
          foxState={foxState}
          onChangeFoxState={setFoxState}
          gps={gps}
          activeRoute={activeRoute}
          isNavigating={isNavigating}
          isSimulating={isSimulating}
          coveredKm={navMetrics?.coveredKm ?? 0}
          remainingKm={navMetrics?.remainingKm}
          nextInstructionText={navMetrics?.nextInstruction?.instruction}
          onStartSimulationOnRoute={() => {
            if (!activeRoute) return;
            resetSimulation();
            setIsRouteOverview(false);
            setIsCameraPausedNav(false);
            setIsClusterFullscreen(false);
            setIsNavigating(true);
            setIsSimulating(true);
          }}
          onStopSimulation={() => setIsSimulating(false)}
          isFullscreenCluster={false}
          onToggleFullscreenCluster={() => setIsClusterFullscreen(true)}
        />
      );
    }

    if (activeTab === 'battery') {
      return <BatteryMonitorPanel foxState={foxState} onChange={setFoxState} />;
    }

    if (activeTab === 'offline') {
      return (
        <OfflineManagerPanel
          isOnline={isOnline}
          forceOfflineMode={forceOfflineMode}
          onToggleForceOffline={setForceOfflineMode}
          regionStatuses={regionStatuses}
          onDownloadRegion={handleDownloadRegion}
          onDeleteRegion={handleDeleteRegion}
          savedRoutes={savedRoutes}
          onLoadSavedRoute={handleLoadSavedRoute}
          onDeleteSavedRoute={handleDeleteSavedRoute}
        />
      );
    }

    return (
      <div className="space-y-4">
        {isLoadingPlaceDetail && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-[#1A73E8]" />
            <span>Memuat foto, ulasan, &amp; info Google Maps...</span>
          </div>
        )}

        {selectedGooglePlace && !isLoadingPlaceDetail && (
          <PlaceDetailSheet
            place={selectedGooglePlace}
            gpsLat={gps.lat}
            gpsLng={gps.lng}
            onClose={() => setSelectedGooglePlace(null)}
            onRouteTo={handleRouteToPoint}
            onAddStop={handleAddStopPoint}
            onSetAsStart={handleSetStartPoint}
            onStartDirectNav={handleStartDirectNav}
            onOpenStreetView={(lat, lng, title) =>
              setStreetViewTarget({ lat, lng, title })
            }
          />
        )}

        {selectedPoi && !selectedGooglePlace && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  {selectedPoi.category === 'spklu'
                    ? 'SPKLU & Pengisian EV'
                    : selectedPoi.category === 'touring'
                      ? 'Destinasi Touring'
                      : selectedPoi.category === 'bengkel_ev'
                        ? 'Bengkel Resmi EV'
                        : selectedPoi.category === 'rest_area'
                          ? 'Rest Area Rider'
                          : 'Kota Utama'}
                  {' · '}
                  {selectedPoi.elevationM} mdpl
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  {selectedPoi.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {selectedPoi.address}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPoi(null)}
                aria-label="Tutup detail lokasi"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-1">
              <span>
                Jarak lurus {haversineKm(gps.lat, gps.lng, selectedPoi.lat, selectedPoi.lng).toFixed(1)} km
              </span>
              {selectedPoi.powerKw && <span>Daya {selectedPoi.powerKw} kW</span>}
              {selectedPoi.connectorType && <span>{selectedPoi.connectorType}</span>}
            </div>

            {selectedPoi.notes && (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {selectedPoi.notes}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleRouteToPoint(
                    selectedPoi.name,
                    selectedPoi.lat,
                    selectedPoi.lng,
                    selectedPoi.elevationM
                  )
                }
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Navigation className="w-4 h-4" />
                Rute
              </button>

              <button
                type="button"
                onClick={() =>
                  handleAddStopPoint(
                    selectedPoi.name,
                    selectedPoi.lat,
                    selectedPoi.lng,
                    selectedPoi.elevationM
                  )
                }
                className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Persinggahan
              </button>

              <button
                type="button"
                onClick={() =>
                  handleSetStartPoint(
                    selectedPoi.name,
                    selectedPoi.lat,
                    selectedPoi.lng,
                    selectedPoi.elevationM
                  )
                }
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Flag className="w-3.5 h-3.5 text-[#1A73E8]" />
                Awal
              </button>

              <button
                type="button"
                onClick={() =>
                  handleStartDirectNav(
                    selectedPoi.name,
                    selectedPoi.lat,
                    selectedPoi.lng,
                    selectedPoi.elevationM
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                Mulai
              </button>

              {useGoogleMaps && (
                <button
                  type="button"
                  onClick={() =>
                    setStreetViewTarget({
                      lat: selectedPoi.lat,
                      lng: selectedPoi.lng,
                      title: selectedPoi.name,
                    })
                  }
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Eye className="w-4 h-4 text-[#1A73E8]" />
                  Street View
                </button>
              )}
            </div>
          </div>
        )}

        {customPin && !selectedPoi && !selectedGooglePlace && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pin Peta Terpilih
                </h3>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  {customPin.lat.toFixed(5)}, {customPin.lng.toFixed(5)} ·{' '}
                  {interpolateElevationM(customPin.lat, customPin.lng)} mdpl
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomPin(null)}
                aria-label="Hapus pin"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleRouteToPoint(
                    `Titik (${customPin.lat.toFixed(3)}, ${customPin.lng.toFixed(3)})`,
                    customPin.lat,
                    customPin.lng
                  )
                }
                className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Navigation className="w-4 h-4" />
                Rute ke Sini
              </button>
              <button
                type="button"
                onClick={() =>
                  handleAddStopPoint(
                    `Singgahan (${customPin.lat.toFixed(3)}, ${customPin.lng.toFixed(3)})`,
                    customPin.lat,
                    customPin.lng
                  )
                }
                className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Persinggahan
              </button>
              <button
                type="button"
                onClick={() =>
                  handleSetStartPoint(
                    `Awal (${customPin.lat.toFixed(3)}, ${customPin.lng.toFixed(3)})`,
                    customPin.lat,
                    customPin.lng
                  )
                }
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Flag className="w-3.5 h-3.5 text-[#1A73E8]" />
                Awal
              </button>
              {useGoogleMaps && (
                <button
                  type="button"
                  onClick={() =>
                    setStreetViewTarget({
                      lat: customPin.lat,
                      lng: customPin.lng,
                      title: `Pin (${customPin.lat.toFixed(4)}, ${customPin.lng.toFixed(4)})`,
                    })
                  }
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Eye className="w-4 h-4 text-[#1A73E8]" />
                  Street View
                </button>
              )}
            </div>
          </div>
        )}

        {useGoogleMaps && placesCtrl?.placesError && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            {placesCtrl.placesError}
          </div>
        )}

        {useGoogleMaps && placesCtrl?.isSearching && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-[#1A73E8]" />
            <span>Mencari lokasi Google Maps terdekat...</span>
          </div>
        )}

        {useGoogleMaps && googleResults.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Hasil Google Maps ({googleResults.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveChipKey(null);
                  placesCtrl?.clearResults();
                }}
                className="text-[11px] font-medium text-[#1A73E8] dark:text-blue-400 hover:underline"
              >
                Bersihkan
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {googleResults.map((place) => {
                const dist = haversineKm(gps.lat, gps.lng, place.lat, place.lng);
                return (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => handleSelectGooglePlaceResult(place)}
                    className="w-full min-h-[68px] px-3.5 py-3 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    {place.photoUrl ? (
                      <img
                        src={place.photoUrl}
                        alt={place.name}
                        referrerPolicy="no-referrer"
                        className="w-14 h-14 rounded-xl object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#1A73E8] flex items-center justify-center shrink-0">
                        <MapPin className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {place.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {typeof place.rating === 'number' && (
                          <span className="inline-flex items-center gap-0.5 font-semibold text-slate-800 dark:text-slate-200">
                            {place.rating.toFixed(1)}
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            {place.userRatingCount != null && `(${place.userRatingCount})`}
                          </span>
                        )}
                        {place.primaryType && (
                          <span className="truncate">· {place.primaryType}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {place.formattedAddress}
                      </div>
                      {place.evConnectorSummary && (
                        <div className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 mt-0.5">
                          ⚡ {place.evConnectorSummary}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                        {dist.toFixed(1)} km
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(searchQuery.trim().length > 0 || activeChipKey !== null || showSpkluLayer) ? (
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Lokasi Terdekat ({filteredPois.length})
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Ketuk peta untuk pin
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {filteredPois.map((poi) => {
                const dist = haversineKm(gps.lat, gps.lng, poi.lat, poi.lng);
                return (
                  <button
                    key={poi.id}
                    type="button"
                    onClick={() => handleSelectPoi(poi)}
                    className="w-full min-h-[60px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                          poi.category === 'spklu'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
                            : poi.category === 'touring'
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-400'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400'
                        }`}
                      >
                        {poi.category === 'spklu' ? (
                          <Zap className="w-4 h-4" />
                        ) : poi.category === 'touring' ? (
                          <Compass className="w-4 h-4" />
                        ) : (
                          <MapPin className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {poi.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {poi.city} · {poi.elevationM} mdpl
                          {poi.powerKw ? ` · ${poi.powerKw} kW` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                        {dist.toFixed(0)} km
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {activeRoute && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Rute Siap Navigasi
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {activeRoute.title}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-0.5">
                      {activeRoute.totalDistanceKm} km · {activeRoute.estimatedDurationMin} mnt · Tiba{' '}
                      {activeRoute.arrivalSocPercent}%
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('route')}
                    className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-1.5"
                  >
                    <RouteIcon className="w-4 h-4 text-[#1A73E8]" />
                    Atur Rute
                  </button>
                  <button
                    type="button"
                    onClick={handleStartNavigation}
                    className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Mulai
                  </button>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Rute Touring Tersimpan
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ketuk peta untuk pin
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                {CURATED_TOURING_ROUTES.slice(0, 4).map((tour) => (
                  <button
                    key={tour.id}
                    type="button"
                    onClick={() => handleSelectCuratedRoute(tour.id)}
                    className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#1A73E8] flex items-center justify-center shrink-0">
                        <Compass className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {tour.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {tour.difficulty} · {tour.highlight}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300 shrink-0">
                      {tour.waypointIds.length} titik
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const sheetHeightClass =
    sheetSize === 'peek'
      ? 'h-[138px]'
      : sheetSize === 'half'
        ? 'h-[54dvh]'
        : 'h-[82dvh]';

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-slate-200 dark:bg-[#05080F] flex flex-col safe-area-shell">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Main Car Head Unit Split Bezel (Portrait bottom-sheet vs Landscape split head unit) */}
      <div
        className={`flex-1 min-h-0 flex overflow-hidden ${
          isHeadUnitSplit ? 'flex-row' : 'flex-col'
        } ${
          isNavigating
            ? ''
            : isHeadUnitSplit
              ? isCompactLandscape
                ? 'p-1.5 gap-1.5'
                : 'p-2 gap-2'
              : ''
        }`}
      >
        {/* Left Permanent Automotive Dock (Landscape Head Unit; hidden during full-screen driving mode) */}
        {!isNavigating && isHeadUnitSplit && (
          <HeadUnitDock
            activeTab={activeTab}
            onSelectTab={(tab) => {
              setActiveTab(tab);
              setIsMapExpanded(false);
              setIsClusterFullscreen(false);
            }}
            isMapExpanded={isMapExpanded}
            onToggleMapExpanded={() => {
              setIsClusterFullscreen(false);
              setIsMapExpanded((v) => !v);
            }}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((v) => !v)}
            voiceEnabled={voiceEnabled}
            onToggleVoice={() => setVoiceEnabled((v) => !v)}
            isOnline={isOnline}
            forceOfflineMode={forceOfflineMode}
            socPercent={foxState.socPercent}
            compactLandscape={isCompactLandscape}
          />
        )}

        {isClusterFullscreen && !isNavigating && isHeadUnitSplit ? (
          <main className="flex flex-1 min-w-0 min-h-0 overflow-hidden rounded-2xl border border-slate-300/80 dark:border-slate-800/90 shadow-lg">
            <SpeedometerCockpitPanel
              foxState={foxState}
              onChangeFoxState={setFoxState}
              gps={gps}
              activeRoute={activeRoute}
              isNavigating={isNavigating}
              isSimulating={isSimulating}
              coveredKm={navMetrics?.coveredKm ?? 0}
              remainingKm={navMetrics?.remainingKm}
              nextInstructionText={navMetrics?.nextInstruction?.instruction}
              onStartSimulationOnRoute={() => {
                if (!activeRoute) return;
                resetSimulation();
                setIsRouteOverview(false);
                setIsCameraPausedNav(false);
                setIsClusterFullscreen(false);
                setIsNavigating(true);
                setIsSimulating(true);
              }}
              onStopSimulation={() => setIsSimulating(false)}
              isFullscreenCluster={true}
              onToggleFullscreenCluster={() => setIsClusterFullscreen(false)}
            />
          </main>
        ) : (
        <main
          className={`relative flex-1 min-w-0 min-h-0 overflow-hidden ${
            isNavigating || !isHeadUnitSplit
              ? ''
              : 'rounded-2xl border border-slate-300/80 dark:border-slate-800/90 shadow-lg'
          }`}
        >
          {useGoogleMaps ? (
            <GoogleMapView
              darkMode={darkMode}
              mapTypeId={mapTypeId}
              showTrafficLayer={showTrafficLayer}
              showBatteryHalo={showBatteryHalo}
              showChargingPins={showSpkluLayer}
              safeRangeKm={safeRangeKm}
              maxRangeKm={maxRangeKm}
              gps={gps}
              isNavigating={isNavigating}
              isRouteOverview={isRouteOverview}
              onUserMapDragWhileNav={() => setIsCameraPausedNav(true)}
              tiltMode={tiltMode}
              recenterSignal={recenterSignal}
              foxState={foxState}
              waypoints={routableWaypoints}
              routeRequestNonce={routeRequestNonce}
              activeRoute={activeRoute}
              selectedRouteIndex={selectedRouteIndex}
              onSelectRouteIndex={setSelectedRouteIndex}
              onGoogleRouteOptions={(routes, idx) => {
                setRouteOptions(routes);
                setSelectedRouteIndex(idx);
              }}
              onGoogleRouteComputed={handleGoogleRouteComputed}
              onGoogleRouteFailed={handleGoogleRouteFailed}
              googlePlaces={googleResults}
              selectedGooglePlace={selectedGooglePlace}
              onSelectGooglePlaceResult={handleSelectGooglePlaceResult}
              onClickMapPlaceId={handleClickMapPlaceId}
              curatedPois={filteredPois}
              selectedCuratedPoi={selectedPoi}
              onSelectCuratedPoi={handleSelectPoi}
              customPin={customPin}
              onMapTapPin={handleMapTapPin}
              onViewportCenterChange={onViewportCenterChange}
              routePowerPoints={routePowerPoints}
              showRoutePowerPoints={showRoutePowerPoints}
              selectedRoutePowerPointId={selectedRoutePowerPointId}
              onSelectRoutePowerPoint={handleSelectRoutePowerPoint}
            />
          ) : (
            <VectorMapCanvas
              darkMode={darkMode}
              isOnline={isOnline}
              forceOfflineMode={forceOfflineMode}
              pois={filteredPois}
              selectedPoi={selectedPoi}
              onSelectPoi={handleSelectPoi}
              onMapTapPin={handleMapTapPin}
              activeRoute={activeRoute}
              gps={gps}
              isNavigating={isNavigating}
              showBatteryHalo={showBatteryHalo}
              showPoiLayer={showSpkluLayer || Boolean(searchQuery.trim() || activeChipKey)}
              safeRangeKm={safeRangeKm}
              maxRangeKm={maxRangeKm}
              recenterSignal={recenterSignal}
              tiltMode={tiltMode}
              customPin={customPin}
              routePowerPoints={routePowerPoints}
              showRoutePowerPoints={showRoutePowerPoints}
              onSelectRoutePowerPoint={handleSelectRoutePowerPoint}
            />
          )}

          {/* Live Turn-by-Turn Google Maps Driving Mode HUD */}
          {isNavigating && activeRoute && (
            <NavigationHud
              route={activeRoute}
              gps={gps}
              foxSocPercent={foxState.socPercent}
              navMetrics={navMetrics}
              isSimulating={isSimulating}
              onToggleSimulation={() => setIsSimulating((v) => !v)}
              voiceEnabled={voiceEnabled}
              onToggleVoice={() => setVoiceEnabled((v) => !v)}
              isRouteOverview={isRouteOverview}
              onToggleRouteOverview={() => {
                setIsRouteOverview((v) => !v);
                setIsCameraPausedNav(false);
              }}
              isCameraPaused={isCameraPausedNav}
              onRecenter={() => {
                setIsRouteOverview(false);
                setIsCameraPausedNav(false);
                setRecenterSignal((s) => s + 1);
              }}
              onExitNavigation={handleExitNavigation}
              compactLandscape={isCompactLandscape}
            />
          )}

          {/* Floating Map Pick Banner when user is picking a route origin/stop/destination directly on the map */}
          {!isNavigating && pickingWaypointIndex !== null && (
            <div
              className={`absolute top-28 left-3 z-30 rounded-2xl bg-amber-500 text-white shadow-2xl px-4 py-2.5 flex items-center justify-between gap-3 ${
                isHeadUnitSplit
                  ? isCompactLandscape
                    ? 'right-auto w-[300px]'
                    : 'right-auto w-[380px] lg:w-[420px]'
                  : 'right-16'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Crosshair className="w-4 h-4 shrink-0" />
                <span className="text-xs font-semibold leading-snug">
                  Ketuk titik atau tempat di peta untuk{' '}
                  {pickingWaypointIndex === 0
                    ? 'Titik Awal (A)'
                    : pickingWaypointIndex === waypoints.length - 1
                      ? 'Tujuan Akhir (B)'
                      : `Persinggahan ${pickingWaypointIndex}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPickingWaypointIndex(null)}
                className="min-h-[32px] px-2.5 rounded-lg bg-white/20 hover:bg-white/30 text-xs font-bold shrink-0"
              >
                Batal
              </button>
            </div>
          )}

          {/* Floating Map Search Bar & Category Chips (Hidden during active turn-by-turn nav) */}
          {!isNavigating && (
            <div
              className={`absolute top-3 left-3 z-20 space-y-2 pointer-events-none ${
                isHeadUnitSplit
                  ? isCompactLandscape
                    ? 'right-auto w-[300px] sm:w-[340px]'
                    : 'right-auto w-[360px] lg:w-[440px]'
                  : 'right-16'
              }`}
            >
              <div className="pointer-events-auto relative">
                <form
                  onSubmit={handleSearchSubmit}
                  className="flex items-center gap-2 rounded-full bg-white/95 dark:bg-[#0F1623]/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/80 shadow-xl px-4 py-1.5"
                >
                  <Search className="w-4 h-4 text-[#1A73E8] shrink-0" />
                  <input
                    type="search"
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                    onChange={(e) => {
                      handleSearchInputChange(e.target.value);
                      setActiveTab('explore');
                    }}
                    placeholder="Telusuri di sini..."
                    className="flex-1 min-h-[40px] bg-transparent text-xs md:text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => handleSearchInputChange('')}
                      aria-label="Hapus kata kunci"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  {!useGoogleMaps && (
                    <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 inline-flex items-center gap-1 shrink-0">
                      <WifiOff className="w-3.5 h-3.5" />
                      Offline
                    </span>
                  )}
                </form>
                {renderAutocompleteDropdown()}
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {ANDROID_CATEGORY_CHIPS.map((chip) => {
                  const active = activeChipKey === chip.key;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => handleToggleChip(chip)}
                      className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 shadow-sm border transition-colors ${
                        active
                          ? 'bg-[#1A73E8] text-white border-[#1A73E8]'
                          : 'bg-white/95 dark:bg-[#0F1623]/90 text-slate-700 dark:text-slate-200 border-slate-200/90 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Right Floating Head Unit Map Controls (Hidden during active Google Maps driving mode) */}
          {!isNavigating && (
          <div className="absolute right-3 top-3 z-20 flex flex-col items-end gap-2">
            <div className="relative flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setLayersMenuOpen((v) => !v)}
                title="Jenis & Detail Peta"
                aria-label="Buka pilihan lapisan peta"
                className={`min-h-[46px] min-w-[46px] rounded-full backdrop-blur-md border shadow-xl flex items-center justify-center transition-colors ${
                  layersMenuOpen
                    ? 'bg-[#1A73E8] text-white border-[#1A73E8]'
                    : 'bg-white/95 dark:bg-[#0F1623]/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                }`}
              >
                <Layers className="w-5 h-5" />
              </button>

              {layersMenuOpen && (
                <div className="absolute right-14 top-0 w-64 rounded-2xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-700/90 shadow-2xl p-3.5 space-y-3 z-30">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Jenis Peta
                    </span>
                    <button
                      type="button"
                      onClick={() => setLayersMenuOpen(false)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                      aria-label="Tutup menu lapisan"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {useGoogleMaps ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      {MAP_TYPE_OPTIONS.map((opt) => {
                        const active = mapTypeId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setMapTypeId(opt.id)}
                            className={`min-h-[38px] px-2.5 rounded-xl text-xs font-medium border flex items-center justify-between transition-colors ${
                              active
                                ? 'bg-[#E8F0FE] text-[#1A73E8] border-[#1A73E8] dark:bg-blue-950/70 dark:text-blue-300'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active && <Check className="w-3.5 h-3.5" />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Sedang menggunakan Peta Vektor Offline.
                    </p>
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-white mb-1">
                      Detail Peta
                    </div>

                    {useGoogleMaps && (
                      <button
                        type="button"
                        onClick={() => setShowTrafficLayer((v) => !v)}
                        className="w-full min-h-[38px] px-2.5 rounded-xl flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <span className="inline-flex items-center gap-2">
                          <TrafficCone className="w-4 h-4 text-amber-500" />
                          Lalu Lintas Live
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            showTrafficLayer ? 'text-[#1A73E8]' : 'text-slate-400'
                          }`}
                        >
                          {showTrafficLayer ? 'Aktif' : 'Mati'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowBatteryHalo((v) => !v)}
                      className="w-full min-h-[38px] px-2.5 rounded-xl flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Zap className="w-4 h-4 text-emerald-500" />
                        Radius Baterai Fox 350
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          showBatteryHalo ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {showBatteryHalo ? 'Aktif' : 'Mati'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowSpkluLayer((v) => !v)}
                      className="w-full min-h-[38px] px-2.5 rounded-xl flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span className="inline-flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-emerald-500" />
                        Titik Cas EV di Peta
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          showSpkluLayer ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {showSpkluLayer ? 'Aktif' : 'Mati'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDarkMode((v) => !v)}
                      className="w-full min-h-[38px] px-2.5 rounded-xl flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span className="inline-flex items-center gap-2">
                        {darkMode ? (
                          <Sun className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Moon className="w-4 h-4 text-slate-500" />
                        )}
                        Mode Malam Head Unit
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          darkMode ? 'text-[#1A73E8]' : 'text-slate-400'
                        }`}
                      >
                        {darkMode ? 'Malam' : 'Siang'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setForceOfflineMode((v) => !v)}
                      className="w-full min-h-[38px] px-2.5 rounded-xl flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span className="inline-flex items-center gap-2">
                        <WifiOff className="w-4 h-4 text-slate-500" />
                        Paksa Peta Offline
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          forceOfflineMode ? 'text-amber-600' : 'text-slate-400'
                        }`}
                      >
                        {forceOfflineMode ? 'Aktif' : 'Mati'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  requestRealGps();
                  setRecenterSignal((s) => s + 1);
                }}
                title="Pusatkan ke GPS Saya"
                aria-label="Pusatkan peta ke lokasi GPS"
                className="min-h-[46px] min-w-[46px] rounded-full bg-white/95 dark:bg-[#0F1623]/95 backdrop-blur-md border border-slate-200 dark:border-slate-700/80 shadow-xl flex items-center justify-center text-[#1A73E8] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Crosshair className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => setTiltMode((v) => !v)}
                title="Sudut Peta 3D"
                aria-label="Ubah tampilan peta 2D atau 3D"
                className={`min-h-[46px] min-w-[46px] rounded-full backdrop-blur-md border shadow-xl flex items-center justify-center text-xs font-bold transition-colors ${
                  tiltMode
                    ? 'bg-[#1A73E8] text-white border-[#1A73E8]'
                    : 'bg-white/95 dark:bg-[#0F1623]/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                }`}
              >
                3D
              </button>

              {isHeadUnitSplit && (
                <button
                  type="button"
                  onClick={() => setIsMapExpanded((v) => !v)}
                  title={isMapExpanded ? 'Kembali ke Split Dashboard' : 'Perluas Peta Head Unit'}
                  aria-label={isMapExpanded ? 'Tampilkan panel dashboard' : 'Perluas peta layar penuh'}
                  className={`flex min-h-[46px] min-w-[46px] rounded-full backdrop-blur-md border shadow-xl items-center justify-center transition-colors ${
                    isMapExpanded
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white/95 dark:bg-[#0F1623]/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  {isMapExpanded ? (
                    <Columns2 className="w-5 h-5" />
                  ) : (
                    <Maximize2 className="w-5 h-5" />
                  )}
                </button>
              )}
            </div>
          </div>
          )}

          {/* Mini Cockpit Speedometer Strip when Map is Expanded Fullscreen (Landscape) */}
          {isHeadUnitSplit && isMapExpanded && !isNavigating && (
            <div className="flex absolute bottom-4 left-4 z-20 items-center gap-3 rounded-2xl bg-white/95 dark:bg-[#0F1623]/95 backdrop-blur-md border border-slate-200 dark:border-slate-700/80 shadow-2xl px-3.5 py-2">
              <SpeedometerGauge
                speedKmh={gps.speedKmh}
                rideMode={foxState.rideMode}
                powerKw={estimateInstantPowerKw(gps.speedKmh, foxState, false)}
                isNavigating={isNavigating}
                size="compact"
                onClick={() => {
                  setIsMapExpanded(false);
                  setActiveTab('speedo');
                }}
              />
              <div className="h-12 w-px bg-slate-200 dark:bg-slate-800" />
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Fox 350 · {packVoltage}V
                </div>
                <div className="text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {foxState.socPercent}% · Aman {Math.round(safeRangeKm)} km
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMapExpanded(false)}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Columns2 className="w-3.5 h-3.5" />
                Dashboard
              </button>
            </div>
          )}

          {/* Portrait Mobile / Tablet Bottom Expandable Sheet + Dock */}
          {!isNavigating && !isHeadUnitSplit && (
            <div className="absolute bottom-0 left-0 right-0 z-20 flex flex-col">
              <div
                className={`${sheetHeightClass} transition-[height] duration-200 ease-out rounded-t-3xl bg-white/95 dark:bg-[#0F1623]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden`}
              >
                <button
                  type="button"
                  aria-label="Ubah tinggi panel bawah"
                  onClick={() =>
                    setSheetSize((s) =>
                      s === 'peek' ? 'half' : s === 'half' ? 'full' : 'peek'
                    )
                  }
                  className="w-full pt-2.5 pb-1 flex flex-col items-center shrink-0"
                >
                  <span className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
                </button>

                {/* Mobile Compact Telemetry Strip */}
                <div className="px-4 pb-2 flex items-center justify-between text-xs border-b border-slate-100 dark:border-slate-800/80 shrink-0">
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {gps.speedKmh} km/j · {foxState.socPercent}% ({Math.round(safeRangeKm)} km)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeRoute) handleStartNavigation();
                      else {
                        setActiveTab('route');
                        setSheetSize('half');
                      }
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#1A73E8] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <Navigation className="w-3 h-3" />
                    {activeRoute ? 'Mulai' : 'Rute'}
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto px-4 py-3">{renderTabContent()}</div>
              </div>

              <nav
                aria-label="Navigasi Utama"
                className="min-h-15 bg-white dark:bg-[#0B111C] border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center px-1 shrink-0 safe-area-bottom"
              >
                {(
                  [
                    { id: 'explore', label: 'Peta', icon: MapIcon },
                    { id: 'route', label: 'Rute', icon: RouteIcon },
                    { id: 'speedo', label: 'Speedo', icon: Gauge },
                    { id: 'battery', label: 'Fox 350', icon: Battery },
                    { id: 'offline', label: 'Offline', icon: HardDriveDownload },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setActiveTab(id);
                        if (sheetSize === 'peek') setSheetSize('half');
                      }}
                      className={`min-h-[46px] flex flex-col items-center justify-center text-[11px] font-medium transition-colors ${
                        active
                          ? 'text-[#1A73E8] dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      <span className="mt-0.5 leading-none">{label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          )}
        </main>
        )}

        {/* Right Split Head Unit Dashboard Column (Landscape head unit view; hidden in full-screen driving mode) */}
        {!isMapExpanded && !isClusterFullscreen && !isNavigating && isHeadUnitSplit && (
          <section
            aria-label="Panel Head Unit FoxRoute"
            className={`flex flex-col shrink-0 min-h-0 ${
              isCompactLandscape
                ? 'w-[290px] sm:w-[320px] lg:w-[390px] gap-1.5'
                : 'w-[360px] lg:w-[410px] xl:w-[430px] gap-2'
            }`}
          >
            {/* Top Tile: Fox 350 Live Instrument Cluster */}
            <HeadUnitClusterTile
              foxState={foxState}
              onChangeFoxState={setFoxState}
              gps={gps}
              isNavigating={isNavigating}
              onOpenBatteryTab={() => setActiveTab('battery')}
              onOpenSpeedoTab={() => {
                setActiveTab('speedo');
                setIsMapExpanded(false);
              }}
              compactLandscape={isCompactLandscape}
            />

            {/* Bottom Tile: Active Head Unit Context Card */}
            <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800/90 flex flex-col overflow-hidden shadow-sm">
              <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {TAB_TITLES[activeTab]}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {useGoogleMaps ? 'Google Maps Live' : 'Peta Vektor Offline'}
                    {activeRoute ? ` · ${activeRoute.totalDistanceKm} km` : ''}
                  </p>
                </div>

                {activeTab !== 'route' && activeRoute && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('route')}
                    className="min-h-[36px] px-3 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    Rute Aktif
                  </button>
                )}

                {activeTab === 'route' && activeRoute && !isNavigating && (
                  <button
                    type="button"
                    onClick={handleStartNavigation}
                    className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Mulai
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3.5">{renderTabContent()}</div>
            </div>
          </section>
        )}
      </div>

      {streetViewTarget && useGoogleMaps && (
        <StreetViewModal
          lat={streetViewTarget.lat}
          lng={streetViewTarget.lng}
          title={streetViewTarget.title}
          onClose={() => setStreetViewTarget(null)}
        />
      )}
    </div>
  );
}
