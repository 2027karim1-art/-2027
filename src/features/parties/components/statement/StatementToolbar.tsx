/* eslint-disable max-lines-per-function, @typescript-eslint/no-confusing-void-expression */
import React from 'react';
import {
  Search,
  CheckCircle2,
  Clock,
  Layers,
  Filter,
  CreditCard,
  Banknote,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ListFilter,
  X,
  ArrowLeftRight,
} from 'lucide-react';
import { cn, formatCurrency } from '../../../../core/utils';
import type { PartyCurrencyBalance, PartyType } from '../../types';
import type { StatementSettlementFilter } from '../../hooks/useStatementController';

interface StatementToolbarProps {
  partyType?: PartyType;
  selectedCurrency: string;
  setSelectedCurrency: (curr: string) => void;
  availableCurrencies: string[];
  currencyBalances?: PartyCurrencyBalance[] | undefined;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  settlementFilter: StatementSettlementFilter;
  setSettlementFilter: (filter: StatementSettlementFilter) => void;
  settlementStats: {
    totalCount: number;
    unsettledCount: number;
    fullySettledCount: number;
    partiallySettledCount: number;
    creditCount: number;
    cashCount: number;
  };
  displayMode?: 'standard' | 'excel';
  onDisplayModeChange?: (mode: 'standard' | 'excel') => void;
  hideEditReversals?: boolean;
  onToggleHideEditReversals?: () => void;
  hiddenReversalsCount?: number;
  onOpenTransferDebt?: () => void;
}

const resolveBalanceDirLabel = (isSupplier: boolean, balance: number | undefined): string => {
  const isPositive = balance !== undefined && balance > 0;
  if (isSupplier) return isPositive ? 'له' : 'عليه';
  return isPositive ? 'عليه' : 'له';
};

