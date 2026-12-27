import React, { useState, useMemo } from 'react';
import { Calendar, RotateCcw, BookOpen } from 'lucide-react';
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
  { id: 'this_week', label: 'آخر 7 أيام' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'last_month', label: 'الشهر الماضي' },
  { id: 'this_year', label: 'الفترة الحالية' },
  { id: 'all', label: 'كل الفترات' },
  { id: 'custom', label: 'مخصص' },
];

interface ExpensesListViewProps {
  expenses: Expense[];
  isLoading: boolean;
  stats: any;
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

  // Count voided expenses
  const voidedCount = useMemo(() => expenses.filter(e => e.status === 'void').length, [expenses]);

  // Extract unique categories from expenses for the filter dropdown
  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const exp of expenses) {
      if (exp.category_id && exp.category_name) {
        map.set(exp.category_id, exp.category_name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [expenses]);

  // Deep Filter & Sort
  const filteredExpenses = useMemo(() => {
    let result = [...expenses];

    // Exclude voided expenses unless explicitly requested
    if (!showVoided) {
      result = result.filter(e => e.status !== 'void');
    }

    // Currency filter
    if (currencyFilter !== 'all') {
      result = result.filter(
        e => (e.currency_code || '').toUpperCase() === currencyFilter.toUpperCase()
      );
    }

    // Category filter
    if (categoryFilter !== 'all') {
      result = result.filter(
        e => e.category_id === categoryFilter || e.category_name === categoryFilter
      );
    }

    // Date range filter
    if (dateFrom) {
      result = result.filter(e => e.expense_date >= dateFrom);
    }
    if (dateTo) {
      result = result.filter(e => e.expense_date <= dateTo);
    }

    // Multi-field Sort
    result.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'amount') {
        cmp = (a.amount || 0) - (b.amount || 0);
      } else if (sortBy === 'voucher') {
        const vA = a.voucher_number || '';
        const vB = b.voucher_number || '';
        cmp = vA.localeCompare(vB, undefined, { numeric: true });
      } else {
        const dateA = new Date(a.expense_date).getTime() || 0;
        const dateB = new Date(b.expense_date).getTime() || 0;
        cmp = dateA - dateB;
      }
      return sortOrder === 'desc' ? -cmp : cmp;
    });

    return result;
  }, [expenses, showVoided, currencyFilter, categoryFilter, dateFrom, dateTo, sortBy, sortOrder]);

  const [isStatsOpen, toggleStats] = useCollapsibleState('expenses:stats');
  const [isChartsOpen, toggleCharts] = useCollapsibleState('expenses:charts');

  // Compute live stats only when stats section is expanded
  const liveStats = useMemo(() => {
    if (!isStatsOpen) return null;
    return expensesService.calculateStats(filteredExpenses);
  }, [isStatsOpen, filteredExpenses]);

  const hasActiveFilters = Boolean(
    currencyFilter !== 'all' ||
    categoryFilter !== 'all' ||
    datePreset !== 'this_year' ||
    showVoided ||
    sortBy !== 'date' ||
    sortOrder !== 'desc'
  );

  const handleResetFilters = () => {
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

  const breakdownData = useMemo(
    () => (isChartsOpen ? expensesService.getCategoryBreakdown(filteredExpenses) : []),
    [isChartsOpen, filteredExpenses]
  );

  return (
    <div className="mx-auto max-w-none space-y-2.5 md:space-y-4">
      {/* Live Active KPI Stats (collapsed by default) */}
      <CollapsibleSection
        storageKey="expenses:stats"
        isOpen={isStatsOpen}
        onToggle={toggleStats}
        title="البطاقات وإحصائيات المصروفات"
        iconClassName="text-rose-600 dark:text-rose-400"
      >
        {liveStats ? <ExpenseStats customStats={liveStats} /> : null}
      </CollapsibleSection>

      {/* High-Density Filtering & Sorting Toolbar */}
      <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2 shadow-xs md:gap-2 md:p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 md:gap-2">
          {/* Date Presets Pills */}
          <div className="no-scrollbar flex w-full flex-nowrap items-center gap-1 overflow-x-auto sm:w-auto sm:flex-wrap">
            <span className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-[var(--app-text-secondary)] sm:text-[11px]">
              <Calendar size={11} />
              <span>الفترة:</span>
            </span>
            {EXPENSE_DATE_PRESETS.map(preset => {
              const isActive = datePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setDatePreset(preset.id);
                    const range = getDateRangeForPreset(preset.id);
                    setDateFrom(range.from);
                    setDateTo(range.to);
                  }}
                  className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-bold transition-all sm:py-1 sm:text-[11px] ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Controls: Currency, Category, Sort — 3-up single bar on mobile */}
          <div className="grid w-full grid-cols-3 items-center gap-1 sm:flex sm:w-auto sm:flex-wrap sm:gap-2">
            {/* Currency Filter */}
            <select
              value={currencyFilter}
              onChange={e => {
                setCurrencyFilter(e.target.value);
              }}
              aria-label="تصفية حسب العملة"
              className="focus:outline-hidden h-7 min-w-0 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-1.5 text-[10px] font-bold text-[var(--app-text)] focus:border-blue-500 sm:h-8 sm:rounded-lg sm:px-2 sm:text-xs"
            >
              <option value="all">العملة</option>
              <option value="SAR">ر.س (SAR)</option>
              <option value="YER">ر.ي (YER)</option>
              <option value="USD">دولار (USD)</option>
              <option value="OMR">عماني (OMR)</option>
              <option value="CNY">يوان (CNY)</option>
            </select>

            {/* Category Filter */}
            {categories.length > 0 && (
              <select
                value={categoryFilter}
                onChange={e => {
                  setCategoryFilter(e.target.value);
                }}
                aria-label="تصفية حسب التصنيف"
                className="focus:outline-hidden h-7 min-w-0 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-1.5 text-[10px] font-bold text-[var(--app-text)] focus:border-blue-500 sm:h-8 sm:rounded-lg sm:px-2 sm:text-xs"
              >
                <option value="all">التصنيف</option>
                {categories.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {/* Sort Selector */}
            <select
              value={`${sortBy}_${sortOrder}`}
              onChange={e => {
                const [by, order] = e.target.value.split('_');
                setSortBy(by as 'date' | 'amount' | 'voucher');
                setSortOrder(order as 'asc' | 'desc');
              }}
              aria-label="ترتيب وفرز المصروفات"
              className="focus:outline-hidden h-7 min-w-0 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-1.5 text-[10px] font-bold text-[var(--app-text)] focus:border-blue-500 sm:h-8 sm:rounded-lg sm:px-2 sm:text-xs"
            >
              <option value="date_desc">الأحدث</option>
              <option value="date_asc">الأقدم</option>
              <option value="amount_desc">الأعلى مبلغاً</option>
              <option value="amount_asc">الأقل مبلغاً</option>
              <option value="voucher_desc">رقم (تنازلي)</option>
              <option value="voucher_asc">رقم (تصاعدي)</option>
            </select>

            {/* Voided Expenses Toggle Button */}
            {voidedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowVoided(prev => !prev);
                }}
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-bold transition-all ${
                  showVoided
                    ? 'shadow-2xs border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)]'
                }`}
                title="إظهار أو إخفاء السندات الملغاة"
              >
                <span>{showVoided ? 'إخفاء الملغي' : 'السندات الملغاة'}</span>
                <span className="py-0.2 rounded-full bg-amber-100 px-1.5 text-[10px] font-black text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                  {voidedCount}
                </span>
              </button>
            )}

            {/* Detailed Ledger Button */}
            {onOpenLedger && (
              <button
                type="button"
                onClick={() => {
                  onOpenLedger();
                }}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 text-xs font-bold text-blue-700 transition-all hover:bg-blue-100 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/60"
                title="عرض كشف حساب تفصيلي للمصروفات والعهد"
              >
                <BookOpen size={13} />
                <span>كشف تفصيلي للحسابات</span>
              </button>
            )}

            {/* Counter */}
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
              {filteredExpenses.length} مصروف
            </span>

            {/* Reset Button */}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/50 px-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-400"
                title="إعادة تعيين الفلاتر"
              >
                <RotateCcw size={12} />
                <span>مسح</span>
              </button>
            )}
          </div>
        </div>

        {/* Custom Date Range Row */}
        {datePreset === 'custom' && (
          <div className="border-[var(--app-border)]/60 flex flex-wrap items-center gap-2 border-t pt-2">
            <div className="flex items-center gap-1.5">
              <label className="text-xs font-bold text-[var(--app-text-secondary)]">
                من تاريخ:
              </label>
              <input
                type="date"
                value={dateFrom || ''}
                onChange={e => {
                  setDateFrom(e.target.value);
                }}
                className="h-8 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-xs font-bold text-[var(--app-text)]"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-xs font-bold text-[var(--app-text-secondary)]">
                إلى تاريخ:
              </label>
              <input
                type="date"
                value={dateTo || ''}
                onChange={e => {
                  setDateTo(e.target.value);
                }}
                className="h-8 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-xs font-bold text-[var(--app-text)]"
              />
            </div>
          </div>
        )}
      </div>

      <CollapsibleSection
        storageKey="expenses:charts"
        isOpen={isChartsOpen}
        onToggle={toggleCharts}
        title="الرسوم البيانية وملخص توزيع المصاريف"
        iconClassName="text-blue-600 dark:text-blue-400"
      >
        <div className="animate-in fade-in grid grid-cols-1 gap-2 duration-500 sm:grid-cols-2 md:gap-6">
          <Card className="p-2.5 md:p-6">
            <h3 className="mb-2 flex items-center gap-2 text-xs font-bold text-gray-700 dark:text-slate-300 md:mb-6 md:text-sm">
              توزيع المصاريف حسب الفئة
            </h3>
            <ExpenseBreakdownChart data={breakdownData} />
          </Card>
          <Card className="p-2.5 md:p-6">
            <div className="mb-2 flex items-center justify-between md:mb-6">
              <h3 className="text-xs font-bold text-gray-700 dark:text-slate-300 md:text-sm">ملخص مالي</h3>
              {onOpenLedger && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenLedger();
                  }}
                  className="flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline dark:text-blue-400"
                >
                  <span>كشف الحسابات التفصيلي</span>
                  <BookOpen size={11} />
                </button>
              )}
            </div>
            <div className="space-y-1.5 md:space-y-4">
              {breakdownData.map(item => {
                const matchedCat = categories.find(c => c.name === item.name);
                return (
                  <div
                    key={item.name}
                    className="flex items-center justify-between rounded-xl bg-gray-50 p-2 dark:bg-slate-800/50 md:rounded-2xl md:p-3"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: item.color }}
                      ></div>
                      <span className="text-xs font-bold">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span dir="ltr" className="font-mono text-xs font-bold">
                        {formatCurrency(item.value)}
                      </span>
                      {onOpenLedger && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenLedger(matchedCat?.id);
                          }}
                          className="shadow-2xs rounded-lg border border-[var(--app-border)] bg-white px-2 py-1 text-[10px] font-bold text-blue-600 hover:bg-blue-50 dark:bg-slate-700 dark:text-blue-300 dark:hover:bg-slate-600"
                          title="عرض كشف حساب هذا البند"
                        >
                          كشف الحساب
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </CollapsibleSection>

      <div className="animate-in fade-in slide-in-from-bottom-2">
        <ExpenseTable
          expenses={filteredExpenses}
          isLoading={isLoading}
          onDelete={onDelete}
          {...(onOpenLedger ? { onViewLedger: onOpenLedger } : {})}
        />
      </div>
    </div>
  );
};

export default ExpensesListView;
