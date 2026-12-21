import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { interpolateElevationM } from '../services/routingEngine';
import {
  GooglePlaceResult,
  PlannedRoute,
  RouteCorridorPowerPoint,
} from '../types/navigation';
import { checkAndNotifyGmpQuotaError } from '../utils/gmpQuota';
import {
  classifyRoutePowerPlace,
  measurePointAlongRoute,
  sampleRouteCorridorAnchors,
  sortAndDedupeCorridorPoints,
} from '../utils/routeCorridor';

const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

const WAYPOINT_PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
] as const;

const CORRIDOR_POWER_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'primaryTypeDisplayName',
  'googleMapsURI',
  'evChargeOptions',
] as const;

const LIST_PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'primaryTypeDisplayName',
  'photos',
  'googleMapsURI',
  'evChargeOptions',
] as const;

const FULL_PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'viewport',
  'rating',
  'userRatingCount',
  'regularOpeningHours',
  'nationalPhoneNumber',
  'websiteURI',
  'googleMapsURI',
  'editorialSummary',
  'primaryTypeDisplayName',
  'photos',
  'reviews',
  'evChargeOptions',
] as const;

function extractLatLng(
  loc: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): { lat: number; lng: number } | null {
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
  const lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  return { lat, lng };
}

export async function placeToGooglePlaceResult(
  place: google.maps.places.Place,
  includeOpenCheck = false,
  fallbackName?: string
): Promise<GooglePlaceResult | null> {
  const coords = extractLatLng(place.location);
  if (!coords) return null;

  let isOpenNow: boolean | null = null;
  if (includeOpenCheck && typeof place.isOpen === 'function') {
    try {
      const openState = await place.isOpen();
      if (typeof openState === 'boolean') isOpenNow = openState;
    } catch {
      isOpenNow = null;
    }
  }

  const firstPhoto = place.photos?.[0];
  let photoUrl: string | null = null;
  if (firstPhoto && typeof firstPhoto.getURI === 'function') {
    try {
      photoUrl = firstPhoto.getURI({ maxWidth: 720, maxHeight: 420 });
    } catch {
      photoUrl = null;
    }
  }
  const firstAttr = firstPhoto?.authorAttributions?.[0];

  let evConnectorSummary: string | null = null;
  if (place.evChargeOptions?.connectorAggregations?.length) {
    evConnectorSummary = place.evChargeOptions.connectorAggregations
      .map((agg) => `${agg.count}x ${agg.maxChargeRateKw} kW`)
      .join(' · ');
  }

  return {
    id: place.id,
    name: place.displayName || fallbackName || 'Lokasi Google Maps',
    formattedAddress: place.formattedAddress || '',
    lat: coords.lat,
    lng: coords.lng,
    primaryType: place.primaryTypeDisplayName ?? undefined,
    rating: place.rating ?? null,
    userRatingCount: place.userRatingCount ?? null,
    isOpenNow,
    weekdayDescriptions: place.regularOpeningHours?.weekdayDescriptions ?? undefined,
    phone: place.nationalPhoneNumber ?? null,
    websiteURI: place.websiteURI ?? null,
    googleMapsURI: place.googleMapsURI ?? null,
    editorialSummary: place.editorialSummary ?? null,
    photoUrl,
    photoAttribution: firstAttr?.displayName
      ? { displayName: firstAttr.displayName, uri: firstAttr.uri ?? null }
      : null,
    reviews: place.reviews?.slice(0, 4).map((rev) => ({
      authorName: rev.authorAttribution?.displayName || 'Pengguna Google',
      rating: rev.rating ?? null,
      text: rev.text || '',
      relativeTime: rev.relativePublishTimeDescription ?? undefined,
    })),
    evConnectorSummary,
    elevationM: interpolateElevationM(coords.lat, coords.lng),
  };
}

