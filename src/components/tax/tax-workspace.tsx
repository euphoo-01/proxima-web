'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import {
  calculateTaxAction,
  syncNbrbAndRecalculateAction,
} from '@/app/(workspace)/taxes/actions';
import { formatDateTimeRu, formatMoney, formatNumber, formatQty } from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type {
  CryptoTaxRegime,
  PortfolioTaxReport,
  TaxProfile,
} from '@/domain/tax/types';

interface TaxWorkspaceProps {
  portfolioId: string;
  initialReport: PortfolioTaxReport;
}

const TAX_YEARS = [2026, 2025, 2024];

export function TaxWorkspace({ portfolioId, initialReport }: TaxWorkspaceProps) {
  const [report, setReport] = useState<PortfolioTaxReport>(initialReport);
  const [taxYear, setTaxYear] = useState<number>(initialReport.taxYear);
  const [profile, setProfile] = useState<TaxProfile>(initialReport.profile);
  const [cryptoRegime, setCryptoRegime] = useState<CryptoTaxRegime>(initialReport.cryptoRegime);
  const [showFixPanel, setShowFixPanel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function recalculate(
    nextYear: number,
    nextProfile: TaxProfile,
    nextRegime: CryptoTaxRegime
  ) {
    setError(null);
    setNotice(null);
    setTaxYear(nextYear);
    setProfile(nextProfile);
    setCryptoRegime(nextRegime);

    startTransition(async () => {
      const res = await calculateTaxAction({
        portfolioId,
        taxYear: nextYear,
        profile: nextProfile,
        cryptoRegime: nextRegime,
      });
      if (!res.report) {
        setError(res.error ?? 'Не удалось выполнить налоговый расчёт.');
        return;
      }
      setReport(res.report);
      setShowFixPanel(false);
    });
  }

  function handleSyncNbrb() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await syncNbrbAndRecalculateAction({
        portfolioId,
        taxYear,
        profile,
        cryptoRegime,
      });
      if (!res.report) {
        setError(res.error ?? 'Не удалось обновить курсы НБРБ.');
        return;
      }
      setReport(res.report);
      const warn =
        res.warnings && res.warnings.length > 0 ? ` (${res.warnings.join('; ')})` : '';
      setNotice(`Загружено курсов НБРБ: ${res.syncedRates ?? 0}${warn}. Налог пересчитан.`);
    });
  }

  const hasRateIssues = report.issues.some((i) => i.actionTarget === 'rates');

  return (
    <div className="space-y-6">
      {/* параметры расчёта */}
      <div className="flex flex-wrap items-end justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tax-year" className="text-xs font-medium tracking-wider uppercase">
              Налоговый год
            </label>
            <select
              id="tax-year"
              value={taxYear}
              onChange={(e) => recalculate(Number(e.target.value), profile, cryptoRegime)}
              disabled={isPending}
              className="font-mono-tabular h-10 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)]"
            >
              {TAX_YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="tax-profile" className="text-xs font-medium tracking-wider uppercase">
              Профиль налогоплательщика
            </label>
            <select
              id="tax-profile"
              value={profile}
              onChange={(e) =>
                recalculate(taxYear, e.target.value as TaxProfile, cryptoRegime)
              }
              disabled={isPending}
              className="h-10 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)]"
            >
              <option value="INDIVIDUAL">Физическое лицо (подоходный 13%/25%/30%)</option>
              <option value="INDIVIDUAL_ENTREPRENEUR">ИП РБ (20%/30%)</option>
              <option value="LEGAL_ENTITY">Юридическое лицо РБ (20%)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="tax-crypto" className="text-xs font-medium tracking-wider uppercase">
              Режим по криптовалютам
            </label>
            <select
              id="tax-crypto"
              value={cryptoRegime}
              onChange={(e) =>
                recalculate(taxYear, profile, e.target.value as CryptoTaxRegime)
              }
              disabled={isPending}
              className="h-10 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)]"
            >
              <option value="FOREIGN_13">Зарубежные биржи (ставка 13%)</option>
              <option value="HTP_EXEMPT">Резидент ПВТ РБ (льгота 0%)</option>
            </select>
          </div>
        </div>

        <Button type="button" variant="secondary" size="sm" loading={isPending} onClick={handleSyncNbrb}>
          Загрузить курсы НБРБ (365 дн.)
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--loss)]"
        >
          {error}
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="border border-[var(--gain)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--gain)]"
        >
          {notice}
        </div>
      ) : null}

      {/* сводка с компактным статусом неполноты рядом с суммой */}
      <section className="grid grid-cols-1 border border-[var(--border)] bg-[var(--surface)] md:grid-cols-2 xl:grid-cols-4">
        <div className="border-b border-[var(--border)] p-5 xl:border-r xl:border-b-0">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">
            {report.status === 'INCOMPLETE' ? 'Оценка по полным сделкам' : 'Налог к уплате'}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <span className="font-mono-tabular text-2xl font-semibold">
              {formatMoney(report.availableTaxDueByn, 'BYN')}
            </span>
            {report.status === 'INCOMPLETE' ? (
              <StatusBadge tone="warn">Расчёт неполный ({report.issuesCount})</StatusBadge>
            ) : report.status === 'NO_TAXABLE_EVENTS' ? (
              <StatusBadge tone="neutral">Нет продаж в {report.taxYear}</StatusBadge>
            ) : (
              <StatusBadge tone="gain">Полный расчёт</StatusBadge>
            )}
          </div>
          {report.status === 'INCOMPLETE' ? (
            <div className="mt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowFixPanel((prev) => !prev)}
              >
                {showFixPanel ? 'Скрыть список проблем' : `Что исправить (${report.issuesCount})`}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="border-b border-[var(--border)] p-5 xl:border-r xl:border-b-0">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Налоговая база (BYN)</div>
          <div className="font-mono-tabular mt-2 text-2xl font-semibold">
            {formatMoney(report.availableTaxableBaseByn, 'BYN')}
          </div>
          <div className="font-mono-tabular mt-1.5 text-xs text-[var(--ink-muted)]">
            Учтено продаж: {report.completeSellEvents} из {report.totalSellEvents}
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-5 md:border-b-0 xl:border-r">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Акции и ETF</div>
          <div className="font-mono-tabular mt-2 text-lg font-semibold">
            Налог: {formatMoney(report.securities.taxDueByn, 'BYN')}
          </div>
          <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            Прибыль {formatNumber(report.securities.gainsByn, 2)} · Убыток{' '}
            {formatNumber(report.securities.lossesByn, 2)} BYN
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Криптовалюты</div>
          <div className="font-mono-tabular mt-2 text-lg font-semibold">
            Налог: {formatMoney(report.crypto.taxDueByn, 'BYN')}
          </div>
          <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            {report.crypto.exemptApplied
              ? 'Применена льгота резидента ПВТ РБ'
              : `База ${formatNumber(report.crypto.taxableBaseByn, 2)} BYN`}
          </div>
        </div>
      </section>

      {/* раскрываемый по клику список «Что исправить» */}
      {showFixPanel && report.issues.length > 0 ? (
        <section
          role="region"
          aria-label="Что исправить для полного налогового расчёта"
          className="border border-[var(--warn)] bg-[var(--surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div>
              <h2 className="text-sm font-semibold tracking-wider uppercase">
                Что исправить ({report.issues.length})
              </h2>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                Продажи с неполной себестоимостью FIFO или отсутствующим курсом НБРБ исключены из
                базы (не заменяются фиктивным нулём).
              </p>
            </div>
            {hasRateIssues ? (
              <Button type="button" size="sm" loading={isPending} onClick={handleSyncNbrb}>
                Загрузить курсы НБРБ и пересчитать
              </Button>
            ) : null}
          </div>

          <ul className="divide-y divide-[var(--border)]">
            {report.issues.map((issue, idx) => (
              <li
                key={`${issue.kind}-${issue.transactionId ?? idx}`}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-medium text-[var(--ink)]">{issue.message}</div>
                  <div className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                    {issue.ticker ? `Тикер: ${issue.ticker}` : ''}
                    {issue.tradeDate ? ` · Дата: ${issue.tradeDate}` : ''}
                    {issue.transactionId ? ` · Операция ${issue.transactionId.slice(0, 8)}` : ''}
                  </div>
                </div>

                {issue.actionTarget === 'trades' ? (
                  <Link
                    href="/trades"
                    className="border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium hover:border-[var(--ink)]"
                  >
                    Исправить в журнале →
                  </Link>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={isPending}
                    onClick={handleSyncNbrb}
                  >
                    Подгрузить курсы НБРБ
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* журнал налоговых событий (продаж) за год */}
      <section className="border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            Реализации и расчёт в BYN за {report.taxYear} год ({report.events.length})
          </h2>
          <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
            Правила: {report.ruleSet.version}
          </span>
        </div>

        {report.events.length === 0 ? (
          <div className="p-6 text-sm text-[var(--ink-muted)]">
            За {report.taxYear} год продаж не зафиксировано. При покупках без продаж налоговая
            база в РБ не возникает.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] uppercase">
                  <th className="px-4 py-2.5 font-medium">Дата продажи</th>
                  <th className="px-4 py-2.5 font-medium">Актив</th>
                  <th className="px-4 py-2.5 text-right font-medium">Кол-во</th>
                  <th className="px-4 py-2.5 text-right font-medium">Выручка BYN</th>
                  <th className="px-4 py-2.5 text-right font-medium">Себест. FIFO BYN</th>
                  <th className="px-4 py-2.5 text-right font-medium">База (P&amp;L)</th>
                  <th className="px-4 py-2.5 font-medium">Курс BYN</th>
                  <th className="px-4 py-2.5 font-medium">Учёт</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {report.events.map((ev) => (
                  <tr key={ev.transactionId} className="hover:bg-[var(--surface-elevated)]">
                    <td className="font-mono-tabular px-4 py-3">{formatDateTimeRu(ev.tradeDate)}</td>
                    <td className="px-4 py-3">
                      <span className="font-mono-tabular font-semibold">{ev.ticker}</span>
                      <span className="ml-2 text-[var(--ink-muted)]">{ev.instrumentType}</span>
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right">
                      {formatQty(ev.quantity)}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right">
                      {ev.proceedsByn !== null ? formatMoney(ev.proceedsByn, 'BYN') : '—'}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right">
                      {ev.costByn !== null ? formatMoney(ev.costByn, 'BYN') : '—'}
                    </td>
                    <td
                      className={`font-mono-tabular px-4 py-3 text-right font-semibold ${
                        ev.gainByn === null
                          ? ''
                          : ev.gainByn >= 0
                            ? 'text-[var(--gain)]'
                            : 'text-[var(--loss)]'
                      }`}
                    >
                      {ev.gainByn !== null
                        ? `${ev.gainByn >= 0 ? '+' : ''}${formatMoney(ev.gainByn, 'BYN')}`
                        : '—'}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-[var(--ink-muted)]">
                      {ev.fxRate !== null
                        ? `${formatNumber(ev.fxRate, 4)} (${ev.fxRateDate ?? '—'}${ev.usedFallbackRate ? ', ранний' : ''})`
                        : 'Нет курса'}
                    </td>
                    <td className="px-4 py-3">
                      {ev.complete ? (
                        <StatusBadge tone="gain">Учтена</StatusBadge>
                      ) : (
                        <StatusBadge tone="loss">Исключена</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer className="border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-xs text-[var(--ink-muted)]">
        {report.ruleSet.disclaimer}
      </footer>
    </div>
  );
}
