"use client";

interface CheckboxRowProps {
  label: string;
  /** Secondary line, e.g. the detected value of a header field. */
  detail?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function CheckboxRow({ label, detail, checked, disabled, onChange }: CheckboxRowProps) {
  return (
    <label
      className={`flex min-h-11 items-center gap-3 py-1 ${
        disabled ? "opacity-40" : "cursor-pointer"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0 accent-sky-600 dark:accent-sky-400"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-zinc-700 dark:text-zinc-200">{label}</span>
        {detail && (
          <span className="block truncate text-xs text-zinc-400 dark:text-zinc-500">{detail}</span>
        )}
      </span>
    </label>
  );
}
