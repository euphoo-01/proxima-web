import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

const nonFutureDateSchema = z
  .string()
  .trim()
  .refine((val) => {
    const d = new Date(val);
    return !Number.isNaN(d.getTime()) && d.getTime() <= Date.now() + 60_000;
  }, 'Дата и время операции не могут быть в будущем.');

const positiveNumberSchema = z
  .number({ invalid_type_error: 'Введите корректное число.' })
  .finite('Число должно быть конечным.')
  .positive('Значение должно быть больше нуля.')
  .lt(1e18, 'Значение превышает допустимый предел.');

const nonNegativeNumberSchema = z
  .number({ invalid_type_error: 'Введите корректное число.' })
  .finite('Число должно быть конечным.')
  .min(0, 'Значение не может быть отрицательным.')
  .lt(1e18, 'Значение превышает допустимый предел.');

export const postTradeSchema = z.object({
  portfolioId: hexIdSchema,
  instrumentId: hexIdSchema,
  type: z.enum(['Buy', 'Sell']),
  tradeDateIso: nonFutureDateSchema,
  quantity: positiveNumberSchema,
  price: positiveNumberSchema,
  feeAmount: nonNegativeNumberSchema,
});

export const correctHistorySchema = z.object({
  portfolioId: hexIdSchema,
  transactionId: hexIdSchema,
  tradeDateIso: nonFutureDateSchema,
  quantity: nonNegativeNumberSchema,
  price: nonNegativeNumberSchema,
  cashAmount: nonNegativeNumberSchema,
  feeAmount: nonNegativeNumberSchema,
  operationOrder: z
    .number({ invalid_type_error: 'Порядок операции должен быть целым числом.' })
    .int('Порядок операции должен быть целым числом.')
    .min(0, 'Порядок операции не может быть отрицательным.')
    .max(999999999, 'Слишком большой номер порядка операции.'),
});
