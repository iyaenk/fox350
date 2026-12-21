import {
  ChargerType,
  ElevationSample,
  Fox350State,
  PoiItem,
  RideMode,
} from '../types/navigation';

/**
 * Polytron Fox 350 Real-World Hardware Specifications
 * - Battery: LiFePO4 72V 52Ah (3.744 kWh / ~3.75 kWh)
 * - Motor: Hub Drive 3,000W Rated / 6,409W Peak, 187 Nm
 * - Max Range: 130 km (@ ~40 km/h Eco)
 * - Top Speed: 95 km/h
 */
export const FOX350_SPECS = {
  modelName: 'Polytron Fox 350',
  chemistry: 'LiFePO4 72V 52Ah',
  nominalCapacityWh: 3744,
  nominalVoltageV: 72.0,
  minVoltageV: 64.0,
  maxVoltageV: 82.8,
  curbWeightKg: 125,
  ratedRangeKm: 130,
  topSpeedKmh: 95,
  ratedPowerW: 3000,
  peakPowerW: 6409,
  maxTorqueNm: 187,
  drivetrainEfficiency: 0.86,
  regenEfficiencyHigh: 0.36,
  regenEfficiencyLow: 0.18,
} as const;

export const RIDE_MODE_PROFILES: Record<
  RideMode,
  {
    label: string;
    shortLabel: string;
    baseWhPerKm: number;
    avgCruiseKmh: number;
    maxSpeedKmh: number;
    description: string;
  }
> = {
  eco: {
    label: 'Eco Cruise',
    shortLabel: 'Eco',
    baseWhPerKm: 28.8,
    avgCruiseKmh: 42,
    maxSpeedKmh: 55,
    description: 'Efisiensi maksimal hingga 130 km · cocok untuk jarak jauh',
  },
  normal: {
    label: 'Normal Touring',
    shortLabel: 'Normal',
    baseWhPerKm: 35.5,
    avgCruiseKmh: 58,
    maxSpeedKmh: 75,
    description: 'Seimbang untuk jalan arteri luar kota & tanjakan ringan',
  },
  sport: {
    label: 'Sport Power',
    shortLabel: 'Sport',
    baseWhPerKm: 46.8,
    avgCruiseKmh: 74,
    maxSpeedKmh: 95,
    description: 'Torsi penuh 6.409W · konsumsi daya lebih agresif',
  },
};

export const CHARGER_PROFILES: Record<
  ChargerType,
  { label: string; watts: number; note: string }
> = {
  standard_800: {
    label: 'Charger Bawaan (800W)',
    watts: 800,
    note: 'Colokan rumah / warung 900–1300VA (0–100% ~4.5 jam)',
  },
  portable_1500: {
    label: 'Fast Portable (1.500W)',
    watts: 1500,
    note: 'Charger touring aftermarket / SPKLU AC (0–100% ~2.5 jam)',
  },
  fast_2500: {
    label: 'Polytron Fast Charge (2.500W)',
    watts: 2500,
    note: 'Stasiun fast charging khusus EV roda dua (20–80% ~55 mnt)',
  },
};

export function getUsableCapacityWh(state: Fox350State): number {
  return FOX350_SPECS.nominalCapacityWh * (state.sohPercent / 100);
}

/**
 * Estimates LiFePO4 pack voltage based on SoC% (flat plateau around 72-74V)
 */
export function estimatePackVoltage(socPercent: number): number {
  const s = Math.max(0, Math.min(100, socPercent)) / 100;
  if (s >= 0.9) {
    return Number((74.6 + ((s - 0.9) / 0.1) * 8.2).toFixed(1));
  }
  if (s >= 0.2) {
    return Number((70.8 + ((s - 0.2) / 0.7) * 3.8).toFixed(1));
  }
  return Number((64.0 + (s / 0.2) * 6.8).toFixed(1));
}

/**
 * Payload multiplier relative to a 75kg baseline rider
 */
export function getPayloadFactor(riderAndCargoKg: number): number {
  const totalMass = FOX350_SPECS.curbWeightKg + riderAndCargoKg;
  const baselineMass = FOX350_SPECS.curbWeightKg + 75;
  // Rolling + acceleration scales sub-linearly (~0.55 weight exponent)
  return 1 + ((totalMass - baselineMass) / baselineMass) * 0.55;
}

/**
 * Estimated remaining flat-road range in km from current SoC
 */
