import type { ReactNode } from 'react';

type BadgeTone = 'neutral' | 'accent' | 'gain' | 'loss' | 'warn';

interface StatusBadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]',
  accent: 'border-[var(--accent)] bg-[var(--accent-surface)] text-[var(--ink)]',
  gain: 'border-[var(--gain)] bg-transparent text-[var(--gain)]',
  loss: 'border-[var(--loss)] bg-transparent text-[var(--loss)]',
  warn: 'border-[var(--warn)] bg-transparent text-[var(--warn)]',
};

export function StatusBadge({ tone = 'neutral', children }: StatusBadgeProps) {
  return (
    <span
      className={`font-mono-tabular inline-flex items-center border px-2 py-0.5 text-[11px] font-medium tracking-wider uppercase ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}
