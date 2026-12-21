import React from 'react';
import { RIDE_MODE_PROFILES } from '../data/fox350Physics';
import { RideMode } from '../types/navigation';

interface SpeedometerGaugeProps {
  speedKmh: number;
  rideMode: RideMode;
  powerKw?: number;
  isNavigating?: boolean;
  isRegenActive?: boolean;
  size?: 'compact' | 'large';
  onClick?: () => void;
}

const MAX_DIAL_SPEED = 120;
const START_ANGLE = -215; // degrees (0 km/h at bottom-left)
const SWEEP_ANGLE = 250; // degrees (120 km/h at bottom-right)

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const SpeedometerGauge: React.FC<SpeedometerGaugeProps> = ({
  speedKmh,
  rideMode,
  powerKw = 0,
  isNavigating = false,
  isRegenActive = false,
  size = 'large',
  onClick,
}) => {
  const clampedSpeed = Math.max(0, Math.min(MAX_DIAL_SPEED, speedKmh));
  const modeMax = RIDE_MODE_PROFILES[rideMode].maxSpeedKmh;
  const speedRatio = clampedSpeed / MAX_DIAL_SPEED;
  const currentAngle = START_ANGLE + speedRatio * SWEEP_ANGLE;

  const isCompact = size === 'compact';
  const cx = 120;
  const cy = 120;
  const trackRadius = 92;

  const activeColor = isRegenActive
    ? '#10B981'
    : clampedSpeed > modeMax
      ? '#EF4444'
      : clampedSpeed >= modeMax * 0.85
        ? '#F59E0B'
        : rideMode === 'eco'
          ? '#10B981'
          : rideMode === 'sport'
            ? '#F59E0B'
            : '#1A73E8';

  const bgArcPath = describeArc(cx, cy, trackRadius, START_ANGLE, START_ANGLE + SWEEP_ANGLE);
  const activeEndAngle =
    clampedSpeed > 0.5 ? START_ANGLE + speedRatio * SWEEP_ANGLE : START_ANGLE + 0.5;
  const activeArcPath = describeArc(cx, cy, trackRadius, START_ANGLE, activeEndAngle);

  // Mode limit tick angle
  const limitAngle = START_ANGLE + (modeMax / MAX_DIAL_SPEED) * SWEEP_ANGLE;
  const limitOuter = polarToCartesian(cx, cy, trackRadius + 8, limitAngle);
  const limitInner = polarToCartesian(cx, cy, trackRadius - 6, limitAngle);

  // Needle tip and base points
  const needleTip = polarToCartesian(cx, cy, trackRadius - 12, currentAngle);
  const needleTail = polarToCartesian(cx, cy, 18, currentAngle + 180);

  const majorTicks = [0, 20, 40, 60, 80, 100, 120];
  const minorTicks = [10, 30, 50, 70, 90, 110];

  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      {...(onClick
        ? {
            type: 'button' as const,
            onClick,
            title: 'Buka Tampilan Speedometer Kokpit',
            'aria-label': `Speedometer ${Math.round(clampedSpeed)} km per jam`,
          }
        : {})}
      className={`relative select-none flex flex-col items-center justify-center ${
        onClick
          ? 'cursor-pointer rounded-2xl hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors p-1'
          : ''
      } ${isCompact ? 'w-[126px] h-[116px]' : 'w-full max-w-[300px] aspect-square'}`}
    >
      <svg
        viewBox="0 0 240 225"
        className="w-full h-full overflow-visible"
        role={onClick ? undefined : 'img'}
        aria-label={`Speedometer ${Math.round(clampedSpeed)} km/j`}
      >
        <defs>
          <radialGradient id={`dialGlow-${size}`} cx="50%" cy="52%" r="50%">
            <stop offset="0%" stopColor={activeColor} stopOpacity="0.16" />
            <stop offset="70%" stopColor={activeColor} stopOpacity="0.03" />
            <stop offset="100%" stopColor={activeColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Subtle ambient dial glow */}
        <circle cx={cx} cy={cy} r={84} fill={`url(#dialGlow-${size})`} />

        {/* Outer metallic ring */}
        <circle
          cx={cx}
          cy={cy}
          r={106}
          fill="none"
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
          strokeWidth={isCompact ? 2 : 1.5}
        />

        {/* Background sweep track */}
        <path
          d={bgArcPath}
          fill="none"
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800/90"
          strokeWidth={isCompact ? 12 : 11}
          strokeLinecap="round"
        />

        {/* Active speed arc */}
        {clampedSpeed > 0 && (
          <path
            d={activeArcPath}
            fill="none"
            stroke={activeColor}
            strokeWidth={isCompact ? 12 : 11}
            strokeLinecap="round"
            className="transition-all duration-300 ease-out"
          />
        )}

        {/* Mode max speed cap marker */}
        <line
          x1={limitInner.x}
          y1={limitInner.y}
          x2={limitOuter.x}
          y2={limitOuter.y}
          stroke="#EF4444"
          strokeWidth={isCompact ? 2.5 : 2}
          strokeLinecap="round"
          opacity={0.75}
        />

        {/* Minor ticks */}
        {!isCompact &&
          minorTicks.map((val) => {
            const ang = START_ANGLE + (val / MAX_DIAL_SPEED) * SWEEP_ANGLE;
            const p1 = polarToCartesian(cx, cy, trackRadius - 10, ang);
            const p2 = polarToCartesian(cx, cy, trackRadius - 15, ang);
            return (
              <line
                key={val}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="currentColor"
                className="text-slate-400 dark:text-slate-600"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            );
          })}

        {/* Major ticks & numerals */}
        {majorTicks.map((val) => {
          const ang = START_ANGLE + (val / MAX_DIAL_SPEED) * SWEEP_ANGLE;
          const p1 = polarToCartesian(cx, cy, trackRadius - 9, ang);
          const p2 = polarToCartesian(cx, cy, trackRadius - (isCompact ? 17 : 19), ang);
          const labelPos = polarToCartesian(cx, cy, trackRadius - (isCompact ? 29 : 32), ang);
          const passed = clampedSpeed >= val;

          return (
            <g key={val}>
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="currentColor"
                className={
                  passed
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }
                strokeWidth={isCompact ? 2.5 : 2}
                strokeLinecap="round"
              />
              {(!isCompact || val % 40 === 0) && (
                <text
                  x={labelPos.x}
                  y={labelPos.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className={`font-mono tabular-nums font-semibold ${
                    isCompact ? 'text-[12px]' : 'text-[11px]'
                  } ${
                    passed
                      ? 'fill-slate-900 dark:fill-slate-100'
                      : 'fill-slate-400 dark:fill-slate-500'
                  }`}
                >
                  {val}
                </text>
              )}
            </g>
          );
        })}

        {/* Analog Speed Needle */}
        <g className="transition-all duration-300 ease-out">
          <line
            x1={needleTail.x}
            y1={needleTail.y}
            x2={needleTip.x}
            y2={needleTip.y}
            stroke={activeColor}
            strokeWidth={isCompact ? 4 : 3.5}
            strokeLinecap="round"
          />
          <circle
            cx={cx}
            cy={cy}
            r={isCompact ? 7 : 8}
            fill="currentColor"
            className="text-slate-800 dark:text-slate-200"
          />
          <circle cx={cx} cy={cy} r={isCompact ? 3.5 : 4} fill={activeColor} />
        </g>

        {/* Center Digital Speed Readout */}
        <g transform={`translate(${cx}, ${cy + (isCompact ? 42 : 46)})`}>
          <text
            x="0"
            y="0"
            textAnchor="middle"
            className={`font-mono tabular-nums font-bold fill-slate-900 dark:fill-white ${
              isCompact ? 'text-[38px]' : 'text-[44px]'
            }`}
          >
            {Math.round(clampedSpeed)}
          </text>
          <text
            x="0"
            y={isCompact ? 18 : 20}
            textAnchor="middle"
            className="text-[11px] font-semibold tracking-wider fill-slate-500 dark:fill-slate-400"
          >
            km/j
          </text>
        </g>

        {/* Bottom Status Pill inside Dial */}
        {!isCompact && (
          <g transform={`translate(${cx}, ${cy + 88})`}>
            <text
              x="0"
              y="0"
              textAnchor="middle"
              className="text-[11px] font-mono tabular-nums font-semibold fill-emerald-600 dark:fill-emerald-400"
            >
              {isRegenActive
                ? `REGEN ${Math.abs(powerKw).toFixed(1)} kW`
                : powerKw > 0.05
                  ? `OUTPUT ${powerKw.toFixed(1)} kW`
                  : isNavigating
                    ? 'DRIVE · NAV AKTIF'
                    : 'READY · FOX 350'}
            </text>
          </g>
        )}
      </svg>
    </Wrapper>
  );
};
