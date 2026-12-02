export type TaxProfile = 'INDIVIDUAL' | 'INDIVIDUAL_ENTREPRENEUR' | 'LEGAL_ENTITY';

export type CryptoTaxRegime = 'FOREIGN_13' | 'HTP_EXEMPT';

export type TaxCalculationStatus = 'COMPLETE' | 'INCOMPLETE' | 'NO_TAXABLE_EVENTS';

export interface TaxIssue {
  kind: string;
  actionTarget: 'rates' | 'trades';
  transactionId: string | null;
  relatedTransactionId: string | null;
  tradeDate: string | null;
  ticker: string | null;
  currency: string | null;
  message: string;
}

export interface TaxCategoryBreakdown {
  proceedsByn: number;
  costByn: number;
  gainsByn: number;
  lossesByn: number;
  taxableBaseByn: number;
  taxDueByn: number;
  exemptApplied?: boolean;
}

export interface TaxSellEvent {
  transactionId: string;
  tradeDate: string;
  ticker: string;
  instrumentType: string;
  currency: string;
  quantity: number;
  proceedsByn: number | null;
  costByn: number | null;
  gainByn: number | null;
  fxRate: number | null;
  fxRateDate: string | null;
  fxRateSource: string | null;
  usedFallbackRate: boolean;
  complete: boolean;
  issueKind: string | null;
}

export interface TaxRuleSetInfo {
  version: string;
  baseRatePercent: number;
  firstThresholdByn: number;
  secondThresholdByn: number;
  disclaimer: string;
}

export interface PortfolioTaxReport {
  taxYear: number;
  profile: TaxProfile;
  cryptoRegime: CryptoTaxRegime;
  currency: 'BYN';
  status: TaxCalculationStatus;
  totalSellEvents: number;
  completeSellEvents: number;
  excludedSellEvents: number;
  availableTaxableBaseByn: number;
  availableTaxDueByn: number;
  securities: TaxCategoryBreakdown;
  crypto: TaxCategoryBreakdown;
  issuesCount: number;
  issues: TaxIssue[];
  events: TaxSellEvent[];
  ruleSet: TaxRuleSetInfo;
}

export interface CalculateTaxQuery {
  portfolioId: string;
  taxYear: number;
  profile: TaxProfile;
  cryptoRegime: CryptoTaxRegime;
}
