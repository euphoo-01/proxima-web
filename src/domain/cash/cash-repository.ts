import type {
  CashActivity,
  ExchangeOperation,
  PortfolioValuationSnapshot,
  PostCashCommand,
  PostExchangeCommand,
} from './types';

// контракт работы с денежными счетами, обменом валют и оценкой портфеля на дату
export interface ICashRepository {
  getCashActivity(token: string, portfolioId: string): Promise<CashActivity>;
  getExchangeHistory(token: string, portfolioId: string): Promise<ExchangeOperation[]>;
  postCashEntry(token: string, command: PostCashCommand): Promise<{ transactionId: string }>;
  postExchange(token: string, command: PostExchangeCommand): Promise<void>;
  getValuationSnapshot(
    token: string,
    portfolioId: string,
    asOfIso: string
  ): Promise<PortfolioValuationSnapshot>;
}
