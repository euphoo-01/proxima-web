import { describe, expect, it } from 'vitest';
import { SettingsService } from '@/application/settings/settings-service';
import { ValidationError } from '@/domain/errors';
import type { ISettingsRepository } from '@/domain/settings/settings-repository';
import type { SaveUserSettingsCommand, UserSettings } from '@/domain/settings/types';

class FakeSettingsRepository implements ISettingsRepository {
  stored: UserSettings | null = {
    quoteProviderKind: 'Binance',
    exchangeRateProviderKind: 'NBRB',
    quoteApiKeyConfigured: true,
    riskFreeRatePercent: null,
    riskFreeCurrency: null,
  };

  async getSettings(): Promise<UserSettings | null> {
    return this.stored;
  }

  async saveSettings(_token: string, command: SaveUserSettingsCommand): Promise<void> {
    this.stored = {
      ...command,
      quoteApiKeyConfigured: true,
    };
  }
}

describe('SettingsService', () => {
  it('проверяет парность безрисковой ставки и валюты и границу > -100%', async () => {
    const service = new SettingsService(new FakeSettingsRepository());

    await expect(service.saveRiskFreeAssumption('tok', 4.5, null)).rejects.toBeInstanceOf(
      ValidationError
    );

    await expect(service.saveRiskFreeAssumption('tok', -100, 'USD')).rejects.toBeInstanceOf(
      ValidationError
    );
  });

  it('сохраняет безрисковую ставку, не затирая ранее выбранных провайдеров', async () => {
    const repo = new FakeSettingsRepository();
    const service = new SettingsService(repo);

    await service.saveRiskFreeAssumption('tok', 4.25, 'usd');
    expect(repo.stored?.quoteProviderKind).toBe('Binance');
    expect(repo.stored?.riskFreeRatePercent).toBe(4.25);
    expect(repo.stored?.riskFreeCurrency).toBe('USD');
  });
});
