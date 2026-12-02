import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { container } from '@/composition/container';
import { ForbiddenError } from '@/domain/errors';
import { closeOraclePool } from '@/infrastructure/oracle/oracle-pool';

function readAdminCredentials(): { login: string; password: string } {
  const envPath = path.resolve(process.cwd(), '.env.oracle');
  const parsed: Record<string, string> = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      parsed[trimmed.slice(0, eq).trim()] = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^['"]|['"]$/g, '');
    }
  }
  const login = process.env.PROXIMA_ADMIN_LOGIN || parsed.PROXIMA_ADMIN_LOGIN || '';
  const password = process.env.PROXIMA_ADMIN_PASSWORD || parsed.PROXIMA_ADMIN_PASSWORD || '';
  if (!login || !password) {
    throw new Error('Не найдены учётные данные администратора (PROXIMA_ADMIN_LOGIN/PASSWORD).');
  }
  return { login, password };
}

async function main() {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const userLogin = `t07_web_${suffix}`;
  const userPassword = `StrongPass_${suffix}_99`;
  let adminToken = '';
  let userToken = '';

  try {
    const adminCreds = readAdminCredentials();
    const adminSession = await container.authService.login(adminCreds);
    adminToken = adminSession.token;

    await container.authService.register({
      login: userLogin,
      password: userPassword,
      displayName: 'T07 ML Investor',
    });
    const userSession = await container.authService.login({
      login: userLogin,
      password: userPassword,
    });
    userToken = userSession.token;

    const readiness = await container.mlService.listInstrumentReadiness(adminToken);
    assert.ok(readiness.length >= 1, 'В каталоге должны быть инструменты');

    const aapl = readiness.find((r) => r.ticker === 'AAPL' && r.forecastReady);
    assert.ok(aapl, 'Ожидали AAPL с >= 30 дневными барами для теста ML-1');

    // 1. инвестор не может запускать обучение и читать админский журнал
    await assert.rejects(
      () => container.mlService.trainPriceForecast(userToken, aapl.instrumentId),
      ForbiddenError
    );
    await assert.rejects(
      () => container.mlService.trainAssetClustering(userToken, 2),
      ForbiddenError
    );
    await assert.rejects(
      () => container.mlService.listTrainingRuns(userToken, 10),
      ForbiddenError
    );

    // 2. админ обучает ML-1 для AAPL
    const forecastRunId = await container.mlService.trainPriceForecast(
      adminToken,
      aapl.instrumentId
    );
    assert.match(forecastRunId, /^[A-F0-9]{32}$/);

    // 3. инвестор читает сохранённый прогноз
    const detail = await container.mlService.getInstrumentForecast(userToken, aapl.instrumentId);
    assert.equal(detail.status, 'READY');
    assert.equal(detail.forecast.length, 5);
    for (const pt of detail.forecast) {
      const dow = new Date(`${pt.forecastDate}T00:00:00Z`).getUTCDay();
      assert.ok(dow !== 0 && dow !== 6, `Дата прогноза акции ${pt.forecastDate} не должна быть выходным`);
      assert.ok(pt.predictedPrice > 0);
    }
    assert.ok(detail.run?.qualityMetrics);
    assert.ok(detail.run.qualityMetrics.mae >= 0);
    assert.ok(detail.run.qualityMetrics.rmse >= 0);
    assert.ok(detail.run.qualityMetrics.naiveRmse >= 0);

    // 4. админ запускает ML-3, если готовы >= 2 инструмента
    const clusterReady = readiness.filter((r) => r.clusterReady);
    let clusterRunId = '';
    if (clusterReady.length >= 2) {
      clusterRunId = await container.mlService.trainAssetClustering(adminToken, 2);
      assert.match(clusterRunId, /^[A-F0-9]{32}$/);

      const clustering = await container.mlService.getLatestClustering(userToken);
      assert.equal(clustering.status, 'READY');
      assert.ok(clustering.members.length >= 2);
    }

    const runs = await container.mlService.listTrainingRuns(adminToken, 10);
    assert.ok(runs.some((r) => r.runId === forecastRunId));
    if (clusterRunId) {
      assert.ok(runs.some((r) => r.runId === clusterRunId));
    }

    console.log(
      `PASS oracle-t07: ml1_run=${forecastRunId}, aapl_rmse=${detail.run.qualityMetrics.rmse.toFixed(4)}, cluster_ready=${clusterReady.length}`
    );
  } finally {
    for (const tok of [userToken, adminToken]) {
      if (!tok) continue;
      try {
        await container.authService.logout(tok);
      } catch {
        // игнорируем при очистке
      }
    }
    await closeOraclePool();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
