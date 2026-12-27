import React from 'react';
import AccountingStats from './AccountingStats';
import QuickActions from '../overview/QuickActions';
import KeyAccountBalances from '../overview/KeyAccountBalances';
import RecentJournals from '../overview/RecentJournals';
import FinancialPerformanceChart from '../overview/FinancialPerformanceChart';
import { BarChart3, Activity, Calendar } from 'lucide-react';
import Card from '../../../../ui/base/Card';
import { CollapsibleSection } from '../../../../ui/common/CollapsibleSection';
import { cn, formatLocalDate, getLocalYearStart } from '../../../../core/utils';

interface AccountingOverviewProps {
  onNewJournal?: () => void;
  dateRange?: { from: string; to: string };
  onDateRangeChange?: (range: { from: string; to: string }) => void;
}

const AccountingOverview: React.FC<AccountingOverviewProps> = ({
  onNewJournal,
  dateRange,
  onDateRangeChange,
}) => {
  const currentYear = new Date().getFullYear();
  const today = formatLocalDate();
  const yearStart = getLocalYearStart();
  const effectiveDateRange = dateRange ?? { from: today, to: today };

  const fromYear = Number(effectiveDateRange.from.slice(0, 4));
  const toYear = Number(effectiveDateRange.to.slice(0, 4));
  const selectedYear =
    Number.isFinite(toYear) && toYear >= 2000 ? (fromYear === toYear ? fromYear : toYear) : currentYear;

  const yearPresets = [
    { key: 'today', label: 'اليوم', from: today, to: today },
    { key: 'current', label: `السنة الجارية (${currentYear})`, from: yearStart, to: today },
    {
      key: `y-${currentYear - 1}`,
      label: `${currentYear - 1}`,
      from: `${currentYear - 1}-01-01`,
      to: `${currentYear - 1}-12-31`,
    },
    {
      key: `y-${currentYear - 2}`,
      label: `${currentYear - 2}`,
      from: `${currentYear - 2}-01-01`,
      to: `${currentYear - 2}-12-31`,
    },
    { key: 'all', label: 'كل السنوات', from: '2000-01-01', to: today },
  ];

  return (
    <div className="animate-in fade-in space-y-2.5 duration-500 md:space-y-4">
      {/* Top Stats Bar (collapsible — skips financials query while collapsed) */}
      <CollapsibleSection
        storageKey="accounting:stats"
        title="البطاقات والمؤشرات المالية اللحظية"
        icon={Activity}
        iconClassName="text-blue-500"
        badge={
          <span className="inline-flex items-center gap-1 rounded border border-[var(--app-border)] bg-[var(--app-surface)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-600 dark:text-blue-400">
            <Calendar size={10} />
            {effectiveDateRange.from} → {effectiveDateRange.to}
          </span>
        }
        contentClassName="space-y-1.5 md:space-y-2"
      >
        {onDateRangeChange && (
          <div className="hidden flex-wrap items-center justify-end gap-1 md:flex">
            {yearPresets.map(preset => {
              const isSelected =
                effectiveDateRange.from === preset.from && effectiveDateRange.to === preset.to;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => onDateRangeChange({ from: preset.from, to: preset.to })}
                  className={cn(
                    'rounded border px-2 py-0.5 font-mono text-[10px] font-bold transition-colors',
                    isSelected
                      ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                      : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:border-blue-400 hover:text-blue-600'
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}
        <AccountingStats dateRange={effectiveDateRange} />
      </CollapsibleSection>

      {/* Main Dashboard Grid */}
      <div className="grid grid-cols-1 items-start gap-2.5 md:gap-4 lg:grid-cols-3">
        {/* Main Column */}
        <div className="space-y-2.5 md:space-y-4 lg:col-span-2">
          <CollapsibleSection
            storageKey="accounting:performance_chart"
            title="رسم أداء الإيرادات مقابل المصروفات"
            icon={BarChart3}
            iconClassName="text-blue-500"
            badge={
              <span className="font-mono text-[10px] font-bold text-[var(--app-text-secondary)]">
                ({selectedYear})
              </span>
            }
          >
            <Card variant="ledger" className="p-2.5 md:p-4">
              <FinancialPerformanceChart year={selectedYear} />
            </Card>
          </CollapsibleSection>
          <RecentJournals />
        </div>

        {/* Sidebar Column */}
        <div className="lg:col-span-1 space-y-4">
          <QuickActions {...(onNewJournal ? { onNewJournal } : {})} />
          <KeyAccountBalances />
        </div>
      </div>
    </div>
  );
};

export default AccountingOverview;
