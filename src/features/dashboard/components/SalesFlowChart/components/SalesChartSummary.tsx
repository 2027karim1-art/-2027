import type React from 'react';
import { cn } from '../../../../../core/utils';

export const formatNumber = (value: number): string => {
    if (Math.abs(value) >= 1000000) return `${(value / 1000000).toFixed(1)}M`;
    if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(0)}K`;
    return value.toFixed(0);
};

interface SalesChartSummaryProps {
    stats: {
        totalSales: number;
        totalProfit: number;
        avgSales: number;
        trend: number;
    };
    maxSales: number;
}

export const SalesChartSummary: React.FC<SalesChartSummaryProps> = ({ stats, maxSales }) => {
    return (
        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 dark:border-slate-800 sm:mt-4 sm:grid-cols-4 sm:pt-4">
            <div className="flex min-w-0 flex-col gap-0.5 sm:gap-1">
                <span className="truncate text-[11px] font-medium text-[var(--app-text-secondary)]">المبيعات</span>
                <div className="flex items-baseline gap-1.5">
                    <span dir="ltr" className="truncate font-mono text-sm font-bold tabular-nums text-[var(--app-text)] sm:text-base md:text-lg">{formatNumber(stats.totalSales)}</span>
                    {stats.trend !== 0 && (
                        <span dir="ltr" className={cn("hidden text-[11px] font-semibold tabular-nums sm:inline", stats.trend > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                            {stats.trend > 0 ? '+' : ''}{stats.trend.toFixed(1)}%
                        </span>
                    )}
                </div>
            </div>

            <div className="flex min-w-0 flex-col gap-0.5 sm:gap-1">
                <span className="truncate text-[11px] font-medium text-[var(--app-text-secondary)]">الأرباح</span>
                <span dir="ltr" className={cn("truncate font-mono text-sm font-bold tabular-nums sm:text-base md:text-lg", stats.totalProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                    {formatNumber(stats.totalProfit)}
                </span>
            </div>

            <div className="flex min-w-0 flex-col gap-0.5 sm:gap-1">
                <span className="truncate text-[11px] font-medium text-[var(--app-text-secondary)]">المتوسط</span>
                <span dir="ltr" className="truncate font-mono text-sm font-bold tabular-nums text-[var(--app-text)] sm:text-base md:text-lg">
                    {formatNumber(stats.avgSales)}
                </span>
            </div>

            <div className="flex min-w-0 flex-col gap-0.5 sm:gap-1">
                <span className="truncate text-[11px] font-medium text-[var(--app-text-secondary)]">أفضل أداء</span>
                <span dir="ltr" className="truncate font-mono text-sm font-bold tabular-nums text-blue-600 dark:text-blue-400 sm:text-base md:text-lg">
                    {formatNumber(maxSales)}
                </span>
            </div>
        </div>
    );
};
