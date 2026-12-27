import type React from 'react';
import { Calendar, Filter, Search, X } from 'lucide-react';
import { cn } from '../../../../core/utils';
import type { PeriodPreset, TabFilter } from './returnsLogHelpers';

interface ReturnsLogFiltersProps {
  activeTab: TabFilter;
  totalCount: number;
  salesCount: number;
  purchaseCount: number;
  searchQuery: string;
  period: PeriodPreset;
  statusFilter: string;
  customStart: string;
  customEnd: string;
  hasActiveFilters: boolean;
  onTabChange: (tab: TabFilter) => void;
  onSearchChange: (val: string) => void;
  onPeriodChange: (period: PeriodPreset) => void;
  onStatusChange: (status: string) => void;
  onCustomStartChange: (val: string) => void;
  onCustomEndChange: (val: string) => void;
  onResetFilters: () => void;
}

export const ReturnsLogFilters: React.FC<ReturnsLogFiltersProps> = ({
  activeTab,
  totalCount,
  salesCount,
  purchaseCount,
  searchQuery,
  period,
  statusFilter,
  customStart,
  customEnd,
  hasActiveFilters,
  onTabChange,
  onSearchChange,
  onPeriodChange,
  onStatusChange,
  onCustomStartChange,
  onCustomEndChange,
  onResetFilters,
}) => {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Type Tabs */}
        <div className="flex items-center gap-1 rounded-lg bg-[var(--app-surface-hover)] p-1">
          {(
            [
              { id: 'all', label: 'الكل', count: totalCount },
              { id: 'sale', label: 'مرتجعات المبيعات', count: salesCount },
              { id: 'purchase', label: 'مرتجعات المشتريات', count: purchaseCount },
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition-all',
                activeTab === tab.id
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-sm'
                  : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
              )}
            >
              <span>{tab.label}</span>
              <span className="rounded-full bg-[var(--app-surface-hover)] px-1.5 py-0.5 font-mono text-[10px]">
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Search & Dropdowns */}
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-text-secondary)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => onSearchChange(e.target.value)}
              placeholder="بحث برقم المرتجع، العميل، المورد، الفاتورة..."
              className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] py-1.5 pl-3 pr-8 text-xs text-[var(--app-text)] placeholder:text-[var(--app-text-secondary)] focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-[var(--app-text-secondary)]" />
            <select
              value={period}
              onChange={e => onPeriodChange(e.target.value as PeriodPreset)}
              aria-label="الفترة الزمنية"
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--app-text)] focus:border-blue-500 focus:outline-none"
            >
              <option value="all">كل الفترات</option>
              <option value="today">اليوم</option>
              <option value="week">آخر 7 أيام</option>
              <option value="month">آخر 30 يوماً</option>
              <option value="year">السنة الحالية</option>
              <option value="custom">فترة مخصصة</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-[var(--app-text-secondary)]" />
            <select
              value={statusFilter}
              onChange={e => onStatusChange(e.target.value)}
              aria-label="الحالة"
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--app-text)] focus:border-blue-500 focus:outline-none"
            >
              <option value="all">كل الحالات</option>
              <option value="posted">مرحّل</option>
              <option value="paid">مدفوع</option>
              <option value="draft">مسودة</option>
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
            >
              <X className="h-3 w-3" />
              مسح
            </button>
          )}
        </div>
      </div>

      {period === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--app-border)] pt-2">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--app-text-secondary)]">
            <span>من:</span>
            <input
              type="date"
              value={customStart}
              onChange={e => onCustomStartChange(e.target.value)}
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 py-1 text-xs text-[var(--app-text)]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--app-text-secondary)]">
            <span>إلى:</span>
            <input
              type="date"
              value={customEnd}
              onChange={e => onCustomEndChange(e.target.value)}
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 py-1 text-xs text-[var(--app-text)]"
            />
          </label>
        </div>
      )}
    </div>
  );
};
