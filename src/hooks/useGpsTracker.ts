import { useCallback, useEffect, useRef, useState } from 'react';
import { haversineKm } from '../data/fox350Physics';
import { GpsPositionState, PlannedRoute } from '../types/navigation';

function computeBearing(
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

export function speakIndonesianGuidance(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'id-ID';
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on restricted browsers
  }
}

export function useGpsTracker(options: {
  activeRoute: PlannedRoute | null;
  isNavigating: boolean;
  isSimulating: boolean;
  voiceEnabled: boolean;
  onSimulatedProgressSoc?: (socPercent: number) => void;
}) {
  const {
    activeRoute,
    isNavigating,
    isSimulating,
    voiceEnabled,
    onSimulatedProgressSoc,
  } = options;

  const [gps, setGps] = useState<GpsPositionState>({
    lat: -3.3194,
    lng: 114.5908,
    accuracyM: 12,
    speedKmh: 0,
    headingDeg: 115,
    altitudeM: 4,
    timestamp: Date.now(),
    source: 'default',
  });

  const [gpsPermissionState, setGpsPermissionState] = useState<
    'idle' | 'watching' | 'denied' | 'unsupported'
  >('idle');

  const [simProgressIndex, setSimProgressIndex] = useState(0);
  const lastSpokenStepRef = useRef<string | null>(null);

  // Build smooth interpolated track points (~4 substeps per sample) for fluid Google Maps-like movement
  const simTrack = (() => {
    const samples = activeRoute?.elevationProfile ?? [];
    if (samples.length < 2) return samples;
    const pts: typeof samples = [];
    const subSteps = 4;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      for (let s = 0; s < subSteps; s++) {
        const t = s / subSteps;
        pts.push({
          distanceKm: a.distanceKm + (b.distanceKm - a.distanceKm) * t,
          elevationM: Math.round(a.elevationM + (b.elevationM - a.elevationM) * t),
          lat: a.lat + (b.lat - a.lat) * t,
          lng: a.lng + (b.lng - a.lng) * t,
          socPercent: a.socPercent + (b.socPercent - a.socPercent) * t,
          energyDeltaWh: a.energyDeltaWh,
          regenWh: a.regenWh,
          segmentStatus: a.segmentStatus,
        });
      }
    }
    pts.push(samples[samples.length - 1]);
    return pts;
  })();

  const requestRealGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsPermissionState('unsupported');
      return;
    }
    setGpsPermissionState('watching');
  }, []);

  // Real GPS watchPosition listener
  useEffect(() => {
    if (isSimulating) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsPermissionState('unsupported');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsPermissionState('watching');
        const speedKmh =
          pos.coords.speed != null && pos.coords.speed >= 0
            ? Math.round(pos.coords.speed * 3.6)
            : 0;

        setGps((prev) => ({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: Math.round(pos.coords.accuracy || 8),
          speedKmh,
          headingDeg:
            pos.coords.heading != null && !Number.isNaN(pos.coords.heading)
              ? Math.round(pos.coords.heading)
              : prev.headingDeg,
          altitudeM:
            pos.coords.altitude != null
              ? Math.round(pos.coords.altitude)
              : prev.altitudeM,
          timestamp: pos.timestamp,
          source: 'real-gps',
        }));
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsPermissionState('denied');
        }
        setGps((prev) => ({
          ...prev,
          error:
            err.code === err.PERMISSION_DENIED
              ? 'Izin lokasi ditolak. Aktifkan GPS atau gunakan mode simulasi.'
              : 'Sinyal GPS lemah, menggunakan koordinat terakhir.',
        }));
      },
      {
        enableHighAccuracy: true,
        maximumAge: 1000,
        timeout: 10000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [isSimulating]);

  // Reset simulation index when route changes or simulation starts
  useEffect(() => {
    if (!isSimulating) {
      setSimProgressIndex(0);
    }
  }, [isSimulating, activeRoute?.id]);

  // Smooth Touring GPS simulator timer
  useEffect(() => {
    if (!isSimulating || simTrack.length < 2) {
      return;
    }

    const timer = setInterval(() => {
      setSimProgressIndex((prevIdx) => {
        const nextIdx = prevIdx + 1;
        if (nextIdx >= simTrack.length) {
          return prevIdx; // Hold at destination
        }
        const curr = simTrack[nextIdx];
        const prev = simTrack[Math.max(0, nextIdx - 1)];
        const heading = computeBearing(prev.lat, prev.lng, curr.lat, curr.lng);
        const segKm = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng);
        const simSpeed = Math.min(82, Math.max(38, Math.round(44 + segKm * 18)));

        setGps({
          lat: curr.lat,
          lng: curr.lng,
          accuracyM: 4,
          speedKmh: nextIdx === simTrack.length - 1 ? 0 : simSpeed,
          headingDeg: Math.round(heading),
          altitudeM: curr.elevationM,
          timestamp: Date.now(),
          source: 'simulated',
        });

        if (onSimulatedProgressSoc && curr.socPercent >= 0) {
          onSimulatedProgressSoc(Math.round(curr.socPercent));
        }

        return nextIdx;
      });
    }, 450);

    return () => clearInterval(timer);
  }, [isSimulating, simTrack.length, activeRoute?.id, onSimulatedProgressSoc]);

  // Compute current active maneuver, "Kemdian" second maneuver & remaining distance
  const navMetrics = (() => {
    if (!activeRoute || activeRoute.elevationProfile.length === 0) {
      return null;
    }

    const samples = isSimulating && simTrack.length >= 2 ? simTrack : activeRoute.elevationProfile;
    let closestIdx = 0;
    let closestDist = Infinity;

    if (isSimulating) {
      closestIdx = Math.min(simProgressIndex, samples.length - 1);
      closestDist = 0;
    } else {
      for (let i = 0; i < samples.length; i++) {
        const d = haversineKm(gps.lat, gps.lng, samples[i].lat, samples[i].lng);
        if (d < closestDist) {
          closestDist = d;
          closestIdx = i;
        }
      }
    }

    const currentSample = samples[closestIdx];
    const coveredKm = currentSample.distanceKm;
    const remainingKm = Math.max(
      0,
      Number((activeRoute.totalDistanceKm - coveredKm).toFixed(1))
    );
    const ratio =
      activeRoute.totalDistanceKm > 0
        ? remainingKm / activeRoute.totalDistanceKm
        : 0;
    const remainingMin = Math.max(
      1,
      Math.round(activeRoute.estimatedDurationMin * ratio)
    );

    const nextIdx = activeRoute.instructions.findIndex(
      (ins) => ins.distanceFromStartKm > coveredKm + 0.08
    );
    const resolvedNextIdx =
      nextIdx !== -1 ? nextIdx : Math.max(0, activeRoute.instructions.length - 1);
    const nextInstruction = activeRoute.instructions[resolvedNextIdx];
    const thenInstruction =
      resolvedNextIdx + 1 < activeRoute.instructions.length
        ? activeRoute.instructions[resolvedNextIdx + 1]
        : undefined;

    const distToNextTurnKm = nextInstruction
      ? Math.max(0, Number((nextInstruction.distanceFromStartKm - coveredKm).toFixed(1)))
      : 0;

    return {
      coveredKm,
      remainingKm,
      remainingMin,
      currentElevationM: currentSample.elevationM,
      projectedSocHere: currentSample.socPercent,
      nextInstruction,
      thenInstruction,
      distToNextTurnKm,
      snapDistanceM: Math.round(closestDist * 1000),
    };
  })();

  // Speak Indonesian guidance when maneuver changes during active navigation
  useEffect(() => {
    if (!isNavigating || !voiceEnabled || !navMetrics?.nextInstruction) return;
    const step = navMetrics.nextInstruction;
    if (lastSpokenStepRef.current !== step.id) {
      lastSpokenStepRef.current = step.id;
      const distText =
        navMetrics.distToNextTurnKm >= 1
          ? `Dalam ${navMetrics.distToNextTurnKm} kilometer, `
          : `Dalam ${Math.max(50, Math.round(navMetrics.distToNextTurnKm * 1000))} meter, `;
      speakIndonesianGuidance(
        `${step.maneuver === 'depart' || step.maneuver === 'arrive' ? '' : distText}${step.instruction}.`
      );
    }
  }, [isNavigating, voiceEnabled, navMetrics?.nextInstruction?.id]);

  return {
    gps,
    gpsPermissionState,
    requestRealGps,
    navMetrics,
    simProgressIndex,
    resetSimulation: () => setSimProgressIndex(0),
  };
}
