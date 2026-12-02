'use client';

import Link from 'next/link';
import { useRef } from 'react';
import { selectPortfolioAction } from '@/app/(workspace)/actions';
import type { Portfolio } from '@/domain/portfolios/types';

interface PortfolioSwitcherProps {
  portfolios: Portfolio[];
  activePortfolioId: string | null;
}

export function PortfolioSwitcher({
  portfolios,
  activePortfolioId,
}: PortfolioSwitcherProps) {
  const formRef = useRef<HTMLFormElement | null>(null);

  if (portfolios.length === 0) {
    return (
      <Link
        href="/portfolios"
        className="inline-flex h-10 items-center border border-[var(--accent)] bg-[var(--accent-surface)] px-3 text-xs font-medium text-[var(--ink)] transition-opacity duration-150 hover:opacity-90"
      >
        + Создать первый портфель
      </Link>
    );
  }

  return (
    <form ref={formRef} action={selectPortfolioAction} className="flex items-center gap-2">
      <label
        htmlFor="workspace-portfolio-select"
        className="hidden text-[11px] tracking-wider text-[var(--ink-muted)] uppercase sm:inline"
      >
        Портфель
      </label>
      <select
        id="workspace-portfolio-select"
        name="portfolioId"
        value={activePortfolioId ?? portfolios[0]?.portfolioId ?? ''}
        onChange={() => formRef.current?.requestSubmit()}
        className="font-mono-tabular h-10 max-w-[260px] cursor-pointer border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
      >
        {portfolios.map((p) => (
          <option key={p.portfolioId} value={p.portfolioId}>
            {p.name} ({p.baseCurrency}){p.clientLabel ? ` · ${p.clientLabel}` : ''}
          </option>
        ))}
      </select>
    </form>
  );
}
