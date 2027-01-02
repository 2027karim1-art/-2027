import type React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../lib/hooks/useTranslation';
import {
  DollarSign,
  Receipt,
  TrendingDown,
  ShoppingCart,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import { ROUTES } from '../../core/routes/paths';
import { cn, formatCurrency } from '../../core/utils';

// Lightweight inline SVG sparkline for stat cards
const MiniSparkline: React.FC<{ data: number[]; color: string; className?: string }> = ({
  data,
  color,
  className,
}) => {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const w = 50;
  const h = 20;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={className} fill="none">
      <polyline
        points={points}
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.7"
      />
    </svg>
  );
};

// Helper to format values consistently in SAR
const formatDisplayValue = (val: string | number | undefined) => {
  if (val === undefined || val === null) return formatCurrency(0);
  if (typeof val === 'number') return formatCurrency(val);
  const clean = String(val).replace(/[^0-9.-]/g, '');
  const num = parseFloat(clean);
  return Number.isFinite(num) ? formatCurrency(num) : val;
};

interface StatItem {
  id: 'sales' | 'purchases' | 'profit' | 'expenses' | 'debts' | 'supplier_debts';
  title: string;
  value: string | number;
  icon: React.ElementType;
  colorClass: string;
  gradientClass: string;
  path: string;
  subtitle?: string;
}

interface StatsGridProps {
  stats?: {
    sales?: number | string;
    purchases?: number | string;
    expenses?: number | string;
    debts?: number | string;
    supplierDebts?: number | string;
    invoices?: number | string;
    profit?: number | string;
    // Trend data
    salesTrend?: number;
    purchasesTrend?: number;
    expensesTrend?: number;
    debtsTrend?: number;
    profitTrend?: number;
  };
  /** Real daily sales series rendered only on the Sales card. */
  sparklineData?: number[];
  /** The selected human-readable period label (e.g. "هذا الشهر", "اليوم", "جميع الأوقات") */
  periodLabel?: string;
}

