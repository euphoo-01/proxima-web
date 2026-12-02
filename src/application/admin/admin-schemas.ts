import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

export const adminUserIdSchema = hexIdSchema;
export const adminPortfolioIdSchema = hexIdSchema;

export const adminRoleSchema = z.enum(['Admin', 'PrivateInvestor', 'FinancialConsultant']);
export const adminAccountStatusSchema = z.enum(['Active', 'Blocked']);

export const adminAuditFilterSchema = z.object({
  actorId: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (!v || v === '' ? null : v.toUpperCase()))
    .refine(
      (v) => v === null || /^[A-F0-9]{32}$/.test(v),
      'Идентификатор пользователя должен быть 32-символьным hex.'
    ),
  action: z
    .string()
    .trim()
    .max(120, 'Фильтр действия не должен превышать 120 символов.')
    .nullable()
    .optional()
    .transform((v) => (!v || v === '' ? null : v)),
  offset: z
    .number()
    .int('Смещение должно быть целым числом.')
    .min(0, 'Смещение не может быть отрицательным.'),
  limit: z
    .number()
    .int('Размер страницы должен быть целым.')
    .min(1, 'Минимум 1 запись на страницу.')
    .max(100, 'Максимум 100 записей на страницу.'),
});
