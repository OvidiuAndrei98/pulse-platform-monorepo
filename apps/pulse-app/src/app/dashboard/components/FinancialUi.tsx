import type { Metric } from "@packages/app-core/dashboard/financialStudio";

export function StudioMetrics({ items }: { items: Metric[] }) {
  return (
    <div
      className={`grid grid-cols-2 gap-3 ${items.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}
    >
      {items.map(({ label, value, hint }, i) => (
        <div
          key={label}
          className={`flex min-w-0 flex-col gap-1.5 rounded-2xl border border-white/10 bg-[#121214] p-4 ${i === 2 && items.length === 3 ? "col-span-2 lg:col-span-1" : ""}`}
        >
          <p className="text-sm text-muted-foreground">{label}</p>
          <p
            data-studio-metric={label}
            className="text-xl font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] lg:text-[28px]"
          >
            {value}
          </p>
          {hint && <p className="text-[13px] text-muted-foreground">{hint}</p>}
        </div>
      ))}
    </div>
  );
}

export function StudioTabs<T extends string>({
  labels,
  value,
  onChange,
}: {
  labels: Record<T, string>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(Object.keys(labels) as T[]).map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
          className="min-h-11 rounded-full border border-transparent px-3.5 text-sm font-medium text-muted-foreground hover:text-white aria-pressed:border-white/10 aria-pressed:bg-[#1c1c1e] aria-pressed:text-white"
        >
          {labels[key]}
        </button>
      ))}
    </div>
  );
}

export const financialRoot =
  "mx-auto max-w-[1120px] px-5 pb-[max(32px,var(--native-safe-bottom))] pt-3 text-foreground sm:px-8 lg:pt-8";
export const financialPanel =
  "rounded-[20px] border border-white/10 bg-[#121214] p-4";
export const financialTitle = "text-xl font-bold tracking-tight";
