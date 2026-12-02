'use client';

import { useState } from 'react';
import { formatDateTimeRu, formatMoney, formatNumber } from '@/application/formatters';
import type { PriceHistoryPoint } from '@/domain/market/types';

interface PriceHistoryChartProps {
  points: PriceHistoryPoint[];
  currency: string;
  vwap: number | null;
}

const WIDTH = 860;
const HEIGHT = 260;
const PAD_LEFT = 68;
const PAD_RIGHT = 18;
const PAD_TOP = 18;
const PAD_BOTTOM = 62;

export function PriceHistoryChart({ points, currency, vwap }: PriceHistoryChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
        Котировки за выбранный интервал отсутствуют. Нажмите «Обновить котировки», чтобы загрузить
        историю из API.
      </div>
    );
  }

  const allPrices = points.map((p) => p.price);
  if (vwap !== null) allPrices.push(vwap);
  let minP = Math.min(...allPrices);
  let maxP = Math.max(...allPrices);
  if (minP === maxP) {
    const d = minP === 0 ? 1 : minP * 0.05;
    minP -= d;
    maxP += d;
  } else {
    const span = maxP - minP;
    minP -= span * 0.08;
    maxP += span * 0.08;
  }

  const volumes = points.map((p) => p.volume ?? 0);
  const maxVol = Math.max(...volumes, 0);

  const plotW = WIDTH - PAD_LEFT - PAD_RIGHT;
  const pricePlotH = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const volTop = HEIGHT - PAD_BOTTOM + 10;
  const volH = 30;

  const xFor = (idx: number) =>
    points.length <= 1 ? PAD_LEFT + plotW / 2 : PAD_LEFT + (idx / (points.length - 1)) * plotW;

  const yFor = (val: number) =>
    PAD_TOP + pricePlotH - ((val - minP) / (maxP - minP || 1)) * pricePlotH;

  const pathD = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${xFor(idx).toFixed(1)},${yFor(p.price).toFixed(1)}`)
    .join(' ');

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length
      ? hoverIdx
      : points.length - 1;
  const active = points[activeIdx];
  const barWidth = Math.max(2, Math.min(10, plotW / Math.max(points.length, 1) - 1));

  return (
    <section className="border border-[var(--border)] bg-[var(--surface)]">
      {active ? (
        <div className="font-mono-tabular grid grid-cols-2 gap-3 border-b border-[var(--border)] bg-[var(--surface-elevated)] px-5 py-3 text-xs sm:grid-cols-6">
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Время</span>
            <span className="font-semibold">{formatDateTimeRu(active.priceTimeUtc)}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Close</span>
            <span className="font-semibold">{formatMoney(active.price, currency, 4)}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Open</span>
            <span>{active.openPrice !== null ? formatNumber(active.openPrice, 4) : '—'}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">High / Low</span>
            <span>
              {active.highPrice !== null && active.lowPrice !== null
                ? `${formatNumber(active.highPrice, 2)} / ${formatNumber(active.lowPrice, 2)}`
                : '—'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Объём</span>
            <span>{active.volume !== null ? formatNumber(active.volume, 0) : 'Нет'}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Источник</span>
            <span>{active.source}</span>
          </div>
        </div>
      ) : null}

      <div className="p-4">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label="График цены и объёмов инструмента"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * WIDTH;
            const ratio = Math.min(1, Math.max(0, (relX - PAD_LEFT) / (plotW || 1)));
            setHoverIdx(Math.round(ratio * Math.max(0, points.length - 1)));
          }}
        >
          {[0, 0.5, 1].map((t) => {
            const val = minP + (1 - t) * (maxP - minP);
            const y = PAD_TOP + t * pricePlotH;
            return (
              <g key={t}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={WIDTH - PAD_RIGHT}
                  y2={y}
                  stroke="var(--border)"
                  strokeDasharray="2 3"
                />
                <text
                  x={PAD_LEFT - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                >
                  {formatNumber(val, 2)}
                </text>
              </g>
            );
          })}

          {vwap !== null ? (
            <g>
              <line
                x1={PAD_LEFT}
                y1={yFor(vwap)}
                x2={WIDTH - PAD_RIGHT}
                y2={yFor(vwap)}
                stroke="var(--gain)"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <text
                x={WIDTH - PAD_RIGHT}
                y={yFor(vwap) - 4}
                textAnchor="end"
                fill="var(--gain)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                VWAP {formatNumber(vwap, 2)}
              </text>
            </g>
          ) : null}

          {maxVol > 0
            ? points.map((pt, idx) => {
                if (!pt.volume || pt.volume <= 0) return null;
                const h = (pt.volume / maxVol) * volH;
                return (
                  <rect
                    key={`vol-${pt.priceTimeUtc}-${idx}`}
                    x={xFor(idx) - barWidth / 2}
                    y={volTop + volH - h}
                    width={barWidth}
                    height={h}
                    fill="var(--ink-muted)"
                    opacity={0.45}
                  />
                );
              })
            : null}

          <path
            d={pathD}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="miter"
            strokeLinecap="square"
          />

          {active ? (
            <g>
              <line
                x1={xFor(activeIdx)}
                y1={PAD_TOP}
                x2={xFor(activeIdx)}
                y2={PAD_TOP + pricePlotH}
                stroke="var(--ink)"
                strokeDasharray="3 3"
              />
              <rect
                x={xFor(activeIdx) - 3.5}
                y={yFor(active.price) - 3.5}
                width={7}
                height={7}
                fill="var(--bg)"
                stroke="var(--accent)"
                strokeWidth={2}
              />
            </g>
          ) : null}

          <text
            x={PAD_LEFT}
            y={HEIGHT - 6}
            fill="var(--ink-muted)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            {points[0]?.priceTimeUtc.slice(0, 10)}
          </text>
          {points.length > 1 ? (
            <text
              x={WIDTH - PAD_RIGHT}
              y={HEIGHT - 6}
              textAnchor="end"
              fill="var(--ink-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {points[points.length - 1]?.priceTimeUtc.slice(0, 10)}
            </text>
          ) : null}
        </svg>
      </div>
    </section>
  );
}
