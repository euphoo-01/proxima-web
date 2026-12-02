import oracledb from 'oracledb';
import type {
  AssetTag,
  NotificationSeverity,
  TaggedPortfolioAsset,
  WorkspaceNotification,
} from '@/domain/workspace/types';
import type { IWorkspaceRepository } from '@/domain/workspace/workspace-repository';
import {
  hexToRaw,
  rawToHex,
  readCursorRows,
  readOracleClob,
  withOracleConnection,
} from './oracle-pool';

interface NotificationRow {
  NOTIFICATION_ID: string;
  TITLE: string;
  MESSAGE: oracledb.Lob | string;
  SOURCE: string;
  SEVERITY: NotificationSeverity;
  CREATED_AT_UTC: Date | string;
}

interface TagRow {
  TAG_ID: string;
  NAME: string;
}

interface DashboardAssetTagRow {
  ASSET_ID: string;
  TICKER: string;
  NAME: string;
  INSTRUMENT_TYPE: string;
  CURRENCY: string;
  QUANTITY: number;
  TAGS_JSON: oracledb.Lob | string | null;
}

interface CursorOutBinds<T> {
  p_result: oracledb.ResultSet<T>;
}

interface DashboardAssetsOutBinds {
  p_base_currency: string;
  p_result: oracledb.ResultSet<DashboardAssetTagRow>;
}

interface SaveTagOutBinds {
  p_id: Buffer | string | null;
}

function formatIso(value: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function parseTagsJson(raw: string): string[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export class OracleWorkspaceRepository implements IWorkspaceRepository {
  async listNotifications(
    token: string,
    offset: number,
    limit: number
  ): Promise<WorkspaceNotification[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<NotificationRow>>(
        `BEGIN
           proxima_owner.pkg_workspace.list_notifications(
             p_token  => :p_token,
             p_offset => :p_offset,
             p_limit  => :p_limit,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_offset: { val: offset, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_limit: { val: limit, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const items: WorkspaceNotification[] = [];
      for (const row of rows) {
        const message = await readOracleClob(row.MESSAGE);
        items.push({
          notificationId: row.NOTIFICATION_ID,
          title: row.TITLE,
          message,
          source: row.SOURCE,
          severity: row.SEVERITY,
          createdAtUtc: formatIso(row.CREATED_AT_UTC),
        });
      }
      return items;
    });
  }

  async dismissNotification(token: string, notificationId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_workspace.dismiss_notification(
               p_token => :p_token,
               p_id    => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { val: hexToRaw(notificationId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          }
        );
      },
      { transactional: true }
    );
  }

  async dismissAllNotifications(token: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_workspace.dismiss_notifications(
               p_token => :p_token
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          }
        );
      },
      { transactional: true }
    );
  }

  async listTags(token: string): Promise<AssetTag[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<TagRow>>(
        `BEGIN
           proxima_owner.pkg_workspace.list_tags(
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
      return rows.map((row) => ({
        tagId: row.TAG_ID,
        name: row.NAME,
      }));
    });
  }

  async saveTag(token: string, name: string, tagId?: string | null): Promise<string> {
    return withOracleConnection(
      async (conn) => {
        const exec = await conn.execute<SaveTagOutBinds>(
          `BEGIN
             proxima_owner.pkg_workspace.save_tag(
               p_token => :p_token,
               p_name  => :p_name,
               p_id    => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_name: { val: name, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: {
              val: tagId ? hexToRaw(tagId) : null,
              dir: oracledb.BIND_INOUT,
              type: oracledb.BUFFER,
              maxSize: 16,
            },
          }
        );

        return rawToHex(exec.outBinds?.p_id);
      },
      { transactional: true }
    );
  }

  async deleteTag(token: string, tagId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_workspace.delete_tag(
               p_token => :p_token,
               p_id    => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { val: hexToRaw(tagId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          }
        );
      },
      { transactional: true }
    );
  }

  async setAssetTag(
    token: string,
    assetId: string,
    tagId: string,
    enabled: boolean
  ): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_workspace.set_asset_tag(
               p_token    => :p_token,
               p_asset_id => :p_asset_id,
               p_tag_id   => :p_tag_id,
               p_enabled  => :p_enabled
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_asset_id: { val: hexToRaw(assetId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
            p_tag_id: { val: hexToRaw(tagId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
            p_enabled: { val: enabled ? 1 : 0, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          }
        );
      },
      { transactional: true }
    );
  }

  async listPortfolioTaggedAssets(
    token: string,
    portfolioId: string
  ): Promise<TaggedPortfolioAsset[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<DashboardAssetsOutBinds>(
        `BEGIN
           proxima_owner.pkg_portfolios.list_dashboard_assets(
             p_token         => :p_token,
             p_portfolio_id  => :p_portfolio_id,
             p_base_currency => :p_base_currency,
             p_result        => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_base_currency: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 10 },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const assets: TaggedPortfolioAsset[] = [];
      for (const row of rows) {
        const tagsStr = await readOracleClob(row.TAGS_JSON);
        assets.push({
          assetId: row.ASSET_ID,
          ticker: row.TICKER,
          name: row.NAME,
          instrumentType: row.INSTRUMENT_TYPE,
          currency: row.CURRENCY,
          quantity: Number(row.QUANTITY),
          tags: parseTagsJson(tagsStr),
        });
      }
      return assets;
    });
  }
}
