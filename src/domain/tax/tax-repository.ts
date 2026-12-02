import type { CalculateTaxQuery, PortfolioTaxReport } from './types';

// контракт налогового расчёта в byn по курсам нбрб и диагностики неполноты в oracle
export interface ITaxRepository {
  calculatePortfolioTax(token: string, query: CalculateTaxQuery): Promise<PortfolioTaxReport>;
}
