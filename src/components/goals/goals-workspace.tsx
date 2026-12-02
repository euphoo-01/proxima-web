'use client';

import { useState, useTransition } from 'react';
import {
  archiveGoalAction,
  projectGoalAction,
  saveGoalAction,
} from '@/app/(workspace)/goals/actions';
import type { PortfolioValuationHint } from '@/app/(workspace)/goals/page';
import { formatMoney, formatNumber } from '@/application/formatters';
import { computeMonthsUntilTargetDate } from '@/application/goals/goal-horizon';
import { GoalTrajectoryChart } from '@/components/goals/goal-trajectory-chart';
import { StatusBadge } from '@/components/ui/status-badge';
import type { FinancialGoal, GoalScenarioResult } from '@/domain/goals/types';

interface GoalsWorkspaceProps {
  portfolioId: string;
  portfolioName: string;
  baseCurrency: string;
  currencies: string[];
  initialGoals: FinancialGoal[];
  valuationHint: PortfolioValuationHint;
  initialSelectedGoalId: string | null;
  initialCapital: number;
  initialMonths: number;
  initialScenario: GoalScenarioResult | null;
}

interface GoalFormState {
  goalId: string | null;
  title: string;
  targetAmount: string;
  currency: string;
  monthlyContribution: string;
  expectedAnnualReturnPercent: string;
  targetDate: string;
}

function emptyGoalForm(defaultCurrency: string): GoalFormState {
  return {
    goalId: null,
    title: '',
    targetAmount: '',
    currency: defaultCurrency,
    monthlyContribution: '0',
    // годовую доходность пользователь задаёт явно, никаких скрытых дефолтов
    expectedAnnualReturnPercent: '',
    targetDate: '',
  };
}

function goalToForm(goal: FinancialGoal): GoalFormState {
  return {
    goalId: goal.goalId,
    title: goal.title,
    targetAmount: String(goal.targetAmount),
    currency: goal.currency,
    monthlyContribution: String(goal.monthlyContribution),
    expectedAnnualReturnPercent: String(goal.expectedAnnualReturnPercent),
    targetDate: goal.targetDate ?? '',
  };
}

