import type { InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

export function Input({
  label,
  hint,
  error,
  id,
  className = '',
  ...props
}: InputProps) {
  const inputId = id ?? props.name ?? label;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-xs font-medium tracking-wider text-[var(--ink)] uppercase"
      >
        {label}
      </label>
      <input
        id={inputId}
        className={`h-11 w-full border bg-[var(--surface)] px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none ${
          error ? 'border-[var(--loss)]' : 'border-[var(--border)]'
        } ${className}`}
        {...props}
      />
      {error ? (
        <p className="text-xs text-[var(--loss)]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[var(--ink-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}
