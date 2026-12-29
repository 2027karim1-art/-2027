/* eslint-disable complexity, max-lines-per-function, @typescript-eslint/explicit-function-return-type, @typescript-eslint/strict-boolean-expressions, @typescript-eslint/prefer-nullish-coalescing */
import { useEffect, useId, useRef, useState, type FC } from 'react';
import { Calendar, ChevronDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { DatePreset } from '../../../core/types/invoiceSearch';
import { getDateRangeForPreset } from '../../../core/utils/dateUtils';
import type { BondSortBy, BondSortOrder } from '../hooks/useBondsFilter';

export const BOND_DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: 'today', label: 'اليوم' },
  { id: 'this_week', label: 'آخر 7 أيام' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'this_year', label: 'الفترة الحالية' },
  { id: 'all', label: 'الكل' },
];

interface BondsToolbarProps {
  datePreset: DatePreset;
  setDatePreset: (preset: DatePreset) => void;
  dateFrom: string | undefined;
  setDateFrom: (date?: string) => void;
  dateTo: string | undefined;
  setDateTo: (date?: string) => void;
  currencyFilter: string;
  setCurrencyFilter: (currency: string) => void;
  sortBy: BondSortBy;
  setSortBy: (sortBy: BondSortBy) => void;
  sortOrder: BondSortOrder;
  setSortOrder: (order: BondSortOrder) => void;
  displayedCount: number;
  totalServerCount?: number;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

export const BondsToolbar: FC<BondsToolbarProps> = ({
  datePreset,
  setDatePreset,
  dateFrom,
  setDateFrom,
  dateTo,
  setDateTo,
  currencyFilter,
  setCurrencyFilter,
  sortBy,
  setSortBy,
  sortOrder,
  setSortOrder,
  displayedCount,
  totalServerCount,
  hasActiveFilters,
  onResetFilters,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const fromId = useId();
  const toId = useId();

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsMobileMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [isMobileMenuOpen]);

  const advancedCount =
    (currencyFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'date' || sortOrder !== 'desc' ? 1 : 0) +
    (datePreset === 'custom' ? 1 : 0);
  const activePresetLabel =
    BOND_DATE_PRESETS.find(p => p.id === datePreset)?.label || 'فترة مخصصة';

  return (
    <div ref={wrapperRef} className="relative z-30 mb-2 sm:mb-3">
      {/* Mobile Compact Summary Toggle Bar */}
      <div className="flex items-center justify-between gap-1.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-2 py-1.5 shadow-xs md:hidden">
        <button
          type="button"
          onClick={() => {
            setIsMobileMenuOpen(prev => !prev);
          }}
          aria-expanded={isMobileMenuOpen}
          className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-black transition-all active:scale-95 ${
            isMobileMenuOpen
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)]'
          }`}
        >
          <SlidersHorizontal size={12} />
          <span>تصفية السندات</span>
          {advancedCount > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 font-mono text-[10px] font-black text-white">
              {advancedCount}
            </span>
          )}
          <ChevronDown
            size={12}
            className={isMobileMenuOpen ? 'rotate-180 transition-transform' : 'transition-transform'}
          />
        </button>

        <div className="flex items-center gap-1">
          <span className="rounded-md bg-[var(--app-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--app-text-secondary)]">
            {activePresetLabel}
          </span>
          <span className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-extrabold text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
            {totalServerCount && totalServerCount > displayedCount
              ? `${String(displayedCount)}/${String(totalServerCount)}`
              : `${String(displayedCount)} سند`}
          </span>
        </div>
      </div>

      <div
        className={`flex-col gap-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2 shadow-xs sm:p-2.5 md:flex ${
          isMobileMenuOpen
            ? 'max-md:absolute max-md:left-0 max-md:right-0 max-md:top-full max-md:z-40 max-md:mt-1 max-md:flex max-md:border-blue-500/70 max-md:shadow-2xl'
            : 'hidden'
        }`}
      >
        {/* Mobile close header */}
        <div className="flex items-center justify-between border-b border-[var(--app-border)] pb-1 md:hidden">
          <span className="text-[11px] font-black text-[var(--app-text)]">الفترة والفرز</span>
          <button
            type="button"
            onClick={() => {
              setIsMobileMenuOpen(false);
            }}
            className="inline-flex items-center gap-0.5 rounded bg-[var(--app-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--app-text-secondary)]"
          >
            <X size={11} />
            إغلاق
          </button>
        </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* 5 Essential Date Presets */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          <Calendar size={12} className="hidden shrink-0 text-[var(--app-text-secondary)] sm:block" />
          {BOND_DATE_PRESETS.map(preset => {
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

        {/* Advanced Filter Toggle, Count & Reset */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowAdvanced(prev => !prev);
            }}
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

          <span className="truncate rounded-full bg-blue-50 px-2 py-1 font-mono text-[11px] font-extrabold text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
            {totalServerCount && totalServerCount > displayedCount
              ? `${String(displayedCount)}/${String(totalServerCount)}`
              : `${String(displayedCount)} سند`}
          </span>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-400"
              title="مسح الفلاتر"
            >
              <RotateCcw size={12} />
              <span className="hidden sm:inline">مسح</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Advanced Filters */}
      {showAdvanced && (
        <div className="border-[var(--app-border)]/70 grid grid-cols-2 gap-2 border-t pt-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            value={currencyFilter}
            onChange={e => {
              setCurrencyFilter(e.target.value);
            }}
            aria-label="تصفية حسب العملة"
            className="focus:outline-hidden h-8 min-w-0 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-xs font-bold text-[var(--app-text)] focus:border-blue-500"
          >
            <option value="all">كل العملات</option>
            <option value="SAR">ر.س (SAR)</option>
            <option value="YER">ر.ي (YER)</option>
            <option value="USD">دولار (USD)</option>
            <option value="OMR">عماني (OMR)</option>
            <option value="CNY">يوان (CNY)</option>
          </select>

          <select
            value={`${sortBy}_${sortOrder}`}
            onChange={e => {
              const [by, order] = e.target.value.split('_');
              setSortBy(by as BondSortBy);
              setSortOrder(order as BondSortOrder);
            }}
            aria-label="ترتيب وفرز السندات"
            className="focus:outline-hidden h-8 min-w-0 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 text-xs font-bold text-[var(--app-text)] focus:border-blue-500"
          >
            <option value="date_desc">الأحدث</option>
            <option value="date_asc">الأقدم</option>
            <option value="amount_desc">الأعلى مبلغاً</option>
            <option value="amount_asc">الأقل مبلغاً</option>
            <option value="number_desc">رقم (تنازلي)</option>
            <option value="number_asc">رقم (تصاعدي)</option>
          </select>

          <div className="col-span-2 flex flex-wrap items-center gap-1.5 sm:col-span-1">
            <label htmlFor={fromId} className="text-[11px] font-bold text-[var(--app-text-secondary)]">
              من:
            </label>
            <input
              id={fromId}
              type="date"
              dir="ltr"
              value={dateFrom || ''}
              onChange={e => {
                setDatePreset('custom');
                setDateFrom(e.target.value);
              }}
              className="h-8 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 font-mono text-xs font-bold text-[var(--app-text)]"
            />
            <label htmlFor={toId} className="text-[11px] font-bold text-[var(--app-text-secondary)]">
              إلى:
            </label>
            <input
              id={toId}
              type="date"
              dir="ltr"
              value={dateTo || ''}
              onChange={e => {
                setDatePreset('custom');
                setDateTo(e.target.value);
              }}
              className="h-8 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 font-mono text-xs font-bold text-[var(--app-text)]"
            />
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
