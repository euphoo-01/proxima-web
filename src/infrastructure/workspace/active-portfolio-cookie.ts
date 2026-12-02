import { cookies } from 'next/headers';

export const ACTIVE_PORTFOLIO_COOKIE = 'proxima_portfolio_id';

export async function readActivePortfolioId(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(ACTIVE_PORTFOLIO_COOKIE)?.value?.trim().toUpperCase();
  if (!value || !/^[0-9A-F]{32}$/.test(value)) {
    return null;
  }
  return value;
}

export async function writeActivePortfolioId(portfolioId: string): Promise<void> {
  const normalized = portfolioId.trim().toUpperCase();
  if (!/^[0-9A-F]{32}$/.test(normalized)) {
    return;
  }
  const store = await cookies();
  store.set(ACTIVE_PORTFOLIO_COOKIE, normalized, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production' && process.env.AUTH_COOKIE_SECURE !== 'false',
    maxAge: 30 * 24 * 60 * 60,
  });
}

export async function clearActivePortfolioId(): Promise<void> {
  const store = await cookies();
  store.delete(ACTIVE_PORTFOLIO_COOKIE);
}