const StatsGrid: React.FC<StatsGridProps> = ({
  stats = {},
  sparklineData = [],
  periodLabel = 'اليوم',
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  // Calculate trend percentage (hide meaningless 0% or contradictory -100% badges on active figures)
  const getTrend = (trend?: number, currentRaw?: number | string) => {
    if (trend === undefined || trend === null || !Number.isFinite(trend) || Math.abs(trend) < 0.1) {
      return null;
    }
    const numericCurrent =
      typeof currentRaw === 'number'
        ? currentRaw
        : parseFloat(String(currentRaw ?? '0').replace(/[^0-9.-]/g, '')) || 0;
    if (numericCurrent > 0 && trend <= -99.9) return null;
    return {
      value: Math.abs(trend),
      isPositive: trend >= 0,
    };
  };

  const statItems: StatItem[] = [
    {
      id: 'sales',
      title: t('total_sales'),
      value: formatDisplayValue(stats.sales ?? 0),
      icon: DollarSign,
      colorClass: 'text-emerald-600',
      gradientClass: 'from-emerald-500 to-emerald-600',
      path: ROUTES.DASHBOARD.SALES,
      subtitle: periodLabel,
    },
    {
      id: 'purchases',
      title: t('total_purchases') || 'المشتريات',
      value: formatDisplayValue(stats.purchases ?? 0),
      icon: ShoppingCart,
      colorClass: 'text-violet-600',
      gradientClass: 'from-violet-500 to-violet-600',
      path: ROUTES.DASHBOARD.PURCHASES || ROUTES.DASHBOARD.ACCOUNTING,
      subtitle: periodLabel,
    },
    {
      id: 'expenses',
      title: t('total_expenses'),
      value: formatDisplayValue(stats.expenses ?? 0),
      icon: Receipt,
      colorClass: 'text-rose-600',
      gradientClass: 'from-rose-500 to-rose-600',
      path: ROUTES.DASHBOARD.EXPENSES,
      subtitle: periodLabel,
    },
    {
      id: 'debts',
      title: t('total_debts'),
      value: formatDisplayValue(stats.debts ?? 0),
      icon: TrendingDown,
      colorClass: 'text-amber-600',
      gradientClass: 'from-amber-500 to-amber-600',
      path: ROUTES.DASHBOARD.DEBTS || ROUTES.DASHBOARD.ACCOUNTING,
      subtitle: 'ذمم العملاء: مستحق التحصيل',
    },
    ...(stats.supplierDebts !== undefined && Number(stats.supplierDebts) > 0
      ? [
          {
            id: 'supplier_debts' as const,
            title: 'مستحقات الموردين',
            value: formatDisplayValue(stats.supplierDebts),
            icon: ShoppingCart,
            colorClass: 'text-orange-600',
            gradientClass: 'from-orange-500 to-orange-600',
            path: ROUTES.DASHBOARD.SUPPLIERS || ROUTES.DASHBOARD.ACCOUNTING,
            subtitle: 'ذمم الموردين: مستحق السداد',
          },
        ]
      : []),
  ];

  // Add profit/loss if available
  if (stats.profit !== undefined && stats.profit !== null) {
    const isLoss = Number(stats.profit) < 0;
    statItems.splice(2, 0, {
      id: 'profit',
      title: isLoss ? t('net_loss') || 'صافي الخسارة' : t('net_profit') || 'صافي الربح',
      value: formatDisplayValue(stats.profit),
      icon: isLoss ? TrendingDown : Wallet,
      colorClass: isLoss ? 'text-rose-600' : 'text-emerald-600',
      gradientClass: isLoss ? 'from-rose-500 to-rose-600' : 'from-emerald-500 to-emerald-600',
      path: ROUTES.DASHBOARD.REPORTS,
      subtitle: periodLabel,
    });
  }

  const TREND_KEY_MAP: Partial<Record<StatItem['id'], keyof NonNullable<StatsGridProps['stats']>>> = {
    sales: 'salesTrend',
    purchases: 'purchasesTrend',
    expenses: 'expensesTrend',
    profit: 'profitTrend',
    debts: 'debtsTrend',
  };

  return (
    <section
      data-stat-cards=""
      className={cn(
        statItems.length > 4
          ? 'no-scrollbar grid snap-x grid-flow-col auto-cols-[calc(25%-3px)] gap-1 overflow-x-auto sm:gap-2 md:grid-flow-row md:auto-cols-auto md:grid-cols-3 md:gap-2.5 md:overflow-visible'
          : 'grid grid-cols-4 gap-1 sm:gap-2 md:grid-cols-4 md:gap-2.5',
        statItems.length >= 6 ? 'xl:grid-cols-6' : 'xl:grid-cols-5'
      )}
    >
      {statItems.map(item => {
        const trendKey = TREND_KEY_MAP[item.id];
        const trend = trendKey
          ? getTrend(stats[trendKey] as number | undefined, item.value)
          : null;

        return (
          <div
            key={item.id}
            onClick={() => navigate(item.path)}
            className="group relative min-w-0 snap-start cursor-pointer"
          >
            <div
              className={cn(
                'relative h-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-1.5 transition-all duration-200 sm:rounded-xl sm:p-2.5 md:p-3',
                'hover:-translate-y-0.5 hover:border-[var(--accent)]/40 hover:bg-[var(--app-surface-hover)] hover:shadow-md'
              )}
            >
              <div className="flex h-full flex-col justify-between gap-1 sm:gap-1.5 md:gap-2">
                {/* Header */}
                <div className="flex items-start justify-between gap-0.5 sm:gap-1.5">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span
                      className="truncate text-[10px] font-bold leading-tight text-[var(--app-text-secondary)] sm:mb-0.5 sm:text-[10px] sm:uppercase sm:tracking-wider md:mb-1"
                      title={item.title}
                    >
                      {item.title}
                    </span>
                    {item.subtitle && (
                      <span className="hidden truncate text-[10px] text-[var(--app-text-secondary)] sm:block">
                        {item.subtitle}
                      </span>
                    )}
                  </div>
                  <div
                    className={cn(
                      'shrink-0 rounded-md p-0.5 transition-colors sm:rounded-lg sm:p-1.5 md:p-2',
                      item.colorClass.includes('emerald')
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : item.colorClass.includes('rose')
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          : item.colorClass.includes('amber')
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            : 'bg-[var(--app-surface-hover)] text-[var(--accent)]'
                    )}
                  >
                    <item.icon size={11} className="sm:h-[15px] sm:w-[15px] md:h-[18px] md:w-[18px]" />
                  </div>
                </div>

                {/* Value + Sparkline Row (sales sparkline only on sales card) */}
                <div className="flex items-end justify-between gap-0.5 sm:mt-0.5 sm:gap-1 md:mt-1">
                  <h3
                    dir="ltr"
                    title={String(item.value)}
                    className={cn(
                      'min-w-0 flex-1 break-words text-right font-mono text-[11px] font-black leading-tight tabular-nums tracking-tight sm:text-sm sm:font-bold md:text-base lg:text-lg',
                      item.id === 'profit' && Number(stats.profit) < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-[var(--app-text)]'
                    )}
                  >
                    {item.value}
                  </h3>
                  {item.id === 'sales' && (
                    <MiniSparkline
                      data={sparklineData}
                      color="#10b981"
                      className="hidden md:block"
                    />
                  )}
                </div>

                {/* Trend Badge */}
                {trend && (
                  <div className="flex items-center justify-between sm:mt-0.5 md:mt-1">
                    <div
                      className={cn(
                        'flex items-center gap-0.5 rounded border px-1 py-0 text-[10px] font-semibold sm:gap-1 sm:rounded-md sm:px-1.5 sm:py-0.5 sm:text-[10px]',
                        trend.isPositive
                          ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-500'
                          : 'border-rose-500/20 bg-rose-500/10 text-rose-500'
                      )}
                    >
                      {trend.isPositive ? <ArrowUpRight size={9} /> : <ArrowDownRight size={9} />}
                      <span>{trend.value.toFixed(1)}%</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
};

export default StatsGrid;
