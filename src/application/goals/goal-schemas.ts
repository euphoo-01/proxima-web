import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

// проверяем не только формат YYYY-MM-DD, но и существование самой даты в календаре (без 2026-02-31)
function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

export const saveGoalSchema = z.object({
  portfolioId: hexIdSchema,
  goalId: hexIdSchema.nullable().optional(),
  title: z
    .string()
    .trim()
    .min(1, 'Укажите название финансовой цели.')
    .max(255, 'Название цели не должно превышать 255 символов.'),
  targetAmount: z
    .number()
    .finite('Целевая сумма должна быть корректным числом.')
    .positive('Целевая сумма должна быть строго больше нуля.')
    .lt(1e18, 'Целевая сумма превышает поддерживаемый диапазон.'),
  currency: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z]{3}$/.test(v), 'Укажите 3-буквенный код валюты (например, USD).'),
  monthlyContribution: z
    .number()
    .finite('Ежемесячное пополнение должно быть корректным числом.')
    .min(0, 'Ежемесячное пополнение не может быть отрицательным.')
    .lt(1e18, 'Ежемесячное пополнение превышает поддерживаемый диапазон.'),
  expectedAnnualReturnPercent: z
    .number()
    .finite('Ожидаемая доходность должна быть корректным числом.')
    .gt(-100, 'Ожидаемая годовая доходность должна быть строго больше -100%.')
    .lt(1e6, 'Ожидаемая доходность выходит за поддерживаемый диапазон.'),
  targetDate: z
    .string()
    .trim()
    .nullable()
    .transform((v) => (v === '' ? null : v))
    .refine(
      (v) => v === null || isValidCalendarDate(v),
      'Целевая дата должна быть корректной датой в формате ГГГГ-ММ-ДД.'
    ),
});

export const projectGoalSchema = z.object({
  goalId: hexIdSchema,
  initialCapital: z
    .number()
    .finite('Начальный капитал должен быть корректным числом.')
    .min(0, 'Начальный капитал не может быть отрицательным.')
    .lt(1e18, 'Начальный капитал превышает поддерживаемый диапазон.'),
  months: z
    .number()
    .int('Горизонт планирования должен быть целым числом месяцев.')
    .min(0, 'Горизонт планирования не может быть меньше 0 месяцев.')
    .max(1200, 'Максимальный горизонт моделирования — 1200 месяцев (100 лет).'),
});

export const goalIdOnlySchema = hexIdSchema;
export const goalPortfolioIdSchema = hexIdSchema;
