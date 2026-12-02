import { cache } from 'react';
import { container } from '@/composition/container';
import type { Portfolio } from '@/domain/portfolios/types';
import { readActivePortfolioId } from '@/infrastructure/workspace/active-portfolio-cookie';

export interface ActivePortfolioContext {
  portfolios: Portfolio[];
  activePortfolio: Portfolio | null;
}

// дедуплицируем загрузку списка портфелей и активного портфеля на весь серверный рендер
export const getActivePortfolioContext = cache(
  async (token: string): Promise<ActivePortfolioContext> => {
    const [portfolios, cookiePortfolioId] = await Promise.all([
      container.portfolioService.listPortfolios(token),
      readActivePortfolioId(),
    ]);

    if (portfolios.length === 0) {
      return { portfolios: [], activePortfolio: null };
    }

    const activePortfolio =
      (cookiePortfolioId
        ? portfolios.find((p) => p.portfolioId === cookiePortfolioId)
        : undefined) ?? portfolios[0];

    return { portfolios, activePortfolio };
  }
);
