import React, { useState, useMemo } from 'react';
import { Calendar, RotateCcw } from 'lucide-react';
import ExpenseStats from '../components/ExpenseStats';
import ExpenseTable from '../components/ExpenseTable';
import ExpenseBreakdownChart from '../components/ExpenseBreakdownChart';
import Card from '../../../ui/base/Card';
import { CollapsibleSection, useCollapsibleState } from '../../../ui/common/CollapsibleSection';
import { formatCurrency } from '../../../core/utils';
import { expensesService } from '../service';
import type { Expense } from '../types';
import type { DatePreset } from '../../../core/types/invoiceSearch';
import { getDateRangeForPreset } from '../../../core/utils/dateUtils';

const EXPENSE_DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: 'today', label: 'اليوم' },
  { id: 'this_month', label: 'الشهر' },
  { id: 'last_month', label: 'السابق' },
  { id: 'this_year', label: 'السنة' },
  { id: 'all', label: 'الكل' },
  { id: 'custom', label: 'مخصص' },
];

interface ExpensesListViewProps {
  expenses: Expense[];
  isLoading: boolean;
  stats: unknown;
  onDelete: (id: string) => void;
  onOpenLedger?: (categoryIdOrAccountId?: string) => void;
}

const ExpensesListView: React.FC<ExpensesListViewProps> = ({
  expenses,
  isLoading,
  onDelete,
  onOpenLedger,
}) => {
  const [datePreset, setDatePreset] = useState<DatePreset>('this_year');
  const [dateFrom, setDateFrom] = useState<string | undefined>(
    () => getDateRangeForPreset('this_year').from
  );
  const [dateTo, setDateTo] = useState<string | undefined>(
    () => getDateRangeForPreset('this_year').to
  );
  const [currencyFilter, setCurrencyFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'date' | 'amount' | 'voucher'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [showVoided, setShowVoided] = useState(false);

  const [isSummaryOpen, toggleSummary] = useCollapsibleState('expenses:summary');

  const voidedCount = useMemo(() => expenses.filter(e => e.status === 'void').length, [expenses]);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const exp of expenses) {
      if (exp.category_id && exp.category_name) {
        map.set(exp.category_id, exp.category_name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    let result = showVoided ? [...expenses] : expenses.filter(e => e.status !== 'void');

    if (currencyFilter !== 'all') {
      const target = currencyFilter.toUpperCase();
      result = result.filter(e => (e.currency_code || '').toUpperCase() === target);
    }

    if (categoryFilter !== 'all') {
      result = result.filter(
        e => e.category_id === categoryFilter || e.category_name === categoryFilter
      );
    }

    if (dateFrom !== undefined && dateFrom !== '') {
      result = result.filter(e => e.expense_date >= dateFrom);
    }
    if (dateTo !== undefined && dateTo !== '') {
      result = result.filter(e => e.expense_date <= dateTo);
    }

    result.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'amount') {
        cmp = (a.amount || 0) - (b.amount || 0);
      } else if (sortBy === 'voucher') {
        cmp = (a.voucher_number || '').localeCompare(b.voucher_number || '', undefined, {
          numeric: true,
        });
      } else {
        cmp = (new Date(a.expense_date).getTime() || 0) - (new Date(b.expense_date).getTime() || 0);
      }
      return sortOrder === 'desc' ? -cmp : cmp;
    });

    return result;
  }, [expenses, showVoided, currencyFilter, categoryFilter, dateFrom, dateTo, sortBy, sortOrder]);

  const liveStats = useMemo(
    () => (isSummaryOpen ? expensesService.calculateStats(filteredExpenses) : null),
    [isSummaryOpen, filteredExpenses]
  );

  const breakdownData = useMemo(
    () => (isSummaryOpen ? expensesService.getCategoryBreakdown(filteredExpenses) : []),
    [isSummaryOpen, filteredExpenses]
  );

  const hasActiveFilters =
    currencyFilter !== 'all' ||
    categoryFilter !== 'all' ||
    datePreset !== 'this_year' ||
    showVoided ||
    sortBy !== 'date' ||
    sortOrder !== 'desc';

  const handleResetFilters = (): void => {
    const currentRange = getDateRangeForPreset('this_year');
    setCurrencyFilter('all');
    setCategoryFilter('all');
    setDatePreset('this_year');
    setDateFrom(currentRange.from);
    setDateTo(currentRange.to);
    setShowVoided(false);
    setSortBy('date');
    setSortOrder('desc');
  };

  return (
    <div className="mx-auto max-w-none space-y-2 md:space-y-3">
      {/* Unified compact filter toolbar */}
      <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2 shadow-xs md:p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="no-scrollbar flex w-full flex-nowrap items-center gap-1 overflow-x-auto sm:w-auto sm:flex-wrap">
            <Calendar size={12} className="shrink-0 text-[var(--app-text-secondary)]" />
            {EXPENSE_DATE_PRESETS.map(preset => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setDatePreset(preset.id);
                  const range = getDateRangeForPreset(preset.id);
                  setDateFrom(range.from);
                  setDateTo(range.to);
                }}
                className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors sm:text-[11px] ${
                  datePreset === preset.id
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
            <select
              value={currencyFilter}
              onChange={e => {
                setCurrencyFilter(e.target.value);
              }}
              aria-label="تصفية حسب العملة"
              className="focus:outline-hidden h-7 min-w-0 flex-1 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-[10px] font-bold text-[var(--app-text)] focus:border-blue-500 sm:h-8 sm:flex-none sm:rounded-lg sm:text-xs"
            >
              <option value="all">كل العملات</option>
              <option value="SAR">SAR</option>
              <option value="YER">YER</option>
              <option value="USD">USD</option>
              <option value="OMR">OMR</option>
              <option value="CNY">CNY</option>
            </select>

            {categories.length > 0 && (
              <select
                value={categoryFilter}
                onChange={e => {
                  setCategoryFilter(e.target.value);
                }}
                aria-label="تصفية حسب التصنيف"
                className="focus:outline-hidden h-7 min-w-0 flex-1 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-[10px] font-bold text-[var(--app-text)] focus:border-blue-500 sm:h-8 sm:flex-none sm:rounded-lg sm:text-xs"
              >
                <option value="all">كل التصنيفات</option>
                {categories.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={`${sortBy}_${sortOrder}`}
              onChange={e => {
                const [by, order] = e.target.value.split('_');
                setSortBy(by as 'date' | 'amount' | 'voucher');
                setSortOrder(order as 'asc' | 'desc');
              }}
              aria-label="ترتيب المصروفات"
              className="focus:outline-hidden h-7 min-w-0 flex-1 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-[10px] font-bold text-[var(--app-text)] focus:border-blue-500 sm:h-8 sm:flex-none sm:rounded-lg sm:text-xs"
            >
              <option value="date_desc">الأحدث</option>
              <option value="date_asc">الأقدم</option>
              <option value="amount_desc">الأعلى مبلغاً</option>
              <option value="amount_asc">الأقل مبلغاً</option>
              <option value="voucher_desc">السند (تنازلي)</option>
              <option value="voucher_asc">السند (تصاعدي)</option>
            </select>

            {voidedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowVoided(prev => !prev);
                }}
                className={`flex h-7 items-center gap-1 rounded-md border px-2 text-[10px] font-bold transition-colors sm:h-8 sm:rounded-lg sm:text-xs ${
                  showVoided
                    ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
              >
                <span>الملغي</span>
                <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-black text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                  {voidedCount}
                </span>
              </button>
            )}

            <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-900/30 dark:text-rose-300 sm:text-[11px]">
              {filteredExpenses.length}
            </span>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                title="إعادة تعيين الفلاتر"
                aria-label="إعادة تعيين الفلاتر"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-rose-50/50 text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-400 sm:h-8 sm:w-8 sm:rounded-lg"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--app-border)]/60 pt-2">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-bold text-[var(--app-text-secondary)]">من:</label>
              <input
                type="date"
                value={dateFrom ?? ''}
                onChange={e => {
                  setDateFrom(e.target.value);
                }}
                className="h-7 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-xs font-bold text-[var(--app-text)] sm:h-8"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-bold text-[var(--app-text-secondary)]">إلى:</label>
              <input
                type="date"
                value={dateTo ?? ''}
                onChange={e => {
                  setDateTo(e.target.value);
                }}
                className="h-7 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-xs font-bold text-[var(--app-text)] sm:h-8"
              />
            </div>
          </div>
        )}
      </div>

      {/* Single collapsed-by-default summary & charts section */}
      <CollapsibleSection
        storageKey="expenses:summary"
        isOpen={isSummaryOpen}
        onToggle={toggleSummary}
        title="ملخص وإحصائيات المصروفات"
        iconClassName="text-rose-600 dark:text-rose-400"
      >
        <div className="space-y-3">
          {liveStats !== null && <ExpenseStats customStats={liveStats} />}
          {breakdownData.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Card className="p-3 md:p-4">
                <h3 className="mb-3 text-xs font-bold text-gray-700 dark:text-slate-300">
                  توزيع المصاريف حسب التصنيف
                </h3>
                <ExpenseBreakdownChart data={breakdownData} />
              </Card>
              <Card className="p-3 md:p-4">
                <h3 className="mb-3 text-xs font-bold text-gray-700 dark:text-slate-300">
                  الإجمالي لكل تصنيف
                </h3>
                <div className="space-y-1.5">
                  {breakdownData.map(item => (
                    <div
                      key={item.name}
                      className="flex items-center justify-between rounded-lg bg-gray-50 px-2.5 py-2 dark:bg-slate-800/50"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-xs font-bold">{item.name}</span>
                      </div>
                      <span dir="ltr" className="font-mono text-xs font-bold">
                        {formatCurrency(item.value)}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}
        </div>
      </CollapsibleSection>

      <ExpenseTable
        expenses={filteredExpenses}
        isLoading={isLoading}
        onDelete={onDelete}
        {...(onOpenLedger !== undefined ? { onViewLedger: onOpenLedger } : {})}
      />
    </div>
  );
};

export default ExpensesListView;
