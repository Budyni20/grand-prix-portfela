import { useMemo, useState } from 'react';
import type { IndicatorSeries } from '../../types/macro';
import { formatPL } from '../../data/analytics';

interface LineChartCardProps {
  series: IndicatorSeries;
  badgeText: string;
  carLabel: string;
}

const CHART_W = 560;
const CHART_H = 264;
const PAD = { top: 24, right: 24, bottom: 46, left: 54 };

/**
 * Pure line-chart component completely decoupled from file/API import logic.
 * Preserves null observations as genuine gaps (discontinuous path segments + explicit missing-data markers).
 */
export function LineChartCard({ series, badgeText, carLabel }: LineChartCardProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const innerW = CHART_W - PAD.left - PAD.right;
  const innerH = CHART_H - PAD.top - PAD.bottom;

  const { minY, maxY, ticksY, coords, segments } = useMemo(() => {
    const validVals = series.points
      .map((p) => p.value)
      .filter((v): v is number => v !== null);

    let minVal = validVals.length ? Math.min(...validVals) : 0;
    let maxVal = validVals.length ? Math.max(...validVals) : 10;

    if (minVal === maxVal) {
      minVal -= 2;
      maxVal += 2;
    } else {
      const margin = (maxVal - minVal) * 0.16;
      minVal = Math.min(minVal - margin, minVal >= 0 ? 0 : minVal - margin);
      maxVal = maxVal + margin;
    }

    const tickCount = 5;
    const ticks: number[] = [];
    for (let i = 0; i < tickCount; i++) {
      ticks.push(minVal + ((maxVal - minVal) * i) / (tickCount - 1));
    }

    const n = series.points.length;
    const ptCoords = series.points.map((pt, i) => {
      const x =
        n <= 1
          ? PAD.left + innerW / 2
          : PAD.left + (i / (n - 1)) * innerW;
      const y =
        pt.value === null
          ? null
          : PAD.top + innerH - ((pt.value - minVal) / (maxVal - minVal)) * innerH;
      return { ...pt, x, y, index: i };
    });

    const segs: Array<Array<{ x: number; y: number }>> = [];
    let currentSeg: Array<{ x: number; y: number }> = [];
    for (const c of ptCoords) {
      if (c.y !== null) {
        currentSeg.push({ x: c.x, y: c.y });
      } else if (currentSeg.length > 0) {
        segs.push(currentSeg);
        currentSeg = [];
      }
    }
    if (currentSeg.length > 0) segs.push(currentSeg);

    return {
      minY: minVal,
      maxY: maxVal,
      ticksY: ticks,
      coords: ptCoords,
      segments: segs,
    };
  }, [series.points, innerW, innerH]);

  const zeroY =
    minY < 0 && maxY > 0
      ? PAD.top + innerH - ((0 - minY) / (maxY - minY)) * innerH
      : null;

  const hovered = hoverIdx !== null ? coords[hoverIdx] : null;
  const missingCount = series.points.filter((p) => p.value === null).length;

  return (
    <div className="relative rounded-2xl border border-white/[0.08] bg-zinc-900/70 p-5 backdrop-blur-xl">
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: series.color }}
            />
            <span className="font-mono-tech text-[10.5px] uppercase tracking-wider text-zinc-400">
              {carLabel} · {badgeText}
            </span>
          </div>
          <h3 className="font-display mt-1 text-lg font-bold tracking-tight text-zinc-50">
            {series.name}
          </h3>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono-tech rounded-lg border border-white/[0.08] bg-zinc-950/60 px-2.5 py-1 text-xs font-medium text-zinc-300">
            Jednostka: {series.unit}
          </span>
          {missingCount > 0 && (
            <span className="font-mono-tech rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200">
              Braki danych: {missingCount}
            </span>
          )}
        </div>
      </div>

      {/* Hover telemetry readout strip */}
      <div className="mb-2 flex min-h-[28px] items-center justify-between rounded-lg border border-white/[0.06] bg-zinc-950/70 px-3 py-1 text-xs">
        {hovered ? (
          <>
            <span className="font-mono-tech text-zinc-400">
              Okres: <strong className="text-zinc-100">{hovered.date}</strong>
            </span>
            <span
              className="font-mono-tech font-bold"
              style={{ color: hovered.value === null ? '#FBBF24' : series.accentGlow }}
            >
              {hovered.value === null
                ? 'Brak danych (pusta obserwacja)'
                : `${formatPL(hovered.value)} ${series.unit}`}
            </span>
          </>
        ) : (
          <span className="text-zinc-500">
            Najedź na punkt na wykresie, aby sprawdzić dokładną wartość obserwacji.
          </span>
        )}
      </div>

      {/* Responsive SVG Line Chart */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={`Wykres liniowy: ${series.name} (${series.unit})`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={`grad-${series.name.replace(/\W+/g, '')}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={series.color} stopOpacity="0.18" />
              <stop offset="100%" stopColor={series.color} stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Y-Axis Ticks */}
          {ticksY.map((tick, idx) => {
            const y = PAD.top + innerH - ((tick - minY) / (maxY - minY)) * innerH;
            return (
              <g key={idx}>
                <line
                  x1={PAD.left}
                  y1={y}
                  x2={CHART_W - PAD.right}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="1"
                />
                <text
                  x={PAD.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#A1A1AA"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatPL(tick, 1)}
                </text>
              </g>
            );
          })}

          {/* Highlighted Zero Reference Line */}
          {zeroY !== null && (
            <g>
              <line
                x1={PAD.left}
                y1={zeroY}
                x2={CHART_W - PAD.right}
                y2={zeroY}
                stroke="rgba(244, 244, 245, 0.3)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={CHART_W - PAD.right - 2}
                y={zeroY - 5}
                textAnchor="end"
                fill="#D4D4D8"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                0{series.unit}
              </text>
            </g>
          )}

          {/* Axis Borders */}
          <line
            x1={PAD.left}
            y1={PAD.top}
            x2={PAD.left}
            y2={PAD.top + innerH}
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1"
          />
          <line
            x1={PAD.left}
            y1={PAD.top + innerH}
            x2={CHART_W - PAD.right}
            y2={PAD.top + innerH}
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1"
          />

          {/* Axis Titles */}
          <text
            x={14}
            y={PAD.top + innerH / 2}
            transform={`rotate(-90 14 ${PAD.top + innerH / 2})`}
            textAnchor="middle"
            fill="#71717A"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            {`Wartość (${series.unit})`}
          </text>
          <text
            x={PAD.left + innerW / 2}
            y={CHART_H - 6}
            textAnchor="middle"
            fill="#71717A"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            Okres (rok)
          </text>

          {/* Subtle Area Fill under each contiguous non-null segment */}
          {segments.map((seg, sIdx) => {
            if (seg.length < 2) return null;
            const dArea =
              `M ${seg[0].x} ${PAD.top + innerH} ` +
              seg.map((pt) => `L ${pt.x} ${pt.y}`).join(' ') +
              ` L ${seg[seg.length - 1].x} ${PAD.top + innerH} Z`;
            return (
              <path
                key={`area-${sIdx}`}
                d={dArea}
                fill={`url(#grad-${series.name.replace(/\W+/g, '')})`}
              />
            );
          })}

          {/* Contiguous Line Segments (Strictly broken at null gaps!) */}
          {segments.map((seg, sIdx) => {
            if (seg.length < 2) return null;
            const dLine = seg
              .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
              .join(' ');
            return (
              <path
                key={`line-${sIdx}`}
                d={dLine}
                fill="none"
                stroke={series.color}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}

          {/* Vertical Hover Crosshair */}
          {hovered && (
            <line
              x1={hovered.x}
              y1={PAD.top}
              x2={hovered.x}
              y2={PAD.top + innerH}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Data Points, Missing-Value Gap Markers & X-Axis Labels */}
          {coords.map((pt, idx) => {
            const isHovered = hoverIdx === idx;
            const showLabel =
              coords.length <= 12 || idx % 2 === 0 || idx === coords.length - 1;
            const hitWidth =
              coords.length <= 1 ? innerW : innerW / Math.max(1, coords.length - 1);

            return (
              <g
                key={pt.date}
                onMouseEnter={() => setHoverIdx(idx)}
                className="cursor-pointer"
              >
                <rect
                  x={pt.x - hitWidth / 2}
                  y={PAD.top}
                  width={Math.max(22, hitWidth)}
                  height={innerH + 24}
                  fill="transparent"
                />

                {pt.y !== null ? (
                  <>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 6 : 3.8}
                      fill={series.color}
                      stroke="#18181B"
                      strokeWidth="2"
                    />
                    {(isHovered || coords.length <= 6) && (
                      <text
                        x={pt.x}
                        y={pt.y - 10}
                        textAnchor="middle"
                        fill="#FAFAFA"
                        fontSize="10.5"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {`${formatPL(pt.value)}${series.unit}`}
                      </text>
                    )}
                  </>
                ) : (
                  <g>
                    <line
                      x1={pt.x}
                      y1={PAD.top + 8}
                      x2={pt.x}
                      y2={PAD.top + innerH - 4}
                      stroke="rgba(251, 191, 36, 0.4)"
                      strokeWidth="1.2"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={pt.x}
                      y={PAD.top + 18}
                      textAnchor="middle"
                      fill="#FBBF24"
                      fontSize="9.5"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      brak
                    </text>
                  </g>
                )}

                {showLabel && (
                  <text
                    x={pt.x}
                    y={PAD.top + innerH + 17}
                    textAnchor="middle"
                    fill={isHovered ? '#FAFAFA' : '#A1A1AA'}
                    fontSize="10.5"
                    fontWeight={isHovered ? '700' : '500'}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pt.date}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Optional Indicator Definition */}
      {series.definition && (
        <p className="mt-2 border-t border-white/[0.06] pt-2 text-[11.5px] leading-relaxed text-zinc-400">
          {series.definition}
        </p>
      )}
    </div>
  );
}
