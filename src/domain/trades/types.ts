import type { CashBalance } from '@/domain/cash/types';

export type TradeSide = 'Buy' | 'Sell';

export type TransactionKind =
  | 'Deposit'
  | 'Withdrawal'
  | 'Buy'
  | 'Sell'
  | 'FxDebit'
  | 'FxCredit';

export interface TradePosition {
  assetId: string;
  ticker: string;
  name: string;
  currency: string;
  quantity: number;
  averageBuyPrice: number | null;
  isArchived: boolean;
}

export interface RealizedPnlEntry {
  transactionId: string;
  assetId: string;
  currency: string;
  tradeDate: string;
  netProceeds: number;
  fifoCost: number;
  realizedPnl: number;
}

export interface TradeActivity {
  fifoComplete: boolean;
  positions: TradePosition[];
  balances: CashBalance[];
  realizedResults: RealizedPnlEntry[];
}

export interface LedgerTransaction {
  transactionId: string;
  assetId: string | null;
  type: TransactionKind;
  tradeDate: string;
  quantity: number;
  price: number;
  grossAmount: number;
  currency: string;
  feeAmount: number;
  taxAmount: number;
  broker: string | null;
  externalId: string | null;
  operationOrder: number;
}

export interface PostTradeCommand {
  portfolioId: string;
  instrumentId: string;
  type: TradeSide;
  tradeDateIso: string;
  quantity: number;
  price: number;
  feeAmount: number;
}

export interface CorrectHistoryEntryCommand {
  portfolioId: string;
  transactionId: string;
  tradeDateIso: string;
  quantity: number;
  price: number;
  cashAmount: number;
  feeAmount: number;
  operationOrder: number;
}
