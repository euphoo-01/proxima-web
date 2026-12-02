import oracledb from 'oracledb';
import type { ISettingsRepository } from '@/domain/settings/settings-repository';
import type { SaveUserSettingsCommand, UserSettings } from '@/domain/settings/types';
import { readCursorRows, withOracleConnection } from './oracle-pool';

interface SettingsRow {
  QUOTE_PROVIDER_KIND: string;
  EXCHANGE_RATE_PROVIDER_KIND: string;
  QUOTE_API_KEY_CONFIGURED: number;
  RISK_FREE_RATE_PERCENT: number | null;
  RISK_FREE_CURRENCY: string | null;
}

interface SettingsOutBinds {
  p_result: oracledb.ResultSet<SettingsRow>;
}

export class OracleSettingsRepository implements ISettingsRepository {
  async getSettings(token: string): Promise<UserSettings | null> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<SettingsOutBinds>(
        `BEGIN
           proxima_owner.pkg_workspace.get_settings(
             p_token  => :p_token,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const row = rows[0];
      if (!row) return null;

      return {
        quoteProviderKind: row.QUOTE_PROVIDER_KIND,
        exchangeRateProviderKind: row.EXCHANGE_RATE_PROVIDER_KIND,
        quoteApiKeyConfigured: Number(row.QUOTE_API_KEY_CONFIGURED) === 1,
        riskFreeRatePercent:
          row.RISK_FREE_RATE_PERCENT !== null && row.RISK_FREE_RATE_PERCENT !== undefined
            ? Number(row.RISK_FREE_RATE_PERCENT)
            : null,
        riskFreeCurrency: row.RISK_FREE_CURRENCY ?? null,
      };
    });
  }

  async saveSettings(token: string, command: SaveUserSettingsCommand): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_workspace.save_settings(
               p_token                      => :p_token,
               p_quote_provider_kind        => :p_quote_provider_kind,
               p_exchange_rate_provider_kind => :p_exchange_rate_provider_kind,
               p_risk_free_rate_percent     => :p_risk_free_rate_percent,
               p_risk_free_currency         => :p_risk_free_currency
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_quote_provider_kind: {
              val: command.quoteProviderKind,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
            p_exchange_rate_provider_kind: {
              val: command.exchangeRateProviderKind,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
            p_risk_free_rate_percent: {
              val: command.riskFreeRatePercent,
              dir: oracledb.BIND_IN,
              type: oracledb.NUMBER,
            },
            p_risk_free_currency: {
              val: command.riskFreeCurrency,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
          }
        );
      },
      { transactional: true }
    );
  }
}
