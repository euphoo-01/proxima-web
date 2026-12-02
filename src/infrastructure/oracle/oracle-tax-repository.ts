import oracledb from 'oracledb';
import type { ITaxRepository } from '@/domain/tax/tax-repository';
import type {
  CalculateTaxQuery,
  CryptoTaxRegime,
  PortfolioTaxReport,
  TaxCalculationStatus,
  TaxCategoryBreakdown,
  TaxIssue,
  TaxProfile,
  TaxRuleSetInfo,
  TaxSellEvent,
} from '@/domain/tax/types';
import { hexToRaw, readOracleClob, withOracleConnection } from './oracle-pool';

interface TaxOutBinds {
  p_result: oracledb.Lob | string | null;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function parseBreakdown(raw: unknown): TaxCategoryBreakdown {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    proceedsByn: Number(obj.proceeds_byn ?? 0),
    costByn: Number(obj.cost_byn ?? 0),
    gainsByn: Number(obj.gains_byn ?? 0),
    lossesByn: Number(obj.losses_byn ?? 0),
    taxableBaseByn: Number(obj.taxable_base_byn ?? 0),
    taxDueByn: Number(obj.tax_due_byn ?? 0),
    exemptApplied: obj.exempt_applied === undefined ? undefined : Boolean(obj.exempt_applied),
  };
}

function parseIssues(raw: unknown): TaxIssue[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const obj = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    return {
      kind: typeof obj.kind === 'string' ? obj.kind : 'unknown',
      actionTarget: obj.action_target === 'rates' ? 'rates' : 'trades',
      transactionId: strOrNull(obj.transaction_id),
      relatedTransactionId: strOrNull(obj.related_transaction_id),
      tradeDate: strOrNull(obj.trade_date),
      ticker: strOrNull(obj.ticker),
      currency: strOrNull(obj.currency),
      message: typeof obj.message === 'string' ? obj.message : '',
    };
  });
}

function parseEvents(raw: unknown): TaxSellEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const obj = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    return {
      transactionId: typeof obj.transaction_id === 'string' ? obj.transaction_id : '',
      tradeDate: typeof obj.trade_date === 'string' ? obj.trade_date : '',
      ticker: typeof obj.ticker === 'string' ? obj.ticker : '',
      instrumentType: typeof obj.instrument_type === 'string' ? obj.instrument_type : '',
      currency: typeof obj.currency === 'string' ? obj.currency : '',
      quantity: Number(obj.quantity ?? 0),
      proceedsByn: numOrNull(obj.proceeds_byn),
      costByn: numOrNull(obj.cost_byn),
      gainByn: numOrNull(obj.gain_byn),
      fxRate: numOrNull(obj.fx_rate),
      fxRateDate: strOrNull(obj.fx_rate_date),
      fxRateSource: strOrNull(obj.fx_rate_source),
      usedFallbackRate: Boolean(obj.used_fallback_rate),
      complete: Boolean(obj.complete),
      issueKind: strOrNull(obj.issue_kind),
    };
  });
}

function parseRuleSet(raw: unknown): TaxRuleSetInfo {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    version: typeof obj.version === 'string' ? obj.version : 'BY-PIT',
    baseRatePercent: Number(obj.base_rate_percent ?? 13),
    firstThresholdByn: Number(obj.first_threshold_byn ?? 0),
    secondThresholdByn: Number(obj.second_threshold_byn ?? 0),
    disclaimer: typeof obj.disclaimer === 'string' ? obj.disclaimer : '',
  };
}

export class OracleTaxRepository implements ITaxRepository {
  async calculatePortfolioTax(
    token: string,
    query: CalculateTaxQuery
  ): Promise<PortfolioTaxReport> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<TaxOutBinds>(
        `BEGIN
           proxima_owner.pkg_tax.calculate_portfolio_tax(
             p_token         => :p_token,
             p_portfolio_id  => :p_portfolio_id,
             p_tax_year      => :p_tax_year,
             p_profile       => :p_profile,
             p_crypto_regime => :p_crypto_regime,
             p_result        => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(query.portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_tax_year: { val: query.taxYear, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_profile: { val: query.profile, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_crypto_regime: {
            val: query.cryptoRegime,
            dir: oracledb.BIND_IN,
            type: oracledb.STRING,
          },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
        }
      );

      const rawClob = await readOracleClob(exec.outBinds?.p_result);
      const parsed = (rawClob ? JSON.parse(rawClob) : {}) as Record<string, unknown>;

      return {
        taxYear: Number(parsed.tax_year ?? query.taxYear),
        profile: (typeof parsed.profile === 'string' ? parsed.profile : query.profile) as TaxProfile,
        cryptoRegime: (typeof parsed.crypto_regime === 'string'
          ? parsed.crypto_regime
          : query.cryptoRegime) as CryptoTaxRegime,
        currency: 'BYN',
        status: (typeof parsed.status === 'string'
          ? parsed.status
          : 'NO_TAXABLE_EVENTS') as TaxCalculationStatus,
        totalSellEvents: Number(parsed.total_sell_events ?? 0),
        completeSellEvents: Number(parsed.complete_sell_events ?? 0),
        excludedSellEvents: Number(parsed.excluded_sell_events ?? 0),
        availableTaxableBaseByn: Number(parsed.available_taxable_base_byn ?? 0),
        availableTaxDueByn: Number(parsed.available_tax_due_byn ?? 0),
        securities: parseBreakdown(parsed.securities),
        crypto: parseBreakdown(parsed.crypto),
        issuesCount: Number(parsed.issues_count ?? 0),
        issues: parseIssues(parsed.issues),
        events: parseEvents(parsed.events),
        ruleSet: parseRuleSet(parsed.rule_set),
      };
    });
  }
}
