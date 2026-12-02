import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { getVerifiedSession } from '@/application/auth/current-session';
import { container } from '@/composition/container';
import { ProximaMark } from '@/components/ui/proxima-mark';
import { ThemeToggle } from '@/components/ui/theme-toggle';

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
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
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
        {/* hero-блок: строгая швейцарская типографика + угловатые маркеры vandslab */}
        <section className="hero-field grid min-h-[calc(100svh-57px)] grid-cols-1 border-b border-[var(--border)] lg:grid-cols-12">
          <div className="flex flex-col justify-between border-b border-[var(--border)] p-6 sm:p-10 lg:col-span-8 lg:border-r lg:border-b-0 lg:p-14">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
              <span className="font-mono-tabular text-xs tracking-wider text-[var(--ink-muted)] uppercase">
                Система учёта и анализа финансовых активов
              </span>
              <span className="font-mono-tabular border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs">
                {oraclePreview.ok
                  ? `ORACLE ONLINE · ${oraclePreview.snapshot.server.databaseName}`
                  : 'ORACLE · ЛОКАЛЬНЫЙ ЗАПУСК'}
              </span>
            </div>

            <div className="my-12">
              <h1
                className="font-semibold tracking-[-0.03em] text-balance"
                style={{ fontSize: 'clamp(2.4rem, 5.5vw, 5rem)', lineHeight: 0.98 }}
              >
                ПОРТФЕЛЬНЫЙ УЧЁТ
                <span className="mx-3 inline-flex align-middle">
                  <ProximaMark size={48} />
                </span>
                РИСК И НАЛОГИ РБ
                <span className="block text-[var(--accent)]">НА ЯДРЕ ORACLE</span>
              </h1>

              <p className="mt-8 max-w-[62ch] text-base leading-relaxed text-[var(--ink-muted)] sm:text-lg">
                Акции, ETF и криптовалюты в USD, EUR и BYN. Все расчёты FIFO, валютные
                курсы, оценка риска и обучение моделей Oracle Machine Learning выполняются
                внутри PL/SQL-процедур без дублирования логики и с честной диагностикой
                неполных данных.
              </p>

              <div className="mt-9 flex flex-wrap items-center gap-4">
                <Link
                  href={isAuthenticated ? entryHref : '/register'}
                  className="inline-flex h-12 items-center gap-3 border border-[var(--accent)] bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--accent-ink)] transition-opacity duration-150 hover:opacity-90"
                >
                  <span>{isAuthenticated ? 'Открыть рабочую среду' : 'Создать учётную запись'}</span>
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

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-5 text-xs text-[var(--ink-muted)]">
              <span className="font-mono-tabular">
                Доступ строго через EXECUTE на пакеты PROXIMA_OWNER
              </span>
              <span className="font-mono-tabular">PBKDF2-HMAC-SHA256 · 600 000</span>
            </div>
          </div>

          {/* правая колонка: реальный срез бд без выдуманных цифр */}
          <aside className="flex flex-col justify-between bg-[var(--surface)] lg:col-span-4">
            <div className="border-b border-[var(--border)] p-6 sm:p-8">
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
                <dl className="mt-5 space-y-3 text-sm">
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
              ) : (
                <p className="mt-5 text-sm leading-relaxed text-[var(--ink-muted)]">
                  Живая телеметрия появится после запуска контейнера Oracle и задания
                  <code className="font-mono-tabular mx-1 text-[var(--ink)]">ORACLE_PASSWORD</code>.
                  Приложение не подставляет фиктивные данные.
                </p>
              )}
            </div>

            <div className="divide-y divide-[var(--border)]">
              <div id="architecture" className="p-6 sm:p-8">
                <h2 className="text-sm font-semibold tracking-wider uppercase">
                  Тонкий клиент поверх PL/SQL
                </h2>
                <p className="mt-2 text-sm text-[var(--ink-muted)]">
                  Веб-клиент общается с БД через node-oracledb Thin Mode и подписанную
                  httpOnly-сессию без прямых SQL-запросов к таблицам.
                </p>
              </div>
              <div id="metrics" className="p-6 sm:p-8">
                <h2 className="text-sm font-semibold tracking-wider uppercase">
                  8 финансовых показателей
                </h2>
                <p className="mt-2 text-sm text-[var(--ink-muted)]">
                  Стоимость, P&amp;L, ROI/TWR, волатильность, Шарп, MDD, рыночный VWAP
                  и налоговые обязательства РБ с пометкой неполноты.
                </p>
              </div>
              <div id="roles" className="p-6 sm:p-8">
                <h2 className="text-sm font-semibold tracking-wider uppercase">
                  3 роли доступа + Oracle ML
                </h2>
                <p className="mt-2 text-sm text-[var(--ink-muted)]">
                  Частный инвестор, финансовый консультант и администратор, плюс прогноз
                  цены и кластеризация активов через DBMS_DATA_MINING.
                </p>
              </div>
            </div>
          </aside>
        </section>
      </main>
    </div>
  );
}
