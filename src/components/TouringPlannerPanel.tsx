import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Route as RouteIcon,
  Search,
  ShieldCheck,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import {
  CURATED_TOURING_ROUTES,
  INDONESIA_POIS,
  ROAD_NODES,
} from '../data/indonesiaTouringData';
import {
  Fox350State,
  GooglePlaceResult,
  PlannedRoute,
  PoiItem,
  RouteCorridorPowerPoint,
  RouteWaypoint,
} from '../types/navigation';
import { ElevationBatteryChart } from './ElevationBatteryChart';

interface TouringPlannerPanelProps {
  foxState: Fox350State;
  onChangeFoxState: (updater: (prev: Fox350State) => Fox350State) => void;
  waypoints: RouteWaypoint[];
  onChangeWaypoints: (wps: RouteWaypoint[]) => void;
  activeRoute: PlannedRoute | null;
  routeOptions?: PlannedRoute[];
  selectedRouteIndex?: number;
  onSelectRouteOption?: (idx: number) => void;
  isRouting: boolean;
  onRecalculateRoute: () => void;
  onSelectCuratedRoute: (routeId: string) => void;
  onSaveOffline: (route: PlannedRoute) => Promise<void>;
  onStartNavigation: () => void;
  gpsLat: number;
  gpsLng: number;
  pickingWaypointIndex: number | null;
  onTogglePickOnMap: (slotIndex: number | null) => void;
  onSearchPlaces?: (query: string) => Promise<GooglePlaceResult[]>;
  slotSuggestions?: google.maps.places.AutocompleteSuggestion[];
  isSlotSuggesting?: boolean;
  slotSearchError?: string | null;
  onSlotQueryChange?: (query: string) => void;
  onSelectSlotSuggestion?: (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => Promise<GooglePlaceResult | null>;
  onClearSlotSearch?: () => void;
  routePowerPoints?: RouteCorridorPowerPoint[];
  isLoadingRoutePower?: boolean;
  showRoutePowerPoints?: boolean;
  onToggleShowRoutePowerPoints?: () => void;
  onFocusRoutePowerPoint?: (pt: RouteCorridorPowerPoint) => void;
}

export const TouringPlannerPanel: React.FC<TouringPlannerPanelProps> = ({
  foxState,
  onChangeFoxState,
  waypoints,
  onChangeWaypoints,
  activeRoute,
  routeOptions = [],
  selectedRouteIndex = 0,
  onSelectRouteOption,
  isRouting,
  onRecalculateRoute,
  onSelectCuratedRoute,
  onSaveOffline,
  onStartNavigation,
  gpsLat,
  gpsLng,
  pickingWaypointIndex,
  onTogglePickOnMap,
  onSearchPlaces,
  slotSuggestions = [],
  isSlotSuggesting = false,
  slotSearchError = null,
  onSlotQueryChange,
  onSelectSlotSuggestion,
  onClearSlotSearch,
  routePowerPoints = [],
  isLoadingRoutePower = false,
  showRoutePowerPoints = true,
  onToggleShowRoutePowerPoints,
  onFocusRoutePowerPoint,
}) => {
  const [showSteps, setShowSteps] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [powerFilter, setPowerFilter] = useState<'all' | 'ev' | 'pln'>('all');
  const [editingSlotIndex, setEditingSlotIndex] = useState<number | null>(null);
  const [slotSearchText, setSlotSearchText] = useState('');
  const [googleSlotResults, setGoogleSlotResults] = useState<GooglePlaceResult[]>([]);
  const [isSearchingSlot, setIsSearchingSlot] = useState(false);
  const [resolvingPredictionId, setResolvingPredictionId] = useState<string | null>(null);

  const localOptions = useMemo(
    () => [
      {
        id: 'gps-now',
        name: 'Lokasi GPS Saat Ini',
        subtitle: 'Koordinat aktif motor',
        lat: gpsLat,
        lng: gpsLng,
        elevationM: 20,
      },
      ...ROAD_NODES.map((n) => ({
        id: n.id,
        name: n.name,
        subtitle: `Titik jalur · ${n.elevationM} mdpl`,
        lat: n.lat,
        lng: n.lng,
        elevationM: n.elevationM,
      })),
      ...INDONESIA_POIS.filter((p) => p.category !== 'spklu').map((p) => ({
        id: p.id,
        name: p.name,
        subtitle: `${p.city} · ${p.elevationM} mdpl`,
        lat: p.lat,
        lng: p.lng,
        elevationM: p.elevationM,
      })),
    ],
    [gpsLat, gpsLng]
  );

  const filteredLocalOptions = useMemo(() => {
    const q = slotSearchText.trim().toLowerCase();
    if (!q) return localOptions.slice(0, 12);
    return localOptions
      .filter(
        (o) =>
          o.name.toLowerCase().includes(q) || o.subtitle.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [localOptions, slotSearchText]);

  const intermediateCount = Math.max(0, waypoints.length - 2);
  const routableCount = waypoints.filter((w) => !w.isUnset).length;

  const openSlotEditor = (idx: number) => {
    if (editingSlotIndex === idx) {
      setEditingSlotIndex(null);
      setSlotSearchText('');
      setGoogleSlotResults([]);
      onClearSlotSearch?.();
      return;
    }
    setEditingSlotIndex(idx);
    setSlotSearchText('');
    setGoogleSlotResults([]);
    onClearSlotSearch?.();
    onTogglePickOnMap(null);
  };

  const assignWaypointSlot = (
    idx: number,
    wp: Pick<RouteWaypoint, 'id' | 'name' | 'lat' | 'lng' | 'elevationM'>
  ) => {
    const next = [...waypoints];
    next[idx] = {
      ...wp,
      isUnset: false,
    };
    onChangeWaypoints(next);
    setEditingSlotIndex(null);
    setSlotSearchText('');
    setGoogleSlotResults([]);
    setResolvingPredictionId(null);
    onClearSlotSearch?.();
  };

  const handleSlotInputChange = (val: string) => {
    setSlotSearchText(val);
    setGoogleSlotResults([]);
    onSlotQueryChange?.(val);
  };

  const handlePickSlotPrediction = async (
    idx: number,
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    const predId = suggestion.placePrediction?.placeId || '';
    if (!onSelectSlotSuggestion) return;
    setResolvingPredictionId(predId || 'resolving');
    try {
      const place = await onSelectSlotSuggestion(suggestion);
      if (place) {
        assignWaypointSlot(idx, {
          id: place.id,
          name: place.name,
          lat: place.lat,
          lng: place.lng,
          elevationM: place.elevationM,
        });
      }
    } finally {
      setResolvingPredictionId(null);
    }
  };

  const handleRunSlotSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = slotSearchText.trim();
    if (!q || !onSearchPlaces) return;
    setIsSearchingSlot(true);
    try {
      const res = await onSearchPlaces(q);
      setGoogleSlotResults(res);
    } finally {
      setIsSearchingSlot(false);
    }
  };

  const handleResetCustomRoute = () => {
    onTogglePickOnMap(null);
    setEditingSlotIndex(1);
    setSlotSearchText('');
    setGoogleSlotResults([]);
    onChangeWaypoints([
      {
        id: 'gps-origin',
        name: 'Lokasi GPS Saat Ini',
        lat: gpsLat,
        lng: gpsLng,
        elevationM: 20,
      },
      {
        id: `dest-unset-${Date.now()}`,
        name: 'Pilih tujuan akhir...',
        lat: gpsLat,
        lng: gpsLng,
        isUnset: true,
      },
    ]);
  };

  const handlePrepareFourStops = () => {
    onTogglePickOnMap(null);
    const origin: RouteWaypoint =
      waypoints[0] && !waypoints[0].isUnset
        ? waypoints[0]
        : {
            id: 'gps-origin',
            name: 'Lokasi GPS Saat Ini',
            lat: gpsLat,
            lng: gpsLng,
            elevationM: 20,
          };
    const dest: RouteWaypoint =
      waypoints.length >= 2 && waypoints[waypoints.length - 1]
        ? waypoints[waypoints.length - 1]
        : {
            id: `dest-unset-${Date.now()}`,
            name: 'Pilih tujuan akhir...',
            lat: gpsLat,
            lng: gpsLng,
            isUnset: true,
          };
    const existingStops = waypoints.length > 2 ? waypoints.slice(1, -1) : [];
    const fourStops: RouteWaypoint[] = [];
    for (let i = 0; i < 4; i++) {
      if (existingStops[i]) {
        fourStops.push(existingStops[i]);
      } else {
        fourStops.push({
          id: `stop-unset-${i + 1}-${Date.now()}`,
          name: `Pilih persinggahan ${i + 1}...`,
          lat: gpsLat,
          lng: gpsLng,
          isUnset: true,
        });
      }
    }
    const extraStops = existingStops.slice(4);
    onChangeWaypoints([origin, ...fourStops, ...extraStops, dest]);
    const firstUnsetIdx = 1 + fourStops.findIndex((s) => s.isUnset);
    if (firstUnsetIdx >= 1) {
      setEditingSlotIndex(firstUnsetIdx);
    }
  };

  const handleAddSingleStopSlot = () => {
    const insertIdx = Math.max(1, waypoints.length - 1);
    const next = [...waypoints];
    next.splice(insertIdx, 0, {
      id: `stop-unset-${Date.now()}`,
      name: `Pilih persinggahan ${intermediateCount + 1}...`,
      lat: gpsLat,
      lng: gpsLng,
      isUnset: true,
    });
    onChangeWaypoints(next);
    setEditingSlotIndex(insertIdx);
    setSlotSearchText('');
    setGoogleSlotResults([]);
    onClearSlotSearch?.();
    onTogglePickOnMap(null);
  };

  const handleMoveStop = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (idx <= 0 || idx >= waypoints.length - 1) return;
    if (target <= 0 || target >= waypoints.length - 1) return;
    const next = [...waypoints];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    onChangeWaypoints(next);
  };

  const handleRemoveWaypoint = (idx: number) => {
    if (waypoints.length <= 2) return;
    if (pickingWaypointIndex === idx) onTogglePickOnMap(null);
    if (editingSlotIndex === idx) setEditingSlotIndex(null);
    onChangeWaypoints(waypoints.filter((_, i) => i !== idx));
  };

  const handleSwapEndpoints = () => {
    if (waypoints.length < 2) return;
    onChangeWaypoints([...waypoints].reverse());
  };

  const handleInsertPoiStop = (poi: PoiItem) => {
    const newStop: RouteWaypoint = {
      id: poi.id,
      name: poi.name,
      lat: poi.lat,
      lng: poi.lng,
      elevationM: poi.elevationM,
      isChargingStop: poi.category === 'spklu',
    };
    const next = [...waypoints];
    const unsetStopIdx = next.findIndex(
      (w, idx) => idx > 0 && idx < next.length - 1 && w.isUnset
    );
    if (unsetStopIdx !== -1) {
      next[unsetStopIdx] = newStop;
    } else {
      next.splice(Math.max(1, next.length - 1), 0, newStop);
    }
    onChangeWaypoints(next);
  };

  const handleSave = async () => {
    if (!activeRoute) return;
    await onSaveOffline(activeRoute);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const formatDuration = (min: number) => {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h > 0 ? `${h} jam ${m} mnt` : `${m} mnt`;
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <RouteIcon className="w-4 h-4 text-[#1A73E8]" />
            Rute &amp; Persinggahan Sendiri
          </h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleResetCustomRoute}
              title="Kosongkan rute dan pilih titik sendiri"
              className="min-h-[32px] px-2 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Baru
            </button>
            <button
              type="button"
              onClick={handleSwapEndpoints}
              title="Balik urutan rute"
              className="min-h-[32px] px-2 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors"
            >
              <ArrowDownUp className="w-3 h-3" />
              Balik
            </button>
          </div>
        </div>

        {/* Quick Action Pills: 4 Persinggahan Preset + Add Stop */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handlePrepareFourStops}
            className="min-h-[34px] px-2.5 rounded-xl bg-[#E8F0FE] dark:bg-blue-950/70 text-[#1A73E8] dark:text-blue-300 border border-[#1A73E8]/30 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors hover:bg-blue-100 dark:hover:bg-blue-900/60"
          >
            <Plus className="w-3.5 h-3.5" />
            Siapkan 4 Persinggahan
          </button>

          <button
            type="button"
            onClick={handleAddSingleStopSlot}
            className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            +1 Singgahan
          </button>

          <span className="ml-auto text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {intermediateCount} persinggahan
          </span>
        </div>

        {/* Waypoint Slots (A, 1..N persinggahan, B) */}
        <div className="space-y-2">
          {waypoints.map((wp, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === waypoints.length - 1;
            const isPickingThis = pickingWaypointIndex === idx;
            const isEditingThis = editingSlotIndex === idx;
            const badgeText = isFirst ? 'A' : isLast ? 'B' : String(idx);
            const slotLabel = isFirst
              ? 'Titik Awal'
              : isLast
                ? 'Tujuan Akhir'
                : `Persinggahan ${idx}`;

            return (
              <div key={`${wp.id}-${idx}`} className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-bold text-white flex items-center justify-center shrink-0 ${
                      isFirst
                        ? 'bg-[#1A73E8]'
                        : isLast
                          ? 'bg-[#EA4335]'
                          : wp.isUnset
                            ? 'bg-slate-400 dark:bg-slate-600'
                            : 'bg-emerald-600'
                    }`}
                  >
                    {badgeText}
                  </span>

                  <button
                    type="button"
                    onClick={() => openSlotEditor(idx)}
                    className={`flex-1 min-w-0 min-h-[42px] px-3 py-1.5 rounded-xl border text-left transition-colors ${
                      isEditingThis
                        ? 'border-[#1A73E8] bg-blue-50/60 dark:bg-blue-950/40'
                        : wp.isUnset
                          ? 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-[10px] font-medium text-slate-400 dark:text-slate-400 leading-none">
                      {slotLabel}
                    </div>
                    <div
                      className={`text-xs font-semibold truncate mt-0.5 ${
                        wp.isUnset
                          ? 'text-slate-400 dark:text-slate-500 italic'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {wp.name}
                    </div>
                  </button>

                  {/* Pick directly on map button */}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSlotIndex(null);
                      onTogglePickOnMap(isPickingThis ? null : idx);
                    }}
                    title="Pilih langsung dengan mengetuk peta"
                    aria-label={`Pilih ${slotLabel} di peta`}
                    className={`min-h-[42px] min-w-[38px] px-2 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                      isPickingThis
                        ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Crosshair className="w-4 h-4" />
                  </button>

                  {!isFirst && !isLast && (
                    <div className="flex items-center shrink-0">
                      {waypoints.length > 3 && (
                        <div className="flex flex-col">
                          <button
                            type="button"
                            disabled={idx <= 1}
                            onClick={() => handleMoveStop(idx, -1)}
                            aria-label="Naikkan urutan"
                            className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-25"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx >= waypoints.length - 2}
                            onClick={() => handleMoveStop(idx, 1)}
                            aria-label="Turunkan urutan"
                            className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-25"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveWaypoint(idx)}
                        aria-label="Hapus titik persinggahan"
                        className="min-h-[40px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Google Maps Live Autocomplete & Search Picker for this slot */}
                {isEditingThis && (
                  <div className="rounded-xl border border-[#1A73E8]/35 bg-white dark:bg-[#0B111C] p-2.5 space-y-2 shadow-md">
                    <form onSubmit={handleRunSlotSearch} className="flex items-center gap-1.5">
                      <div className="flex-1 flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5">
                        <Search className="w-3.5 h-3.5 text-[#1A73E8] shrink-0" />
                        <input
                          type="search"
                          autoFocus
                          value={slotSearchText}
                          onChange={(e) => handleSlotInputChange(e.target.value)}
                          placeholder={
                            onSearchPlaces
                              ? 'Ketik nama daerah, kota, atau tempat...'
                              : 'Filter kota atau spot lokal...'
                          }
                          className="w-full min-h-[36px] bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                        />
                        {slotSearchText && (
                          <button
                            type="button"
                            onClick={() => handleSlotInputChange('')}
                            aria-label="Hapus pencarian"
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {onSearchPlaces && (
                        <button
                          type="submit"
                          disabled={isSearchingSlot || !slotSearchText.trim()}
                          className="min-h-[36px] px-3 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] disabled:opacity-50 text-white text-[11px] font-semibold shrink-0 inline-flex items-center gap-1"
                        >
                          {isSearchingSlot ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            'Cari'
                          )}
                        </button>
                      )}
                    </form>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          assignWaypointSlot(idx, {
                            id: `gps-${Date.now()}`,
                            name: 'Lokasi GPS Saat Ini',
                            lat: gpsLat,
                            lng: gpsLng,
                            elevationM: 20,
                          })
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                      >
                        <Navigation className="w-3 h-3 text-[#1A73E8]" />
                        GPS Saya
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSlotIndex(null);
                          onClearSlotSearch?.();
                          onTogglePickOnMap(idx);
                        }}
                        className="min-h-[32px] px-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300/70 dark:border-amber-800 text-[11px] font-medium text-amber-800 dark:text-amber-300 inline-flex items-center gap-1"
                      >
                        <Crosshair className="w-3 h-3" />
                        Ketuk di Peta
                      </button>
                    </div>

                    <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-100 dark:border-slate-800">
                      {(isSlotSuggesting || isSearchingSlot) && (
                        <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1A73E8]" />
                          Mencari daerah &amp; lokasi di Google Maps...
                        </div>
                      )}

                      {slotSearchError && (
                        <div className="px-3 py-2 text-[11px] text-amber-600 dark:text-amber-400">
                          {slotSearchError}
                        </div>
                      )}

                      {/* Explicit "Cari" / Enter Text Search results */}
                      {googleSlotResults.map((place) => (
                        <button
                          key={`gslot-${place.id}`}
                          type="button"
                          onClick={() =>
                            assignWaypointSlot(idx, {
                              id: place.id,
                              name: place.name,
                              lat: place.lat,
                              lng: place.lng,
                              elevationM: place.elevationM,
                            })
                          }
                          className="w-full px-3 py-2.5 text-left hover:bg-blue-50/70 dark:hover:bg-slate-800 flex items-start gap-2.5"
                        >
                          <div className="w-7 h-7 rounded-full bg-red-50 dark:bg-red-950/50 flex items-center justify-center shrink-0 mt-0.5">
                            <MapPin className="w-3.5 h-3.5 text-[#EA4335]" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {place.name}
                            </div>
                            {place.formattedAddress && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {place.formattedAddress}
                              </div>
                            )}
                          </div>
                        </button>
                      ))}

                      {/* Live Google Maps Autocomplete predictions while typing (same as Google Maps mode) */}
                      {googleSlotResults.length === 0 &&
                        slotSuggestions.map((s, sIdx) => {
                          const pred = s.placePrediction;
                          if (!pred) return null;
                          const mainText = pred.mainText?.text || pred.text?.text || '';
                          const secondaryText = pred.secondaryText?.text || '';
                          const isResolving =
                            resolvingPredictionId !== null &&
                            resolvingPredictionId === (pred.placeId || 'resolving');
                          return (
                            <button
                              key={`gauto-${pred.placeId || sIdx}`}
                              type="button"
                              disabled={resolvingPredictionId !== null}
                              onClick={() => void handlePickSlotPrediction(idx, s)}
                              className="w-full px-3 py-2.5 text-left hover:bg-blue-50/70 dark:hover:bg-slate-800 flex items-start gap-2.5 disabled:opacity-60"
                            >
                              <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                                {isResolving ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1A73E8]" />
                                ) : (
                                  <MapPin className="w-3.5 h-3.5 text-[#1A73E8]" />
                                )}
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

                      {/* Empty Google search hint when nothing matched */}
                      {onSlotQueryChange &&
                        slotSearchText.trim().length >= 2 &&
                        !isSlotSuggesting &&
                        !isSearchingSlot &&
                        googleSlotResults.length === 0 &&
                        slotSuggestions.length === 0 &&
                        filteredLocalOptions.length === 0 && (
                          <div className="px-3 py-3 text-[11px] text-slate-500 dark:text-slate-400">
                            Daerah atau tempat tidak ditemukan. Coba ketik lebih lengkap atau ketuk langsung di peta.
                          </div>
                        )}

                      {/* Quick/offline reference spots (shown before typing or when offline/matching) */}
                      {(slotSearchText.trim().length < 2 ||
                        !onSlotQueryChange ||
                        filteredLocalOptions.length > 0) &&
                        filteredLocalOptions.map((opt) => (
                          <button
                            key={`lslot-${opt.id}`}
                            type="button"
                            onClick={() =>
                              assignWaypointSlot(idx, {
                                id: opt.id === 'gps-now' ? `gps-${Date.now()}` : opt.id,
                                name: opt.name,
                                lat: opt.lat,
                                lng: opt.lng,
                                elevationM: opt.elevationM,
                              })
                            }
                            className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-start gap-2.5"
                          >
                            <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                              <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                {opt.name}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {opt.subtitle}
                              </div>
                            </div>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1 gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={foxState.avoidTolls}
              onChange={(e) =>
                onChangeFoxState((prev) => ({ ...prev, avoidTolls: e.target.checked }))
              }
              className="rounded accent-emerald-600 w-4 h-4"
            />
            <span>Hindari Tol (Motor)</span>
          </label>

          {routableCount < 2 && (
            <span className="text-[11px] text-amber-600 dark:text-amber-400">
              Pilih minimal Awal &amp; Tujuan
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onRecalculateRoute}
          disabled={isRouting || routableCount < 2}
          className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
        >
          {isRouting ? 'Menghitung Rute & Baterai...' : 'Hitung Ulang Rute Touring'}
        </button>
      </div>

      {/* Alternative Routes Selector (when multiple paths are returned) */}
      {routeOptions.length > 1 && onSelectRouteOption && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Pilih Jalur Rute ({routeOptions.length} opsi)
            </h4>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Atau ketuk garis rute di peta
            </span>
          </div>
          <div className="space-y-1.5">
            {routeOptions.map((opt, idx) => {
              const selected = idx === selectedRouteIndex;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectRouteOption(idx)}
                  className={`w-full rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                    selected
                      ? 'border-[#1A73E8] bg-[#E8F0FE]/70 dark:bg-blue-950/50'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                      {selected && <Check className="w-3.5 h-3.5 text-[#1A73E8] shrink-0" />}
                      <span>
                        Jalur {idx + 1}
                        {opt.routeDescription ? ` · Via ${opt.routeDescription}` : ''}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      {opt.totalDistanceKm} km · {formatDuration(opt.estimatedDurationMin)} · Tiba{' '}
                      {Math.round(opt.arrivalSocPercent)}%
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeRoute && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {activeRoute.title}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {activeRoute.source === 'google-routes'
                  ? 'Google Routes Motor (Live Traffic)'
                  : activeRoute.source === 'osrm'
                    ? 'OSRM Arteri Motor'
                    : 'Graf Vektor Offline'}{' '}
                · Naik +{activeRoute.totalAscentM}m / Turun -{activeRoute.totalDescentM}m
              </p>
              {activeRoute.routeDescription && (
                <p className="text-[11px] text-[#1A73E8] dark:text-blue-400 mt-0.5 truncate">
                  Via {activeRoute.routeDescription}
                </p>
              )}
            </div>
            {activeRoute.isReachableWithoutCharge ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                <ShieldCheck className="w-4 h-4" />
                Aman
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                <AlertTriangle className="w-4 h-4" />
                Perlu Cas
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Jarak &amp; Waktu</div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {activeRoute.totalDistanceKm} km
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {formatDuration(activeRoute.estimatedDurationMin)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Sisa Tiba</div>
              <div
                className={`text-sm font-bold font-mono tabular-nums ${
                  activeRoute.arrivalSocPercent <= foxState.reserveMinPercent
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {Math.round(activeRoute.arrivalSocPercent)}%
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Min {Math.round(activeRoute.minSocAlongRoutePercent)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Daya &amp; Regen</div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {activeRoute.totalEnergyUsedWh} Wh
              </div>
              <div className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                +{activeRoute.totalRegenWh} Wh regen
              </div>
            </div>
          </div>

          {activeRoute.suggestedChargingStops.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <Zap className="w-4 h-4" />
                Rekomendasi Berhenti Cas Fox 350
              </div>
              {activeRoute.suggestedChargingStops.map((stop) => {
                const alreadyAdded = waypoints.some((w) => w.id === stop.poi.id);
                return (
                  <div
                    key={stop.poi.id}
                    className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-amber-200/60 dark:border-amber-900/40"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {stop.poi.name}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        KM {stop.atKm} · Tiba {stop.arrivalSocPercent}% → Cas {stop.chargeMinutes}{' '}
                        mnt ({stop.departSocPercent}%)
                      </div>
                    </div>
                    {!alreadyAdded ? (
                      <button
                        type="button"
                        onClick={() => handleInsertPoiStop(stop.poi)}
                        className="min-h-[36px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                      >
                        + Sisipkan
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Di Rute
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <ElevationBatteryChart
            profile={activeRoute.elevationProfile}
            reserveMinPercent={foxState.reserveMinPercent}
          />

          {/* SPKLU, SPLU & Kantor PLN Along This Planned Route */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="truncate">SPKLU / SPLU &amp; Kantor PLN di Rute</span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                  {isLoadingRoutePower
                    ? 'Memindai jalur rute...'
                    : `${routePowerPoints.filter((p) => p.kind !== 'kantor_pln').length} SPKLU/SPLU · ${routePowerPoints.filter((p) => p.kind === 'kantor_pln').length} Kantor PLN`}
                </div>
              </div>
              {onToggleShowRoutePowerPoints && (
                <button
                  type="button"
                  onClick={onToggleShowRoutePowerPoints}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors shrink-0 ${
                    showRoutePowerPoints
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {showRoutePowerPoints ? 'Di Peta: Aktif' : 'Di Peta: Mati'}
                </button>
              )}
            </div>

            {!isLoadingRoutePower && routePowerPoints.length > 0 && (
              <>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `Semua (${routePowerPoints.length})` },
                      {
                        id: 'ev',
                        label: `SPKLU/SPLU (${routePowerPoints.filter((p) => p.kind !== 'kantor_pln').length})`,
                      },
                      {
                        id: 'pln',
                        label: `Kantor PLN (${routePowerPoints.filter((p) => p.kind === 'kantor_pln').length})`,
                      },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPowerFilter(f.id)}
                      className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors ${
                        powerFilter === f.id
                          ? 'bg-[#1A73E8] text-white border-[#1A73E8]'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="max-h-52 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
                  {routePowerPoints
                    .filter((pt) =>
                      powerFilter === 'all'
                        ? true
                        : powerFilter === 'ev'
                          ? pt.kind !== 'kantor_pln'
                          : pt.kind === 'kantor_pln'
                    )
                    .map((pt) => {
                      const alreadyAdded = waypoints.some(
                        (w) =>
                          w.id === pt.id ||
                          (Math.abs(w.lat - pt.lat) < 0.0008 && Math.abs(w.lng - pt.lng) < 0.0008)
                      );
                      const badgeColor =
                        pt.kind === 'spklu'
                          ? 'bg-emerald-600 text-white'
                          : pt.kind === 'splu'
                            ? 'bg-teal-600 text-white'
                            : 'bg-amber-500 text-white';
                      const badgeText =
                        pt.kind === 'spklu'
                          ? 'SPKLU'
                          : pt.kind === 'splu'
                            ? 'SPLU'
                            : 'Kantor PLN';
                      return (
                        <div
                          key={`rlist-${pt.kind}-${pt.id}`}
                          className="p-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onFocusRoutePowerPoint?.(pt)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-tight shrink-0 ${badgeColor}`}
                              >
                                {badgeText}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {pt.name}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              KM {pt.alongKm} · {pt.offRouteKm} km dr rute
                              {pt.evConnectorSummary ? ` · ${pt.evConnectorSummary}` : ''}
                            </div>
                          </button>

                          {!alreadyAdded ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleInsertPoiStop({
                                  id: pt.id,
                                  name: pt.name,
                                  category: 'spklu',
                                  city: '',
                                  lat: pt.lat,
                                  lng: pt.lng,
                                  elevationM: pt.elevationM,
                                  address: pt.formattedAddress,
                                })
                              }
                              className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                            >
                              + Singgah
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Di Rute
                            </span>
                          )}
                        </div>
                      );
                    })}
                </div>
              </>
            )}

            {isLoadingRoutePower && (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1A73E8]" />
                Mencari titik SPKLU, SPLU &amp; Kantor PLN di sepanjang rute...
              </div>
            )}

            {!isLoadingRoutePower && routePowerPoints.length === 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Belum terdeteksi SPKLU/SPLU atau Kantor PLN dalam radius 5 km di koridor rute ini.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onStartNavigation}
              className="min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors"
            >
              <Navigation className="w-4 h-4" />
              Mulai Navigasi
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Bookmark className="w-4 h-4" />
              {savedNotice ? 'Tersimpan Offline!' : 'Simpan Offline'}
            </button>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowSteps((v) => !v)}
              className="w-full min-h-[40px] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 pt-1"
            >
              <span>Panduan Belok ({activeRoute.instructions.length} langkah)</span>
              {showSteps ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showSteps && (
              <div className="mt-2 max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                {activeRoute.instructions.map((step) => (
                  <div key={step.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {step.instruction}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          KM {step.distanceFromStartKm} · {step.segmentDistanceKm} km
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                      {step.expectedSocPercent}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div>
        <div className="flex items-center gap-2 mb-2">
          <Compass className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Rute Touring Rekomendasi
          </h3>
        </div>
        <div className="space-y-2">
          {CURATED_TOURING_ROUTES.map((tour) => (
            <button
              key={tour.id}
              type="button"
              onClick={() => onSelectCuratedRoute(tour.id)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80 p-3 text-left transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {tour.title}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" />
                  {tour.difficulty}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {tour.highlight}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
