import React from 'react';
import { ElevationSample } from '../types/navigation';

interface ElevationBatteryChartProps {
  profile: ElevationSample[];
  reserveMinPercent: number;
}

export const ElevationBatteryChart: React.FC<ElevationBatteryChartProps> = ({
  profile,
  reserveMinPercent,
}) => {
  if (profile.length < 2) return null;

  const width = 340;
  const height = 116;
  const padX = 8;
  const padY = 12;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const maxDist = Math.max(1, profile[profile.length - 1].distanceKm);
  const maxElev = Math.max(300, ...profile.map((p) => p.elevationM));
  const minElev = Math.min(0, ...profile.map((p) => p.elevationM));
  const elevSpan = Math.max(100, maxElev - minElev);

  const elevPoints = profile.map((p) => {
    const x = padX + (p.distanceKm / maxDist) * innerW;
    const y = padY + innerH - ((p.elevationM - minElev) / elevSpan) * (innerH * 0.85);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const elevArea = `${padX},${height - padY} ${elevPoints.join(' ')} ${padX + innerW},${height - padY}`;

  const socPoints = profile.map((p) => {
    const x = padX + (p.distanceKm / maxDist) * innerW;
    const clampedSoc = Math.max(0, Math.min(100, p.socPercent));
    const y = padY + innerH - (clampedSoc / 100) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const reserveY = padY + innerH - (reserveMinPercent / 100) * innerH;
  const lastSample = profile[profile.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1.5">
        <span>Profil Elevasi (mdpl) &amp; Sisa Baterai (%)</span>
        <span className="font-mono tabular-nums">
          Puncak {maxElev}m · Tiba {Math.max(0, Math.round(lastSample.socPercent))}%
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-28 overflow-visible"
        role="img"
        aria-label="Grafik elevasi jalan dan proyeksi baterai Polytron Fox 350"
      >
        <defs>
          <linearGradient id="elevGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#64748b" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#64748b" stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {/* Elevation terrain fill */}
        <polygon points={elevArea} fill="url(#elevGrad)" />
        <polyline
          points={elevPoints.join(' ')}
          fill="none"
          stroke="#94a3b8"
          strokeWidth="1.5"
        />

        {/* Reserve battery threshold dashed line */}
        <line
          x1={padX}
          y1={reserveY}
          x2={padX + innerW}
          y2={reserveY}
          stroke="#ef4444"
          strokeWidth="1"
          strokeDasharray="4 3"
          opacity="0.7"
        />

        {/* Battery SoC Curve */}
        <polyline
          points={socPoints.join(' ')}
          fill="none"
          stroke={lastSample.socPercent <= reserveMinPercent ? '#ef4444' : '#10b981'}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
        <span>0 km</span>
        <span className="text-rose-500 dark:text-rose-400">Batas aman {reserveMinPercent}%</span>
        <span>{maxDist.toFixed(1)} km</span>
      </div>
    </div>
  );
};
