import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { container } from '@/composition/container';
import { AuthError, ForbiddenError } from '@/domain/errors';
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
  const userLogin = `t08_web_${suffix}`;
  const userPassword = `StrongPass_${suffix}_99`;
  let adminToken = '';
  let userToken = '';

  try {
    const adminSession = await container.authService.login(readAdminCredentials());
    adminToken = adminSession.token;

    await container.authService.register({
      login: userLogin,
      password: userPassword,
      displayName: 'T08 Lifecycle User',
    });
    const firstUserSession = await container.authService.login({
      login: userLogin,
      password: userPassword,
    });
    userToken = firstUserSession.token;

    // 1. неадмин не имеет доступа к админке
    await assert.rejects(() => container.adminService.getStatistics(userToken), ForbiddenError);
    await assert.rejects(() => container.adminService.listUsers(userToken), ForbiddenError);

    // 2. статистика и список пользователей (UC19, UC22)
    const statsBefore = await container.adminService.getStatistics(adminToken);
    assert.ok(statsBefore.userCount >= 2);
    const users = await container.adminService.listUsers(adminToken);
    const targetUser = users.find((u) => u.login === userLogin);
    assert.ok(targetUser, 'Вновь созданный пользователь должен присутствовать в listUsers');
    assert.equal(targetUser.role, 'PrivateInvestor');

    // 3. смена роли отзывает текущую сессию пользователя (UC20)
    await container.adminService.setUserRole(adminToken, targetUser.userId, 'FinancialConsultant');
    await assert.rejects(
      () => container.authService.verifyActiveSession(firstUserSession),
      AuthError
    );

    const consultantSession = await container.authService.login({
      login: userLogin,
      password: userPassword,
    });
    userToken = consultantSession.token;
    assert.equal(consultantSession.identity.role, 'FinancialConsultant');

    // 4. настройки, теги и уведомления (/settings)
    await container.settingsService.saveSettings(userToken, {
      quoteProviderKind: 'Composite',
      exchangeRateProviderKind: 'NBRB',
      riskFreeRatePercent: 4.5,
      riskFreeCurrency: 'USD',
    });
    const savedSettings = await container.settingsService.getSettings(userToken);
    assert.equal(savedSettings?.quoteProviderKind, 'Composite');
    assert.equal(savedSettings?.riskFreeRatePercent, 4.5);

    const tagId = await container.workspaceService.saveTag(userToken, `Сектор_${suffix}`);
    assert.match(tagId, /^[A-F0-9]{32}$/);
    const renamedId = await container.workspaceService.saveTag(
      userToken,
      `Сектор_ИТ_${suffix}`,
      tagId
    );
    assert.equal(renamedId, tagId);
    let tags = await container.workspaceService.listTags(userToken);
    assert.equal(tags.length, 1);
    await container.workspaceService.deleteTag(userToken, tagId);
    tags = await container.workspaceService.listTags(userToken);
    assert.equal(tags.length, 0);

    await container.workspaceService.dismissAllNotifications(userToken);

    // 5. архивация, восстановление и окончательное удаление портфеля + аудит (UC23)
    const portfolio = await container.portfolioService.createPortfolio(userToken, {
      name: `Клиентский портфель ${suffix}`,
      baseCurrency: 'USD',
      description: 'Жизненный цикл T08',
      clientLabel: 'Клиент Alpha',
    });
    await container.portfolioService.archivePortfolio(userToken, portfolio.portfolioId);

    let archived = await container.adminService.listArchivedPortfolios(adminToken);
    assert.ok(archived.some((p) => p.portfolioId === portfolio.portfolioId));

    await container.adminService.restorePortfolio(adminToken, portfolio.portfolioId);
    archived = await container.adminService.listArchivedPortfolios(adminToken);
    assert.ok(!archived.some((p) => p.portfolioId === portfolio.portfolioId));

    await container.portfolioService.archivePortfolio(userToken, portfolio.portfolioId);
    await container.adminService.deleteArchivedPortfolio(adminToken, portfolio.portfolioId);

    const audit = await container.adminService.listFilteredAudit(adminToken, {
      actorId: adminSession.identity.userId,
      action: 'PortfolioPermanentlyDeleted',
      offset: 0,
      limit: 20,
    });
    assert.ok(
      audit.some(
        (entry) =>
          entry.action === 'PortfolioPermanentlyDeleted' &&
          entry.metadataJson?.includes(portfolio.portfolioId)
      ),
      'Удаление портфеля должно оставаться в журнале аудита'
    );

    // 6. блокировка мгновенно отзывает живую сессию и запрещает вход (UC21)
    await container.adminService.setUserStatus(adminToken, targetUser.userId, 'Blocked');
    await assert.rejects(
      () => container.authService.verifyActiveSession(consultantSession),
      AuthError
    );
    await assert.rejects(
      () => container.authService.login({ login: userLogin, password: userPassword }),
      AuthError
    );
    userToken = '';

    console.log(
      `PASS oracle-t08: users=${statsBefore.userCount}, archived_cycle=ok, blocked_revoked=ok, audit_preserved=ok`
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
