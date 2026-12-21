import React, { useEffect, useRef, useState } from 'react';
import {
  Compass,
  Gauge,
  Maximize2,
  Minimize2,
  Mountain,
  Navigation,
  Play,
  Square,
  Zap,
} from 'lucide-react';
import {
  estimatePackVoltage,
  estimateSafeTouringRangeKm,
  FOX350_SPECS,
  getPayloadFactor,
  RIDE_MODE_PROFILES,
} from '../data/fox350Physics';
import {
  Fox350State,
  GpsPositionState,
  PlannedRoute,
  RideMode,
} from '../types/navigation';
import { SpeedometerGauge } from './SpeedometerGauge';

interface SpeedometerCockpitPanelProps {
  foxState: Fox350State;
  onChangeFoxState: (updater: (prev: Fox350State) => Fox350State) => void;
  gps: GpsPositionState;
  activeRoute: PlannedRoute | null;
  isNavigating: boolean;
  isSimulating: boolean;
  coveredKm?: number;
  remainingKm?: number;
  nextInstructionText?: string;
  onStartSimulationOnRoute: () => void;
  onStopSimulation: () => void;
  isFullscreenCluster?: boolean;
  onToggleFullscreenCluster?: () => void;
}

function headingToCompassLabel(deg: number | null): string {
  if (deg === null) return 'N/A';
  const dirs = ['U', 'TL', 'T', 'TGR', 'S', 'BD', 'B', 'BL'];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return `${Math.round(deg)}° ${dirs[idx]}`;
}

export function estimateInstantPowerKw(
  speedKmh: number,
  state: Fox350State,
  isRegenActive: boolean
): number {
  if (isRegenActive && speedKmh > 5) {
    const maxRegen = state.regenLevel === 'high' ? 1.85 : 0.95;
    return -Number(Math.min(maxRegen, (speedKmh / 65) * maxRegen).toFixed(2));
  }
  if (speedKmh <= 1) return 0;
  const mode = RIDE_MODE_PROFILES[state.rideMode];
  const payload = getPayloadFactor(state.riderAndCargoKg);
  const aeroLoad = Math.pow(speedKmh / 45, 2.15) * (mode.baseWhPerKm / 30) * payload;
  const kw = Math.min(FOX350_SPECS.peakPowerW / 1000, Math.max(0.25, aeroLoad * 1.45));
  return Number(kw.toFixed(2));
}

