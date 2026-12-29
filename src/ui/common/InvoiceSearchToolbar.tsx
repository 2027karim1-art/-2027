import React, { useId, useState } from 'react';
import { Search, X, Calendar, RotateCcw, SlidersHorizontal, ChevronDown } from 'lucide-react';
import type { DatePreset } from '@/core/types/invoiceSearch';
import { getDateRangeForPreset } from '@/core/utils/dateUtils';

interface InvoiceSearchToolbarProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  placeholder?: string | undefined;
  datePreset: DatePreset;
  onDatePresetChange: (
    preset: DatePreset,
    range: { from?: string | undefined; to?: string | undefined }
  ) => void;
  dateFrom?: string | undefined;
  onDateFromChange?: ((val: string) => void) | undefined;
  dateTo?: string | undefined;
  onDateToChange?: ((val: string) => void) | undefined;
  statusFilter?: string | undefined;
  onStatusFilterChange?: ((status: string) => void) | undefined;
  paymentMethodFilter?: string | undefined;
  onPaymentMethodFilterChange?: ((method: string) => void) | undefined;
  currencyFilter?: string | undefined;
  onCurrencyFilterChange?: ((curr: string) => void) | undefined;
  sortBy?: string | undefined;
  sortOrder?: 'asc' | 'desc' | undefined;
  onSortChange?: ((by: string, order: 'asc' | 'desc') => void) | undefined;
  totalMatches?: number | undefined;
  totalMatchingCount?: number | undefined;
  limit?: number | undefined;
  onLimitChange?: ((limit: number) => void) | undefined;
  isLoading?: boolean | undefined;
  onResetFilters: () => void;
  scopeLabel?: 'sales' | 'purchases' | undefined;
}

const QUICK_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: 'today', label: 'اليوم' },
  { id: 'this_week', label: 'آخر 7 أيام' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'this_year', label: 'الفترة الحالية' },
  { id: 'all', label: 'الكل' },
];

const SELECT_CLASS =
  'focus:outline-hidden h-8 min-w-0 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-xs font-bold text-[var(--app-text)] focus:border-blue-500';

const countAdvancedFilters = (props: {
  currencyFilter: string;
  paymentMethodFilter: string;
  statusFilter: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  datePreset: DatePreset;
}): number => {
  let count = 0;
  if (props.currencyFilter !== 'all') count += 1;
  if (props.paymentMethodFilter !== 'all') count += 1;
  if (props.statusFilter !== 'all') count += 1;
  if (props.sortBy !== 'date' || props.sortOrder !== 'desc') count += 1;
  if (props.datePreset === 'custom' || props.datePreset === 'last_month' || props.datePreset === 'last_3_months') {
    count += 1;
  }
  return count;
};

