"use client";

interface SegmentedProps<T extends string> {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <div className="select-none">
      <div className="text-sm font-medium text-zinc-700 dark:text-zinc-200">{label}</div>
      <div
        role="radiogroup"
        aria-label={label}
        className="mt-2 flex gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800"
      >
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              className={`min-h-11 flex-1 rounded-md px-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-600 dark:text-white"
                  : "text-zinc-600 dark:text-zinc-300"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
