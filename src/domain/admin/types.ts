import type { UserRole } from '@/domain/auth/types';

export type AccountStatus = 'Active' | 'Blocked';

export interface AdminUserRecord {
  userId: string;
  login: string;
  displayName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  failedUnlockAttempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditEntry {
  auditId: string;
  userId: string | null;
  login: string | null;
  action: string;
  timestamp: string;
  metadataJson: string | null;
}

export interface AdminAuditFilter {
  actorId?: string | null;
  action?: string | null;
  offset: number;
  limit: number;
}

export interface ArchivedPortfolioRecord {
  portfolioId: string;
  ownerUserId: string;
  ownerLogin: string;
  name: string;
  description: string | null;
  clientLabel: string | null;
  baseCurrency: string;
  updatedAt: string;
}

export interface SystemStatistics {
  userCount: number;
  activeUserCount: number;
  activePortfolioCount: number;
  archivedPortfolioCount: number;
  transactionCount: number;
  auditCount: number;
}