export function GoalsWorkspace({
  portfolioId,
  portfolioName,
  baseCurrency,
  currencies,
  initialGoals,
  valuationHint,
  initialSelectedGoalId,
  initialCapital,
  initialMonths,
  initialScenario,
}: GoalsWorkspaceProps) {
  const [goals, setGoals] = useState<FinancialGoal[]>(initialGoals);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(initialSelectedGoalId);
  const [scenario, setScenario] = useState<GoalScenarioResult | null>(initialScenario);

  const [form, setForm] = useState<GoalFormState>(() => emptyGoalForm(baseCurrency));
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [capitalInput, setCapitalInput] = useState<string>(String(initialCapital));
  const [monthsInput, setMonthsInput] = useState<string>(String(initialMonths));
  const [scenarioError, setScenarioError] = useState<string | null>(null);

  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  const [isSaving, startSaveTransition] = useTransition();
  const [isArchiving, startArchiveTransition] = useTransition();
  const [isProjecting, startProjectTransition] = useTransition();

  const selectedGoal = goals.find((g) => g.goalId === selectedGoalId) ?? null;

  function runProjection(goal: FinancialGoal, capValue: number, monthsValue: number) {
    setScenarioError(null);
    startProjectTransition(async () => {
      const res = await projectGoalAction({
        goalId: goal.goalId,
        initialCapital: capValue,
        months: monthsValue,
      });
      if (res.error) {
        setScenarioError(res.error);
        return;
      }
      if (res.scenario) {
        setScenario(res.scenario);
      }
    });
  }

  function handleSelectGoal(goal: FinancialGoal) {
    setSelectedGoalId(goal.goalId);
    setConfirmArchiveId(null);
    const suggestedMonths = computeMonthsUntilTargetDate(goal.targetDate) ?? 36;
    const capNum = Number(capitalInput);
    const nextCap = Number.isFinite(capNum) && capNum >= 0 ? capNum : 0;
    setMonthsInput(String(suggestedMonths));
    runProjection(goal, nextCap, suggestedMonths);
  }

  function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormMessage(null);

    const targetAmount = Number(form.targetAmount);
    const monthlyContribution = Number(form.monthlyContribution);
    const expectedAnnualReturnPercent = Number(form.expectedAnnualReturnPercent);

    if (form.expectedAnnualReturnPercent.trim() === '' || Number.isNaN(expectedAnnualReturnPercent)) {
      setFormError('Укажите ожидаемую годовую доходность в % явно (например, 0 или 8.5).');
      return;
    }

    startSaveTransition(async () => {
      const res = await saveGoalAction({
        portfolioId,
        goalId: form.goalId,
        title: form.title,
        targetAmount,
        currency: form.currency,
        monthlyContribution,
        expectedAnnualReturnPercent,
        targetDate: form.targetDate.trim() === '' ? null : form.targetDate.trim(),
      });

      if (res.error) {
        setFormError(res.error);
        return;
      }

      const nextGoals = res.goals ?? goals;
      setGoals(nextGoals);
      const savedGoal = nextGoals.find((g) => g.goalId === res.goalId) ?? nextGoals[0] ?? null;

      if (savedGoal) {
        setSelectedGoalId(savedGoal.goalId);
        const capCandidate =
          valuationHint.complete &&
          valuationHint.endValue !== null &&
          valuationHint.currency === savedGoal.currency &&
          Number(capitalInput) === 0
            ? valuationHint.endValue
            : Math.max(0, Number(capitalInput) || 0);
        const monthsCandidate =
          computeMonthsUntilTargetDate(savedGoal.targetDate) ??
          (Number.isInteger(Number(monthsInput)) && Number(monthsInput) >= 0
            ? Number(monthsInput)
            : 36);
        setCapitalInput(String(capCandidate));
        setMonthsInput(String(monthsCandidate));
        runProjection(savedGoal, capCandidate, monthsCandidate);
      }

      setFormMessage(form.goalId ? 'Параметры цели обновлены.' : 'Финансовая цель создана.');
      setForm(emptyGoalForm(baseCurrency));
    });
  }

  function handleArchiveConfirm(goalId: string) {
    setFormError(null);
    setFormMessage(null);
    startArchiveTransition(async () => {
      const res = await archiveGoalAction(portfolioId, goalId);
      if (res.error) {
        setFormError(res.error);
        return;
      }
      const nextGoals = res.goals ?? goals.filter((g) => g.goalId !== goalId);
      setGoals(nextGoals);
      setConfirmArchiveId(null);

      if (form.goalId === goalId) {
        setForm(emptyGoalForm(baseCurrency));
      }

      if (selectedGoalId === goalId) {
        const fallback = nextGoals[0] ?? null;
        setSelectedGoalId(fallback ? fallback.goalId : null);
        if (fallback) {
          const m = computeMonthsUntilTargetDate(fallback.targetDate) ?? 36;
          setMonthsInput(String(m));
          runProjection(fallback, Math.max(0, Number(capitalInput) || 0), m);
        } else {
          setScenario(null);
        }
      }
    });
  }

  function handleRecalculate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedGoal) return;
    const cap = Number(capitalInput);
    const months = Number(monthsInput);
    runProjection(selectedGoal, cap, months);
  }

  const canApplyPortfolioValuation =
    selectedGoal !== null &&
    valuationHint.complete &&
    valuationHint.endValue !== null &&
    valuationHint.currency === selectedGoal.currency;

  const targetDateMonths = selectedGoal
    ? computeMonthsUntilTargetDate(selectedGoal.targetDate)
    : null;

  const summary = scenario?.summary ?? null;
  const totalContributed = summary
    ? summary.initialCapital + summary.monthlyContribution * summary.months
    : 0;
  const totalGain = summary ? summary.projectedAmount - totalContributed : 0;
  const gapToTarget = summary ? summary.projectedAmount - summary.targetAmount : 0;
  const attainmentPercent =
    summary && summary.targetAmount > 0
      ? Math.min(9999, (summary.projectedAmount / summary.targetAmount) * 100)
      : 0;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* левая колонка: список целей и форма создания/редактирования */}
      <div className="space-y-6 lg:col-span-5">
        <section className="border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Цели портфеля ({goals.length})
            </h2>
            {form.goalId ? (
              <button
                type="button"
                onClick={() => {
                  setForm(emptyGoalForm(baseCurrency));
                  setFormError(null);
                  setFormMessage(null);
                }}
                className="cursor-pointer border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium hover:border-[var(--ink)]"
              >
                + Новая цель
              </button>
            ) : null}
          </div>

          {goals.length === 0 ? (
            <div className="p-5 text-sm text-[var(--ink-muted)]">
              В портфеле <span className="font-medium text-[var(--ink)]">{portfolioName}</span> пока
              нет активных финансовых целей. Добавьте первую цель в форме ниже.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {goals.map((goal) => {
                const isSelected = goal.goalId === selectedGoalId;
                const isConfirming = confirmArchiveId === goal.goalId;
                return (
                  <div
                    key={goal.goalId}
                    className={`p-4 transition-colors ${
                      isSelected ? 'bg-[var(--surface-elevated)]' : 'hover:bg-[var(--surface-elevated)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => handleSelectGoal(goal)}
                        className="cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-2">
                          {isSelected ? (
                            <span className="h-2 w-2 shrink-0 bg-[var(--accent)]" aria-hidden="true" />
                          ) : null}
                          <span className="font-semibold text-[var(--ink)]">{goal.title}</span>
                        </div>
                        <div className="font-mono-tabular mt-1.5 text-xs text-[var(--ink-muted)]">
                          Цель: <span className="text-[var(--ink)]">{formatMoney(goal.targetAmount, goal.currency)}</span>
                          {' · '}Пополн.: {formatMoney(goal.monthlyContribution, goal.currency)}/мес
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-xs text-[var(--ink-muted)]">
                          Допущение доходности:{' '}
                          <span className="text-[var(--ink)]">
                            {formatNumber(goal.expectedAnnualReturnPercent, 2)}% годовых
                          </span>
                          {goal.targetDate ? ` · до ${goal.targetDate}` : ''}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setForm(goalToForm(goal));
                            setFormError(null);
                            setFormMessage(null);
                          }}
                          className="cursor-pointer border border-[var(--border)] px-2 py-1 text-[11px] hover:border-[var(--ink)]"
                        >
                          Изм.
                        </button>
                        {!isConfirming ? (
                          <button
                            type="button"
                            onClick={() => setConfirmArchiveId(goal.goalId)}
                            className="cursor-pointer border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:border-[var(--loss)] hover:text-[var(--loss)]"
                          >
                            Архив
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {isConfirming ? (
                      <div className="mt-3 flex items-center justify-between gap-2 border border-[var(--warn)] bg-[var(--bg)] px-3 py-2 text-xs">
                        <span>Архивировать цель «{goal.title}»?</span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={isArchiving}
                            onClick={() => handleArchiveConfirm(goal.goalId)}
                            className="cursor-pointer border border-[var(--loss)] bg-[var(--loss)] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                          >
                            Подтвердить
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmArchiveId(null)}
                            className="cursor-pointer border border-[var(--border)] px-2.5 py-1 text-[11px]"
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            {form.goalId ? 'Редактирование цели' : 'Новая финансовая цель'}
          </h2>

          <form onSubmit={handleSaveGoal} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="goal-title"
                className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
              >
                Название цели
              </label>
              <input
                id="goal-title"
                type="text"
                required
                maxLength={255}
                placeholder="Например: Финансовая подушка"
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                className="mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="goal-target"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Целевая сумма
                </label>
                <input
                  id="goal-target"
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={form.targetAmount}
                  onChange={(e) => setForm((prev) => ({ ...prev, targetAmount: e.target.value }))}
                  className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="goal-currency"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Валюта цели
                </label>
                <select
                  id="goal-currency"
                  value={form.currency}
                  onChange={(e) => setForm((prev) => ({ ...prev, currency: e.target.value }))}
                  className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
                >
                  {currencies.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="goal-monthly"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Пополнение в месяц
                </label>
                <input
                  id="goal-monthly"
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={form.monthlyContribution}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, monthlyContribution: e.target.value }))
                  }
                  className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="goal-return"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Ожид. доходность (% год.)
                </label>
                <input
                  id="goal-return"
                  type="number"
                  step="any"
                  min="-99.99"
                  required
                  placeholder="Задайте явно, напр. 10"
                  value={form.expectedAnnualReturnPercent}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      expectedAnnualReturnPercent: e.target.value,
                    }))
                  }
                  className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
                />
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              Ожидаемая годовая доходность задаётся вами вручную как сценарный ориентир (&gt; −100%)
              и не подставляется автоматически.
            </p>

            <div>
              <label
                htmlFor="goal-date"
                className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
              >
                Целевая дата (опционально)
              </label>
              <input
                id="goal-date"
                type="date"
                value={form.targetDate}
                onChange={(e) => setForm((prev) => ({ ...prev, targetDate: e.target.value }))}
                className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
              />
            </div>

            {formError ? (
              <div
                role="alert"
                className="border border-[var(--loss)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--loss)]"
              >
                {formError}
              </div>
            ) : null}

            {formMessage ? (
              <div className="border border-[var(--gain)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--gain)]">
                {formMessage}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={isSaving}
                className="cursor-pointer border border-[var(--accent)] bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold tracking-wider text-[var(--accent-ink)] uppercase disabled:opacity-50"
              >
                {isSaving
                  ? 'Сохранение...'
                  : form.goalId
                    ? 'Сохранить изменения'
                    : 'Создать цель'}
              </button>
              {form.goalId ? (
                <button
                  type="button"
                  onClick={() => {
                    setForm(emptyGoalForm(baseCurrency));
                    setFormError(null);
                  }}
                  className="cursor-pointer border border-[var(--border)] px-4 py-2.5 text-xs font-medium uppercase hover:border-[var(--ink)]"
                >
                  Отменить правку
                </button>
              ) : null}
            </div>
          </form>
        </section>
      </div>

      {/* правая колонка: параметры моделирования, KPI, SVG-траектория и допущения */}
      <div className="space-y-6 lg:col-span-7">
        {selectedGoal ? (
          <>
            <section className="border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3.5">
                <div>
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Сценарное моделирование
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold">{selectedGoal.title}</h2>
                </div>
                {summary ? (
                  <StatusBadge tone={summary.targetReached ? 'gain' : 'warn'}>
                    {summary.targetReached ? 'ЦЕЛЬ ДОСТИГНУТА' : 'ДЕФИЦИТ К ЦЕЛИ'}
                  </StatusBadge>
                ) : null}
              </div>

              <form onSubmit={handleRecalculate} className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="sim-capital"
                        className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                      >
                        Начальный капитал ({selectedGoal.currency})
                      </label>
                      {canApplyPortfolioValuation && valuationHint.endValue !== null ? (
                        <button
                          type="button"
                          onClick={() => {
                            const nextCap = valuationHint.endValue ?? 0;
                            setCapitalInput(String(nextCap));
                            runProjection(selectedGoal, nextCap, Number(monthsInput) || 0);
                          }}
                          className="cursor-pointer font-mono-tabular text-[11px] text-[var(--accent)] underline underline-offset-2"
                        >
                          Оценка портфеля ({formatNumber(valuationHint.endValue, 2)})
                        </button>
                      ) : null}
                    </div>
                    <input
                      id="sim-capital"
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={capitalInput}
                      onChange={(e) => setCapitalInput(e.target.value)}
                      className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
                    />
                    {!canApplyPortfolioValuation ? (
                      <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                        {!valuationHint.complete
                          ? 'Автоподстановка стоимости портфеля недоступна: оценка портфеля неполная (пропуски котировок/курсов).'
                          : `Валюта цели (${selectedGoal.currency}) отличается от базовой валюты портфеля (${valuationHint.currency}) — укажите стартовый капитал вручную.`}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="sim-months"
                      className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                    >
                      Горизонт планирования (0–1200 мес.)
                    </label>
                    <input
                      id="sim-months"
                      type="number"
                      step="1"
                      min="0"
                      max="1200"
                      required
                      value={monthsInput}
                      onChange={(e) => setMonthsInput(e.target.value)}
                      className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-sm focus:border-[var(--ink)] focus:outline-none"
                    />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[12, 36, 60, 120].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setMonthsInput(String(m));
                            runProjection(selectedGoal, Number(capitalInput) || 0, m);
                          }}
                          className={`font-mono-tabular cursor-pointer border px-2 py-1 text-[11px] ${
                            Number(monthsInput) === m
                              ? 'border-[var(--accent)] bg-[var(--accent-surface)] font-semibold'
                              : 'border-[var(--border)] hover:border-[var(--ink)]'
                          }`}
                        >
                          {m} мес.
                        </button>
                      ))}
                      {targetDateMonths !== null ? (
                        <button
                          type="button"
                          onClick={() => {
                            setMonthsInput(String(targetDateMonths));
                            runProjection(selectedGoal, Number(capitalInput) || 0, targetDateMonths);
                          }}
                          className="font-mono-tabular cursor-pointer border border-[var(--border)] px-2 py-1 text-[11px] hover:border-[var(--ink)]"
                        >
                          До даты ({targetDateMonths} мес.)
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {scenarioError ? (
                  <div
                    role="alert"
                    className="border border-[var(--loss)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--loss)]"
                  >
                    {scenarioError}
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={isProjecting}
                  className="cursor-pointer border border-[var(--ink)] bg-[var(--surface-elevated)] px-4 py-2 text-xs font-semibold tracking-wider uppercase hover:bg-[var(--ink)] hover:text-[var(--bg)] disabled:opacity-50"
                >
                  {isProjecting ? 'Расчёт в Oracle...' : 'Пересчитать сценарий'}
                </button>
              </form>
            </section>

            {summary ? (
              <section className="grid grid-cols-1 gap-px border border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 xl:grid-cols-4">
                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Прогнозный капитал
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-lg font-semibold">
                    {formatMoney(summary.projectedAmount, summary.currency)}
                  </div>
                  <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-muted)]">
                    Цель: {formatMoney(summary.targetAmount, summary.currency)}
                  </div>
                </div>

                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Отклонение от цели
                  </div>
                  <div
                    className={`font-mono-tabular mt-1.5 text-lg font-semibold ${
                      gapToTarget >= 0 ? 'text-[var(--gain)]' : 'text-[var(--warn)]'
                    }`}
                  >
                    {gapToTarget >= 0 ? '+' : ''}
                    {formatMoney(gapToTarget, summary.currency)}
                  </div>
                  <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-muted)]">
                    Покрытие: {formatNumber(attainmentPercent, 1)}%
                  </div>
                </div>

                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Собственные средства
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-lg font-semibold">
                    {formatMoney(totalContributed, summary.currency)}
                  </div>
                  <div
                    className={`font-mono-tabular mt-1 text-[11px] ${
                      totalGain >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'
                    }`}
                  >
                    Сценарный доход: {totalGain >= 0 ? '+' : ''}
                    {formatMoney(totalGain, summary.currency)}
                  </div>
                </div>

                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Эффективная ставка
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-lg font-semibold">
                    {formatNumber(summary.effectiveMonthlyRate * 100, 4)}% / мес.
                  </div>
                  <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-muted)]">
                    Годовая: {formatNumber(summary.expectedAnnualReturnPercent, 2)}%
                  </div>
                </div>
              </section>
            ) : null}

            {scenario ? (
              <GoalTrajectoryChart
                trajectory={scenario.trajectory}
                currency={scenario.summary.currency}
              />
            ) : null}

            {summary ? (
              <section className="border border-[var(--border)] bg-[var(--surface)] p-5 text-xs leading-relaxed text-[var(--ink-muted)]">
                <div className="font-semibold tracking-wider text-[var(--ink)] uppercase">
                  Допущения сценарного расчёта (Oracle `pkg_workspace`)
                </div>
                <p className="font-mono-tabular mt-2 text-[var(--ink)]">
                  C = {formatMoney(summary.initialCapital, summary.currency)} · PMT ={' '}
                  {formatMoney(summary.monthlyContribution, summary.currency)}/мес (в конце месяца)
                  · R = {formatNumber(summary.expectedAnnualReturnPercent, 2)}% годовых · n ={' '}
                  {summary.months} мес. · r_m = (1 + R/100)^(1/12) − 1 ={' '}
                  {formatNumber(summary.effectiveMonthlyRate * 100, 6)}%
                </p>
                <p className="mt-2">
                  Расчёт носит исключительно математический сценарный характер при постоянной
                  ожидаемой доходности и не учитывает налоги, брокерские комиссии, инфляцию и
                  рыночную волатильность. Указанная доходность не является гарантией достижения
                  финансовой цели.
                </p>
              </section>
            ) : null}
          </>
        ) : (
          <section className="border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
            Выберите существующую финансовую цель слева или создайте новую, чтобы смоделировать
            помесячную траекторию накопления капитала в Oracle.
          </section>
        )}
      </div>
    </div>
  );
}
