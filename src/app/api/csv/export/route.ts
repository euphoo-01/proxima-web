import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import { readSessionCookie } from '@/infrastructure/auth/session-cookie';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = await readSessionCookie();
  if (!session) {
    return NextResponse.json({ error: 'Требуется авторизация.' }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const portfolioId = params.get('portfolioId') ?? '';
  const fromDateIso = params.get('from');
  const toDateIso = params.get('to');

  try {
    const result = await container.csvService.exportTransactions(session.token, {
      portfolioId,
      fromDateIso,
      toDateIso,
    });

    const safePrefix = portfolioId.slice(0, 8).toLowerCase().replace(/[^0-9a-f]/g, '0');
    return new Response(result.content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="proxima-operations-${safePrefix}.csv"`,
        'Cache-Control': 'no-store',
        'X-Proxima-Row-Count': String(result.rowCount),
        'X-Proxima-Fx-Skipped': String(result.fxSkippedCount),
      },
    });
  } catch (error) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: 'Не удалось сформировать CSV-выгрузку.' }, { status: 500 });
  }
}
