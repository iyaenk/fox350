import React from 'react';
import { BatteryCharging, Gauge, ShieldAlert, Weight, Zap } from 'lucide-react';
import {
  CHARGER_PROFILES,
  estimatePackVoltage,
  estimateRemainingRangeKm,
  estimateSafeTouringRangeKm,
  FOX350_SPECS,
  getUsableCapacityWh,
  RIDE_MODE_PROFILES,
} from '../data/fox350Physics';
import { ChargerType, Fox350State, RideMode } from '../types/navigation';

interface BatteryMonitorPanelProps {
  foxState: Fox350State;
  onChange: (updater: (prev: Fox350State) => Fox350State) => void;
}

export const BatteryMonitorPanel: React.FC<BatteryMonitorPanelProps> = ({
  foxState,
  onChange,
}) => {
  const voltage = estimatePackVoltage(foxState.socPercent);
  const maxRangeKm = Math.round(estimateRemainingRangeKm(foxState));
  const safeRangeKm = Math.round(estimateSafeTouringRangeKm(foxState));
  const usableWh = Math.round(getUsableCapacityWh(foxState) * (foxState.socPercent / 100));

  const socColor =
    foxState.socPercent <= foxState.reserveMinPercent
      ? 'text-rose-600 dark:text-rose-400'
      : foxState.socPercent <= foxState.reserveMinPercent + 15
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-emerald-600 dark:text-emerald-400';

  const barColor =
    foxState.socPercent <= foxState.reserveMinPercent
      ? 'bg-rose-500'
      : foxState.socPercent <= foxState.reserveMinPercent + 15
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  return (
    <div className="space-y-5">
      {/* Primary Battery Gauge Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {FOX350_SPECS.modelName} · {FOX350_SPECS.chemistry}
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className={`text-3xl font-bold font-mono tabular-nums ${socColor}`}>
                {foxState.socPercent}%
              </span>
              <span className="text-sm font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {voltage}V · {usableWh.toLocaleString('id-ID')} Wh
              </span>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-slate-400">Jarak Aman</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {safeRangeKm} km
            </p>
            <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Maks {maxRangeKm} km
            </p>
          </div>
        </div>

        {/* Battery progress bar */}
        <div className="mt-3 h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-200 rounded-full ${barColor}`}
            style={{ width: `${foxState.socPercent}%` }}
          />
        </div>

        {/* SoC Slider */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <label htmlFor="soc-slider" className="font-medium text-slate-700 dark:text-slate-300">
              Atur Level Baterai Saat Ini
            </label>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              SoH {foxState.sohPercent}% · {foxState.batteryTempC}°C
            </span>
          </div>
          <input
            id="soc-slider"
            type="range"
            min={5}
            max={100}
            value={foxState.socPercent}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, socPercent: Number(e.target.value) }))
            }
            className="w-full accent-emerald-600 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
          />
          <div className="flex justify-between mt-1.5 gap-2">
            {[25, 50, 80, 100].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, socPercent: preset }))}
                className={`flex-1 min-h-[36px] rounded-lg text-xs font-mono tabular-nums font-medium border transition-colors ${
                  foxState.socPercent === preset
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {preset}%
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Ride Mode Selector */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Gauge className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Mode Berkendara Fox 350
          </h3>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(RIDE_MODE_PROFILES) as RideMode[]).map((modeKey) => {
            const prof = RIDE_MODE_PROFILES[modeKey];
            const active = foxState.rideMode === modeKey;
            return (
              <button
                key={modeKey}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, rideMode: modeKey }))}
                className={`min-h-[56px] rounded-xl p-2.5 text-left border transition-colors ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="text-xs font-semibold whitespace-nowrap">{prof.shortLabel}</div>
                <div
                  className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                    active ? 'text-slate-200' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {prof.baseWhPerKm} Wh/km
                </div>
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          {RIDE_MODE_PROFILES[foxState.rideMode].description}
        </p>
      </div>

      {/* Payload & Regen Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <Weight className="w-3.5 h-3.5 text-slate-400" />
              Beban Pengendara + Barang
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {foxState.riderAndCargoKg} kg
            </span>
          </div>
          <input
            type="range"
            min={55}
            max={160}
            step={5}
            value={foxState.riderAndCargoKg}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, riderAndCargoKg: Number(e.target.value) }))
            }
            className="w-full accent-emerald-600 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-400 mt-1">
            <span>Solo ringan (55 kg)</span>
            <span>Boncengan + Pannier (160 kg)</span>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-emerald-500" />
              Regenerative Braking
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pemulihan daya saat turunan gunung
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0">
            {(['low', 'high'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, regenLevel: lvl }))}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  foxState.regenLevel === lvl
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {lvl === 'high' ? 'Tinggi' : 'Standar'}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
              Cadangan Baterai Minimal
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Batas peringatan cari SPKLU
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0">
            {[10, 15, 20, 25].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, reserveMinPercent: pct }))}
                className={`px-2.5 py-1.5 text-xs font-mono tabular-nums font-medium rounded-md transition-colors ${
                  foxState.reserveMinPercent === pct
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Charger Profile */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <BatteryCharging className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Charger yang Dibawa Touring
          </h3>
        </div>
        <div className="space-y-2">
          {(Object.keys(CHARGER_PROFILES) as ChargerType[]).map((key) => {
            const c = CHARGER_PROFILES[key];
            const active = foxState.chargerType === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, chargerType: key }))}
                className={`w-full rounded-xl p-3 text-left border transition-colors ${
                  active
                    ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {c.label}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {c.watts} W
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {c.note}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
