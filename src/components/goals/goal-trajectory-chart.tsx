'use client';

import { useState } from 'react';
import { formatMoney, formatNumber } from '@/application/formatters';
import type { GoalTrajectoryPoint } from '@/domain/goals/types';

interface GoalTrajectoryChartProps {
  trajectory: GoalTrajectoryPoint[];
  currency: string;
}

const WIDTH = 880;
const HEIGHT = 280;
const PAD_LEFT = 76;
const PAD_RIGHT = 20;
const PAD_TOP = 20;
const PAD_BOTTOM = 30;

export function GoalTrajectoryChart({ trajectory, currency }: GoalTrajectoryChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (trajectory.length === 0) {
    return (
      <div className="border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
        Нет точек траектории для построения сценарного графика.
      </div>
    );
  }

  const allValues = trajectory.flatMap((pt) => [
    pt.projectedAmount,
    pt.contributedCapital,
    pt.targetAmount,
  ]);
  let minVal = Math.min(...allValues, 0);
  let maxVal = Math.max(...allValues, 1);

  if (minVal === maxVal) {
    const pad = minVal === 0 ? 100 : Math.abs(minVal) * 0.1;
    minVal = Math.max(0, minVal - pad);
    maxVal += pad;
  } else {
    const span = maxVal - minVal;
    minVal = Math.max(0, minVal - span * 0.05);
    maxVal += span * 0.08;
  }

  const plotW = WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const minMonth = trajectory[0]?.monthIndex ?? 0;
  const maxMonth = trajectory[trajectory.length - 1]?.monthIndex ?? 0;
  const monthSpan = Math.max(1, maxMonth - minMonth);

  const xFor = (monthIndex: number) =>
    trajectory.length <= 1
      ? PAD_LEFT + plotW / 2
      : PAD_LEFT + ((monthIndex - minMonth) / monthSpan) * plotW;

  const yFor = (val: number) => {
    const ratio = (val - minVal) / (maxVal - minVal || 1);
    return PAD_TOP + plotH - ratio * plotH;
  };

  const projectedPath = trajectory
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xFor(pt.monthIndex).toFixed(1)},${yFor(pt.projectedAmount).toFixed(1)}`)
    .join(' ');

  const contributedPath = trajectory
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xFor(pt.monthIndex).toFixed(1)},${yFor(pt.contributedCapital).toFixed(1)}`)
    .join(' ');

  const targetVal = trajectory[0].targetAmount;
  const targetY = yFor(targetVal);

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < trajectory.length
      ? hoverIdx
      : trajectory.length - 1;
  const activePoint = trajectory[activeIdx];
  const scenarioGain = activePoint
    ? activePoint.projectedAmount - activePoint.contributedCapital
    : 0;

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
        <h2 className="text-sm font-semibold tracking-wider uppercase">
          Траектория сценарного прогноза ({currency})
        </h2>
        <div className="font-mono-tabular flex flex-wrap items-center gap-4 text-[11px] text-[var(--ink-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[var(--accent)]" />
            Прогноз
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[var(--ink-muted)]" />
            Вложения
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-[var(--gain)]" />
            Цель
          </span>
        </div>
      </div>

      {activePoint ? (
        <div className="font-mono-tabular grid grid-cols-2 gap-3 border-b border-[var(--border)] bg-[var(--surface-elevated)] px-5 py-2.5 text-xs sm:grid-cols-6">
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Горизонт</span>
            <span className="font-semibold">Мес. {activePoint.monthIndex}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Прогноз</span>
            <span className="font-semibold">
              {formatMoney(activePoint.projectedAmount, currency)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Вложено</span>
            <span>{formatMoney(activePoint.contributedCapital, currency)}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Инвестдоход</span>
            <span
              className={
                scenarioGain > 0
                  ? 'text-[var(--gain)]'
                  : scenarioGain < 0
                    ? 'text-[var(--loss)]'
                    : ''
              }
            >
              {scenarioGain >= 0 ? '+' : ''}
              {formatMoney(scenarioGain, currency)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Цель</span>
            <span>{formatMoney(activePoint.targetAmount, currency)}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Статус</span>
            <span className={activePoint.targetReached ? 'text-[var(--gain)] font-semibold' : 'text-[var(--warn)]'}>
              {activePoint.targetReached ? 'Достигнута' : 'В пути'}
            </span>
          </div>
        </div>
      ) : null}

      <div className="p-4">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label="График сценарного прогноза финансовой цели"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            if (trajectory.length <= 1) {
              setHoverIdx(0);
              return;
            }
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * WIDTH;
            const ratio = Math.min(1, Math.max(0, (relX - PAD_LEFT) / (plotW || 1)));
            const targetMonth = minMonth + ratio * monthSpan;
            // находим ближайшую точку траектории по номеру месяца
            let nearest = 0;
            let bestDist = Infinity;
            for (let i = 0; i < trajectory.length; i += 1) {
              const dist = Math.abs(trajectory[i].monthIndex - targetMonth);
              if (dist < bestDist) {
                bestDist = dist;
                nearest = i;
              }
            }
            setHoverIdx(nearest);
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

          {/* горизонтальная линия цели */}
          <line
            x1={PAD_LEFT}
            y1={targetY}
            x2={WIDTH - PAD_RIGHT}
            y2={targetY}
            stroke="var(--gain)"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />
          <text
            x={WIDTH - PAD_RIGHT}
            y={Math.max(PAD_TOP + 10, targetY - 5)}
            textAnchor="end"
            fill="var(--gain)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            Цель: {formatMoney(targetVal, currency, 0)}
          </text>

          {/* линия накопленных взносов без инвестиционного дохода */}
          {trajectory.length > 1 ? (
            <path
              d={contributedPath}
              fill="none"
              stroke="var(--ink-muted)"
              strokeWidth={1.5}
              strokeLinejoin="miter"
              strokeLinecap="square"
            />
          ) : null}

          {/* основная кривая прогнозного капитала */}
          {trajectory.length > 1 ? (
            <path
              d={projectedPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2.2}
              strokeLinejoin="miter"
              strokeLinecap="square"
            />
          ) : null}

          {/* узловые квадраты при малом числе точек */}
          {trajectory.length <= 25
            ? trajectory.map((pt) => (
                <rect
                  key={pt.monthIndex}
                  x={xFor(pt.monthIndex) - 2.5}
                  y={yFor(pt.projectedAmount) - 2.5}
                  width={5}
                  height={5}
                  fill="var(--accent)"
                />
              ))
            : null}

          {activePoint ? (
            <g>
              <line
                x1={xFor(activePoint.monthIndex)}
                y1={PAD_TOP}
                x2={xFor(activePoint.monthIndex)}
                y2={PAD_TOP + plotH}
                stroke="var(--ink)"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <rect
                x={xFor(activePoint.monthIndex) - 4}
                y={yFor(activePoint.contributedCapital) - 4}
                width={8}
                height={8}
                fill="var(--bg)"
                stroke="var(--ink-muted)"
                strokeWidth={1.5}
              />
              <rect
                x={xFor(activePoint.monthIndex) - 4}
                y={yFor(activePoint.projectedAmount) - 4}
                width={8}
                height={8}
                fill="var(--bg)"
                stroke="var(--accent)"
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
            Мес. {minMonth}
          </text>
          {trajectory.length > 1 ? (
            <text
              x={WIDTH - PAD_RIGHT}
              y={HEIGHT - 8}
              textAnchor="end"
              fill="var(--ink-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              Мес. {maxMonth} ({formatNumber(maxMonth / 12, 1)} л.)
            </text>
          ) : null}
        </svg>
      </div>
    </section>
  );
}
