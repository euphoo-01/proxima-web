import { z } from 'zod';

const HEX_ID_REGEX = /^[0-9A-Fa-f]{32}$/;

export const hexIdSchema = z
  .string()
  .trim()
  .regex(HEX_ID_REGEX, 'Некорректный идентификатор записи.')
  .transform((v) => v.toUpperCase());

export const createPortfolioSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Укажите название портфеля.')
    .max(255, 'Название не может превышать 255 символов.'),
  baseCurrency: z
    .string()
    .trim()
    .length(3, 'Код базовой валюты должен состоять из 3 букв.')
    .transform((v) => v.toUpperCase()),
  description: z
    .string()
    .trim()
    .max(2000, 'Описание не может превышать 2000 символов.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  clientLabel: z
    .string()
    .trim()
    .max(255, 'Клиентская метка не может превышать 255 символов.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const updatePortfolioSchema = z.object({
  portfolioId: hexIdSchema,
  name: z
    .string()
    .trim()
    .min(1, 'Укажите название портфеля.')
    .max(255, 'Название не может превышать 255 символов.'),
  description: z
    .string()
    .trim()
    .max(2000, 'Описание не может превышать 2000 символов.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  clientLabel: z
    .string()
    .trim()
    .max(255, 'Клиентская метка не может превышать 255 символов.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});
