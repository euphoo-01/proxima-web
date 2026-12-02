import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

const currencyCodeSchema = z
  .string()
  .trim()
  .length(3, 'Код валюты должен содержать 3 символа.')
  .transform((v) => v.toUpperCase());

const nonFutureDateSchema = z
  .string()
  .trim()
  .refine((val) => {
    const d = new Date(val);
    return !Number.isNaN(d.getTime()) && d.getTime() <= Date.now() + 60_000;
  }, 'Укажите корректную дату и время не из будущего.');

const positiveAmountSchema = z
  .number({ invalid_type_error: 'Введите корректную числовую сумму.' })
  .finite('Сумма должна быть конечным числом.')
  .positive('Сумма должна быть строго больше нуля.')
  .lt(1e18, 'Сумма превышает допустимый предел NUMBER(28,10).');

export const postCashSchema = z.object({
  portfolioId: hexIdSchema,
  type: z.enum(['Deposit', 'Withdrawal']),
  tradeDateIso: nonFutureDateSchema,
  amount: positiveAmountSchema,
  currency: currencyCodeSchema,
});

export const postExchangeSchema = z
  .object({
    portfolioId: hexIdSchema,
    tradeDateIso: nonFutureDateSchema,
    fromCurrency: currencyCodeSchema,
    toCurrency: currencyCodeSchema,
    debitAmount: positiveAmountSchema,
    creditAmount: positiveAmountSchema,
    feeAmount: z
      .number({ invalid_type_error: 'Введите корректную комиссию.' })
      .finite('Комиссия должна быть конечным числом.')
      .min(0, 'Комиссия не может быть отрицательной.')
      .lt(1e18, 'Комиссия превышает допустимый предел.'),
  })
  .refine((data) => data.fromCurrency !== data.toCurrency, {
    message: 'Валюта списания и валюта зачисления должны различаться.',
  });

export const valuationSnapshotSchema = z.object({
  portfolioId: hexIdSchema,
  asOfIso: nonFutureDateSchema,
});
