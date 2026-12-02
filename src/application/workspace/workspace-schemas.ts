import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

export const workspaceHexIdSchema = hexIdSchema;

export const tagNameSchema = z
  .string()
  .trim()
  .min(1, 'Введите название тега.')
  .max(255, 'Название тега не должно превышать 255 символов.');

export const notificationsPageSchema = z.object({
  offset: z
    .number()
    .int('Смещение уведомлений должно быть целым.')
    .min(0, 'Смещение не может быть отрицательным.')
    .max(1_000_000, 'Смещение выходит за допустимый предел.'),
  limit: z
    .number()
    .int('Лимит уведомлений должен быть целым.')
    .min(1, 'Минимум 1 уведомление.')
    .max(200, 'Максимум 200 уведомлений на страницу.'),
});
