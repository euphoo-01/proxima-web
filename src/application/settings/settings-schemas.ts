import { z } from 'zod';

export const saveSettingsSchema = z
  .object({
    quoteProviderKind: z.string().trim().min(1).max(64),
    exchangeRateProviderKind: z.string().trim().min(1).max(64),
    riskFreeRatePercent: z
      .number()
      .finite('Некорректное значение ставки.')
      .gt(-100, 'Безрисковая ставка должна быть строго больше -100%.')
      .lt(1_000_000, 'Безрисковая ставка превышает допустимый предел.')
      .nullable(),
    riskFreeCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .length(3, 'Валюта безрисковой ставки должна содержать 3 символа.')
      .nullable()
      .or(z.literal('').transform(() => null)),
  })
  .superRefine((data, ctx) => {
    const hasRate = data.riskFreeRatePercent !== null;
    const hasCurrency = data.riskFreeCurrency !== null;
    if (hasRate !== hasCurrency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Безрисковую ставку и её валюту необходимо задавать вместе.',
      });
    }
  });