export const StatementToolbar: React.FC<StatementToolbarProps> = ({
  partyType = 'customer',
  selectedCurrency,
  setSelectedCurrency,
  availableCurrencies,
  currencyBalances,
  searchQuery,
  setSearchQuery,
  settlementFilter,
  setSettlementFilter,
  settlementStats,
  displayMode,
  onDisplayModeChange,
  hideEditReversals = true,
  onToggleHideEditReversals,
  hiddenReversalsCount = 0,
  onOpenTransferDebt,
}) => {
  const isSupplier = partyType === 'supplier';
  const [isFiltersOpen, setIsFiltersOpen] = React.useState(false);
  const toolbarRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!isFiltersOpen) return;
    const onOutside = (e: MouseEvent): void => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setIsFiltersOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setIsFiltersOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [isFiltersOpen]);

  const balanceMap = React.useMemo(() => {
    const map = new Map<string, number>();
    (currencyBalances ?? []).forEach(b => {
      const code = (b.currency || 'SAR').toUpperCase();
      map.set(code, (map.get(code) ?? 0) + b.balance);
    });
    return map;
  }, [currencyBalances]);

  const filterChips: ReadonlyArray<{
    id: StatementSettlementFilter;
    label: string;
    count: number;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    activeClass: string;
    title: string;
  }> = [
    {
      id: 'all',
      label: 'الكل',
      count: settlementStats.totalCount,
      icon: Layers,
      activeClass: 'bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-900',
      title: 'عرض جميع الحركات بلا استثناء للتدقيق والمراجعة التاريخية الكاملة',
    },
    {
      id: 'unsettled',
      label: 'المتبقي وغير المسدد',
      count: settlementStats.unsettledCount,
      icon: Clock,
      activeClass: 'bg-indigo-600 text-white shadow-sm ring-1 ring-indigo-400/70',
      title: 'عرض المعاملات النشطة وغير المسددة فقط مع إخفاء الفواتير المسددة بالكامل',
    },
    {
      id: 'partially_settled',
      label: 'جزئي',
      count: settlementStats.partiallySettledCount,
      icon: Clock,
      activeClass: 'bg-amber-600 text-white shadow-sm ring-1 ring-amber-400/70',
      title: 'عرض الفواتير المسددة جزئياً والتي لا يزال عليها جزء متبقي',
    },
    {
      id: 'fully_settled',
      label: 'مسدد كلياً',
      count: settlementStats.fullySettledCount,
      icon: CheckCircle2,
      activeClass: 'bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-400/70',
      title: 'عرض الفواتير المسددة كلياً بالكامل (خالصة)',
    },
    {
      id: 'credit',
      label: 'آجل',
      count: settlementStats.creditCount,
      icon: CreditCard,
      activeClass: 'bg-rose-600 text-white shadow-sm ring-1 ring-rose-400/70',
      title: 'عرض معاملات وفواتير الآجل فقط',
    },
    {
      id: 'cash',
      label: 'نقدي',
      count: settlementStats.cashCount,
      icon: Banknote,
      activeClass: 'bg-teal-600 text-white shadow-sm ring-1 ring-teal-400/70',
      title: 'عرض المعاملات والفواتير النقدية فقط',
    },
  ];

  const activeFilterObj = filterChips.find(c => c.id === settlementFilter);
  const hasNonDefaultFilter = settlementFilter !== 'all';

  return (
    <div ref={toolbarRef} className="no-print relative z-20 shrink-0">
      <div className="rounded border border-[#A9A9A9] bg-[#F5F5F5] px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-1.5">
          {/* Left cluster: Only Currency Pills (compact & essential) */}
          <div className="no-scrollbar flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSelectedCurrency('ALL')}
              className={cn(
                'shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-bold transition-colors',
                selectedCurrency === 'ALL'
                  ? 'border-[#000080] bg-[#B4D4E9] text-[#000080] dark:border-sky-500 dark:bg-sky-700 dark:text-white'
                  : 'border-[#A9A9A9] bg-white text-[#000080] hover:bg-[#FAEBD7]/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              )}
            >
              العملات
            </button>
            {availableCurrencies.map(curr => {
              const bal = balanceMap.get(curr.toUpperCase());
              const hasBal = typeof bal === 'number' && Math.abs(bal) > 0.01;
              const isActive = selectedCurrency === curr;
              const balanceDirLabel = resolveBalanceDirLabel(isSupplier, bal);

              return (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setSelectedCurrency(curr)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-bold transition-colors',
                    isActive
                      ? 'border-[#000080] bg-[#B4D4E9] text-[#000080] dark:border-sky-500 dark:bg-sky-700 dark:text-white'
                      : 'border-[#A9A9A9] bg-white text-[#000080] hover:bg-[#FAEBD7]/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  )}
                >
                  <span className="font-mono font-bold">{curr}</span>
                  {hasBal && (
                    <span
                      dir="ltr"
                      className={cn(
                        'font-mono text-[10.5px] font-bold',
                        isSupplier
                          ? (bal > 0 ? 'text-[#800000] dark:text-rose-300' : 'text-[#00008B] dark:text-sky-300')
                          : (bal > 0 ? 'text-[#800000] dark:text-rose-300' : 'text-[#00008B] dark:text-sky-300')
                      )}
                    >
                      {formatCurrency(Math.abs(bal), curr)} {balanceDirLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right cluster: Compact Search + Single Collapsible Filters Dropdown */}
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="relative w-36 sm:w-44">
              <Search
                size={12}
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[#000080]/60 dark:text-slate-400"
              />
              <input
                type="text"
                placeholder="بحث برقم أو بيان..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full rounded border border-[#A9A9A9] bg-white py-0.5 pl-5 pr-6 text-[11px] font-bold text-black focus:border-[#000080] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:text-rose-600"
                  title="مسح البحث"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {onOpenTransferDebt && (
              <button
                type="button"
                onClick={onOpenTransferDebt}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-indigo-400 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-800 transition-colors hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                title="تحويل دين أو رصيد من هذا الطرف إلى طرف آخر بقيد تسوية متوازن"
              >
                <ArrowLeftRight size={11} />
                <span>تحويل دين</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsFiltersOpen(prev => !prev)}
              aria-expanded={isFiltersOpen}
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-bold transition-colors',
                isFiltersOpen || hasNonDefaultFilter
                  ? 'border-[#000080] bg-[#B4D4E9] text-[#000080] dark:border-sky-500 dark:bg-sky-700 dark:text-white'
                  : 'border-[#A9A9A9] bg-white text-[#000080] hover:bg-[#FAEBD7]/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              )}
              title="إظهار أو إخفاء فلاتر الكشف ونمط العرض"
            >
              <Filter size={11} />
              <span>
                {hasNonDefaultFilter && activeFilterObj
                  ? `فلتر: ${activeFilterObj.label}`
                  : 'فلاتر'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Filters & View Mode Popover (Hidden by default to save screen space) */}
      {isFiltersOpen && (
        <div className="absolute left-0 top-full z-40 mt-1 flex w-full max-w-[540px] flex-col gap-2 rounded-lg border border-[#A9A9A9] bg-white p-2.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterChips.map(chip => {
              const Icon = chip.icon;
              const active = settlementFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setSettlementFilter(chip.id);
                  }}
                  title={chip.title}
                  className={cn(
                    'inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-bold transition-colors',
                    active
                      ? chip.activeClass
                      : 'border-[#A9A9A9] bg-[#FFFAF0] text-black hover:bg-[#FAEBD7]/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  )}
                >
                  <Icon size={11} />
                  <span>{chip.label}</span>
                  <span
                    className={cn(
                      'rounded px-1 py-0.5 font-mono text-[10px] leading-none',
                      active
                        ? 'bg-black/20 text-white'
                        : 'bg-white text-black dark:bg-slate-700 dark:text-slate-100'
                    )}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 dark:border-slate-700">
            <div className="flex flex-wrap items-center gap-1.5">
              {hiddenReversalsCount > 0 && onToggleHideEditReversals && (
                <button
                  type="button"
                  onClick={onToggleHideEditReversals}
                  className={cn(
                    'inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-bold',
                    hideEditReversals
                      ? 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
                      : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                  )}
                >
                  {hideEditReversals ? <EyeOff size={11} /> : <Eye size={11} />}
                  <span>
                    {hideEditReversals
                      ? `إظهار قيود التعديل (${hiddenReversalsCount})`
                      : `إخفاء قيود التعديل (${hiddenReversalsCount})`}
                  </span>
                </button>
              )}
            </div>

            {displayMode && onDisplayModeChange && (
              <div className="inline-flex items-center gap-1 rounded border border-[#A9A9A9] bg-[#F5F5F5] p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => onDisplayModeChange('excel')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold',
                    displayMode === 'excel'
                      ? 'bg-[#B4D4E9] text-[#000080] dark:bg-sky-700 dark:text-white'
                      : 'text-black hover:bg-white dark:text-slate-300'
                  )}
                >
                  <FileSpreadsheet size={11} />
                  <span>إكسل</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDisplayModeChange('standard')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold',
                    displayMode === 'standard'
                      ? 'bg-[#B4D4E9] text-[#000080] dark:bg-sky-700 dark:text-white'
                      : 'text-black hover:bg-white dark:text-slate-300'
                  )}
                >
                  <ListFilter size={11} />
                  <span>كلاسيكي</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