export function useGooglePlacesSearch(biasCenter: { lat: number; lng: number }) {
  const placesLib = useMapsLibrary('places');

  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastAutocompleteKeyRef = useRef<string | null>(null);

  const slotSessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastSlotKeyRef = useRef<string | null>(null);

  const corridorCacheRef = useRef<Record<string, RouteCorridorPowerPoint[]>>({});
  const activeCorridorKeyRef = useRef<string>('');
  const inFlightCorridorRef = useRef<{
    key: string;
    promise: Promise<RouteCorridorPowerPoint[]>;
  } | null>(null);

  const [inputValue, setInputValue] = useState('');
  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [searchResults, setSearchResults] = useState<GooglePlaceResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);

  const [slotInputValue, setSlotInputValue] = useState('');
  const [slotSuggestions, setSlotSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isSlotSuggesting, setIsSlotSuggesting] = useState(false);
  const [slotPlacesError, setSlotPlacesError] = useState<string | null>(null);

  const [routeCorridorPoints, setRouteCorridorPoints] = useState<
    RouteCorridorPowerPoint[]
  >([]);
  const [isLoadingRoutePower, setIsLoadingRoutePower] = useState(false);

  const biasLat = Number(biasCenter.lat.toFixed(3));
  const biasLng = Number(biasCenter.lng.toFixed(3));
  const trimmed = inputValue.trim();
  const trimmedSlot = slotInputValue.trim();

  // Debounced Places Autocomplete (New) with session token reuse
  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastAutocompleteKeyRef.current = null;
      setSuggestions([]);
      setIsSuggesting(false);
      return;
    }

    const requestKey = `${trimmed}::${biasLat},${biasLng}`;
    if (lastAutocompleteKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastAutocompleteKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsSuggesting(true);
      setPlacesError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
        locationBias: {
          center: { lat: biasLat, lng: biasLng },
          radius: 50000,
        },
        language: 'id',
        region: 'id',
        includedRegionCodes: ['id'],
        internalUsageAttributionIds: ATTRIBUTION_IDS,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsSuggesting(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          checkAndNotifyGmpQuotaError(err);
          setSuggestions([]);
          setIsSuggesting(false);
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed && lastAutocompleteKeyRef.current === requestKey) {
        lastAutocompleteKeyRef.current = null;
        setIsSuggesting(false);
      }
    };
  }, [placesLib, trimmed, biasLat, biasLng]);

  // Debounced Places Autocomplete (New) for Route Planning waypoint slots (identical to Google Maps mode)
  useEffect(() => {
    if (!placesLib) return;

    if (trimmedSlot.length < 2) {
      lastSlotKeyRef.current = null;
      setSlotSuggestions([]);
      setIsSlotSuggesting(false);
      setSlotPlacesError(null);
      return;
    }

    const requestKey = `${trimmedSlot}::${biasLat},${biasLng}`;
    if (lastSlotKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastSlotKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!slotSessionTokenRef.current) {
        slotSessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsSlotSuggesting(true);
      setSlotPlacesError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmedSlot,
        sessionToken: slotSessionTokenRef.current,
        locationBias: {
          center: { lat: biasLat, lng: biasLng },
          radius: 50000,
        },
        language: 'id',
        region: 'id',
        includedRegionCodes: ['id'],
        internalUsageAttributionIds: ATTRIBUTION_IDS,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSlotSuggestions(res.suggestions ?? []);
          setIsSlotSuggesting(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          checkAndNotifyGmpQuotaError(err);
          setSlotSuggestions([]);
          setIsSlotSuggesting(false);
          setSlotPlacesError('Gagal memuat saran daerah dari Google Maps.');
        });
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed && lastSlotKeyRef.current === requestKey) {
        lastSlotKeyRef.current = null;
        setIsSlotSuggesting(false);
      }
    };
  }, [placesLib, trimmedSlot, biasLat, biasLng]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastAutocompleteKeyRef.current = null;
    setSuggestions([]);
  }, []);

  const resetSlotSession = useCallback(() => {
    slotSessionTokenRef.current = null;
    lastSlotKeyRef.current = null;
    setSlotSuggestions([]);
  }, []);

  const clearSlotAutocomplete = useCallback(() => {
    setSlotInputValue('');
    setSlotPlacesError(null);
    setIsSlotSuggesting(false);
    resetSlotSession();
  }, [resetSlotSession]);

  const fetchPlaceById = useCallback(
    async (placeId: string): Promise<GooglePlaceResult | null> => {
      if (!placesLib || !placeId) return null;
      setPlacesError(null);
      try {
        const place = new placesLib.Place({
          id: placeId,
          requestedLanguage: 'id',
          requestedRegion: 'id',
        });
        await place.fetchFields({
          fields: [...FULL_PLACE_FIELDS],
        });
        return await placeToGooglePlaceResult(place, true);
      } catch (err: unknown) {
        checkAndNotifyGmpQuotaError(err);
        setPlacesError('Gagal memuat detail lokasi dari Google Maps.');
        return null;
      }
    },
    [placesLib]
  );

  const selectSuggestion = useCallback(
    async (
      suggestion: google.maps.places.AutocompleteSuggestion
    ): Promise<GooglePlaceResult | null> => {
      if (!placesLib || !suggestion.placePrediction) return null;
      setPlacesError(null);
      const fallbackName =
        suggestion.placePrediction.mainText?.text ||
        suggestion.placePrediction.text?.text;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: [...FULL_PLACE_FIELDS],
        });
        resetSession();
        const converted = await placeToGooglePlaceResult(place, true, fallbackName);
        if (converted) {
          setSearchResults([converted]);
        }
        return converted;
      } catch (err: unknown) {
        checkAndNotifyGmpQuotaError(err);
        setPlacesError('Gagal memuat lokasi terpilih.');
        return null;
      }
    },
    [placesLib, resetSession]
  );

  const selectSlotSuggestion = useCallback(
    async (
      suggestion: google.maps.places.AutocompleteSuggestion
    ): Promise<GooglePlaceResult | null> => {
      if (!placesLib || !suggestion.placePrediction) return null;
      setSlotPlacesError(null);
      const fallbackName =
        suggestion.placePrediction.mainText?.text ||
        suggestion.placePrediction.text?.text;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: [...WAYPOINT_PLACE_FIELDS],
        });
        resetSlotSession();
        return await placeToGooglePlaceResult(place, false, fallbackName);
      } catch (err: unknown) {
        checkAndNotifyGmpQuotaError(err);
        setSlotPlacesError('Gagal memuat koordinat daerah terpilih.');
        return null;
      }
    },
    [placesLib, resetSlotSession]
  );

  const runTextSearch = useCallback(
    async (query: string): Promise<GooglePlaceResult[]> => {
      const q = query.trim();
      if (!placesLib || !q) return [];
      setIsSearching(true);
      setPlacesError(null);
      try {
        const { places } = await placesLib.Place.searchByText({
          textQuery: q,
          fields: [...LIST_PLACE_FIELDS],
          locationBias: {
            center: { lat: biasLat, lng: biasLng },
            radius: 50000,
          },
          language: 'id',
          region: 'id',
          maxResultCount: 15,
          internalUsageAttributionIds: ATTRIBUTION_IDS,
        });
        const converted = (
          await Promise.all(places.map((p) => placeToGooglePlaceResult(p, false)))
        ).filter((p): p is GooglePlaceResult => p !== null);
        setSearchResults(converted);
        setSuggestions([]);
        return converted;
      } catch (err: unknown) {
        checkAndNotifyGmpQuotaError(err);
        setPlacesError('Pencarian Google Places gagal.');
        return [];
      } finally {
        setIsSearching(false);
      }
    },
    [placesLib, biasLat, biasLng]
  );

  const runCategorySearch = useCallback(
    async (category: string): Promise<GooglePlaceResult[]> => {
      if (!placesLib) return [];
      setIsSearching(true);
      setPlacesError(null);
      try {
        // Use Place.searchByText for Indonesian EV/motor categories or Place.searchNearby for standard POIs
        const textMap: Record<string, string> = {
          spklu: 'SPKLU PLN EV charging station',
          bengkel_ev: 'Bengkel motor listrik service',
          rest_area: 'Rest area masjid kuliner',
          touring: 'Tempat wisata alam populer',
        };

        let rawPlaces: google.maps.places.Place[] = [];
        if (textMap[category]) {
          const res = await placesLib.Place.searchByText({
            textQuery: textMap[category],
            fields: [...LIST_PLACE_FIELDS],
            locationBias: {
              center: { lat: biasLat, lng: biasLng },
              radius: 40000,
            },
            language: 'id',
            region: 'id',
            maxResultCount: 15,
            internalUsageAttributionIds: ATTRIBUTION_IDS,
          });
          rawPlaces = res.places;
        } else {
          const typeMap: Record<string, string[]> = {
            restaurant: ['restaurant'],
            cafe: ['cafe'],
            gas_station: ['gas_station'],
          };
          const primaryTypes = typeMap[category];
          if (primaryTypes) {
            const res = await placesLib.Place.searchNearby({
              fields: [...LIST_PLACE_FIELDS],
              locationRestriction: {
                center: { lat: biasLat, lng: biasLng },
                radius: 25000,
              },
              includedPrimaryTypes: primaryTypes,
              maxResultCount: 15,
              rankPreference: placesLib.SearchNearbyRankPreference.DISTANCE,
              language: 'id',
              region: 'id',
              internalUsageAttributionIds: ATTRIBUTION_IDS,
            });
            rawPlaces = res.places;
          }
        }

        const converted = (
          await Promise.all(rawPlaces.map((p) => placeToGooglePlaceResult(p, false)))
        ).filter((p): p is GooglePlaceResult => p !== null);
        setSearchResults(converted);
        return converted;
      } catch (err: unknown) {
        checkAndNotifyGmpQuotaError(err);
        setPlacesError('Gagal memuat tempat sekitar dari Google Maps.');
        return [];
      } finally {
        setIsSearching(false);
      }
    },
    [placesLib, biasLat, biasLng]
  );

  const quickTextSearch = useCallback(
    async (query: string): Promise<GooglePlaceResult[]> => {
      const q = query.trim();
      if (!placesLib || !q) return [];
      try {
        const { places } = await placesLib.Place.searchByText({
          textQuery: q,
          fields: [...WAYPOINT_PLACE_FIELDS],
          locationBias: {
            center: { lat: biasLat, lng: biasLng },
            radius: 50000,
          },
          language: 'id',
          region: 'id',
          maxResultCount: 10,
          internalUsageAttributionIds: ATTRIBUTION_IDS,
        });
        const converted = (
          await Promise.all(places.map((p) => placeToGooglePlaceResult(p, false)))
        ).filter((p): p is GooglePlaceResult => p !== null);
        if (converted.length > 0) {
          return converted;
        }

        // Fallback to AutocompleteSuggestion for regional/administrative names (kecamatan/desa/area)
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        const tempToken = new AutocompleteSessionToken();
        const autoRes = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: q,
          sessionToken: tempToken,
          locationBias: {
            center: { lat: biasLat, lng: biasLng },
            radius: 50000,
          },
          language: 'id',
          region: 'id',
          includedRegionCodes: ['id'],
          internalUsageAttributionIds: ATTRIBUTION_IDS,
        });
        const preds = (autoRes.suggestions ?? [])
          .filter((s) => Boolean(s.placePrediction))
          .slice(0, 5);
        const resolved = await Promise.all(
          preds.map(async (s) => {
            const pred = s.placePrediction!;
            const fallbackName = pred.mainText?.text || pred.text?.text;
            const p = pred.toPlace();
            await p.fetchFields({ fields: [...WAYPOINT_PLACE_FIELDS] });
            return await placeToGooglePlaceResult(p, false, fallbackName);
          })
        );
        return resolved.filter((p): p is GooglePlaceResult => p !== null);
      } catch (err: unknown) {
        checkAndNotifyGmpQuotaError(err);
        return [];
      }
    },
    [placesLib, biasLat, biasLng]
  );

  const syncRoutePowerPoints = useCallback(
    async (route: PlannedRoute | null, corridorKey: string) => {
      activeCorridorKeyRef.current = corridorKey;
      if (!route || !corridorKey) {
        setRouteCorridorPoints([]);
        setIsLoadingRoutePower(false);
        return;
      }

      if (corridorCacheRef.current[corridorKey]) {
        setRouteCorridorPoints(corridorCacheRef.current[corridorKey]);
        setIsLoadingRoutePower(false);
        return;
      }

      if (!placesLib) return;

      const runSearch = async (): Promise<RouteCorridorPowerPoint[]> => {
        const anchors = sampleRouteCorridorAnchors(
          route.coordinates,
          route.totalDistanceKm
        );
        if (anchors.length === 0) return [];

        const maxDetourKm = route.totalDistanceKm > 120 ? 6.5 : 4.5;
        const collected: RouteCorridorPowerPoint[] = [];

        const tasks = anchors.flatMap((anchor) => [
          {
            queryKind: 'ev' as const,
            textQuery: 'SPKLU SPLU charging EV',
            anchor,
          },
          {
            queryKind: 'pln' as const,
            textQuery: 'Kantor PLN ULP UP3',
            anchor,
          },
        ]);

        const responses = await Promise.all(
          tasks.map(async (t) => {
            try {
              const res = await placesLib.Place.searchByText({
                textQuery: t.textQuery,
                fields: [...CORRIDOR_POWER_FIELDS],
                locationBias: {
                  center: { lat: t.anchor.lat, lng: t.anchor.lng },
                  radius: t.anchor.radiusM,
                },
                language: 'id',
                region: 'id',
                maxResultCount: 15,
                internalUsageAttributionIds: ATTRIBUTION_IDS,
              });
              return { queryKind: t.queryKind, places: res.places ?? [] };
            } catch (err: unknown) {
              checkAndNotifyGmpQuotaError(err);
              return { queryKind: t.queryKind, places: [] as google.maps.places.Place[] };
            }
          })
        );

        for (const group of responses) {
          const converted = await Promise.all(
            group.places.map((p) => placeToGooglePlaceResult(p, false))
          );
          for (const gPlace of converted) {
            if (!gPlace) continue;
            const kind = classifyRoutePowerPlace(
              gPlace.name,
              gPlace.primaryType,
              gPlace.evConnectorSummary,
              group.queryKind
            );
            if (!kind) continue;

            const { offRouteKm, alongKm } = measurePointAlongRoute(
              gPlace.lat,
              gPlace.lng,
              route.coordinates
            );
            if (offRouteKm > maxDetourKm) continue;

            collected.push({
              id: gPlace.id,
              kind,
              name: gPlace.name,
              formattedAddress: gPlace.formattedAddress,
              lat: gPlace.lat,
              lng: gPlace.lng,
              alongKm,
              offRouteKm,
              evConnectorSummary: gPlace.evConnectorSummary,
              googleMapsURI: gPlace.googleMapsURI,
              rating: gPlace.rating,
              userRatingCount: gPlace.userRatingCount,
              elevationM: gPlace.elevationM ?? interpolateElevationM(gPlace.lat, gPlace.lng),
              source: 'google-places',
            });
          }
        }

        return sortAndDedupeCorridorPoints(collected);
      };

      const promise =
        inFlightCorridorRef.current?.key === corridorKey
          ? inFlightCorridorRef.current.promise
          : runSearch();

      if (inFlightCorridorRef.current?.key !== corridorKey) {
        inFlightCorridorRef.current = { key: corridorKey, promise };
      }

      setIsLoadingRoutePower(true);
      try {
        const pts = await promise;
        corridorCacheRef.current[corridorKey] = pts;
        if (activeCorridorKeyRef.current === corridorKey) {
          setRouteCorridorPoints(pts);
        }
      } finally {
        if (inFlightCorridorRef.current?.key === corridorKey) {
          inFlightCorridorRef.current = null;
        }
        if (activeCorridorKeyRef.current === corridorKey) {
          setIsLoadingRoutePower(false);
        }
      }
    },
    [placesLib]
  );

  const clearResults = useCallback(() => {
    setSearchResults([]);
    setSuggestions([]);
    setPlacesError(null);
    resetSession();
  }, [resetSession]);

  return {
    isPlacesReady: Boolean(placesLib),
    inputValue,
    setInputValue,
    suggestions,
    isSuggesting,
    searchResults,
    isSearching,
    placesError,
    selectSuggestion,
    fetchPlaceById,
    runTextSearch,
    quickTextSearch,
    runCategorySearch,
    clearResults,
    slotInputValue,
    setSlotInputValue,
    slotSuggestions,
    isSlotSuggesting,
    slotPlacesError,
    selectSlotSuggestion,
    clearSlotAutocomplete,
    routeCorridorPoints,
    isLoadingRoutePower,
    syncRoutePowerPoints,
  };
}
