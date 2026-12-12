import type { ReactNode } from 'react';

interface KpiCardProps {
  label: string;
  value: string;
  subtext: string;
  icon: ReactNode;
  accent?: 'orange' | 'emerald' | 'amber' | 'neutral';
}

export function KpiCard({
  label,
  value,
  subtext,
  icon,
  accent = 'neutral',
}: KpiCardProps) {
  const iconTone =
    accent === 'orange'
      ? 'bg-[#FFF0E5] text-[#FF6B00] dark:bg-[#FF6B00]/15 dark:text-[#FF8C42]'
      : accent === 'emerald'
      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
      : accent === 'amber'
      ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400'
      : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300';

  return (
    <div className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-5 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400 leading-snug">
          {label}
        </span>
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconTone}`}>
          {icon}
        </div>
      </div>
      <div className="mt-3 font-display text-2xl font-bold tracking-tight text-[#171717] dark:text-white tabular-nums">
        {value}
      </div>
      <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums leading-relaxed">
        {subtext}
      </p>
    </div>
  );
}