export const SpeedometerCockpitPanel: React.FC<SpeedometerCockpitPanelProps> = ({
  foxState,
  onChangeFoxState,
  gps,
  activeRoute,
  isNavigating,
  isSimulating,
  coveredKm = 0,
  remainingKm,
  nextInstructionText,
  onStartSimulationOnRoute,
  onStopSimulation,
  isFullscreenCluster = false,
  onToggleFullscreenCluster,
}) => {
  const [isSweeping, setIsSweeping] = useState(false);
  const [sweepSpeed, setSweepSpeed] = useState(0);
  const [sweepRegen, setSweepRegen] = useState(false);
  const sweepRafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isSweeping) return;
    const modeMax = RIDE_MODE_PROFILES[foxState.rideMode].maxSpeedKmh;
    const startTs = performance.now();
    const totalDuration = 3600;

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const t = Math.min(1, elapsed / totalDuration);

      if (t < 0.45) {
        // Smooth acceleration up to mode top speed
        const p = t / 0.45;
        const eased = 1 - Math.pow(1 - p, 2);
        setSweepSpeed(Math.round(eased * modeMax));
        setSweepRegen(false);
      } else if (t < 0.92) {
        // Regenerative braking coast down
        const p = (t - 0.45) / 0.47;
        setSweepSpeed(Math.round((1 - p) * modeMax));
        setSweepRegen(true);
      } else {
        setSweepSpeed(0);
        setSweepRegen(false);
      }

      if (t < 1) {
        sweepRafRef.current = requestAnimationFrame(tick);
      } else {
        setIsSweeping(false);
        setSweepSpeed(0);
        setSweepRegen(false);
      }
    };

    sweepRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (sweepRafRef.current !== null) cancelAnimationFrame(sweepRafRef.current);
    };
  }, [isSweeping, foxState.rideMode]);

  const displayedSpeed = isSweeping ? sweepSpeed : gps.speedKmh;
  const displayedRegen = isSweeping ? sweepRegen : false;
  const powerKw = estimateInstantPowerKw(displayedSpeed, foxState, displayedRegen);
  const safeRangeKm = Math.round(estimateSafeTouringRangeKm(foxState));
  const packVoltage = estimatePackVoltage(foxState.socPercent);
  const maxPeakKw = Number((FOX350_SPECS.peakPowerW / 1000).toFixed(1));

  // Normalize power bar (-2kW..+6.4kW) -> percentage offset from center
  const regenFillPct = powerKw < 0 ? Math.min(100, (Math.abs(powerKw) / 2.2) * 100) : 0;
  const driveFillPct = powerKw > 0 ? Math.min(100, (powerKw / maxPeakKw) * 100) : 0;

  return (
    <div
      className={
        isFullscreenCluster
          ? 'w-full h-full flex flex-col justify-between bg-slate-50 dark:bg-[#070B14] p-4 md:p-6 overflow-y-auto'
          : 'space-y-4'
      }
    >
      {isFullscreenCluster && (
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Gauge className="w-5 h-5 text-[#1A73E8]" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Kokpit Speedometer · {FOX350_SPECS.modelName}
              </h2>
              {nextInstructionText && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400 truncate">
                  {nextInstructionText}
                </p>
              )}
            </div>
          </div>

          {onToggleFullscreenCluster && (
            <button
              type="button"
              onClick={onToggleFullscreenCluster}
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Minimize2 className="w-4 h-4" />
              Kembali ke Peta
            </button>
          )}
        </div>
      )}

      {/* Main Radial Gauge & Power Meter */}
      <div
        className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111C] p-4 flex flex-col items-center ${
          isFullscreenCluster ? 'my-auto max-w-4xl w-full mx-auto md:grid md:grid-cols-12 md:gap-6 md:p-6' : ''
        }`}
      >
        {/* Left Pod in Fullscreen Cluster: Battery & Voltage */}
        {isFullscreenCluster && (
          <div className="hidden md:flex md:col-span-3 flex-col justify-between gap-4 border-r border-slate-100 dark:border-slate-800/80 pr-4">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Baterai LiFePO4</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                {foxState.socPercent}%
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                {packVoltage} V · {foxState.batteryTempC}°C
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Jarak Aman</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {safeRangeKm} km
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Cadangan min {foxState.reserveMinPercent}%
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Torsi &amp; Daya</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
                {FOX350_SPECS.maxTorqueNm} Nm · {maxPeakKw} kW
              </div>
            </div>
          </div>
        )}

        {/* Center Radial Speedometer */}
        <div
          className={`w-full flex flex-col items-center ${
            isFullscreenCluster ? 'md:col-span-6' : ''
          }`}
        >
          <SpeedometerGauge
            speedKmh={displayedSpeed}
            rideMode={foxState.rideMode}
            powerKw={powerKw}
            isNavigating={isNavigating}
            isRegenActive={displayedRegen}
            size="large"
          />

          {/* Bidirectional EV Power / Regen Bar */}
          <div className="w-full max-w-[290px] mt-1">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
              <span className={powerKw < 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                REGEN
              </span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {powerKw < 0
                  ? `${powerKw.toFixed(1)} kW`
                  : `+${powerKw.toFixed(1)} kW`}
              </span>
              <span className={powerKw > 3.5 ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                MAX {maxPeakKw} kW
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 flex overflow-hidden">
              {/* Left half: Regen */}
              <div className="w-1/2 flex justify-end border-r border-slate-300 dark:border-slate-600">
                <div
                  className="h-full bg-emerald-500 transition-all duration-200 rounded-l-full"
                  style={{ width: `${regenFillPct}%` }}
                />
              </div>
              {/* Right half: Power */}
              <div className="w-1/2 flex justify-start">
                <div
                  className={`h-full transition-all duration-200 rounded-r-full ${
                    powerKw > 4.2 ? 'bg-amber-500' : 'bg-[#1A73E8]'
                  }`}
                  style={{ width: `${driveFillPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Pod in Fullscreen Cluster: Navigation & Compass */}
        {isFullscreenCluster && (
          <div className="hidden md:flex md:col-span-3 flex-col justify-between gap-4 border-l border-slate-100 dark:border-slate-800/80 pl-4">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Trip Rute</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {coveredKm.toFixed(1)} km
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {remainingKm !== undefined
                  ? `Sisa ${remainingKm} km`
                  : activeRoute
                    ? `Total ${activeRoute.totalDistanceKm} km`
                    : 'Siap touring'}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Arah &amp; Elevasi</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {headingToCompassLabel(gps.headingDeg)}
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {gps.altitudeM ?? 0} mdpl · GPS {gps.source === 'simulated' ? 'Simulasi' : `±${gps.accuracyM}m`}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Batas Mode Aktif</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-[#1A73E8] dark:text-blue-400 mt-0.5">
                {RIDE_MODE_PROFILES[foxState.rideMode].shortLabel} · Maks{' '}
                {RIDE_MODE_PROFILES[foxState.rideMode].maxSpeedKmh} km/j
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Telemetry Readout Grid (visible on split-screen panel & mobile) */}
      <div
        className={`grid grid-cols-2 sm:grid-cols-4 gap-2 ${
          isFullscreenCluster ? 'md:hidden max-w-4xl w-full mx-auto' : ''
        }`}
      >
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111C] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Zap className="w-3.5 h-3.5 text-emerald-500" />
            Baterai
          </div>
          <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {foxState.socPercent}% · {packVoltage}V
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111C] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Navigation className="w-3.5 h-3.5 text-[#1A73E8]" />
            Trip Rute
          </div>
          <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {coveredKm.toFixed(1)} / {activeRoute?.totalDistanceKm ?? 0} km
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111C] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Compass className="w-3.5 h-3.5 text-amber-500" />
            Kompas
          </div>
          <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {headingToCompassLabel(gps.headingDeg)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111C] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Mountain className="w-3.5 h-3.5 text-slate-400" />
            Elevasi
          </div>
          <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {gps.altitudeM ?? 0} mdpl
          </div>
        </div>
      </div>

      {/* Mode Selector + Interactive Speedo Actions */}
      <div
        className={`space-y-2.5 ${
          isFullscreenCluster ? 'max-w-4xl w-full mx-auto' : ''
        }`}
      >
        <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-slate-800">
          {(['eco', 'normal', 'sport'] as RideMode[]).map((mode) => {
            const active = foxState.rideMode === mode;
            const prof = RIDE_MODE_PROFILES[mode];
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeFoxState((prev) => ({ ...prev, rideMode: mode }))}
                className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors flex flex-col items-center justify-center ${
                  active
                    ? 'bg-[#1A73E8] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
                }`}
              >
                <span>{prof.shortLabel}</span>
                <span className="text-[10px] font-mono tabular-nums opacity-85">
                  Maks {prof.maxSpeedKmh} km/j
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSweeping}
            onClick={() => setIsSweeping(true)}
            className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-900 dark:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Gauge className="w-4 h-4 text-[#1A73E8]" />
            {isSweeping ? 'Menguji Jarum...' : 'Tes Jarum Speedo'}
          </button>

          <button
            type="button"
            onClick={isSimulating ? onStopSimulation : onStartSimulationOnRoute}
            className={`flex-1 min-h-[46px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              isSimulating
                ? 'bg-amber-500 hover:bg-amber-600 text-white'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {isSimulating ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Hentikan Simulasi
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                Simulasi Jalan
              </>
            )}
          </button>

          {!isFullscreenCluster && onToggleFullscreenCluster && (
            <button
              type="button"
              onClick={onToggleFullscreenCluster}
              className="hidden md:inline-flex min-h-[46px] px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Maximize2 className="w-4 h-4" />
              Kokpit Penuh
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
