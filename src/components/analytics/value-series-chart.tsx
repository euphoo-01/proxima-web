'use client';

import { useState } from 'react';
import { formatMoney, formatNumber } from '@/application/formatters';
import type { PortfolioSeriesPoint } from '@/domain/analytics/types';

interface ValueSeriesChartProps {
  series: PortfolioSeriesPoint[];
  baseCurrency: string;
}

const WIDTH = 880;
const HEIGHT = 260;
const PAD_LEFT = 68;
const PAD_RIGHT = 18;
const PAD_TOP = 18;
const PAD_BOTTOM = 28;

export function ValueSeriesChart({ series, baseCurrency }: ValueSeriesChartProps) {
  const [mode, setMode] = useState<'value' | 'drawdown'>('value');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
        За выбранный период нет операций или дневных наблюдений для построения графика.
      </div>
    );
  }

  const values = series
    .map((p) => (mode === 'value' ? p.totalValue : p.drawdownPercent))
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const incompleteDays = series.filter((p) => !p.complete).length;

  let minVal = values.length > 0 ? Math.min(...values) : 0;
  let maxVal = values.length > 0 ? Math.max(...values) : 100;
  if (mode === 'drawdown') {
    minVal = 0;
    maxVal = Math.max(maxVal, 1);
  } else if (minVal === maxVal) {
    const pad = minVal === 0 ? 10 : Math.abs(minVal) * 0.05;
    minVal -= pad;
    maxVal += pad;
  } else {
    const span = maxVal - minVal;
    minVal -= span * 0.06;
    maxVal += span * 0.06;
  }

  const plotW = WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const xFor = (idx: number) =>
    series.length <= 1
      ? PAD_LEFT + plotW / 2
      : PAD_LEFT + (idx / (series.length - 1)) * plotW;

  const yFor = (val: number) => {
    const ratio = (val - minVal) / (maxVal - minVal || 1);
    return mode === 'drawdown'
      ? PAD_TOP + ratio * plotH
      : PAD_TOP + plotH - ratio * plotH;
  };

  // строим сегменты пути с честным разрывом на днях, где не хватает цен или курсов
  const segments: string[] = [];
  let currentPath = '';
  series.forEach((pt, idx) => {
    const raw = mode === 'value' ? pt.totalValue : pt.drawdownPercent;
    if (raw === null || !Number.isFinite(raw)) {
      if (currentPath) {
        segments.push(currentPath);
        currentPath = '';
      }
      return;
    }
    const cmd = currentPath === '' ? 'M' : 'L';
    currentPath += `${cmd}${xFor(idx).toFixed(1)},${yFor(raw).toFixed(1)} `;
  });
  if (currentPath) {
    segments.push(currentPath);
  }

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < series.length
      ? hoverIdx
      : series.length - 1;
  const activePoint = series[activeIdx];
  const activeMetricVal =
    activePoint && (mode === 'value' ? activePoint.totalValue : activePoint.drawdownPercent);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const v =
      mode === 'drawdown' ? minVal + t * (maxVal - minVal) : minVal + (1 - t) * (maxVal - minVal);
    return {
      y: PAD_TOP + t * plotH,
      label:
        mode === 'drawdown' ? `-${formatNumber(v, 1)}%` : formatNumber(v, Math.abs(v) >= 1000 ? 0 : 2),
    };
  });

  return (
    <section className="border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            {mode === 'value' ? 'Динамика стоимости портфеля' : 'Профиль просадки (Drawdown)'}
          </h2>
          {incompleteDays > 0 ? (
            <span className="font-mono-tabular border border-[var(--warn)] px-2 py-0.5 text-[11px] text-[var(--warn)]">
              Пропуски данных: {incompleteDays} дн.
            </span>
          ) : null}
        </div>

        <div className="flex border border-[var(--border)]">
          <button
            type="button"
            onClick={() => setMode('value')}
            className={`cursor-pointer px-3 py-1.5 text-xs font-medium uppercase ${
              mode === 'value'
                ? 'bg-[var(--accent)] font-semibold text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Стоимость ({baseCurrency})
          </button>
          <button
            type="button"
            onClick={() => setMode('drawdown')}
            className={`cursor-pointer border-l border-[var(--border)] px-3 py-1.5 text-xs font-medium uppercase ${
              mode === 'drawdown'
                ? 'bg-[var(--accent)] font-semibold text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Просадка %
          </button>
        </div>
      </div>

      {/* телеметрия выбранной/последней точки */}
      {activePoint ? (
        <div className="font-mono-tabular grid grid-cols-2 gap-3 border-b border-[var(--border)] bg-[var(--surface-elevated)] px-5 py-2.5 text-xs sm:grid-cols-6">
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Дата</span>
            <span className="font-semibold">{activePoint.date}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Стоимость</span>
            <span className="font-semibold">
              {formatMoney(activePoint.totalValue, baseCurrency)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Деньги</span>
            <span>{formatMoney(activePoint.cashValue, baseCurrency)}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Активы</span>
            <span>{formatMoney(activePoint.assetValue, baseCurrency)}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Доходн. дня</span>
            <span
              className={
                activePoint.dailyReturnPercent !== null && activePoint.dailyReturnPercent < 0
                  ? 'text-[var(--loss)]'
                  : activePoint.dailyReturnPercent !== null && activePoint.dailyReturnPercent > 0
                    ? 'text-[var(--gain)]'
                    : ''
              }
            >
              {activePoint.dailyReturnPercent !== null
                ? `${activePoint.dailyReturnPercent >= 0 ? '+' : ''}${formatNumber(activePoint.dailyReturnPercent, 2)}%`
                : '—'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Просадка</span>
            <span className="text-[var(--warn)]">
              {activePoint.drawdownPercent !== null
                ? `-${formatNumber(activePoint.drawdownPercent, 2)}%`
                : '—'}
            </span>
          </div>
        </div>
      ) : null}

      <div className="p-4">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label="График динамики стоимости и просадки портфеля"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * WIDTH;
            const ratio = Math.min(1, Math.max(0, (relX - PAD_LEFT) / (plotW || 1)));
            const idx = Math.round(ratio * Math.max(0, series.length - 1));
            setHoverIdx(idx);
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

          {/* маркеры дней с неполной оценкой */}
          {series.map((pt, idx) =>
            !pt.complete ? (
              <rect
                key={`miss-${pt.date}`}
                x={xFor(idx) - 2}
                y={PAD_TOP}
                width={4}
                height={plotH}
                fill="var(--warn)"
                opacity={0.18}
              />
            ) : null
          )}

          {segments.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={mode === 'drawdown' ? 'var(--loss)' : 'var(--accent)'}
              strokeWidth={2}
              strokeLinejoin="miter"
              strokeLinecap="square"
            />
          ))}

          {/* точки если наблюдений мало (<= 25) */}
          {series.length <= 25
            ? series.map((pt, idx) => {
                const raw = mode === 'value' ? pt.totalValue : pt.drawdownPercent;
                if (raw === null) return null;
                return (
                  <rect
                    key={pt.date}
                    x={xFor(idx) - 2.5}
                    y={yFor(raw) - 2.5}
                    width={5}
                    height={5}
                    fill={mode === 'drawdown' ? 'var(--loss)' : 'var(--accent)'}
                  />
                );
              })
            : null}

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
              {activeMetricVal !== null && Number.isFinite(activeMetricVal) ? (
                <rect
                  x={xFor(activeIdx) - 4}
                  y={yFor(activeMetricVal) - 4}
                  width={8}
                  height={8}
                  fill="var(--bg)"
                  stroke={mode === 'drawdown' ? 'var(--loss)' : 'var(--accent)'}
                  strokeWidth={2}
                />
              ) : null}
            </g>
          ) : null}

          {/* крайние даты оси X */}
          <text
            x={PAD_LEFT}
            y={HEIGHT - 8}
            fill="var(--ink-muted)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            {series[0]?.date}
          </text>
          {series.length > 1 ? (
            <text
              x={WIDTH - PAD_RIGHT}
              y={HEIGHT - 8}
              textAnchor="end"
              fill="var(--ink-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {series[series.length - 1]?.date}
            </text>
          ) : null}
        </svg>
      </div>
    </section>
  );
}
