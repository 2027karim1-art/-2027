import React from 'react';
import {
  ComposedChart,
  Line,
  Legend,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { useThemeStore } from '../../../lib/themeStore';
import { TrendingUp, TrendingDown, Scale } from 'lucide-react';
import { cn } from '../../../core/utils';
import { useContainerReady } from '../../../core/hooks/useContainerReady';

interface RevenueExpensesChartProps {
  data: Array<{ name: string; revenue: number; expenses: number }>;
  className?: string;
}

const formatNumber = (value: number): string => {
  const num = Number.isFinite(value) ? value : 0;
  if (Math.abs(num) >= 1000) return `${(num / 1000).toFixed(1)}K`;
  return num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

interface ChartPayloadItem {
  dataKey?: string | number;
  value?: number;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartPayloadItem[];
  label?: string;
}

const ChartTooltip = React.memo<ChartTooltipProps>(({ active, payload, label }) => {
  if (active && payload && payload.length > 0) {
    const revenue = Number(payload.find(p => p.dataKey === 'revenue')?.value) || 0;
    const expenses = Number(payload.find(p => p.dataKey === 'expenses')?.value) || 0;
    const net = revenue - expenses;

    return (
      <div
        className={cn(
          'rounded-xl border border-[var(--app-border)] p-3 shadow-md bg-[var(--app-surface)]'
        )}
      >
        <p className="mb-2 border-b border-[var(--app-border)] pb-1.5 text-xs font-bold text-[var(--app-text-secondary)]">
          {label}
        </p>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-6 max-md:gap-3">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-emerald-500" />
              <span className="text-xs font-bold text-[var(--app-text)]">الإيرادات</span>
            </div>
            <span className="font-mono text-sm font-bold tracking-tight text-[var(--app-text)]">
              {formatNumber(revenue)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-6 max-md:gap-3">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-rose-500" />
              <span className="text-xs font-bold text-[var(--app-text)]">المصروفات</span>
            </div>
            <span className="font-mono text-sm font-bold tracking-tight text-[var(--app-text)]">
              {formatNumber(expenses)}
            </span>
          </div>
          <div className="border-t border-[var(--app-border)] pt-2">
            <div className="flex items-center justify-between gap-6 max-md:gap-3">
              <span className="text-xs font-bold text-blue-600 dark:text-blue-400">الصافي</span>
              <span
                className={cn(
                  'text-sm font-bold tracking-tight',
                  net >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                )}
              >
                {net >= 0 ? '+' : ''}
                {formatNumber(net)}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }
  return null;
});

const ChartHeader = React.memo(
  ({ totalRevenue, totalExpenses }: { totalRevenue: number; totalExpenses: number }) => (
    <div className="mb-4 flex items-center justify-between max-md:mb-3">
      <div className="flex items-center gap-2">
        <div className="rounded-xl bg-violet-50 p-2 dark:bg-violet-900/20">
          <Scale size={16} className="text-violet-500" />
        </div>
        <div>
          <h3 className="text-[13px] font-bold text-[var(--app-text)]">الإيرادات vs المصروفات</h3>
          <p className="text-[11px] font-medium text-[var(--app-text-secondary)]">مقارنة شهرية</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="text-center">
          <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">الإيرادات</p>
          <p dir="ltr" className="font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-sm">
            {formatNumber(totalRevenue)}
          </p>
        </div>
        <div className="text-center">
          <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">المصروفات</p>
          <p dir="ltr" className="font-mono text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400 sm:text-sm">{formatNumber(totalExpenses)}</p>
        </div>
      </div>
    </div>
  )
);

const ChartFooter = React.memo(
  ({ netProfit, profitMargin }: { netProfit: number; profitMargin: number }) => (
    <div
      className={cn(
        'mt-4 flex items-center justify-between rounded-xl p-3 max-md:mt-3',
        netProfit >= 0 ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-rose-50 dark:bg-rose-900/20'
      )}
    >
      <div className="flex items-center gap-2">
        {netProfit >= 0 ? (
          <TrendingUp size={16} className="text-emerald-500" />
        ) : (
          <TrendingDown size={16} className="text-rose-500" />
        )}
        <span className="text-xs font-semibold text-[var(--app-text-secondary)]">صافي الربح</span>
      </div>
      <div className="text-right">
        <p
          dir="ltr"
          className={cn(
            'font-mono text-base font-bold tabular-nums sm:text-lg',
            netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
          )}
        >
          {netProfit >= 0 ? '+' : ''}
          {formatNumber(netProfit)}
        </p>
        <p
          className={cn(
            'text-[11px] font-medium tabular-nums',
            netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
          )}
        >
          هامش ربح {Math.max(-100, Math.min(100, profitMargin)).toFixed(1)}%
        </p>
      </div>
    </div>
  )
);

const RevenueExpensesChart: React.FC<RevenueExpensesChartProps> = ({ data, className }) => {
  const { theme } = useThemeStore();
  const isDark = theme === 'dark';
  const { containerRef, isMounted } = useContainerReady();

  const chartData = React.useMemo(
    () => (data || []).map(d => ({ ...d, net: d.revenue - d.expenses })),
    [data]
  );

  const metrics = React.useMemo(() => {
    const totalRevenue = data.reduce((sum, d) => sum + d.revenue, 0);
    const totalExpenses = data.reduce((sum, d) => sum + d.expenses, 0);
    const netProfit = totalRevenue - totalExpenses;
    const profitMargin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;
    return { totalRevenue, totalExpenses, netProfit, profitMargin };
  }, [data]);

  if (!data || data.length === 0) {
    return (
      <div
        className={cn(
          'flex h-40 items-center justify-center rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3 md:h-64 md:p-4',
          className
        )}
      >
        <div className="text-center">
          <Scale size={24} className="mx-auto mb-1.5 text-[var(--app-text-secondary)] opacity-40 md:h-8 md:w-8 md:mb-2" />
          <p className="text-xs font-bold text-[var(--app-text-secondary)] md:text-sm">لا توجد بيانات</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2.5 transition-colors md:p-4',
        className
      )}
    >
      <ChartHeader totalRevenue={metrics.totalRevenue} totalExpenses={metrics.totalExpenses} />

      <div
        ref={containerRef}
        className="group relative h-[175px] w-full overflow-hidden md:h-[220px]"
      >
        {isMounted && (
          <ResponsiveContainer
            width="100%"
            height="100%"
            minWidth={100}
            minHeight={180}
            debounce={100}
          >
            <ComposedChart data={chartData} margin={{ top: 4, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="barRevenue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity={1} />
                  <stop offset="100%" stopColor="#059669" stopOpacity={0.8} />
                </linearGradient>
                <linearGradient id="barExpenses" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" stopOpacity={1} />
                  <stop offset="100%" stopColor="#e11d48" stopOpacity={0.8} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="4 4"
                stroke={isDark ? '#334155' : '#e2e8f0'}
                vertical={false}
                opacity={0.4}
              />
              <XAxis
                dataKey="name"
                tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 10, fontWeight: 'bold' }}
                axisLine={false}
                tickLine={false}
                dy={10}
                interval="preserveStartEnd"
                minTickGap={14}
              />
              <YAxis
                tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 10, fontWeight: 'bold' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={formatNumber}
                dx={-10}
              />
              <Tooltip
                content={<ChartTooltip />}
                cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }}
              />
              <Legend
                height={22}
                iconType="circle"
                iconSize={8}
                wrapperStyle={{ fontSize: 11, fontWeight: 700 }}
              />
              <ReferenceLine y={0} stroke={isDark ? '#475569' : '#cbd5e1'} strokeDasharray="3 3" />
              <Bar
                dataKey="revenue"
                name="الإيرادات"
                fill="url(#barRevenue)"
                radius={[6, 6, 0, 0]}
                maxBarSize={40}
                minPointSize={1}
              />
              <Bar
                dataKey="expenses"
                name="المصروفات"
                fill="url(#barExpenses)"
                radius={[6, 6, 0, 0]}
                maxBarSize={40}
                minPointSize={1}
              />
              <Line
                type="monotone"
                dataKey="net"
                name="الصافي"
                stroke="#3b82f6"
                strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 0, fill: '#3b82f6' }}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      <ChartFooter netProfit={metrics.netProfit} profitMargin={metrics.profitMargin} />
    </div>
  );
};

export default RevenueExpensesChart;
