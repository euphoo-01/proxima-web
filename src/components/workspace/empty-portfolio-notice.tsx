import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

export function EmptyPortfolioNotice({ section }: { section: string }) {
  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] p-8">
      <h1 className="text-xl font-semibold tracking-tight">{section}</h1>
      <p className="mt-2 max-w-[60ch] text-sm text-[var(--ink-muted)]">
        У вас ещё нет активного портфеля. Создайте личный или клиентский портфель с базовой
        валютой учёта, чтобы вести денежные операции, обмены и сделки FIFO.
      </p>
      <Link
        href="/portfolios"
        className="mt-6 inline-flex h-11 items-center gap-2 border border-[var(--accent)] bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)]"
      >
        <span>Перейти к созданию портфеля</span>
        <ArrowUpRight className="h-4 w-4" />
      </Link>
    </div>
  );
}
