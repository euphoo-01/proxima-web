import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

export const previewCsvSchema = z.object({
  portfolioId: hexIdSchema,
  fileName: z
    .string()
    .trim()
    .min(1, 'Укажите имя CSV-файла.')
    .max(255, 'Имя CSV-файла не должно превышать 255 символов.'),
  content: z
    .string()
    .min(1, 'CSV-файл не может быть пустым.')
    .max(262_144, 'Размер CSV превышает лимит Oracle в 262 144 символа.'),
  resume: z.boolean().optional(),
});

export const correctCsvRowSchema = z.object({
  batchId: hexIdSchema,
  rowNumber: z.number().int().min(1, 'Номер строки должен быть положительным целым числом.'),
  rawData: z
    .string()
    .min(1, 'Строка CSV не может быть пустой.')
    .max(8000, 'Длина строки CSV не должна превышать 8000 символов.'),
});

function isValidIsoTimestamp(value: string): boolean {
  const time = Date.parse(value);
  return Number.isFinite(time);
}

export const exportCsvSchema = z
  .object({
    portfolioId: hexIdSchema,
    fromDateIso: z
      .string()
      .trim()
      .nullable()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : null)),
    toDateIso: z
      .string()
      .trim()
      .nullable()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : null)),
  })
  .superRefine((data, ctx) => {
    if (data.fromDateIso && !isValidIsoTimestamp(data.fromDateIso)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Некорректная дата начала периода экспорта.',
      });
    }
    if (data.toDateIso && !isValidIsoTimestamp(data.toDateIso)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Некорректная дата окончания периода экспорта.',
      });
    }
    if (
      data.fromDateIso &&
      data.toDateIso &&
      isValidIsoTimestamp(data.fromDateIso) &&
      isValidIsoTimestamp(data.toDateIso) &&
      Date.parse(data.fromDateIso) > Date.parse(data.toDateIso)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Дата начала периода экспорта не может быть позже даты окончания.',
      });
    }
  });
