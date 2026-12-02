import { ValidationError } from '@/domain/errors';
import type { ITaxRepository } from '@/domain/tax/tax-repository';
import type { CalculateTaxQuery, PortfolioTaxReport } from '@/domain/tax/types';
import { calculateTaxQuerySchema } from './tax-schemas';

export class TaxService {
  constructor(private readonly repository: ITaxRepository) {}

  async calculatePortfolioTax(
    token: string,
    query: CalculateTaxQuery
  ): Promise<PortfolioTaxReport> {
    const parsed = calculateTaxQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры налогового расчёта.'
      );
    }
    return this.repository.calculatePortfolioTax(token, parsed.data);
  }
}
