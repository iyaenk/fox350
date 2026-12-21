import React from 'react';
import {
  estimatePackVoltage,
  estimateSafeTouringRangeKm,
  RIDE_MODE_PROFILES,
} from '../data/fox350Physics';
import { Fox350State, GpsPositionState, RideMode } from '../types/navigation';
import { estimateInstantPowerKw } from './SpeedometerCockpitPanel';
import { SpeedometerGauge } from './SpeedometerGauge';

interface HeadUnitClusterTileProps {
  foxState: Fox350State;
  onChangeFoxState: (updater: (prev: Fox350State) => Fox350State) => void;
  gps: GpsPositionState;
  isNavigating: boolean;
  onOpenBatteryTab: () => void;
  onOpenSpeedoTab: () => void;
  compactLandscape?: boolean;
}

export const HeadUnitClusterTile: React.FC<HeadUnitClusterTileProps> = ({
  foxState,
  onChangeFoxState,
  gps,
  isNavigating,
  onOpenBatteryTab,
  onOpenSpeedoTab,
  compactLandscape = false,
}) => {
  const safeRangeKm = Math.round(estimateSafeTouringRangeKm(foxState));
  const packVoltage = estimatePackVoltage(foxState.socPercent);
  const powerKw = estimateInstantPowerKw(gps.speedKmh, foxState, false);

  const socStroke =
    foxState.socPercent <= foxState.reserveMinPercent
      ? '#EF4444'
      : foxState.socPercent <= foxState.reserveMinPercent + 15
        ? '#F59E0B'
        : '#10B981';

  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = Math.max(0.04, Math.min(1, foxState.socPercent / 100));
  const strokeDashoffset = circumference * (1 - arcFraction * 0.75);

  if (compactLandscape) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800/90 px-2.5 py-2 shrink-0 shadow-sm flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenSpeedoTab}
          className="flex items-baseline gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/70 shrink-0"
        >
          <span className="text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white leading-none">
            {gps.speedKmh}
          </span>
          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            km/j
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenBatteryTab}
          className="px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/70 text-left min-w-0"
        >
          <div className="text-xs font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 leading-none">
            {foxState.socPercent}% · {safeRangeKm}km
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {packVoltage}V
          </div>
        </button>

        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950/80 border border-slate-200/70 dark:border-slate-800 shrink-0">
          {(['eco', 'normal', 'sport'] as RideMode[]).map((mode) => {
            const active = foxState.rideMode === mode;
            const shortLabel = mode === 'eco' ? 'E' : mode === 'normal' ? 'N' : 'S';
            const activeClass =
              mode === 'eco'
                ? 'bg-emerald-600 text-white'
                : mode === 'normal'
                  ? 'bg-[#1A73E8] text-white'
                  : 'bg-amber-600 text-white';
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeFoxState((prev) => ({ ...prev, rideMode: mode }))}
                className={`min-h-[30px] w-7 rounded-md text-[11px] font-bold transition-colors ${
                  active ? activeClass : 'text-slate-600 dark:text-slate-400'
                }`}
                title={`Mode ${mode}`}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800/90 p-3 shrink-0 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        {/* Compact Radial Speedometer Dial (clickable to open Speedo cockpit) */}
        <SpeedometerGauge
          speedKmh={gps.speedKmh}
          rideMode={foxState.rideMode}
          powerKw={powerKw}
          isNavigating={isNavigating}
          size="compact"
          onClick={onOpenSpeedoTab}
        />

        {/* Radial Battery & Range Cluster */}
        <button
          type="button"
          onClick={onOpenBatteryTab}
          title="Buka detail baterai Polytron Fox 350"
          className="flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors text-left min-w-0 flex-1"
        >
          <div className="relative w-13 h-13 flex items-center justify-center shrink-0">
            <svg className="w-13 h-13 -rotate-[225deg]" viewBox="0 0 64 64">
              <circle
                cx="32"
                cy="32"
                r={radius}
                fill="none"
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="5.5"
                strokeDasharray={`${circumference * 0.75} ${circumference}`}
                strokeLinecap="round"
              />
              <circle
                cx="32"
                cy="32"
                r={radius}
                fill="none"
                stroke={socStroke}
                strokeWidth="5.5"
                strokeDasharray={`${circumference * 0.75} ${circumference}`}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[11px] font-bold font-mono tabular-nums text-slate-900 dark:text-white leading-none">
                {foxState.socPercent}%
              </span>
              <span className="text-[9px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                {packVoltage}V
              </span>
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Jarak Aman
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white leading-tight">
              {safeRangeKm} km
            </div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium truncate">
              {gps.source === 'real-gps'
                ? `GPS ±${gps.accuracyM}m`
                : gps.source === 'simulated'
                  ? 'Simulasi'
                  : 'Fox 350'}
            </div>
          </div>
        </button>
      </div>

      {/* Glove-friendly Drive Mode Selector */}
      <div className="mt-2 grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200/70 dark:border-slate-800">
        {(['eco', 'normal', 'sport'] as RideMode[]).map((mode) => {
          const active = foxState.rideMode === mode;
          const label =
            mode === 'eco' ? 'Eco' : mode === 'normal' ? 'Normal' : 'Sport';
          const activeClass =
            mode === 'eco'
              ? 'bg-emerald-600 text-white shadow-sm'
              : mode === 'normal'
                ? 'bg-[#1A73E8] text-white shadow-sm'
                : 'bg-amber-600 text-white shadow-sm';

          return (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeFoxState((prev) => ({ ...prev, rideMode: mode }))}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                active
                  ? activeClass
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span>{label}</span>
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  active ? 'text-white/85' : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {RIDE_MODE_PROFILES[mode].maxSpeedKmh}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
