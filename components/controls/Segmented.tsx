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
        className="mt-2 flex gap-1 rounded-lg bg-zinc-100 p-1 mouse:mt-1.5 mouse:gap-0.5 mouse:rounded-md mouse:p-0.5 dark:bg-zinc-800"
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
              // Hover belongs to the inactive branch only, or the selected pill
              // changes colour under a resting cursor.
              className={`min-h-11 flex-1 rounded-md px-2 text-sm font-medium transition-colors mouse:min-h-8 desktop:cursor-pointer ${
                active
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-600 dark:text-white"
                  : "text-zinc-600 desktop:hover:bg-white/60 desktop:hover:text-zinc-900 dark:text-zinc-300 dark:desktop:hover:bg-zinc-700/60 dark:desktop:hover:text-white"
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
