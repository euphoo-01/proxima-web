import oracledb from 'oracledb';
import type { IDuplicatesRepository } from '@/domain/duplicates/duplicates-repository';
import type {
  DuplicateGroup,
  DuplicateGroupDecision,
  DuplicateMember,
  DuplicateOperationKind,
  DuplicateResolutionSummary,
} from '@/domain/duplicates/types';
import { formatCsvRowError, mapOracleError } from './oracle-errors';
import { hexToRaw, readOracleClob, withOracleConnection } from './oracle-pool';

interface ListGroupsOutBinds {
  p_groups_json: oracledb.Lob | string | null;
}

interface ResolveOutBinds {
  p_summary_json: oracledb.Lob | string | null;
}

interface RawMemberJson {
  transaction_id?: unknown;
  trade_date?: unknown;
  operation_order?: unknown;
  fee_amount?: unknown;
  import_batch_id?: unknown;
  source_file?: unknown;
  broker?: unknown;
  external_id?: unknown;
}

interface RawGroupJson {
  group_key?: unknown;
  type?: unknown;
  ticker?: unknown;
  instrument_name?: unknown;
  currency?: unknown;
  quantity?: unknown;
  price?: unknown;
  gross_amount?: unknown;
  members?: unknown;
}

interface RawSummaryJson {
  can_apply?: unknown;
  applied?: unknown;
  removed_count?: unknown;
  confirmed_distinct_count?: unknown;
  removed_transaction_ids?: unknown;
  error_code?: unknown;
  error_message?: unknown;
}

function serializeDecisions(decisions: DuplicateGroupDecision[]): string {
  return JSON.stringify({
    decisions: decisions.map((d) => ({
      action: d.action,
      member_ids: d.memberIds,
      ...(d.action === 'keep_one' && d.keepTransactionId
        ? { keep_transaction_id: d.keepTransactionId }
        : {}),
    })),
  });
}

function parseMember(raw: unknown): DuplicateMember {
  const m = (typeof raw === 'object' && raw !== null ? raw : {}) as RawMemberJson;
  return {
    transactionId: typeof m.transaction_id === 'string' ? m.transaction_id : '',
    tradeDate: typeof m.trade_date === 'string' ? m.trade_date : '',
    operationOrder: Number(m.operation_order ?? 0),
    feeAmount: Number(m.fee_amount ?? 0),
    importBatchId: typeof m.import_batch_id === 'string' ? m.import_batch_id : null,
    sourceFile: typeof m.source_file === 'string' ? m.source_file : null,
    broker: typeof m.broker === 'string' ? m.broker : null,
    externalId: typeof m.external_id === 'string' ? m.external_id : null,
  };
}

function parseGroups(rawJson: string): DuplicateGroup[] {
  if (!rawJson) return [];
  const root = JSON.parse(rawJson) as { groups?: unknown };
  if (!Array.isArray(root.groups)) return [];

  return root.groups.map((item) => {
    const g = (typeof item === 'object' && item !== null ? item : {}) as RawGroupJson;
    return {
      groupKey: typeof g.group_key === 'string' ? g.group_key : '',
      type: String(g.type ?? 'Buy') as DuplicateOperationKind,
      ticker: typeof g.ticker === 'string' ? g.ticker : null,
      instrumentName: typeof g.instrument_name === 'string' ? g.instrument_name : null,
      currency: typeof g.currency === 'string' ? g.currency : '',
      quantity: Number(g.quantity ?? 0),
      price: Number(g.price ?? 0),
      grossAmount: Number(g.gross_amount ?? 0),
      members: Array.isArray(g.members) ? g.members.map(parseMember) : [],
    };
  });
}

function formatSimulationError(errorCode: number | null, rawMessage: string | null): string | null {
  if (!rawMessage) return null;
  if (errorCode !== null) {
    const mapped = mapOracleError({
      errorNum: Math.abs(errorCode),
      message: rawMessage,
    });
    return mapped.message;
  }
  return formatCsvRowError(rawMessage);
}

function parseSummary(rawJson: string): DuplicateResolutionSummary {
  const s = (rawJson ? JSON.parse(rawJson) : {}) as RawSummaryJson;
  const errorCode =
    typeof s.error_code === 'number' && Number.isFinite(s.error_code) ? s.error_code : null;
  const rawMessage = typeof s.error_message === 'string' ? s.error_message : null;

  return {
    canApply: Boolean(s.can_apply),
    applied: Boolean(s.applied),
    removedCount: Number(s.removed_count ?? 0),
    confirmedDistinctCount: Number(s.confirmed_distinct_count ?? 0),
    removedTransactionIds: Array.isArray(s.removed_transaction_ids)
      ? s.removed_transaction_ids.filter((id): id is string => typeof id === 'string')
      : [],
    errorCode,
    errorMessage: formatSimulationError(errorCode, rawMessage),
  };
}

export class OracleDuplicatesRepository implements IDuplicatesRepository {
  async listGroups(token: string, portfolioId: string): Promise<DuplicateGroup[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<ListGroupsOutBinds>(
        `BEGIN
           proxima_owner.pkg_duplicates.list_groups(
             p_token        => :p_token,
             p_portfolio_id => :p_portfolio_id,
             p_groups_json  => :p_groups_json
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_groups_json: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
        }
      );

      const rawJson = await readOracleClob(exec.outBinds?.p_groups_json);
      return parseGroups(rawJson);
    });
  }

  async previewResolution(
    token: string,
    portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary> {
    const payload = serializeDecisions(decisions);

    return withOracleConnection(async (conn) => {
      try {
        const exec = await conn.execute<ResolveOutBinds>(
          `BEGIN
             proxima_owner.pkg_duplicates.preview_resolution(
               p_token          => :p_token,
               p_portfolio_id   => :p_portfolio_id,
               p_decisions_json => :p_decisions_json,
               p_summary_json   => :p_summary_json
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_decisions_json: { val: payload, dir: oracledb.BIND_IN, type: oracledb.CLOB },
            p_summary_json: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
          }
        );

        const rawJson = await readOracleClob(exec.outBinds?.p_summary_json);
        return parseSummary(rawJson);
      } finally {
        // preview_resolution внутри resolve_internal берёт FOR UPDATE на портфель — снимаем блокировку до возврата в пул
        try {
          await conn.rollback();
        } catch {
          // соединение уже закрылось
        }
      }
    });
  }

  async applyResolution(
    token: string,
    portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary> {
    const payload = serializeDecisions(decisions);

    return withOracleConnection(
      async (conn) => {
        const exec = await conn.execute<ResolveOutBinds>(
          `BEGIN
             proxima_owner.pkg_duplicates.apply_resolution(
               p_token          => :p_token,
               p_portfolio_id   => :p_portfolio_id,
               p_decisions_json => :p_decisions_json,
               p_summary_json   => :p_summary_json
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_decisions_json: { val: payload, dir: oracledb.BIND_IN, type: oracledb.CLOB },
            p_summary_json: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
          }
        );

        const rawJson = await readOracleClob(exec.outBinds?.p_summary_json);
        return parseSummary(rawJson);
      },
      { transactional: true }
    );
  }
}
