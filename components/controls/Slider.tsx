"use client";

interface SliderProps {
  label: string;
  /** Right-hand readout, e.g. "3" or "7.5pt Small". */
  value: string;
  min: number;
  max: number;
  step: number;
  current: number;
  onChange: (value: number) => void;
  /** Optional tick labels shown under the track. */
  ticks?: string[];
}

export function Slider({ label, value, min, max, step, current, onChange, ticks }: SliderProps) {
  return (
    <label className="block select-none">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-zinc-700 dark:text-zinc-200">{label}</span>
        <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={current}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 h-11 w-full cursor-pointer accent-sky-600 mouse:mt-1.5 mouse:h-6 dark:accent-sky-400"
      />
      {ticks && (
        // The pull-up is there to close the gap under a 44px track; a 24px one
        // does not leave a gap to close.
        <div className="-mt-1 flex justify-between px-0.5 text-[10px] text-zinc-400 mouse:mt-0 dark:text-zinc-500">
          {ticks.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      )}
    </label>
  );
}
