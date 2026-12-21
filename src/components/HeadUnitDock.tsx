import React, { useEffect, useState } from 'react';
import {
  Battery,
  Columns2,
  Gauge,
  HardDriveDownload,
  Map as MapIcon,
  Maximize2,
  Moon,
  Route as RouteIcon,
  Sun,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';

export type HeadUnitTab = 'explore' | 'route' | 'speedo' | 'battery' | 'offline';

interface HeadUnitDockProps {
  activeTab: HeadUnitTab;
  onSelectTab: (tab: HeadUnitTab) => void;
  isMapExpanded: boolean;
  onToggleMapExpanded: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  isOnline: boolean;
  forceOfflineMode: boolean;
  socPercent: number;
}

const DOCK_ITEMS: { id: HeadUnitTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'explore', label: 'Peta', icon: MapIcon },
  { id: 'route', label: 'Rute', icon: RouteIcon },
  { id: 'speedo', label: 'Speedo', icon: Gauge },
  { id: 'battery', label: 'Fox 350', icon: Battery },
  { id: 'offline', label: 'Offline', icon: HardDriveDownload },
];

export const HeadUnitDock: React.FC<HeadUnitDockProps> = ({
  activeTab,
  onSelectTab,
  isMapExpanded,
  onToggleMapExpanded,
  darkMode,
  onToggleDarkMode,
  voiceEnabled,
  onToggleVoice,
  isOnline,
  forceOfflineMode,
  socPercent,
}) => {
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const update = () => {
      setClockText(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      );
    };
    update();
    const id = window.setInterval(update, 15000);
    return () => window.clearInterval(id);
  }, []);

  const offlineActive = !isOnline || forceOfflineMode;

  return (
    <aside
      aria-label="Dock Head Unit"
      className="hidden md:flex flex-col items-center justify-between w-[80px] shrink-0 rounded-2xl bg-white dark:bg-[#0B111C] border border-slate-200 dark:border-slate-800/90 py-3 px-2 select-none shadow-sm"
    >
      {/* Top Clock + Connectivity Status */}
      <div className="w-full flex flex-col items-center gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800/80">
        <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white tracking-tight">
          {clockText}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {offlineActive ? (
            <WifiOff className="w-3.5 h-3.5 text-amber-500" aria-label="Mode Offline" />
          ) : (
            <Wifi className="w-3.5 h-3.5 text-emerald-500" aria-label="Online" />
          )}
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {socPercent}%
          </span>
        </div>
      </div>

      {/* Primary Head Unit Launcher Buttons */}
      <nav className="w-full flex flex-col items-center gap-2 my-auto py-2">
        {DOCK_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id && !isMapExpanded;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`w-full min-h-[54px] rounded-2xl flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                active
                  ? 'bg-[#1A73E8] text-white shadow-md shadow-blue-500/20'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-semibold leading-none whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Head Unit Quick Hardware Controls */}
      <div className="w-full flex flex-col items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
        <button
          type="button"
          onClick={onToggleMapExpanded}
          title={isMapExpanded ? 'Tampilan Split Dashboard' : 'Peta Layar Penuh'}
          aria-label={isMapExpanded ? 'Aktifkan tampilan split dashboard' : 'Perluas peta layar penuh'}
          className={`w-full min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
            isMapExpanded
              ? 'bg-emerald-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {isMapExpanded ? <Columns2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onToggleVoice}
          title={voiceEnabled ? 'Bisukan Panduan Suara' : 'Aktifkan Panduan Suara'}
          aria-label={voiceEnabled ? 'Bisukan panduan suara' : 'Aktifkan panduan suara'}
          className={`w-full min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
            voiceEnabled
              ? 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
          }`}
        >
          {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onToggleDarkMode}
          title={darkMode ? 'Mode Siang Head Unit' : 'Mode Malam Head Unit'}
          aria-label={darkMode ? 'Ubah ke mode siang' : 'Ubah ke mode malam'}
          className="w-full min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
        </button>

        <div className="pt-0.5 flex items-center justify-center text-[#1A73E8] dark:text-blue-400">
          <Zap className="w-4 h-4 fill-current" />
        </div>
      </div>
    </aside>
  );
};
