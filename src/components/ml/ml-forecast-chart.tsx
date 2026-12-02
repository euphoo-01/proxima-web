'use client';

import { useState } from 'react';
import { formatMoney, formatNumber } from '@/application/formatters';
import type { MlForecastPoint, MlHistoryPoint } from '@/domain/ml/types';

interface MlForecastChartProps {
  ticker: string;
  currency: string;
  history: MlHistoryPoint[];
  forecast: MlForecastPoint[];
}

interface CombinedPoint {
  date: string;
  price: number;
  kind: 'HISTORY' | 'FORECAST';
}

const WIDTH = 880;
const HEIGHT = 270;
const PAD_LEFT = 72;
const PAD_RIGHT = 20;
const PAD_TOP = 20;
const PAD_BOTTOM = 30;

export function MlForecastChart({
  ticker,
  currency,
  history,
  forecast,
}: MlForecastChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const combined: CombinedPoint[] = [
    ...history.map((h) => ({ date: h.priceDate, price: h.closePrice, kind: 'HISTORY' as const })),
    ...forecast.map((f) => ({
      date: f.forecastDate,
      price: f.predictedPrice,
      kind: 'FORECAST' as const,
    })),
  ];

  if (combined.length === 0) {
    return (
      <div className="border border-[var(--border)] bg-[var(--surface)] p-6 text-xs text-[var(--ink-muted)]">
        Нет исторических и прогнозных точек для отображения графика.
      </div>
    );
  }

  const values = combined.map((p) => p.price);
  let minVal = Math.min(...values);
  let maxVal = Math.max(...values);
  if (minVal === maxVal) {
    const pad = minVal === 0 ? 10 : Math.abs(minVal) * 0.05;
    minVal -= pad;
    maxVal += pad;
  } else {
    const span = maxVal - minVal;
    minVal -= span * 0.08;
    maxVal += span * 0.08;
  }

  const plotW = WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const xFor = (idx: number) =>
    combined.length <= 1 ? PAD_LEFT + plotW / 2 : PAD_LEFT + (idx / (combined.length - 1)) * plotW;

  const yFor = (val: number) => {
    const ratio = (val - minVal) / (maxVal - minVal || 1);
    return PAD_TOP + plotH - ratio * plotH;
  };

  const splitIdx = history.length > 0 ? history.length - 1 : -1;

  const historyPath = history
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${xFor(idx).toFixed(1)},${yFor(pt.closePrice).toFixed(1)}`)
    .join(' ');

  // прогнозную линию соединяем от последнего фактического закрытия для наглядности разрыва горизонтов
  const forecastPoints: { x: number; y: number; date: string; price: number }[] = [];
  if (history.length > 0 && forecast.length > 0) {
    const lastHist = history[history.length - 1];
    forecastPoints.push({
      x: xFor(history.length - 1),
      y: yFor(lastHist.closePrice),
      date: lastHist.priceDate,
      price: lastHist.closePrice,
    });
  }
  forecast.forEach((pt, idx) => {
    const cIdx = history.length + idx;
    forecastPoints.push({
      x: xFor(cIdx),
      y: yFor(pt.predictedPrice),
      date: pt.forecastDate,
      price: pt.predictedPrice,
    });
  });

  const forecastPath = forecastPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(' ');

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < combined.length
      ? hoverIdx
      : combined.length - 1;
  const activePoint = combined[activeIdx];

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const v = minVal + (1 - t) * (maxVal - minVal);
    return {
      y: PAD_TOP + t * plotH,
      label: formatNumber(v, Math.abs(v) >= 1000 ? 0 : 2),
    };
  });

  return (
    <section className="border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
        <h3 className="text-sm font-semibold tracking-wider uppercase">
          {ticker} · История (30 дн.) и 5-дневный прогноз ML-1 ({currency})
        </h3>
        <div className="font-mono-tabular flex flex-wrap items-center gap-4 text-[11px] text-[var(--ink-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[var(--ink-muted)]" />
            Факт закрытия
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[var(--accent)]" />
            Прогноз Oracle GLM
          </span>
        </div>
      </div>

      {activePoint ? (
        <div className="font-mono-tabular grid grid-cols-3 gap-3 border-b border-[var(--border)] bg-[var(--surface-elevated)] px-5 py-2.5 text-xs">
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Дата</span>
            <span className="font-semibold">{activePoint.date}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Тип значения</span>
            <span className={activePoint.kind === 'FORECAST' ? 'font-semibold text-[var(--accent)]' : ''}>
              {activePoint.kind === 'FORECAST' ? 'Прогноз ML-1' : 'Факт закрытия'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Цена</span>
            <span className="font-semibold">
              {formatMoney(activePoint.price, currency, 4)}
            </span>
          </div>
        </div>
      ) : null}

      <div className="p-4">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={`График прогноза цены ${ticker}`}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * WIDTH;
            const ratio = Math.min(1, Math.max(0, (relX - PAD_LEFT) / (plotW || 1)));
            setHoverIdx(Math.round(ratio * Math.max(0, combined.length - 1)));
          }}
        >
          {yTicks.map((tick) => (
            <g key={tick.y}>
              <line
                x1={PAD_LEFT}
                y1={tick.y}
                x2={WIDTH - PAD_RIGHT}
                y2={tick.y}
                stroke="var(--border)"
                strokeDasharray="2 3"
              />
              <text
                x={PAD_LEFT - 8}
                y={tick.y + 3.5}
                textAnchor="end"
                fill="var(--ink-muted)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {splitIdx >= 0 ? (
            <g>
              <line
                x1={xFor(splitIdx)}
                y1={PAD_TOP}
                x2={xFor(splitIdx)}
                y2={PAD_TOP + plotH}
                stroke="var(--ink-muted)"
                strokeWidth={1}
                strokeDasharray="4 4"
              />
              <text
                x={Math.min(WIDTH - PAD_RIGHT - 80, xFor(splitIdx) + 5)}
                y={PAD_TOP + 11}
                fill="var(--ink-muted)"
                fontSize="9"
                fontFamily="var(--font-mono)"
              >
                Граница прогноза
              </text>
            </g>
          ) : null}

          {history.length > 1 ? (
            <path
              d={historyPath}
              fill="none"
              stroke="var(--ink-muted)"
              strokeWidth={1.8}
              strokeLinejoin="miter"
              strokeLinecap="square"
            />
          ) : null}

          {forecastPoints.length > 1 ? (
            <path
              d={forecastPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2.4}
              strokeDasharray="5 3"
              strokeLinejoin="miter"
              strokeLinecap="square"
            />
          ) : null}

          {forecast.map((pt, idx) => (
            <rect
              key={pt.forecastDate}
              x={xFor(history.length + idx) - 3}
              y={yFor(pt.predictedPrice) - 3}
              width={6}
              height={6}
              fill="var(--accent)"
            />
          ))}

          {activePoint ? (
            <g>
              <line
                x1={xFor(activeIdx)}
                y1={PAD_TOP}
                x2={xFor(activeIdx)}
                y2={PAD_TOP + plotH}
                stroke="var(--ink)"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <rect
                x={xFor(activeIdx) - 4}
                y={yFor(activePoint.price) - 4}
                width={8}
                height={8}
                fill="var(--bg)"
                stroke={activePoint.kind === 'FORECAST' ? 'var(--accent)' : 'var(--ink)'}
                strokeWidth={2}
              />
            </g>
          ) : null}

          <text
            x={PAD_LEFT}
            y={HEIGHT - 8}
            fill="var(--ink-muted)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            {combined[0]?.date}
          </text>
          {combined.length > 1 ? (
            <text
              x={WIDTH - PAD_RIGHT}
              y={HEIGHT - 8}
              textAnchor="end"
              fill="var(--ink-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {combined[combined.length - 1]?.date}
            </text>
          ) : null}
        </svg>
      </div>
    </section>
  );
}
