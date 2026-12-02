import Link from 'next/link';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { getVerifiedSession } from '@/application/auth/current-session';
import { PointCloudCanvas } from '@/components/landing/point-cloud-canvas';
import { ProximaMark } from '@/components/ui/proxima-mark';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

async function getLiveOraclePreview() {
  try {
    const snapshot = await container.catalogService.getSnapshot();
    return { ok: true as const, snapshot };
  } catch {
    return { ok: false as const };
  }
}

export default async function LandingPage() {
  // тянем сессию и публичный каталог параллельно без водопада
  const [sessionState, oraclePreview] = await Promise.all([
    getVerifiedSession(),
    getLiveOraclePreview(),
  ]);

  const isAuthenticated = sessionState.status === 'authenticated';
  const entryHref = isAuthenticated
    ? sessionState.session.identity.role === 'Admin'
      ? '/admin'
      : '/dashboard'
    : '/login';
  const entryLabel = isAuthenticated ? 'Кабинет' : 'Войти';

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* ячейковая шапка в духе lugano living lab: жёсткие 1px границы без скруглений */}
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-stretch justify-between">
          <div className="flex items-center border-r border-[var(--border)] pr-6">
            <ProximaMark size={56} />
            <div className="px-4 py-2">
              <span className="block text-sm font-semibold tracking-wider uppercase">
                PROXIMA
              </span>
              <span className="font-mono-tabular block text-[11px] text-[var(--ink-muted)]">
                ORACLE 26ai · WEB
              </span>
            </div>
          </div>

          <nav
            aria-label="Основные разделы"
            className="hidden flex-1 items-stretch md:flex"
          >
            <a
              href="#architecture"
              className="flex flex-col justify-center border-r border-[var(--border)] px-6 transition-colors duration-150 hover:bg-[var(--surface-elevated)]"
            >
              <span className="text-[11px] text-[var(--ink-muted)]">Хранилище</span>
              <span className="text-sm font-medium">PL/SQL Ядро</span>
            </a>
            <a
              href="#metrics"
              className="flex flex-col justify-center border-r border-[var(--border)] px-6 transition-colors duration-150 hover:bg-[var(--surface-elevated)]"
            >
              <span className="text-[11px] text-[var(--ink-muted)]">Расчёты</span>
              <span className="text-sm font-medium">FIFO · Риск · Налоги РБ</span>
            </a>
            <a
              href="#roles"
              className="flex flex-col justify-center border-r border-[var(--border)] px-6 transition-colors duration-150 hover:bg-[var(--surface-elevated)]"
            >
              <span className="text-[11px] text-[var(--ink-muted)]">Доступ</span>
              <span className="text-sm font-medium">Роли и OML</span>
            </a>
          </nav>

          <div className="ml-auto flex items-stretch">
            <div className="flex items-center border-l border-[var(--border)] px-3">
              <ThemeToggle />
            </div>
            <Link
              href={entryHref}
              className="inline-flex items-center gap-2 border-l border-[var(--border)] bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--accent-ink)] transition-opacity duration-150 hover:opacity-90"
            >
              <span>{entryLabel}</span>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px]">
        {/* полноэкранный hero с живым полем точек и акцентами в духе lugano + vandslab */}
        <section className="relative flex min-h-[calc(100svh-57px)] flex-col justify-between overflow-hidden border-b border-[var(--border)] p-6 sm:p-10 lg:p-14">
          <PointCloudCanvas />

          {/* верхняя строка статуса */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
            <span className="font-mono-tabular text-xs tracking-wider text-[var(--ink-muted)] uppercase">
              Система учёта и анализа финансовых активов
            </span>
            <span className="font-mono-tabular border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs">
              {oraclePreview.ok
                ? `ORACLE ONLINE · ${oraclePreview.snapshot.server.databaseName}`
                : 'ORACLE · ЛОКАЛЬНЫЙ ЗАПУСК'}
            </span>
          </div>

          {/* центральная ось ориентиров как в lugano living lab */}
          <div className="relative z-10 my-8 hidden items-center justify-between text-xs text-[var(--ink-muted)] md:flex">
            <span className="font-mono-tabular">PL/SQL Ядро</span>
            <span className="font-mono-tabular">FIFO · Риск · Налоги РБ</span>
            <span className="font-mono-tabular">Oracle Machine Learning</span>
          </div>

          {/* нижний якорный блок: крупный заголовок, действия и скролл-маркер */}
          <div className="relative z-10 flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
            <div className="max-w-3xl">
              <h1
                className="font-semibold tracking-[-0.03em] text-balance"
                style={{ fontSize: 'clamp(2.5rem, 6vw, 5.25rem)', lineHeight: 0.96 }}
              >
                ПОРТФЕЛЬНЫЙ УЧЁТ
                <span className="mx-3 inline-flex align-middle">
                  <ProximaMark size={48} />
                </span>
                РИСК И НАЛОГИ РБ
                <span className="block text-[var(--accent)]">НА ЯДРЕ ORACLE</span>
              </h1>

              <p className="mt-6 max-w-[58ch] bg-[var(--bg)]/80 text-base leading-relaxed text-[var(--ink-muted)] sm:text-lg">
                Акции, ETF и криптовалюты в USD, EUR и BYN. Расчёты FIFO, оценка риска и
                модели Oracle Machine Learning выполняются в PL/SQL без подмены неполных
                данных нулями.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  href={isAuthenticated ? entryHref : '/register'}
                  className="inline-flex h-12 items-center gap-3 border border-[var(--accent)] bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--accent-ink)] transition-opacity duration-150 hover:opacity-90"
                >
                  <span>
                    {isAuthenticated ? 'Открыть рабочую среду' : 'Создать учётную запись'}
                  </span>
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex h-12 items-center gap-2 border border-[var(--border)] bg-[var(--surface)] px-6 text-sm font-medium text-[var(--ink)] transition-colors duration-150 hover:border-[var(--ink)]"
                >
                  <span>Войти по паролю</span>
                </Link>
              </div>
            </div>

            <a
              href="#telemetry"
              className="font-mono-tabular inline-flex shrink-0 items-center gap-2 self-start border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs text-[var(--ink-muted)] transition-colors duration-150 hover:border-[var(--ink)] hover:text-[var(--ink)] lg:self-end"
            >
              <span>{'/// Подробнее и телеметрия'}</span>
              <ArrowDown className="h-3.5 w-3.5" />
            </a>
          </div>
        </section>

        {/* второй экран: живая телеметрия oracle + 3 архитектурных опоры */}
        <section
          id="telemetry"
          className="grid grid-cols-1 border-b border-[var(--border)] lg:grid-cols-12"
        >
          <aside className="border-b border-[var(--border)] bg-[var(--surface)] p-6 sm:p-10 lg:col-span-5 lg:border-r lg:border-b-0">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <span className="text-xs font-semibold tracking-wider uppercase">
                Телеметрия Oracle
              </span>
              <span
                className={`font-mono-tabular text-xs ${
                  oraclePreview.ok ? 'text-[var(--gain)]' : 'text-[var(--warn)]'
                }`}
              >
                {oraclePreview.ok ? 'ПОДКЛЮЧЕНО' : 'ОФЛАЙН'}
              </span>
            </div>

            {oraclePreview.ok ? (
              <div className="mt-6 space-y-6">
                <dl className="space-y-3 text-sm">
                  <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] pb-2">
                    <dt className="text-[var(--ink-muted)]">База данных</dt>
                    <dd className="font-mono-tabular font-medium">
                      {oraclePreview.snapshot.server.databaseName}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] pb-2">
                    <dt className="text-[var(--ink-muted)]">Сессия приложения</dt>
                    <dd className="font-mono-tabular font-medium">
                      {oraclePreview.snapshot.server.sessionUser}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] pb-2">
                    <dt className="text-[var(--ink-muted)]">Валюты учёта</dt>
                    <dd className="font-mono-tabular font-medium">
                      {oraclePreview.snapshot.currencies.map((c) => c.code).join(' / ')}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-[var(--ink-muted)]">Инструменты в каталоге</dt>
                    <dd className="font-mono-tabular font-medium">
                      {oraclePreview.snapshot.instruments.length}
                    </dd>
                  </div>
                </dl>

                <div className="border-t border-[var(--border)] pt-4">
                  <div className="text-xs text-[var(--ink-muted)] uppercase">
                    Активные тикеры в pkg_reference
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {oraclePreview.snapshot.instruments.map((inst) => (
                      <span
                        key={inst.instrumentId}
                        className="font-mono-tabular border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs"
                      >
                        {inst.ticker} · {inst.currencyCode}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-5 text-sm leading-relaxed text-[var(--ink-muted)]">
                Живая телеметрия появится после запуска контейнера Oracle и задания{' '}
                <code className="font-mono-tabular text-[var(--ink)]">ORACLE_PASSWORD</code>.
                Приложение не подставляет фиктивные данные.
              </p>
            )}
          </aside>

          <div className="divide-y divide-[var(--border)] lg:col-span-7">
            <div id="architecture" className="p-6 sm:p-10">
              <h2 className="text-sm font-semibold tracking-wider uppercase">
                Тонкий клиент поверх PL/SQL
              </h2>
              <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-[var(--ink-muted)]">
                Веб-клиент общается с БД через node-oracledb Thin Mode и подписанную
                httpOnly-сессию без прямых SQL-запросов к таблицам. Вся бизнес-логика и
                транзакционная целостность живут внутри пакетов PROXIMA_OWNER.
              </p>
            </div>
            <div id="metrics" className="p-6 sm:p-10">
              <h2 className="text-sm font-semibold tracking-wider uppercase">
                8 финансовых показателей
              </h2>
              <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-[var(--ink-muted)]">
                Текущая стоимость, P&amp;L, ROI/TWR, волатильность, коэффициент Шарпа,
                максимальная просадка MDD, рыночный VWAP по объёмам и налоговые обязательства
                РБ с прозрачной пометкой неполноты данных.
              </p>
            </div>
            <div id="roles" className="p-6 sm:p-10">
              <h2 className="text-sm font-semibold tracking-wider uppercase">
                3 роли доступа + Oracle ML
              </h2>
              <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-[var(--ink-muted)]">
                Частный инвестор, финансовый консультант и администратор, плюс 5-дневный
                прогноз цены и кластеризация активов средствами DBMS_DATA_MINING.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
