import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { ProximaMark } from '@/components/ui/proxima-mark';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] p-6 text-[var(--ink)]">
      <div className="w-full max-w-md border border-[var(--border)] bg-[var(--surface)] p-8">
        <div className="flex items-center gap-3">
          <ProximaMark size={36} />
          <span className="font-mono-tabular text-xs tracking-wider text-[var(--ink-muted)] uppercase">
            HTTP 404
          </span>
        </div>
        <h1 className="mt-6 text-2xl font-semibold">Страница не найдена</h1>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          Запрошенный маршрут отсутствует или перенесён.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-11 items-center gap-2 border border-[var(--accent)] bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)]"
        >
          <span>На главную</span>
          <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