const AdvancedFilterDrawer: React.FC<{
  currencyFilter: string;
  onCurrencyFilterChange?: ((curr: string) => void) | undefined;
  paymentMethodFilter: string;
  onPaymentMethodFilterChange?: ((method: string) => void) | undefined;
  statusFilter: string;
  onStatusFilterChange?: ((status: string) => void) | undefined;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  onSortChange?: ((by: string, order: 'asc' | 'desc') => void) | undefined;
  limit?: number | undefined;
  onLimitChange?: ((limit: number) => void) | undefined;
  dateFrom?: string | undefined;
  onDateFromChange?: ((val: string) => void) | undefined;
  dateTo?: string | undefined;
  onDateToChange?: ((val: string) => void) | undefined;
  onPresetClick: (preset: DatePreset) => void;
}> = ({
  currencyFilter,
  onCurrencyFilterChange,
  paymentMethodFilter,
  onPaymentMethodFilterChange,
  statusFilter,
  onStatusFilterChange,
  sortBy,
  sortOrder,
  onSortChange,
  limit,
  onLimitChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  onPresetClick,
}) => {
  const dateFromId = useId();
  const dateToId = useId();
  return (
    <div className="border-[var(--app-border)]/70 grid grid-cols-2 gap-2 border-t pt-2 sm:flex sm:flex-wrap sm:items-center">
      {onCurrencyFilterChange && (
        <select
          value={currencyFilter}
          onChange={e => { onCurrencyFilterChange(e.target.value); }}
          aria-label="تصفية حسب العملة"
          className={SELECT_CLASS}
        >
          <option value="all">كل العملات</option>
          <option value="SAR">ر.س (SAR)</option>
          <option value="YER">ر.ي (YER)</option>
          <option value="USD">دولار (USD)</option>
          <option value="OMR">عماني (OMR)</option>
          <option value="CNY">يوان (CNY)</option>
        </select>
      )}
      {onPaymentMethodFilterChange && (
        <select
          value={paymentMethodFilter}
          onChange={e => { onPaymentMethodFilterChange(e.target.value); }}
          aria-label="تصفية حسب طريقة الدفع"
          className={SELECT_CLASS}
        >
          <option value="all">طريقة الدفع</option>
          <option value="cash">نقدي</option>
          <option value="credit">آجل</option>
        </select>
      )}
      {onStatusFilterChange && (
        <select
          value={statusFilter}
          onChange={e => { onStatusFilterChange(e.target.value); }}
          aria-label="تصفية حسب حالة الفاتورة"
          className={SELECT_CLASS}
        >
          <option value="all">كل الحالات</option>
          <option value="paid">مدفوعة</option>
          <option value="posted">مرحّلة</option>
          <option value="partially_paid">جزئياً</option>
          <option value="draft">مسودة</option>
        </select>
      )}
      {onSortChange && (
        <select
          value={`${sortBy}_${sortOrder}`}
          onChange={e => {
            const [by, order] = e.target.value.split('_');
            if (by) onSortChange(by, (order as 'asc' | 'desc') || 'desc');
          }}
          aria-label="ترتيب وفرز النتائج"
          className={SELECT_CLASS}
        >
          <option value="date_desc">الأحدث</option>
          <option value="date_asc">الأقدم</option>
          <option value="total_desc">الأعلى مبلغاً</option>
          <option value="total_asc">الأقل مبلغاً</option>
          <option value="number_desc">رقم (تنازلي)</option>
          <option value="number_asc">رقم (تصاعدي)</option>
        </select>
      )}
      {onLimitChange && (
        <select
          value={limit ?? 500}
          onChange={e => { onLimitChange(Number(e.target.value)); }}
          aria-label="عدد الفواتير المعروضة"
          className={SELECT_CLASS}
        >
          <option value={50}>50 / صفحة</option>
          <option value={100}>100 / صفحة</option>
          <option value={250}>250 / صفحة</option>
          <option value={500}>500 / صفحة</option>
          <option value={1000}>1,000 / صفحة</option>
        </select>
      )}
      <div className="col-span-2 flex flex-wrap items-center gap-1.5 sm:col-span-1">
        <label htmlFor={dateFromId} className="text-[11px] font-bold text-[var(--app-text-secondary)]">
          من:
        </label>
        <input
          id={dateFromId}
          type="date"
          dir="ltr"
          value={dateFrom ?? ''}
          onChange={e => {
            onPresetClick('custom');
            onDateFromChange?.(e.target.value);
          }}
          className={SELECT_CLASS}
        />
        <label htmlFor={dateToId} className="text-[11px] font-bold text-[var(--app-text-secondary)]">
          إلى:
        </label>
        <input
          id={dateToId}
          type="date"
          dir="ltr"
          value={dateTo ?? ''}
          onChange={e => {
            onPresetClick('custom');
            onDateToChange?.(e.target.value);
          }}
          className={SELECT_CLASS}
        />
      </div>
    </div>
  );
};

