import { z } from 'zod';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';

export const duplicateDecisionSchema = z
  .object({
    action: z.enum(['keep_one', 'keep_all_distinct']),
    memberIds: z
      .array(hexIdSchema)
      .min(2, 'Группа дубликатов должна содержать минимум две операции.'),
    keepTransactionId: hexIdSchema.optional(),
  })
  .superRefine((decision, ctx) => {
    const uniqueCount = new Set(decision.memberIds).size;
    if (uniqueCount !== decision.memberIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Идентификаторы операций внутри группы не должны повторяться.',
      });
    }

    if (decision.action === 'keep_one') {
      if (!decision.keepTransactionId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Укажите операцию, которую нужно сохранить в группе.',
        });
      } else if (!decision.memberIds.includes(decision.keepTransactionId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Сохраняемая операция должна принадлежать составу группы дубликатов.',
        });
      }
    }
  });

export const resolveDuplicatesSchema = z.object({
  portfolioId: hexIdSchema,
  decisions: z
    .array(duplicateDecisionSchema)
    .min(1, 'Выберите решение хотя бы для одной группы дубликатов.'),
});
