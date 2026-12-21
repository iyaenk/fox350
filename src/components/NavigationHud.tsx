import React, { useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Play,
  Route as RouteIcon,
  Square,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { estimatePackVoltage } from '../data/fox350Physics';
import {
  GpsPositionState,
  PlannedRoute,
  TurnInstruction,
} from '../types/navigation';

interface NavigationHudProps {
  route: PlannedRoute;
  gps: GpsPositionState;
  foxSocPercent: number;
  navMetrics: {
    coveredKm: number;
    remainingKm: number;
    remainingMin: number;
    currentElevationM: number;
    projectedSocHere: number;
    nextInstruction?: TurnInstruction;
    thenInstruction?: TurnInstruction;
    distToNextTurnKm: number;
    snapDistanceM: number;
  } | null;
  isSimulating: boolean;
  onToggleSimulation: () => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  isRouteOverview: boolean;
  onToggleRouteOverview: () => void;
  isCameraPaused: boolean;
  onRecenter: () => void;
  onExitNavigation: () => void;
  compactLandscape?: boolean;
}

function ManeuverIcon({
  type,
  sizeClass = 'w-8 h-8',
}: {
  type?: TurnInstruction['maneuver'];
  sizeClass?: string;
}) {
  switch (type) {
    case 'left':
    case 'slight-left':
      return <CornerUpLeft className={`${sizeClass} text-white`} />;
    case 'right':
    case 'slight-right':
      return <CornerUpRight className={`${sizeClass} text-white`} />;
    case 'arrive':
      return <Flag className={`${sizeClass} text-white`} />;
    case 'charge':
      return <Zap className={`${sizeClass} text-white`} />;
    default:
      return <ArrowUp className={`${sizeClass} text-white`} />;
  }
}

export const NavigationHud: React.FC<NavigationHudProps> = ({
  route,
  gps,
  foxSocPercent,
  navMetrics,
  isSimulating,
  onToggleSimulation,
  voiceEnabled,
  onToggleVoice,
  isRouteOverview,
  onToggleRouteOverview,
  isCameraPaused,
  onRecenter,
  onExitNavigation,
  compactLandscape = false,
}) => {
  const [expandedDrawer, setExpandedDrawer] = useState(false);

  const next = navMetrics?.nextInstruction;
  const thenStep = navMetrics?.thenInstruction;

  const distLabel =
    navMetrics && navMetrics.distToNextTurnKm < 1
      ? `${Math.max(20, Math.round(navMetrics.distToNextTurnKm * 1000))} m`
      : `${navMetrics?.distToNextTurnKm ?? 0} km`;

  const displaySoc = isSimulating
    ? Math.max(0, Math.round(navMetrics?.projectedSocHere ?? foxSocPercent))
    : foxSocPercent;
  const voltage = estimatePackVoltage(displaySoc);

  const remainingMin = navMetrics?.remainingMin ?? route.estimatedDurationMin;
  const etaStr = (() => {
    const h = Math.floor(remainingMin / 60);
    const m = remainingMin % 60;
    return h > 0 ? `${h} j ${m} mnt` : `${m} mnt`;
  })();

  const arrivalClock = (() => {
    const target = new Date(Date.now() + remainingMin * 60000);
    const hh = String(target.getHours()).padStart(2, '0');
    const mm = String(target.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  })();

  const remainingKm = navMetrics?.remainingKm ?? route.totalDistanceKm;

  return (
    <>
      {/* Google Maps Top Green Turn-by-Turn Card + "Kemudian" Sub-banner */}
      <div className="absolute top-3 left-3 right-16 z-30 pointer-events-none">
        <div
          className={`pointer-events-auto shadow-2xl rounded-2xl overflow-hidden border border-emerald-400/25 ${
            compactLandscape ? 'max-w-sm' : 'max-w-md'
          }`}
        >
          <div
            className={`bg-[#0F7B42] dark:bg-[#0B6B38] text-white flex items-center ${
              compactLandscape ? 'px-3 py-2 gap-2.5' : 'px-4 py-3.5 gap-3.5'
            }`}
          >
            <div
              className={`rounded-xl bg-black/20 flex items-center justify-center shrink-0 ${
                compactLandscape ? 'w-9 h-9' : 'w-12 h-12'
              }`}
            >
              <ManeuverIcon type={next?.maneuver} sizeClass={compactLandscape ? 'w-6 h-6' : 'w-8 h-8'} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span
                  className={`font-extrabold font-mono tabular-nums tracking-tight leading-none text-white ${
                    compactLandscape ? 'text-lg' : 'text-2xl'
                  }`}
                >
                  {distLabel}
                </span>
                {next?.roadName && (
                  <span className="text-xs text-emerald-100/90 truncate">
                    · {next.roadName}
                  </span>
                )}
              </div>
              <p
                className={`font-semibold text-white leading-snug mt-0.5 ${
                  compactLandscape ? 'text-xs line-clamp-1' : 'text-sm md:text-base line-clamp-2 mt-1'
                }`}
              >
                {next?.instruction ?? route.title}
              </p>
            </div>
          </div>

          {thenStep && (
            <div
              className={`bg-[#08582F] dark:bg-[#074B27] text-emerald-50 flex items-center gap-2 text-xs border-t border-white/10 ${
                compactLandscape ? 'px-3 py-1' : 'px-4 py-2'
              }`}
            >
              <span className="text-emerald-200 font-semibold shrink-0">Kemudian</span>
              <ManeuverIcon type={thenStep.maneuver} sizeClass="w-3.5 h-3.5 shrink-0" />
              <span className="truncate font-medium">{thenStep.instruction}</span>
            </div>
          )}
        </div>
      </div>

      {/* Right-Side Google Maps Circular Action Buttons (Sound & Route Overview) */}
      <div className="absolute top-3 right-3 z-30 flex flex-col gap-2.5">
        <button
          type="button"
          onClick={onToggleVoice}
          aria-label={voiceEnabled ? 'Bisukan panduan suara' : 'Nyalakan panduan suara'}
          title={voiceEnabled ? 'Suara Aktif' : 'Suara Dibisukan'}
          className="w-12 h-12 rounded-full bg-white/95 dark:bg-[#1B2332]/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-xl flex items-center justify-center text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5 text-rose-500" />}
        </button>

        <button
          type="button"
          onClick={onToggleRouteOverview}
          aria-label={isRouteOverview ? 'Kembali ke mode ikut GPS' : 'Lihat seluruh rute'}
          title={isRouteOverview ? 'Kembali ke GPS' : 'Ringkasan Rute'}
          className={`w-12 h-12 rounded-full backdrop-blur-md border shadow-xl flex items-center justify-center transition-colors ${
            isRouteOverview
              ? 'bg-[#1A73E8] text-white border-[#1A73E8]'
              : 'bg-white/95 dark:bg-[#1B2332]/95 text-slate-800 dark:text-white border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <RouteIcon className="w-5 h-5" />
        </button>
      </div>

      {/* Bottom-Left Google Maps Speedometer Badge + "Pusatkan" Recenter Pill */}
      <div
        className={`absolute left-3 z-30 flex items-end gap-2.5 pointer-events-none ${
          compactLandscape ? 'bottom-[74px]' : 'bottom-[112px] md:bottom-[104px]'
        }`}
      >
        <div className="pointer-events-auto flex items-center gap-2">
          {/* Signature Circular Speedometer Pill */}
          <div
            className={`rounded-full bg-white/95 dark:bg-[#161E2E]/95 backdrop-blur-md border-2 border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col items-center justify-center ${
              compactLandscape ? 'w-[52px] h-[52px]' : 'w-[62px] h-[62px]'
            }`}
          >
            <span
              className={`font-extrabold font-mono tabular-nums leading-none text-slate-900 dark:text-white ${
                compactLandscape ? 'text-base' : 'text-xl'
              }`}
            >
              {gps.speedKmh}
            </span>
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 leading-none">
              km/j
            </span>
          </div>

          {/* Compact Fox 350 Battery Pill */}
          <div className="rounded-full bg-white/95 dark:bg-[#161E2E]/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-xl px-3 py-1.5 flex items-center gap-1.5">
            <Zap
              className={`w-3.5 h-3.5 ${
                displaySoc <= 15
                  ? 'text-rose-500'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            />
            <span
              className={`text-xs font-bold font-mono tabular-nums ${
                displaySoc <= 15
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {displaySoc}%
            </span>
          </div>

          {(isCameraPaused || isRouteOverview) && (
            <button
              type="button"
              onClick={onRecenter}
              className="min-h-[40px] px-3.5 rounded-full bg-white dark:bg-[#1B2332] border border-slate-200 dark:border-slate-700 shadow-2xl text-[#1A73E8] dark:text-blue-400 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Compass className="w-4 h-4" />
              Pusatkan
            </button>
          )}
        </div>
      </div>

      {/* Bottom Google Maps Navigation Sheet */}
      <div
        className={`absolute left-0 right-0 md:left-3 md:right-3 z-30 pointer-events-none safe-area-bottom ${
          compactLandscape ? 'bottom-1.5' : 'bottom-0 md:bottom-3'
        }`}
      >
        <div
          className={`pointer-events-auto max-w-2xl mx-auto rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#121926] border-t md:border border-slate-200 dark:border-slate-700/90 shadow-2xl ${
            compactLandscape ? 'px-3.5 py-2' : 'px-4 py-3'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            {/* Exit Button (Google Maps Red Pill) */}
            <button
              type="button"
              onClick={onExitNavigation}
              className={`rounded-full bg-[#D93025] hover:bg-[#B3261E] text-white text-xs font-bold whitespace-nowrap shadow-md transition-colors shrink-0 ${
                compactLandscape ? 'min-h-[38px] px-4' : 'min-h-[46px] px-5'
              }`}
            >
              Keluar
            </button>

            {/* Primary ETA / Distance / Clock Arrival */}
            <button
              type="button"
              onClick={() => setExpandedDrawer((v) => !v)}
              className="flex-1 min-w-0 text-center px-1"
            >
              <div
                className={`font-extrabold font-mono tabular-nums text-[#0F9D58] dark:text-emerald-400 leading-tight ${
                  compactLandscape ? 'text-lg' : 'text-xl md:text-2xl'
                }`}
              >
                {etaStr}
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate mt-0.5">
                {remainingKm} km · Tiba {arrivalClock} · Baterai ~
                {Math.round(route.arrivalSocPercent)}%
              </div>
            </button>

            {/* Quick Simulation Toggle + Drawer Expand */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleSimulation}
                title={isSimulating ? 'Hentikan Simulasi GPS' : 'Simulasi Berkendara'}
                className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  isSimulating
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {isSimulating ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    Stop
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Simulasi
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setExpandedDrawer((v) => !v)}
                aria-label="Detail navigasi"
                className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {expandedDrawer ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {expandedDrawer && (
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span>
                  GPS: {gps.source === 'simulated' ? 'Simulasi Rute' : `±${gps.accuracyM}m`}
                </span>
                <span>·</span>
                <span>{voltage}V</span>
                <span>·</span>
                <span>{gps.altitudeM ?? navMetrics?.currentElevationM ?? 0} mdpl</span>
              </div>
              {route.hasTrafficData && (
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  Lalu lintas Google Maps Live
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
};
