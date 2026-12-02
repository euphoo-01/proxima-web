import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

export const calculateTaxQuerySchema = z.object({
  portfolioId: hexIdSchema,
  taxYear: z
    .number()
    .int('Налоговый год должен быть целым числом.')
    .min(2000, 'Поддерживается налоговый расчёт начиная с 2000 года.')
    .refine(
      (year) => year <= new Date().getUTCFullYear(),
      'Налоговый год не может быть в будущем.'
    ),
  profile: z.enum(['INDIVIDUAL', 'INDIVIDUAL_ENTREPRENEUR', 'LEGAL_ENTITY']),
  cryptoRegime: z.enum(['FOREIGN_13', 'HTP_EXEMPT']),
});
