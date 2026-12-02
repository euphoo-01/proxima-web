export interface UserSettings {
  quoteProviderKind: string;
  exchangeRateProviderKind: string;
  quoteApiKeyConfigured: boolean;
  riskFreeRatePercent: number | null;
  riskFreeCurrency: string | null;
}

export interface SaveUserSettingsCommand {
  quoteProviderKind: string;
  exchangeRateProviderKind: string;
  riskFreeRatePercent: number | null;
  riskFreeCurrency: string | null;
}
