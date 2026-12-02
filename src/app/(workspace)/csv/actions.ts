'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import type { CsvBatchSnapshot } from '@/domain/csv/types';
import type {
  DuplicateGroup,
  DuplicateGroupDecision,
  DuplicateResolutionSummary,
} from '@/domain/duplicates/types';
import { DomainError } from '@/domain/errors';

export interface CsvBatchActionResult {
  snapshot?: CsvBatchSnapshot;
  error?: string;
  errorCode?: string;
}

export interface ScanDuplicatesResult {
  groups?: DuplicateGroup[];
  error?: string;
}

export interface ResolveDuplicatesResult {
  summary?: DuplicateResolutionSummary;
  groups?: DuplicateGroup[];
  error?: string;
  errorCode?: string;
}

export interface InspectExportResult {
  rowCount?: number;
  fxSkippedCount?: number;
  previewLines?: string[];
  charLength?: number;
  error?: string;
}

function revalidatePortfolioPaths() {
  revalidatePath('/dashboard');
  revalidatePath('/portfolios');
  revalidatePath('/cash');
  revalidatePath('/trades');
  revalidatePath('/csv');
}

function toErrorPayload(error: unknown, fallbackMessage: string) {
  if (error instanceof DomainError) {
    return { error: error.message, errorCode: error.code };
  }
  return { error: fallbackMessage, errorCode: 'UNKNOWN_ERROR' };
}

export async function previewCsvAction(input: {
  portfolioId: string;
  fileName: string;
  content: string;
  resume?: boolean;
}): Promise<CsvBatchActionResult> {
  try {
    const session = await requireActionSession();
    const snapshot = await container.csvService.previewBatch(session.token, input);
    return { snapshot };
  } catch (error) {
    return toErrorPayload(error, 'Не удалось загрузить CSV на предпросмотр.');
  }
}

export async function correctCsvRowAction(input: {
  batchId: string;
  rowNumber: number;
  rawData: string;
}): Promise<CsvBatchActionResult> {
  try {
    const session = await requireActionSession();
    const snapshot = await container.csvService.correctRow(session.token, input);
    return { snapshot };
  } catch (error) {
    return toErrorPayload(error, 'Не удалось обновить строку пакета.');
  }
}

export async function validateCsvBatchAction(batchId: string): Promise<CsvBatchActionResult> {
  try {
    const session = await requireActionSession();
    const snapshot = await container.csvService.validateBatch(session.token, batchId);
    return { snapshot };
  } catch (error) {
    return toErrorPayload(error, 'Не удалось выполнить полную проверку пакета.');
  }
}

export async function commitCsvBatchAction(batchId: string): Promise<CsvBatchActionResult> {
  try {
    const session = await requireActionSession();
    const snapshot = await container.csvService.commitBatch(session.token, batchId);
    revalidatePortfolioPaths();
    return { snapshot };
  } catch (error) {
    return toErrorPayload(error, 'Не удалось импортировать пакет CSV.');
  }
}

export async function scanDuplicatesAction(portfolioId: string): Promise<ScanDuplicatesResult> {
  try {
    const session = await requireActionSession();
    const groups = await container.duplicatesService.listGroups(session.token, portfolioId);
    return { groups };
  } catch (error) {
    return { error: toErrorPayload(error, 'Не удалось выполнить поиск дубликатов.').error };
  }
}

export async function previewDuplicatesAction(
  portfolioId: string,
  decisions: DuplicateGroupDecision[]
): Promise<ResolveDuplicatesResult> {
  try {
    const session = await requireActionSession();
    const summary = await container.duplicatesService.previewResolution(
      session.token,
      portfolioId,
      decisions
    );
    return { summary };
  } catch (error) {
    return toErrorPayload(error, 'Не удалось выполнить предпросмотр разбора дубликатов.');
  }
}

export async function applyDuplicatesAction(
  portfolioId: string,
  decisions: DuplicateGroupDecision[]
): Promise<ResolveDuplicatesResult> {
  try {
    const session = await requireActionSession();
    const summary = await container.duplicatesService.applyResolution(
      session.token,
      portfolioId,
      decisions
    );
    const groups = await container.duplicatesService.listGroups(session.token, portfolioId);
    revalidatePortfolioPaths();
    return { summary, groups };
  } catch (error) {
    return toErrorPayload(error, 'Не удалось применить решения по дубликатам.');
  }
}

export async function inspectCsvExportAction(input: {
  portfolioId: string;
  fromDateIso?: string | null;
  toDateIso?: string | null;
}): Promise<InspectExportResult> {
  try {
    const session = await requireActionSession();
    const result = await container.csvService.exportTransactions(session.token, input);
    const previewLines = result.content
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
      .slice(0, 6);

    return {
      rowCount: result.rowCount,
      fxSkippedCount: result.fxSkippedCount,
      previewLines,
      charLength: result.content.length,
    };
  } catch (error) {
    return { error: toErrorPayload(error, 'Не удалось проверить выгрузку CSV.').error };
  }
}
