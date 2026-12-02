'use client';

import { Button } from '@/components/ui/button';

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="border border-[var(--loss)] bg-[var(--surface)] p-8">
      <h2 className="text-lg font-semibold">Не удалось загрузить данные рабочей области</h2>
      <p className="mt-2 text-sm text-[var(--ink-muted)]">
        {error.message || 'Произошла ошибка при обращении к серверу.'}
      </p>
      <div className="mt-6">
        <Button onClick={reset} variant="secondary">
          Повторить запрос
        </Button>
      </div>
    </div>
  );
}
