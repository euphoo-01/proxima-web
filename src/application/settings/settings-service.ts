import { ValidationError } from '@/domain/errors';
import type { ISettingsRepository } from '@/domain/settings/settings-repository';
import type { SaveUserSettingsCommand, UserSettings } from '@/domain/settings/types';
import { saveSettingsSchema } from './settings-schemas';

export class SettingsService {
  constructor(private readonly repository: ISettingsRepository) {}

  async getSettings(token: string): Promise<UserSettings | null> {
    return this.repository.getSettings(token);
  }

  async saveSettings(token: string, command: SaveUserSettingsCommand): Promise<void> {
    const parsed = saveSettingsSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные настройки пользователя.'
      );
    }
    await this.repository.saveSettings(token, parsed.data);
  }

  async saveRiskFreeAssumption(
    token: string,
    riskFreeRatePercent: number | null,
    riskFreeCurrency: string | null
  ): Promise<void> {
    const existing = await this.repository.getSettings(token);
    await this.saveSettings(token, {
      quoteProviderKind: existing?.quoteProviderKind ?? 'Alpaca',
      exchangeRateProviderKind: existing?.exchangeRateProviderKind ?? 'NBRB',
      riskFreeRatePercent,
      riskFreeCurrency,
    });
  }
}
