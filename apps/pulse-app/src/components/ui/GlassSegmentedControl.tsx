"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useId, type ReactNode } from "react";

type Option<T extends string> = { value: T; label: string; testId: string; content?: ReactNode };

/** Discover's switch. Each instance owns its moving pill. */
export function GlassSegmentedControl<T extends string>({ value, options, onChange, label, compact = false }: {
  value: T;
  options: readonly Option<T>[];
  onChange(value: T): void;
  label?: string;
  compact?: boolean;
}) {
  const reduced = useReducedMotion();
  const id = useId();
  return (
    <div role={label ? "group" : undefined} aria-label={label}
      className={`relative inline-flex items-center rounded-full border border-white/10 bg-[#121418]/85 md:bg-white/[0.06] md:backdrop-blur-md shadow-[rgba(255,255,255,0.18)_0px_1px_0px_inset,rgba(0,0,0,0.35)_0px_6px_20px] transform-gpu ${
        compact ? "my-1 h-[36px] px-[2px]" : "h-[44px] p-1"
      }`}>
      {options.map(item => {
        const active = value === item.value;
        return (
          <button key={item.value} type="button" data-testid={item.testId}
            aria-label={item.label} aria-pressed={active} onClick={() => onChange(item.value)}
            className={`relative z-10 flex items-center justify-center gap-2 rounded-full text-xl font-bold transition-colors duration-200 ${
              compact ? "h-[44px] min-w-[54px] flex-1 px-2" : "h-full min-w-[72px] px-4"
            } ${
              active ? "text-white" : "text-white/70 hover:text-white"
            }`}>
            {active && <motion.div
              layoutId={reduced ? undefined : id}
              className={`absolute -z-10 rounded-full bg-primary transform-gpu ${compact ? "inset-x-0 inset-y-[7px]" : "inset-[1px]"}`}
              transition={{ type: "spring", stiffness: 500, damping: 35 }}
            />}
            {item.content ?? <span className="whitespace-nowrap text-xs font-semibold">{item.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
