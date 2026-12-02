'use client';

import { useState } from 'react';
import { formatNumber } from '@/application/formatters';
import type { MlClusterMember, MlClusterProfile } from '@/domain/ml/types';

interface MlClusterScatterProps {
  clusters: MlClusterProfile[];
  members: MlClusterMember[];
  heldIds: Set<string>;
}

const CLUSTER_COLORS = [
  'var(--gain)',
  'var(--accent)',
  'var(--warn)',
  'var(--loss)',
  '#0ea5e9',
  '#a855f7',
  '#14b8a6',
  '#f97316',
];

const WIDTH = 880;
const HEIGHT = 290;
const PAD_LEFT = 68;
const PAD_RIGHT = 24;
const PAD_TOP = 24;
const PAD_BOTTOM = 38;

export function MlClusterScatter({ clusters, members, heldIds }: MlClusterScatterProps) {
  const [hoverTicker, setHoverTicker] = useState<string | null>(null);

  if (members.length === 0) {
    return (
      <div className="border border-[var(--border)] bg-[var(--surface)] p-6 text-xs text-[var(--ink-muted)]">
        Нет оцененных инструментов для построения карты кластеров.
      </div>
    );
  }

  const rankByClusterId = new Map<number, number>();
  clusters.forEach((c, idx) => rankByClusterId.set(c.clusterId, idx));

  const vols = members.map((m) => m.annualVolatilityPercent);
  const rets = members.map((m) => m.annualReturnPercent);

  let minX = Math.min(...vols, 0);
  let maxX = Math.max(...vols, 10);
  const spanX = Math.max(5, maxX - minX);
  minX = Math.max(0, minX - spanX * 0.1);
  maxX += spanX * 0.12;

  let minY = Math.min(...rets);
  let maxY = Math.max(...rets);
  const spanY = Math.max(10, maxY - minY);
  minY -= spanY * 0.15;
  maxY += spanY * 0.15;

  const plotW = WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const xFor = (v: number) => PAD_LEFT + ((v - minX) / (maxX - minX || 1)) * plotW;
  const yFor = (r: number) => PAD_TOP + plotH - ((r - minY) / (maxY - minY || 1)) * plotH;

  const activeMember = members.find((m) => m.ticker === hoverTicker) ?? members[0];
  const zeroY = minY <= 0 && maxY >= 0 ? yFor(0) : null;

  return (
    <section className="border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
        <h3 className="text-sm font-semibold tracking-wider uppercase">
          Карта риск / доходность по кластерам K-Means
        </h3>
        <div className="font-mono-tabular flex flex-wrap items-center gap-4 text-[11px] text-[var(--ink-muted)]">
          {clusters.map((c, idx) => (
            <span key={c.clusterId} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5"
                style={{ backgroundColor: CLUSTER_COLORS[idx % CLUSTER_COLORS.length] }}
              />
              Кл. #{c.rank}: {c.profileLabel}
            </span>
          ))}
        </div>
      </div>

      {activeMember ? (
        <div className="font-mono-tabular grid grid-cols-2 gap-3 border-b border-[var(--border)] bg-[var(--surface-elevated)] px-5 py-2.5 text-xs sm:grid-cols-5">
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Актив</span>
            <span className="font-semibold">
              {activeMember.ticker}
              {heldIds.has(activeMember.instrumentId) ? ' · в портфеле' : ''}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Волатильность</span>
            <span>{formatNumber(activeMember.annualVolatilityPercent, 2)}%</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Доходность (год.)</span>
            <span className={activeMember.annualReturnPercent >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'}>
              {activeMember.annualReturnPercent >= 0 ? '+' : ''}
              {formatNumber(activeMember.annualReturnPercent, 2)}%
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Макс. просадка</span>
            <span className="text-[var(--warn)]">-{formatNumber(activeMember.maxDrawdownPercent, 2)}%</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Дистанция K-Means</span>
            <span>{formatNumber(activeMember.clusterDistance, 4)}</span>
          </div>
        </div>
      ) : null}

      <div className="p-4">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label="Диаграмма рассеяния кластеров инструментов"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = PAD_TOP + t * plotH;
            const val = minY + (1 - t) * (maxY - minY);
            return (
              <g key={`y-${t}`}>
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
                  {formatNumber(val, 1)}%
                </text>
              </g>
            );
          })}

          {zeroY !== null ? (
            <line
              x1={PAD_LEFT}
              y1={zeroY}
              x2={WIDTH - PAD_RIGHT}
              y2={zeroY}
              stroke="var(--ink-muted)"
              strokeWidth={1}
            />
          ) : null}

          {members.map((m) => {
            const x = xFor(m.annualVolatilityPercent);
            const y = yFor(m.annualReturnPercent);
            const colorIdx = rankByClusterId.get(m.clusterId) ?? 0;
            const color = CLUSTER_COLORS[colorIdx % CLUSTER_COLORS.length];
            const isHeld = heldIds.has(m.instrumentId);

            return (
              <g
                key={m.instrumentId}
                onMouseEnter={() => setHoverTicker(m.ticker)}
                className="cursor-pointer"
              >
                {isHeld ? (
                  <rect
                    x={x - 7}
                    y={y - 7}
                    width={14}
                    height={14}
                    fill="none"
                    stroke="var(--ink)"
                    strokeWidth={1.5}
                  />
                ) : null}
                <rect x={x - 4} y={y - 4} width={8} height={8} fill={color} />
                <text
                  x={x + 8}
                  y={y + 3}
                  fill="var(--ink)"
                  fontSize="10"
                  fontWeight={isHeld ? '700' : '500'}
                  fontFamily="var(--font-mono)"
                >
                  {m.ticker}
                </text>
              </g>
            );
          })}

          <text
            x={PAD_LEFT + plotW / 2}
            y={HEIGHT - 10}
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            Аннуализированная волатильность (% год.) →
          </text>
        </svg>
      </div>
    </section>
  );
}