export function estimateRemainingRangeKm(state: Fox350State): number {
  const usableWh = getUsableCapacityWh(state);
  const currentWh = usableWh * (state.socPercent / 100);
  const mode = RIDE_MODE_PROFILES[state.rideMode];
  const payloadFactor = getPayloadFactor(state.riderAndCargoKg);
  const effectiveWhPerKm = mode.baseWhPerKm * payloadFactor;
  return Math.max(0, currentWh / effectiveWhPerKm);
}

/**
 * Safe touring range leaving reserveMinPercent intact
 */
export function estimateSafeTouringRangeKm(state: Fox350State): number {
  const availableSoc = Math.max(0, state.socPercent - state.reserveMinPercent);
  const usableWh = getUsableCapacityWh(state);
  const availableWh = usableWh * (availableSoc / 100);
  const mode = RIDE_MODE_PROFILES[state.rideMode];
  const effectiveWhPerKm = mode.baseWhPerKm * getPayloadFactor(state.riderAndCargoKg);
  return Math.max(0, availableWh / effectiveWhPerKm);
}

/**
 * Haversine distance in kilometers
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Compute battery & regen profile across sampled route coordinates with elevation
 */
export function simulateRouteBatteryProfile(
  samples: { lat: number; lng: number; elevationM: number }[],
  state: Fox350State
): {
  profile: ElevationSample[];
  totalDistanceKm: number;
  totalAscentM: number;
  totalDescentM: number;
  totalEnergyUsedWh: number;
  totalRegenWh: number;
  arrivalSocPercent: number;
  minSocAlongRoutePercent: number;
} {
  if (samples.length === 0) {
    return {
      profile: [],
      totalDistanceKm: 0,
      totalAscentM: 0,
      totalDescentM: 0,
      totalEnergyUsedWh: 0,
      totalRegenWh: 0,
      arrivalSocPercent: state.socPercent,
      minSocAlongRoutePercent: state.socPercent,
    };
  }

  const usableWh = getUsableCapacityWh(state);
  const mode = RIDE_MODE_PROFILES[state.rideMode];
  const totalMassKg = FOX350_SPECS.curbWeightKg + state.riderAndCargoKg;
  const payloadFactor = getPayloadFactor(state.riderAndCargoKg);
  const regenEfficiency =
    state.regenLevel === 'high'
      ? FOX350_SPECS.regenEfficiencyHigh
      : FOX350_SPECS.regenEfficiencyLow;

  let currentWh = usableWh * (state.socPercent / 100);
  let cumulativeKm = 0;
  let totalAscentM = 0;
  let totalDescentM = 0;
  let totalEnergyUsedWh = 0;
  let totalRegenWh = 0;
  let minSoc = state.socPercent;

  const getStatus = (soc: number): 'safe' | 'caution' | 'critical' => {
    if (soc <= state.reserveMinPercent) return 'critical';
    if (soc <= state.reserveMinPercent + 15) return 'caution';
    return 'safe';
  };

  const profile: ElevationSample[] = [
    {
      distanceKm: 0,
      elevationM: Math.round(samples[0].elevationM),
      lat: samples[0].lat,
      lng: samples[0].lng,
      socPercent: Number(state.socPercent.toFixed(1)),
      energyDeltaWh: 0,
      regenWh: 0,
      segmentStatus: getStatus(state.socPercent),
    },
  ];

  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];
    const distKm = Math.max(0.01, haversineKm(prev.lat, prev.lng, curr.lat, curr.lng));
    cumulativeKm += distKm;

    const dElevM = curr.elevationM - prev.elevationM;
    if (dElevM > 0) totalAscentM += dElevM;
    else totalDescentM += Math.abs(dElevM);

    // Base rolling + aero drag energy
    const baseWh = distKm * mode.baseWhPerKm * payloadFactor;

    // Potential energy change: m * g * dh (in Wh = J / 3600)
    const potentialWh = (totalMassKg * 9.81 * dElevM) / 3600;

    let netWh = baseWh;
    let regenWh = 0;

    if (dElevM > 0) {
      // Climbing uses extra energy divided by drivetrain efficiency
      netWh += potentialWh / FOX350_SPECS.drivetrainEfficiency;
    } else if (dElevM < 0) {
      // Descending reduces motor load & recovers regen if steep enough (> 1.5% grade)
      const grade = Math.abs(dElevM) / (distKm * 1000);
      const gravityAssistWh = Math.abs(potentialWh) * 0.72;
      if (gravityAssistWh > baseWh && grade > 0.012) {
        const excessWh = gravityAssistWh - baseWh;
        regenWh = excessWh * regenEfficiency;
        netWh = -regenWh;
      } else {
        netWh = Math.max(baseWh * 0.25, baseWh - gravityAssistWh * 0.65);
      }
    }

    currentWh = currentWh - netWh;
    if (netWh > 0) totalEnergyUsedWh += netWh;
    else totalRegenWh += Math.abs(netWh);

    const soc = (currentWh / usableWh) * 100;
    if (soc < minSoc) minSoc = soc;

    profile.push({
      distanceKm: Number(cumulativeKm.toFixed(2)),
      elevationM: Math.round(curr.elevationM),
      lat: curr.lat,
      lng: curr.lng,
      socPercent: Number(Math.max(-25, soc).toFixed(1)),
      energyDeltaWh: Math.round(netWh),
      regenWh: Math.round(regenWh),
      segmentStatus: getStatus(soc),
    });
  }

  return {
    profile,
    totalDistanceKm: Number(cumulativeKm.toFixed(1)),
    totalAscentM: Math.round(totalAscentM),
    totalDescentM: Math.round(totalDescentM),
    totalEnergyUsedWh: Math.round(totalEnergyUsedWh),
    totalRegenWh: Math.round(totalRegenWh),
    arrivalSocPercent: Number(Math.max(0, profile[profile.length - 1].socPercent).toFixed(1)),
    minSocAlongRoutePercent: Number(minSoc.toFixed(1)),
  };
}