export const InvoiceSearchToolbar: React.FC<InvoiceSearchToolbarProps> = ({
  searchTerm,
  onSearchChange,
  placeholder,
  datePreset,
  onDatePresetChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  statusFilter = 'all',
  onStatusFilterChange,
  paymentMethodFilter = 'all',
  onPaymentMethodFilterChange,
  currencyFilter = 'all',
  onCurrencyFilterChange,
  sortBy = 'date',
  sortOrder = 'desc',
  onSortChange,
  totalMatches,
  totalMatchingCount,
  limit,
  onLimitChange,
  isLoading = false,
  onResetFilters,
  scopeLabel = 'sales',
}) => {
  const inputId = useId();
  const [showAdvanced, setShowAdvanced] = useState(false);

  const partyScope = scopeLabel === 'sales' ? 'العميل' : 'المورد';
  const defaultPlaceholder = `بحث برقم الفاتورة، ${partyScope}، اسم القطعة أو رقمها...`;
  const advancedCount = countAdvancedFilters({
    currencyFilter,
    paymentMethodFilter,
    statusFilter,
    sortBy,
    sortOrder,
    datePreset,
  });
  const hasActiveFilters = Boolean(
    searchTerm.trim() !== '' ||
    datePreset !== 'this_year' ||
    advancedCount > 0
  );

  const handlePresetClick = (preset: DatePreset): void => {
    onDatePresetChange(preset, getDateRangeForPreset(preset));
  };

  return (
    <div className="mb-2 flex flex-col gap-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2 shadow-xs md:mb-3 md:p-2.5">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        {/* Search Input */}
        <div className="relative flex-1">
          <label htmlFor={inputId} className="sr-only">
            بحث في الفواتير
          </label>
          <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-2.5 text-[var(--app-text-secondary)]">
            <Search size={14} className={isLoading ? 'animate-spin text-blue-500' : ''} />
          </div>
          <input
            id={inputId}
            type="text"
            value={searchTerm}
            onChange={e => { onSearchChange(e.target.value); }}
            placeholder={placeholder ?? defaultPlaceholder}
            className="focus:outline-hidden h-9 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] pe-8 ps-8 text-xs font-semibold text-[var(--app-text)] placeholder:text-[var(--app-text-secondary)] focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
          {searchTerm !== '' && (
            <button
              type="button"
              onClick={() => { onSearchChange(''); }}
              className="absolute inset-y-0 end-0 flex items-center pe-2.5 text-[var(--app-text-secondary)] hover:text-rose-500"
              title="مسح البحث"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* 5 Essential Date Pills + Advanced Toggle + Count */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 lg:justify-end">
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
            <Calendar size={12} className="hidden shrink-0 text-[var(--app-text-secondary)] sm:block" />
            {QUICK_PRESETS.map(preset => {
              const isActive = datePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => { handlePresetClick(preset.id); }}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all ${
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

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => { setShowAdvanced(prev => !prev); }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                showAdvanced || advancedCount > 0
                  ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                  : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
              }`}
            >
              <SlidersHorizontal size={13} />
              <span>تصفية متقدمة</span>
              {advancedCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 font-mono text-[10px] font-black text-white">
                  {advancedCount}
                </span>
              )}
              <ChevronDown size={12} className={showAdvanced ? 'rotate-180 transition-transform' : 'transition-transform'} />
            </button>

            {typeof totalMatches === 'number' && (
              <span className="whitespace-nowrap rounded-full bg-blue-50 px-2 py-1 font-mono text-[11px] font-extrabold text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                {totalMatchingCount && totalMatchingCount > totalMatches
                  ? `${String(totalMatches)}/${String(totalMatchingCount)}`
                  : `${String(totalMatches)} فاتورة`}
              </span>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-400"
                title="مسح كافة الفلاتر"
              >
                <RotateCcw size={12} />
                <span className="hidden sm:inline">مسح</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {showAdvanced && (
        <AdvancedFilterDrawer
          currencyFilter={currencyFilter}
          onCurrencyFilterChange={onCurrencyFilterChange}
          paymentMethodFilter={paymentMethodFilter}
          onPaymentMethodFilterChange={onPaymentMethodFilterChange}
          statusFilter={statusFilter}
          onStatusFilterChange={onStatusFilterChange}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSortChange={onSortChange}
          limit={limit}
          onLimitChange={onLimitChange}
          dateFrom={dateFrom}
          onDateFromChange={onDateFromChange}
          dateTo={dateTo}
          onDateToChange={onDateToChange}
          onPresetClick={handlePresetClick}
        />
      )}
    </div>
  );
};

export default InvoiceSearchToolbar;
