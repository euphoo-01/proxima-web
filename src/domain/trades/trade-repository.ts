import type {
  CorrectHistoryEntryCommand,
  LedgerTransaction,
  PostTradeCommand,
  TradeActivity,
} from './types';

// контракт сделок, fifo-результатов и правки/удаления истории операций
export interface ITradeRepository {
  getTradeActivity(token: string, portfolioId: string): Promise<TradeActivity>;
  listTransactions(token: string, portfolioId: string): Promise<LedgerTransaction[]>;
  postTradeEntry(token: string, command: PostTradeCommand): Promise<{ transactionId: string }>;
  correctHistoryEntry(token: string, command: CorrectHistoryEntryCommand): Promise<void>;
  deleteHistoryEntry(token: string, portfolioId: string, transactionId: string): Promise<void>;
}