/**
 * Recommends SPKLU charging stops if battery drops near/below reserve along route
 */
export function recommendChargingStops(
  profile: ElevationSample[],
  allPois: PoiItem[],
  state: Fox350State
): {
  poi: PoiItem;
  atKm: number;
  arrivalSocPercent: number;
  chargeMinutes: number;
  departSocPercent: number;
}[] {
  if (profile.length < 2) return [];
  const minSafe = state.reserveMinPercent;
  const lastSoc = profile[profile.length - 1].socPercent;
  if (lastSoc >= minSafe && profile.every((p) => p.socPercent >= minSafe)) {
    return [];
  }

  const spkluList = allPois.filter(
    (p) => p.category === 'spklu' || p.category === 'rest_area'
  );
  const usableWh = getUsableCapacityWh(state);
  const chargerWatts = CHARGER_PROFILES[state.chargerType].watts;

  const stops: {
    poi: PoiItem;
    atKm: number;
    arrivalSocPercent: number;
    chargeMinutes: number;
    departSocPercent: number;
  }[] = [];

  let simulatedBoostPercent = 0;
  let lastStopKm = -40;

  for (let i = 0; i < profile.length; i++) {
    const sample = profile[i];
    const effectiveSoc = sample.socPercent + simulatedBoostPercent;

    if (effectiveSoc <= minSafe + 5 && sample.distanceKm - lastStopKm >= 28) {
      // Find closest SPKLU within 15 km of this point
      let bestPoi: PoiItem | null = null;
      let bestDist = Infinity;

      for (const poi of spkluList) {
        const d = haversineKm(sample.lat, sample.lng, poi.lat, poi.lng);
        if (d < 16 && d < bestDist) {
          bestDist = d;
          bestPoi = poi;
        }
      }

      if (bestPoi) {
        const arrivalSoc = Math.max(8, Math.round(effectiveSoc));
        const targetSoc = 85;
        const deltaSoc = Math.max(20, targetSoc - arrivalSoc);
        const whNeeded = usableWh * (deltaSoc / 100);
        // Factor in charger power vs station capability
        const effectiveWatts = bestPoi.powerKw
          ? Math.min(bestPoi.powerKw * 1000, Math.max(chargerWatts, 1800))
          : chargerWatts;
        const chargeMinutes = Math.round((whNeeded / (effectiveWatts * 0.9)) * 60);

        stops.push({
          poi: bestPoi,
          atKm: Number(sample.distanceKm.toFixed(1)),
          arrivalSocPercent: arrivalSoc,
          chargeMinutes,
          departSocPercent: targetSoc,
        });

        simulatedBoostPercent += targetSoc - arrivalSoc;
        lastStopKm = sample.distanceKm;
      }
    }
  }

  return stops;
}
