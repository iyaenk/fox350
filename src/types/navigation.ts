export type RideMode = 'eco' | 'normal' | 'sport';

export type ChargerType = 'standard_800' | 'portable_1500' | 'fast_2500';

export type PoiCategory =
  | 'all'
  | 'spklu'
  | 'touring'
  | 'rest_area'
  | 'bengkel_ev'
  | 'kota';

export interface PoiItem {
  id: string;
  name: string;
  category: Exclude<PoiCategory, 'all'>;
  city: string;
  lat: number;
  lng: number;
  elevationM: number;
  address: string;
  powerKw?: number;
  connectorType?: string;
  isPolytronCompatible?: boolean;
  amenities?: string[];
  notes?: string;
}

export interface Fox350State {
  socPercent: number; // 0 - 100
  sohPercent: number; // Battery health, default 98%
  rideMode: RideMode;
  riderAndCargoKg: number; // 55 - 160 kg
  reserveMinPercent: number; // 10 - 30%
  regenLevel: 'low' | 'high';
  chargerType: ChargerType;
  batteryTempC: number;
  avoidTolls: boolean; // Always true for motorcycles in Indonesia, user-visible toggle
}

export interface RouteWaypoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  elevationM?: number;
  isUnset?: boolean;
  isChargingStop?: boolean;
  recommendedChargeMinutes?: number;
  targetChargePercent?: number;
}

export interface ElevationSample {
  distanceKm: number;
  elevationM: number;
  lat: number;
  lng: number;
  socPercent: number;
  energyDeltaWh: number;
  regenWh: number;
  segmentStatus: 'safe' | 'caution' | 'critical';
}

export interface TurnInstruction {
  id: string;
  distanceFromStartKm: number;
  segmentDistanceKm: number;
  instruction: string;
  roadName: string;
  maneuver: 'depart' | 'straight' | 'slight-left' | 'slight-right' | 'left' | 'right' | 'arrive' | 'charge';
  lat: number;
  lng: number;
  expectedSocPercent: number;
}

export type GoogleMapTypeOption = 'roadmap' | 'satellite' | 'hybrid' | 'terrain';

export interface GooglePlaceReview {
  authorName: string;
  rating: number | null;
  text: string;
  relativeTime?: string;
}

export interface GooglePlaceResult {
  id: string;
  name: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  primaryType?: string;
  rating?: number | null;
  userRatingCount?: number | null;
  isOpenNow?: boolean | null;
  weekdayDescriptions?: string[];
  phone?: string | null;
  websiteURI?: string | null;
  googleMapsURI?: string | null;
  editorialSummary?: string | null;
  photoUrl?: string | null;
  photoAttribution?: { displayName: string; uri?: string | null } | null;
  reviews?: GooglePlaceReview[];
  evConnectorSummary?: string | null;
  elevationM?: number;
}

export interface PlannedRoute {
  id: string;
  title: string;
  source: 'google-routes' | 'osrm' | 'offline-graph';
  routeDescription?: string;
  hasTrafficData?: boolean;
  waypoints: RouteWaypoint[];
  coordinates: [number, number][]; // [lng, lat]
  totalDistanceKm: number;
  estimatedDurationMin: number;
  totalAscentM: number;
  totalDescentM: number;
  totalEnergyUsedWh: number;
  totalRegenWh: number;
  arrivalSocPercent: number;
  minSocAlongRoutePercent: number;
  isReachableWithoutCharge: boolean;
  suggestedChargingStops: {
    poi: PoiItem;
    atKm: number;
    arrivalSocPercent: number;
    chargeMinutes: number;
    departSocPercent: number;
  }[];
  elevationProfile: ElevationSample[];
  instructions: TurnInstruction[];
  savedOfflineAt?: number;
}

export interface GpsPositionState {
  lat: number;
  lng: number;
  accuracyM: number;
  speedKmh: number;
  headingDeg: number | null;
  altitudeM: number | null;
  timestamp: number;
  source: 'real-gps' | 'simulated' | 'default';
  error?: string;
}

export interface OfflineRegionPack {
  id: string;
  name: string;
  corridor: string;
  bounds: [number, number, number, number]; // [west, south, east, north]
  minZoom: number;
  maxZoom: number;
  estimatedSizeMb: number;
  poiCount: number;
  roadKm: number;
}

export interface OfflineRegionStatus {
  regionId: string;
  downloadedAt: number;
  tileCount: number;
  bytesStored: number;
  vectorReady: boolean;
}

export type RoutePowerPointKind = 'spklu' | 'splu' | 'kantor_pln';

export interface RouteCorridorPowerPoint {
  id: string;
  kind: RoutePowerPointKind;
  name: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  alongKm: number;
  offRouteKm: number;
  evConnectorSummary?: string | null;
  googleMapsURI?: string | null;
  rating?: number | null;
  userRatingCount?: number | null;
  elevationM: number;
  source: 'google-places' | 'offline-poi';
}
