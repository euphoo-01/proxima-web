export interface Portfolio {
  portfolioId: string;
  name: string;
  description: string | null;
  clientLabel: string | null;
  baseCurrency: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioAsset {
  assetId: string;
  instrumentId: string;
  ticker: string;
  name: string;
  currency: string;
  quantity: number;
  averageBuyPrice: number | null;
  currentPrice: number | null;
  isArchived: boolean;
}

export interface CreatePortfolioCommand {
  name: string;
  baseCurrency: string;
  description: string | null;
  clientLabel: string | null;
}

export interface UpdatePortfolioCommand {
  portfolioId: string;
  name: string;
  description: string | null;
  clientLabel: string | null;
}
