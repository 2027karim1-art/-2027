import type React from 'react';
import { Suspense, lazy, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import ContentContainer from '../../ui/layout/ContentContainer';
import { useDashboardMetrics } from './hooks/useDashboardMetrics';
import { useSalesTarget } from './hooks/useSalesTarget';
import { useTranslation } from '../../lib/hooks/useTranslation';
import type { DashboardPeriod } from './types';

import MicroHeader from '../../ui/base/MicroHeader';
import ChartSkeleton from '../../ui/base/ChartSkeleton';
import { DeferredSection } from '../../ui/base/DeferredSection';
import { RefreshCw, Activity, TrendingUp, BarChart3, Layers } from 'lucide-react';
import { GlobalErrorBoundary } from '../../ui/common/GlobalErrorBoundary';
import { CollapsibleSection, useCollapsibleState } from '../../ui/common/CollapsibleSection';
import { formatCurrency, cn } from '../../core/utils';

// Lazy Loaded Core Widgets
const QuickActions = lazy(() => import('./components/QuickActions'));
const StatsGrid = lazy(() => import('../../ui/dashboard/StatsGrid'));
const FinancialHealthScore = lazy(() => import('./components/FinancialHealthScore'));
const SalesFlowChart = lazy(() => import('./components/SalesFlowChart'));
const RevenueExpensesChart = lazy(() => import('./components/RevenueExpensesChart'));
const PerformanceGauge = lazy(() => import('./components/PerformanceGauge'));
const CashFlowWidget = lazy(() => import('./components/CashFlowWidget'));
const CategoriesChart = lazy(() => import('../../ui/dashboard/CategoriesChart'));
const InventoryOverview = lazy(() => import('./components/InventoryOverview'));
const RecentActivity = lazy(() => import('./components/RecentActivity'));
const TopPerformers = lazy(() => import('./components/TopPerformers'));
import type { TopProduct, TopCustomer } from './components/TopPerformers';
const AlertsPanel = lazy(() => import('./components/AlertsPanel'));

const PERIOD_OPTIONS: Array<{ key: DashboardPeriod; label: string }> = [
  { key: 'today', label: 'اليوم' },
  { key: 'last_7_days', label: 'آخر 7 أيام' },
  { key: 'this_month', label: 'هذا الشهر' },
  { key: 'this_year', label: 'هذا العام' },
  { key: 'all_time', label: 'جميع الأوقات' },
];

const DashboardLoading = (): React.ReactElement => {
  const { t } = useTranslation();
  return (
    <div className="flex h-full min-h-[240px] animate-pulse flex-col items-center justify-center gap-3 p-6 text-center md:min-h-[400px] md:gap-4 md:p-10">
      <div className="h-12 w-12 animate-spin rounded-full border-4 border-[var(--accent)] border-t-transparent md:h-16 md:w-16" />
      <div className="text-sm font-bold text-gray-400 md:text-lg">{t('loading_financial_data')}</div>
    </div>
  );
};

const DashboardError = ({
  refetch,
  isFetching,
}: {
  refetch: () => void;
  isFetching: boolean;
}): React.ReactElement => (
  <div className="font-cairo flex h-full min-h-[240px] flex-col items-center justify-center gap-4 bg-[var(--app-bg)] p-6 text-center md:min-h-[400px] md:gap-6 md:p-10">
    <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 max-md:rounded-xl max-md:p-3">
      <Activity size={32} className="animate-pulse text-rose-500 max-md:hidden" />
      <Activity size={24} className="hidden animate-pulse text-rose-500 max-md:block" />
    </div>
    <div>
      <h2 className="mb-2 text-xl font-bold text-[var(--app-text)]">
        عذراً، حدث خطأ أثناء تجميع البيانات
      </h2>
      <p className="mx-auto max-w-md text-sm text-[var(--app-text-secondary)]">
        قد يكون هناك ضغط على الخادم أو مشكلة في الاتصال. يرجى المحاولة مرة أخرى.
      </p>
    </div>
    <button
      type="button"
      onClick={() => {
        refetch();
      }}
      className="shadow-[var(--accent)]/20 flex items-center gap-2 rounded-xl bg-[var(--accent)] px-6 py-3 font-bold text-white shadow-lg transition-all hover:opacity-90 active:scale-95 max-md:px-3"
    >
      <RefreshCw size={18} className={isFetching ? 'animate-spin' : ''} />
      إعادة المحاولة
    </button>
  </div>
);

const getTargetTitle = (period: DashboardPeriod): string => {
  switch (period) {
    case 'today':
      return 'هدف المبيعات اليومي';
    case 'last_7_days':
      return 'هدف مبيعات آخر 7 أيام';
    case 'this_year':
      return 'هدف المبيعات السنوي';
    case 'all_time':
      return 'هدف المبيعات الإجمالي';
    default:
      return 'هدف المبيعات الشهري';
  }
};

const DashboardPage: React.FC = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<DashboardPeriod>('today');

  // المؤشرات الرئيسية مفتوحة افتراضيًا لتقديم صورة فورية واضحة بدون تشويش
  const [isKpisOpen, toggleKpis] = useCollapsibleState('dashboard:kpis', true);
  const [isChartsOpen, toggleCharts] = useCollapsibleState('dashboard:charts', true);
  const [isOperationsOpen, toggleOperations] = useCollapsibleState('dashboard:operations', false);
  const anySectionOpen = isKpisOpen || isChartsOpen || isOperationsOpen;

  const {
    stats,
    salesData,
    categoryData,
    topProducts,
    topCustomers,
    targets,
    cashFlow,
    alerts,
    lowStockProducts,
    isLoading,
    isError,
    refetch,
    isFetching,
    revenueExpensesData,
    growthRate,
    salesValue,
    recentActivities,
    periodLabel,
  } = useDashboardMetrics(period, {
    enabled: anySectionOpen,
    includeMonthlyPerformance: isChartsOpen,
  });
  const { dailyTarget, periodTarget, supported, setDailyTarget } = useSalesTarget(period);

  if (anySectionOpen && isLoading) return <DashboardLoading />;
  if (anySectionOpen && isError) return <DashboardError refetch={refetch} isFetching={isFetching} />;

  return (
    <div className="font-cairo relative flex h-full flex-col bg-[var(--app-bg)]">
      <MicroHeader
        title={t('smart_performance_summary')}
        icon={Activity}
        iconColor="text-emerald-500"
        actions={
          <div className="flex max-w-full items-center gap-1.5 md:gap-2">
            <div className="no-scrollbar inline-flex max-w-full items-center overflow-x-auto rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-hover)] p-0.5 text-xs">
              {PERIOD_OPTIONS.map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setPeriod(opt.key);
                  }}
                  className={cn(
                    'shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-all duration-150 sm:px-3 sm:text-xs',
                    period === opt.key
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'hover:bg-[var(--app-surface)]/60 text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                refetch();
                void queryClient.invalidateQueries({ queryKey: ['dashboard_monthly_performance'] });
              }}
              title="تحديث البيانات"
              aria-label="تحديث البيانات"
              className="shrink-0 rounded-lg border border-[var(--app-border)] p-2 text-[var(--app-text-secondary)] transition-all hover:bg-[var(--app-surface-hover)] hover:text-[var(--accent)] active:scale-90"
            >
              <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} />
            </button>
          </div>
        }
      />

      <div className="custom-scrollbar relative z-10 flex-1 overflow-y-auto px-2 py-2.5 pb-20 md:px-3.5 md:py-3">
        <ContentContainer>
          <div className="space-y-3 md:space-y-4">
            {/* الوصول السريع */}
            <Suspense
              fallback={<div className="h-24 animate-pulse rounded-xl bg-[var(--app-surface)]" />}
            >
              <QuickActions />
            </Suspense>

            {/* 1. المؤشرات الرئيسية والصحة المالية */}
            <CollapsibleSection
              storageKey="dashboard:kpis"
              defaultOpen={true}
              isOpen={isKpisOpen}
              onToggle={toggleKpis}
              title="المؤشرات الرئيسية"
              icon={Activity}
              iconClassName="text-emerald-600 dark:text-emerald-400"
              badge={
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {periodLabel}
                </span>
              }
              contentClassName="space-y-3 md:space-y-3.5"
            >
              <Suspense
                fallback={<div className="h-28 animate-pulse rounded-xl bg-[var(--app-surface)]" />}
              >
                <StatsGrid
                  stats={stats}
                  sparklineData={salesData.map(d => Number(d.value) || 0)}
                  periodLabel={periodLabel}
                />
              </Suspense>

              <Suspense
                fallback={
                  <div className="h-32 animate-pulse rounded-xl bg-[var(--app-surface)] md:h-40" />
                }
              >
                <FinancialHealthScore
                  stats={stats}
                  cashFlow={cashFlow}
                  targets={targets}
                  periodLabel={periodLabel}
                />
              </Suspense>
            </CollapsibleSection>

            {/* 2. التحليلات المالية والتدفقات */}
            <CollapsibleSection
              storageKey="dashboard:charts"
              defaultOpen={true}
              isOpen={isChartsOpen}
              onToggle={toggleCharts}
              title="التحليلات المالية"
              icon={BarChart3}
              iconClassName="text-blue-600 dark:text-blue-400"
            >
              <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-12">
                <Suspense fallback={<ChartSkeleton />}>
                  <div className="flex min-h-[210px] flex-col rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 transition-colors md:col-span-2 md:min-h-[320px] md:p-4 xl:col-span-6">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600 dark:text-emerald-400">
                          <TrendingUp size={16} />
                        </div>
                        <div>
                          <h3 className="text-[13px] font-bold leading-snug text-[var(--app-text)]">
                            {t('sales_flow_analysis')}
                          </h3>
                          <p className="text-[11px] font-medium text-[var(--app-text-secondary)]">
                            متزامن مع الفترة: {periodLabel}
                          </p>
                        </div>
                      </div>
                      <div className="rounded-md border border-[var(--app-border)] bg-[var(--app-surface-hover)] px-2.5 py-1 text-left">
                        <span
                          dir="ltr"
                          className={`inline-block font-mono text-xs font-bold tabular-nums ${growthRate >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}
                        >
                          {growthRate > 0 ? '+' : ''}
                          {growthRate.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="min-h-0 flex-1">
                      <SalesFlowChart
                        data={salesData.map(d => {
                          const sales = d.value ?? d.sales ?? 0;
                          const purchases = d.purchases ?? 0;
                          const expenses = d.expenses ?? 0;
                          return {
                            name: d.name,
                            value: sales,
                            sales,
                            purchases,
                            expenses,
                            profit: d.profit ?? sales - purchases - expenses,
                          };
                        })}
                        showPeriodSelector={false}
                      />
                    </div>
                  </div>
                </Suspense>

                <GlobalErrorBoundary sectionName="الإيرادات والمصروفات">
                  <Suspense
                    fallback={
                      <div className="h-[210px] animate-pulse rounded-xl bg-[var(--app-surface)] md:col-span-1 md:h-[320px] xl:col-span-3" />
                    }
                  >
                    <div className="flex min-h-[210px] flex-col md:col-span-1 md:min-h-[320px] xl:col-span-3 [&>*]:h-full">
                      <RevenueExpensesChart data={revenueExpensesData} />
                    </div>
                  </Suspense>
                </GlobalErrorBoundary>

                <Suspense
                  fallback={
                    <div className="h-[200px] animate-pulse rounded-xl bg-[var(--app-surface)] md:col-span-1 md:h-[320px] xl:col-span-3" />
                  }
                >
                  <div className="flex min-h-[200px] flex-col md:col-span-1 md:min-h-[320px] xl:col-span-3 [&>*]:h-full">
                    <PerformanceGauge
                      value={salesValue}
                      target={periodTarget}
                      dailyTarget={dailyTarget}
                      supported={supported}
                      onSetDailyTarget={setDailyTarget}
                      title={getTargetTitle(period)}
                      formatValue={v => formatCurrency(v)}
                    />
                  </div>
                </Suspense>

                <DeferredSection
                  className="md:col-span-1 xl:col-span-6"
                  fallback={
                    <div className="h-[200px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                  }
                >
                  <Suspense
                    fallback={
                      <div className="h-[200px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                    }
                  >
                    <div className="flex min-h-[200px] flex-col md:min-h-[300px] [&>*]:h-full">
                      <CashFlowWidget data={cashFlow} />
                    </div>
                  </Suspense>
                </DeferredSection>

                <DeferredSection
                  className="md:col-span-1 xl:col-span-6"
                  fallback={
                    <div className="h-[210px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                  }
                >
                  <Suspense
                    fallback={
                      <div className="h-[210px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                    }
                  >
                    <div className="flex min-h-[210px] flex-col rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 md:min-h-[300px] md:p-4">
                      <h3 className="mb-2.5 shrink-0 text-[13px] font-bold text-[var(--app-text)] md:mb-3">
                        التصنيفات الأكثر حركة
                      </h3>
                      <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-1">
                        <CategoriesChart
                          data={categoryData.map(d => ({ name: d.name, value: d.value ?? 0 }))}
                        />
                      </div>
                    </div>
                  </Suspense>
                </DeferredSection>
              </div>
            </CollapsibleSection>

            {/* 3. العمليات اليومية والمخزون والتنبيهات */}
            <CollapsibleSection
              storageKey="dashboard:operations"
              defaultOpen={false}
              isOpen={isOperationsOpen}
              onToggle={toggleOperations}
              title="العمليات والمخزون والتنبيهات"
              icon={Layers}
              iconClassName="text-indigo-600 dark:text-indigo-400"
              badge={
                alerts.length > 0 ? (
                  <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                    {alerts.length} تنبيه
                  </span>
                ) : undefined
              }
            >
              <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-12">
                <DeferredSection
                  className="md:col-span-1 xl:col-span-5"
                  fallback={
                    <div className="h-[200px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                  }
                >
                  <Suspense
                    fallback={
                      <div className="h-[200px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                    }
                  >
                    <div className="flex min-h-[200px] flex-col md:min-h-[300px] [&>*]:h-full">
                      <InventoryOverview
                        lowStockProducts={lowStockProducts}
                        stockCounts={{
                          outOfStock: stats.outOfStockCount,
                          lowStock: stats.lowStockCount,
                          negativeStock: stats.negativeStockCount,
                        }}
                      />
                    </div>
                  </Suspense>
                </DeferredSection>

                <DeferredSection
                  className="md:col-span-1 xl:col-span-4"
                  fallback={
                    <div className="h-[200px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                  }
                >
                  <Suspense
                    fallback={
                      <div className="h-[200px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                    }
                  >
                    <div className="flex min-h-[200px] flex-col md:min-h-[300px] [&>*]:h-full">
                      <RecentActivity activities={recentActivities} />
                    </div>
                  </Suspense>
                </DeferredSection>

                <DeferredSection
                  className="md:col-span-2 xl:col-span-3"
                  fallback={
                    <div className="h-[175px] animate-pulse rounded-xl bg-[var(--app-surface)] md:h-[300px]" />
                  }
                >
                  <Suspense fallback={null}>
                    <div className="flex min-h-[175px] flex-col md:min-h-[300px] [&>*]:h-full">
                      <AlertsPanel
                        alerts={alerts.map(a => ({
                          id: a.id,
                          type: a.type === 'critical' ? 'urgent' : a.type,
                          message: a.message,
                          time: a.time ?? '',
                        }))}
                      />
                    </div>
                  </Suspense>
                </DeferredSection>

                <DeferredSection
                  className="md:col-span-2 xl:col-span-12"
                  fallback={
                    <div className="h-48 animate-pulse rounded-xl bg-[var(--app-surface)] md:h-72" />
                  }
                >
                  <Suspense
                    fallback={
                      <div className="h-48 animate-pulse rounded-xl bg-[var(--app-surface)] md:h-72" />
                    }
                  >
                    <TopPerformers
                      products={topProducts as unknown as TopProduct[]}
                      customers={topCustomers as unknown as TopCustomer[]}
                      periodLabel={periodLabel}
                    />
                  </Suspense>
                </DeferredSection>
              </div>
            </CollapsibleSection>
          </div>
        </ContentContainer>
      </div>
    </div>
  );
};

export default DashboardPage;
