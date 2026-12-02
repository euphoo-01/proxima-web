interface ProximaMarkProps {
  size?: number;
  inverted?: boolean;
}

// 8-лучевая геометрическая звезда в квадратной ячейке в духе vandslab и lugano
export function ProximaMark({ size = 36, inverted = false }: ProximaMarkProps) {
  const bg = inverted ? 'var(--ink)' : 'var(--accent)';
  const fg = inverted ? 'var(--bg)' : 'var(--accent-ink)';

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center border border-[var(--border)]"
      style={{ width: size, height: size, backgroundColor: bg, color: fg }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 24 24"
        fill="none"
      >
        <path
          d="M12 2V22M2 12H22M4.93 4.93L19.07 19.07M19.07 4.93L4.93 19.07"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="square"
        />
      </svg>
    </span>
  );
}
