export type DuplicateOperationKind = 'Buy' | 'Sell' | 'Deposit' | 'Withdrawal';

export interface DuplicateMember {
  transactionId: string;
  tradeDate: string;
  operationOrder: number;
  feeAmount: number;
  importBatchId: string | null;
  sourceFile: string | null;
  broker: string | null;
  externalId: string | null;
}

export interface DuplicateGroup {
  groupKey: string;
  type: DuplicateOperationKind;
  ticker: string | null;
  instrumentName: string | null;
  currency: string;
  quantity: number;
  price: number;
  grossAmount: number;
  members: DuplicateMember[];
}

export type DuplicateResolutionAction = 'keep_one' | 'keep_all_distinct';

export interface DuplicateGroupDecision {
  action: DuplicateResolutionAction;
  memberIds: string[];
  keepTransactionId?: string;
}

export interface DuplicateResolutionSummary {
  canApply: boolean;
  applied: boolean;
  removedCount: number;
  confirmedDistinctCount: number;
  removedTransactionIds: string[];
  errorCode: number | null;
  errorMessage: string | null;
}
