export type CashEntryType = 'Deposit' | 'Withdrawal';

export interface CashBalance {
  currency: string;
  balance: number;
}

export interface CashOperation {
  transactionId: string;
  type: CashEntryType;
  tradeDate: string;
  currency: string;
  amount: number;
}

export interface ExchangeOperation {
  tradeDate: string;
  fromCurrency: string;
  debitAmount: number;
  toCurrency: string;
  creditAmount: number;
  feeAmount: number;
}

export interface CashActivity {
  balances: CashBalance[];
  operations: CashOperation[];
}

export interface PostCashCommand {
  portfolioId: string;
  type: CashEntryType;
  tradeDateIso: string;
  amount: number;
  currency: string;
}

export interface PostExchangeCommand {
  portfolioId: string;
  tradeDateIso: string;
  fromCurrency: string;
  toCurrency: string;
  debitAmount: number;
  creditAmount: number;
  feeAmount: number;
}

export interface ValuationIssue {
  kind: string;
  resourceId: string | null;
  currency: string | null;
  label: string | null;
}

export interface PortfolioValuationSnapshot {
  baseCurrency: string;
  asOfTime: string;
  totalValue: number | null;
  cashValue: number | null;
  assetValue: number | null;
  netExternalFlows: number | null;
  pnl: number | null;
  roiPercent: number | null;
  missingCount: number;
  issues: ValuationIssue[];
  valuationDetailsJson: string | null;
}
