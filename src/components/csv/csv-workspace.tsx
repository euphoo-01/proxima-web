'use client';

import { useState, useTransition } from 'react';
import { scanDuplicatesAction } from '@/app/(workspace)/csv/actions';
import { StatusBadge } from '@/components/ui/status-badge';
import type { InstrumentItem } from '@/domain/catalog/types';
import type { DuplicateGroup } from '@/domain/duplicates/types';
import { CsvExportPanel } from './csv-export-panel';
import { CsvImportPanel } from './csv-import-panel';
import { DuplicatesPanel } from './duplicates-panel';

type CsvTab = 'import' | 'duplicates' | 'export';

interface CsvWorkspaceProps {
  portfolioId: string;
  portfolioName: string;
  instruments: InstrumentItem[];
  initialDuplicateGroups: DuplicateGroup[];
}

export function CsvWorkspace({
  portfolioId,
  portfolioName,
  instruments,
  initialDuplicateGroups,
}: CsvWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<CsvTab>('import');
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>(initialDuplicateGroups);
  const [, startRefresh] = useTransition();

  function refreshDuplicatesInBackground() {
    startRefresh(async () => {
      const res = await scanDuplicatesAction(portfolioId);
      if (res.groups) {
        setDuplicateGroups(res.groups);
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)]">
        <div role="tablist" aria-label="Разделы работы с CSV" className="flex flex-wrap">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'import'}
            onClick={() => setActiveTab('import')}
            className={`cursor-pointer border-r border-[var(--border)] px-5 py-3.5 text-xs font-semibold tracking-wider uppercase transition-colors ${
              activeTab === 'import'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
            }`}
          >
            Импорт CSV
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'duplicates'}
            onClick={() => setActiveTab('duplicates')}
            className={`flex cursor-pointer items-center gap-2 border-r border-[var(--border)] px-5 py-3.5 text-xs font-semibold tracking-wider uppercase transition-colors ${
              activeTab === 'duplicates'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
            }`}
          >
            <span>Разбор дубликатов</span>
            <StatusBadge tone={duplicateGroups.length > 0 ? 'warn' : 'neutral'}>
              {duplicateGroups.length}
            </StatusBadge>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            onClick={() => setActiveTab('export')}
            className={`cursor-pointer border-r border-[var(--border)] px-5 py-3.5 text-xs font-semibold tracking-wider uppercase transition-colors ${
              activeTab === 'export'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
            }`}
          >
            Экспорт CSV
          </button>
        </div>

        <div className="font-mono-tabular px-5 py-2 text-xs text-[var(--ink-muted)]">
          Портфель: <span className="text-[var(--ink)]">{portfolioName}</span>
        </div>
      </div>

      {activeTab === 'import' ? (
        <CsvImportPanel
          portfolioId={portfolioId}
          instruments={instruments}
          onImported={refreshDuplicatesInBackground}
          onOpenDuplicates={() => setActiveTab('duplicates')}
        />
      ) : null}

      {activeTab === 'duplicates' ? (
        <DuplicatesPanel
          portfolioId={portfolioId}
          groups={duplicateGroups}
          onGroupsChange={setDuplicateGroups}
        />
      ) : null}

      {activeTab === 'export' ? <CsvExportPanel portfolioId={portfolioId} /> : null}
    </div>
  );
}
