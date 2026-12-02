import { notFound, redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { InstrumentDetailView } from '@/components/market/instrument-detail-view';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function InstrumentDetailPage({
  params,
}: {
  params: Promise<{ instrumentId: string }>;
}) {
  const sessionState = await getVerifiedSession();
  if (sessionState.status !== 'authenticated') {
    redirect('/login');
  }

  const { instrumentId } = await params;
  const instrument = await container.marketService.getInstrumentById(
    sessionState.session.token,
    instrumentId
  );
  if (!instrument) {
    notFound();
  }

  const now = new Date();
  const from = new Date(now.getTime() - 90 * 86_400_000);
  const fromDate = from.toISOString().slice(0, 10);
  const toDate = now.toISOString().slice(0, 10);

  const [vwap, history] = await Promise.all([
    container.analyticsService.getInstrumentVwap(
      sessionState.session.token,
      instrument.instrumentId,
      fromDate,
      toDate
    ),
    container.marketService.getPriceHistory(
      sessionState.session.token,
      instrument.instrumentId,
      `${fromDate}T00:00:00.000Z`,
      now.toISOString(),
      true
    ),
  ]);

  let risk = null;
  if (vwap.source) {
    const periods = instrument.instrumentType === 'Cryptocurrency' ? 365 : 252;
    risk = await container.analyticsService.getInstrumentRisk(
      sessionState.session.token,
      instrument.instrumentId,
      fromDate,
      toDate,
      vwap.source,
      periods,
      null
    );
  }

  return (
    <InstrumentDetailView
      initialInstrument={instrument}
      initialFromDate={fromDate}
      initialToDate={toDate}
      initialVwap={vwap}
      initialRisk={risk}
      initialHistory={history}
    />
  );
}
