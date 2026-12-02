'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { getVerifiedSession } from '@/application/auth/current-session';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import type {
  ExternalInstrumentCandidate,
  ExternalSearchResult,
  InstrumentCategory,
  SearchInstrumentsPage,
  SearchInstrumentsQuery,
  SyncCatalogReport,
  SyncInstrumentResult,
  SyncRatesReport,
} from '@/domain/market/types';

function revalidateMarketPaths() {
  revalidatePath('/instruments');
  revalidatePath('/trades');
  revalidatePath('/dashboard');
  revalidatePath('/admin');
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof DomainError) {
    return error.message;
  }
  return fallback;
}

export async function searchLocalInstrumentsAction(
  query: SearchInstrumentsQuery
): Promise<{ page?: SearchInstrumentsPage; error?: string }> {
  try {
    const session = await requireActionSession();
    const page = await container.marketService.searchLocalCatalog(session.token, query);
    return { page };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось выполнить поиск по каталогу Oracle.') };
  }
}

export async function searchExternalInstrumentsAction(
  query: string,
  category?: InstrumentCategory | null,
  limit = 20
): Promise<{ result?: ExternalSearchResult; error?: string }> {
  try {
    await requireActionSession();
    const result = await container.marketService.searchExternalCatalog(query, category, limit);
    return { result };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось выполнить поиск во внешних API.') };
  }
}

export async function ensureInstrumentFromApiAction(
  candidate: ExternalInstrumentCandidate,
  daysBack = 90
): Promise<{ result?: SyncInstrumentResult; error?: string }> {
  try {
    const session = await requireActionSession();
    const result = await container.marketService.ensureAndSyncInstrument(
      session.token,
      candidate,
      daysBack
    );
    revalidateMarketPaths();
    return { result };
  } catch (error) {
    return {
      error: getErrorMessage(error, 'Не удалось зарегистрировать инструмент в каталоге Oracle.'),
    };
  }
}

export async function refreshInstrumentQuotesAction(
  instrumentId: string,
  daysBack = 90
): Promise<{ result?: SyncInstrumentResult; error?: string }> {
  try {
    const session = await requireActionSession();
    const result = await container.marketService.refreshInstrumentQuotes(
      session.token,
      instrumentId,
      daysBack
    );
    revalidateMarketPaths();
    return { result };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось обновить котировки инструмента.') };
  }
}

export async function refreshNbrbRatesAction(
  daysBack = 90
): Promise<{ report?: SyncRatesReport; error?: string }> {
  try {
    const session = await requireActionSession();
    const report = await container.marketService.refreshExchangeRates(session.token, daysBack);
    revalidateMarketPaths();
    return { report };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось загрузить курсы валют НБРБ.') };
  }
}

export async function adminSyncCatalogAction(input: {
  category?: InstrumentCategory | null;
  limit: number;
}): Promise<{ report?: SyncCatalogReport; error?: string }> {
  try {
    const state = await getVerifiedSession();
    if (state.status !== 'authenticated') {
      return { error: 'Сессия не подтверждена. Выполните вход заново.' };
    }
    if (state.session.identity.role !== 'Admin') {
      return { error: 'Массовая синхронизация каталога доступна только администратору.' };
    }
    const report = await container.marketService.syncCatalogBatch(state.session.token, input);
    revalidateMarketPaths();
    return { report };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось синхронизировать каталог по API.') };
  }
}
