import type { SaveUserSettingsCommand, UserSettings } from './types';

// контракт чтения и сохранения пользовательских настроек (провайдеры и безрисковая ставка для шарпа)
export interface ISettingsRepository {
  getSettings(token: string): Promise<UserSettings | null>;
  saveSettings(token: string, command: SaveUserSettingsCommand): Promise<void>;
}
