import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateOnly(value: string): boolean {
  if (!dateOnlyRegex.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed);
}

export const optionalDateOnlySchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || isValidDateOnly(v), 'Ожидается дата в формате YYYY-MM-DD.');

export const periodAnalyticsInputSchema = z
  .object({
    portfolioId: hexIdSchema,
    fromDate: optionalDateOnlySchema,
    toDate: optionalDateOnlySchema,
  })
  .superRefine((data, ctx) => {
    if (data.fromDate && data.toDate && data.fromDate > data.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Дата начала периода не может быть позже даты окончания.',
      });
    }
  });

export const instrumentVwapInputSchema = z
  .object({
    instrumentId: hexIdSchema,
    fromDate: z.string().trim().refine(isValidDateOnly, 'Ожидается дата начала YYYY-MM-DD.'),
    toDate: z.string().trim().refine(isValidDateOnly, 'Ожидается дата окончания YYYY-MM-DD.'),
    source: z
      .string()
      .trim()
      .max(255)
      .nullable()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : null)),
  })
  .superRefine((data, ctx) => {
    if (data.fromDate > data.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Дата начала периода не может быть позже даты окончания.',
      });
    }
  });

export const instrumentRiskInputSchema = z
  .object({
    instrumentId: hexIdSchema,
    fromDate: z.string().trim().refine(isValidDateOnly, 'Ожидается дата начала YYYY-MM-DD.'),
    toDate: z.string().trim().refine(isValidDateOnly, 'Ожидается дата окончания YYYY-MM-DD.'),
    source: z.string().trim().min(1, 'Укажите источник котировок.').max(255),
    periodsPerYear: z.union([z.literal(252), z.literal(365)]),
    riskFreePercent: z.number().finite().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.fromDate > data.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Дата начала периода не может быть позже даты окончания.',
      });
    }
  });
