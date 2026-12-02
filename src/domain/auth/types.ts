export type UserRole = 'Admin' | 'PrivateInvestor' | 'FinancialConsultant';

export interface SessionIdentity {
  userId: string;
  login: string;
  displayName: string;
  role: UserRole;
}

export interface AuthSession {
  token: string;
  identity: SessionIdentity;
}

export interface LoginCredentials {
  login: string;
  password: string;
}

export interface RegisterCommand {
  login: string;
  password: string;
  displayName: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  Admin: 'Администратор',
  PrivateInvestor: 'Частный инвестор',
  FinancialConsultant: 'Финансовый консультант',
};

export function formatRoleLabel(role: UserRole): string {
  return ROLE_LABELS[role];
}

export function isUserRole(value: string): value is UserRole {
  return value === 'Admin' || value === 'PrivateInvestor' || value === 'FinancialConsultant';
}
