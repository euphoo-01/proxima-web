import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

export const mlInstrumentIdSchema = hexIdSchema;

export const trainClusteringSchema = z.object({
  k: z
    .number()
    .int('Число кластеров должно быть целым.')
    .min(2, 'Минимум 2 кластера для K-Means.')
    .max(8, 'Максимум 8 кластеров для K-Means.'),
});

export const listRunsLimitSchema = z
  .number()
  .int('Лимит записей должен быть целым.')
  .min(1, 'Лимит должен быть не меньше 1.')
  .max(200, 'Максимальный лимит — 200 записей.');
