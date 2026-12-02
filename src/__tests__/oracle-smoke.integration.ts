import assert from 'node:assert/strict';
import { container } from '@/composition/container';
import { closeOraclePool, withOracleConnection } from '@/infrastructure/oracle/oracle-pool';

async function main() {
  try {
    const snapshot = await container.catalogService.getSnapshot();
    assert.equal(snapshot.server.sessionUser, 'PROXIMA_APP');
    assert.ok(['FREE', 'FREEPDB1'].includes(snapshot.server.databaseName.toUpperCase()));
    assert.deepEqual(
      snapshot.currencies.map((c) => c.code).sort(),
      ['BYN', 'EUR', 'USD']
    );
    assert.ok(snapshot.instruments.length >= 4);

    // проверяем, что прямой select из таблицы владельца под proxima_app запрещён
    let directSelectRejected = false;
    try {
      await withOracleConnection(async (conn) => {
        await conn.execute('SELECT COUNT(*) FROM proxima_owner.users');
      });
    } catch {
      directSelectRejected = true;
    }

    assert.ok(directSelectRejected, 'PROXIMA_APP не должен иметь прямого SELECT на users');
    console.log(
      `PASS oracle-smoke: db=${snapshot.server.databaseName}, user=${snapshot.server.sessionUser}, currencies=${snapshot.currencies.length}, instruments=${snapshot.instruments.length}`
    );
  } finally {
    await closeOraclePool();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
