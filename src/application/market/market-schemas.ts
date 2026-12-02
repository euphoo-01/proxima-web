import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';
import { INSTRUMENT_CATEGORIES } from '@/domain/market/types';

export const instrumentCategorySchema = z.enum(INSTRUMENT_CATEGORIES);

export const searchInstrumentsQuerySchema = z.object({
  query: z
    .string()
    .trim()
    .max(100, 'Поисковый запрос слишком длинный.')
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  category: instrumentCategorySchema.nullable().optional(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .length(3, 'Код валюты должен содержать 3 символа.')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  offset: z.number().int().min(0).max(1_000_000).optional().default(0),
  limit: z.number().int().min(1).max(200).optional().default(50),
});

export const ensureExternalCandidateSchema = z.object({
  ticker: z.string().trim().min(1, 'Укажите тикер.').max(64).toUpperCase(),
  name: z.string().trim().min(1, 'Укажите название инструмента.').max(255),
  instrumentType: instrumentCategorySchema,
  currencyCode: z.string().trim().length(3, 'Валюта должна состоять из 3 букв.').toUpperCase(),
  exchange: z
    .string()
    .trim()
    .max(255)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  isin: z
    .string()
    .trim()
    .max(255)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  source: z.enum(['Alpaca', 'Binance']),
  providerSymbol: z.string().trim().min(1).max(64).optional().default(''),
});

export const syncCatalogBatchSchema = z.object({
  category: instrumentCategorySchema.nullable().optional(),
  limit: z.number().int().min(1).max(200).optional().default(40),
});

export const daysBackSchema = z.number().int().min(7).max(365).default(90);

export const priceHistoryIntervalSchema = z.object({
  instrumentId: hexIdSchema,
  fromIso: z.string().refine((v) => Number.isFinite(Date.parse(v)), 'Некорректная дата начала.'),
  toIso: z.string().refine((v) => Number.isFinite(Date.parse(v)), 'Некорректная дата окончания.'),
  includeBarMetadata: z.boolean().optional().default(true),
});
