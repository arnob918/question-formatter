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
    // The negative margin lets the hover tint bleed past the text without
    // shifting where the text sits. Hover is in the enabled branch only, so a
    // masthead field the paper does not have stays visibly dead.
    <label
      className={`flex min-h-11 items-center gap-3 py-1 mouse:min-h-8 mouse:gap-2.5 desktop:-mx-2 desktop:rounded-md desktop:px-2 ${
        disabled
          ? "opacity-40"
          : "cursor-pointer desktop:hover:bg-zinc-50 dark:desktop:hover:bg-zinc-800/60"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0 accent-sky-600 mouse:size-4 dark:accent-sky-400"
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
