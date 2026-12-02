import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { SettingsWorkspace } from '@/components/settings/settings-workspace';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const session = await requirePortfolioPageSession();
  const portfolioContext = await getActivePortfolioContext(session.token);
  const active = portfolioContext.activePortfolio;

  const [settings, tags, notifications, catalog, assets] = await Promise.all([
    container.settingsService.getSettings(session.token),
    container.workspaceService.listTags(session.token),
    container.workspaceService.listNotifications(session.token, 0, 50),
    container.catalogService.getSnapshot(),
    active
      ? container.workspaceService.listPortfolioTaggedAssets(session.token, active.portfolioId)
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Профиль, настройки и теги
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Настройки провайдеров, безрисковой ставки для коэффициента Шарпа, пользовательские теги
          активов и уведомления рабочей среды (<code className="font-mono-tabular">pkg_workspace</code>).
        </p>
      </div>

      <SettingsWorkspace
        identity={session.identity}
        currencies={catalog.currencies.map((c) => c.code)}
        initialSettings={settings}
        initialTags={tags}
        initialNotifications={notifications}
        activePortfolioId={active?.portfolioId ?? null}
        activePortfolioName={active?.name ?? null}
        initialAssets={assets}
      />
    </div>
  );
}
