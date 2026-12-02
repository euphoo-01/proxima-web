export default function WorkspaceLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Загрузка рабочей среды">
      <div className="h-14 w-2/3 border border-[var(--border)] bg-[var(--surface)]" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="h-28 border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-28 border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-28 border border-[var(--border)] bg-[var(--surface)]" />
      </div>
      <div className="h-64 border border-[var(--border)] bg-[var(--surface)]" />
    </div>
  );
}
