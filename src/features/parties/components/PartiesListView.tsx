/* eslint-disable max-lines-per-function, complexity */
import React, { useState, useMemo, useEffect } from 'react';
import { Search, Filter, X, Coins, AlertTriangle, LayoutGrid, Table2, ArrowUpDown } from 'lucide-react';
import type { Party, PartyCurrencyFilter, PartyType, PartyStats } from '../types';
import type { Column } from '../../../ui/common/ExcelTable';
import PartiesStats from './PartiesStats';
import PartiesCardsView from './PartiesCardsView';
import ExcelTable from '../../../ui/common/ExcelTable';
import { CollapsibleSection, useCollapsibleState } from '../../../ui/common/CollapsibleSection';
import { cn } from '../../../core/utils';
import { useAccompanyingInfoStore } from '../../accompanying-info';
import {
  calculatePartyStats,
  classifyPartyBalance,
  filterPartiesStrict,
  getPartyCurrencyBalance,
  hasMultipleActiveCurrencies,
  PARTY_BALANCE_EPSILON,
  sortParties,
  type PartyListStatusFilter,
  type PartyRoleFilter,
  type PartySortOption,
} from '../services/partyStatementService';

type PartyDisplayMode = 'table' | 'cards';

const getDisplayModeStorageKey = (partyType: PartyType): string =>
  `alndari:parties:display-mode:${partyType}`;

const readStoredDisplayMode = (partyType: PartyType): PartyDisplayMode => {
  try {
    if (typeof window === 'undefined') return 'table';
    const raw = window.localStorage.getItem(getDisplayModeStorageKey(partyType));
    return raw === 'cards' ? 'cards' : 'table';
  } catch {
    return 'table';
  }
};

interface PartiesListViewProps {
  partyType: PartyType;
  parties?: Party[];
  isLoading: boolean;
  stats?: PartyStats;
  columns: Array<Column<Party>>;
  onEdit: (party: Party) => void;
  onDelete?: (partyId: string) => void;
  onOpenTimeline?: (party: Party) => void;
  onViewStatement?: (party: Party, currencyCode?: string) => void;
  currencyFilter?: PartyCurrencyFilter;
  onCurrencyFilterChange?: (currency: PartyCurrencyFilter) => void;
  searchTerm?: string;
  onSearchChange?: (value: string) => void;
}

export const PartiesListView: React.FC<PartiesListViewProps> = ({
  partyType,
  parties = [],
  isLoading,
  stats,
  columns,
  onEdit,
  onDelete,
  onOpenTimeline,
  onViewStatement,
  currencyFilter: controlledCurrencyFilter,
  onCurrencyFilterChange,
  searchTerm = '',
  onSearchChange,
}) => {
  const [activeFilter, setActiveFilter] = useState<PartyListStatusFilter>('all');
  const [internalCurrencyFilter, setInternalCurrencyFilter] =
    useState<PartyCurrencyFilter>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<PartyRoleFilter>('all');
  const [sortBy, setSortBy] = useState<PartySortOption>('name_asc');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [displayMode, setDisplayMode] = useState<PartyDisplayMode>(() =>
    readStoredDisplayMode(partyType)
  );

  useEffect(() => {
    setDisplayMode(readStoredDisplayMode(partyType));
  }, [partyType]);

  const handleDisplayModeChange = (mode: PartyDisplayMode) => {
    setDisplayMode(mode);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(getDisplayModeStorageKey(partyType), mode);
      }
    } catch {
      // Ignore storage quota/privacy mode errors
    }
  };

  const currencyFilter = controlledCurrencyFilter ?? internalCurrencyFilter;
  const setCurrencyFilter = onCurrencyFilterChange ?? setInternalCurrencyFilter;

  const bothCount = useMemo(
    () => parties.filter(p => p.type === 'both').length,
    [parties]
  );

  // Extract unique categories from parties
  const categories = useMemo(() => {
    const set = new Set<string>();
    parties.forEach(p => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort();
  }, [parties]);

  // Strict per-currency counts (always computed on full list so tabs show exact coverage)
  const currencyTabCounts = useMemo(() => {
    let sar = 0;
    let yer = 0;
    let mixed = 0;
    for (const p of parties) {
      if (Math.abs(getPartyCurrencyBalance(p, 'SAR')) > PARTY_BALANCE_EPSILON) sar += 1;
      if (Math.abs(getPartyCurrencyBalance(p, 'YER')) > PARTY_BALANCE_EPSILON) yer += 1;
      if (hasMultipleActiveCurrencies(p)) mixed += 1;
    }
    return { all: parties.length, sar, yer, mixed };
  }, [parties]);

  // Scope parties by currency + category + role first so status chip counts reflect active filters!
  const currencyScopedParties = useMemo(() => {
    return filterPartiesStrict({
      parties,
      currencyFilter,
      statusFilter: 'all',
      selectedCategory,
      roleFilter,
      partyType,
    });
  }, [parties, currencyFilter, selectedCategory, roleFilter, partyType]);

  // Final filtered parties
  const filteredParties = useMemo(() => {
    return filterPartiesStrict({
      parties,
      currencyFilter,
      statusFilter: activeFilter,
      selectedCategory,
      roleFilter,
      partyType,
    });
  }, [parties, currencyFilter, activeFilter, selectedCategory, roleFilter, partyType]);

  const sortedParties = useMemo(
    () => sortParties(filteredParties, sortBy, currencyFilter),
    [filteredParties, sortBy, currencyFilter]
  );

  // Status chip counts strictly scoped to active currency
  const counts = useMemo(() => {
    let debtors = 0;
    let creditors = 0;
    let mixed = 0;
    let settled = 0;
    let active = 0;
    let blocked = 0;

    for (const p of currencyScopedParties) {
      if ((p.status ?? 'active') === 'active') active += 1;
      else if (p.status === 'blocked') blocked += 1;

      const cls = classifyPartyBalance(p);
      if (cls === 'mixed_currency') mixed += 1;

      if (currencyFilter === 'SAR' || currencyFilter === 'YER') {
        const curBal = getPartyCurrencyBalance(p, currencyFilter);
        if (curBal > PARTY_BALANCE_EPSILON) debtors += 1;
        else if (curBal < -PARTY_BALANCE_EPSILON) creditors += 1;
        else settled += 1;
      } else {
        if (cls === 'debtor') debtors += 1;
        else if (cls === 'creditor') creditors += 1;
        else if (cls === 'settled') settled += 1;
      }
    }

    return {
      all: currencyScopedParties.length,
      debtors,
      creditors,
      mixed,
      settled,
      active,
      blocked,
    };
  }, [currencyScopedParties, currencyFilter]);

  const currencyTabs: Array<{
    id: PartyCurrencyFilter;
    label: string;
    count: number;
    tone: string;
  }> = [
    { id: 'ALL', label: 'جميع العملات', count: currencyTabCounts.all, tone: 'blue' },
    { id: 'SAR', label: 'ريال سعودي (SAR)', count: currencyTabCounts.sar, tone: 'emerald' },
    { id: 'YER', label: 'ريال يمني (YER)', count: currencyTabCounts.yer, tone: 'amber' },
    { id: 'MIXED', label: 'عملات متعددة (SAR + YER)', count: currencyTabCounts.mixed, tone: 'indigo' },
  ];

  const chips: Array<{ id: PartyListStatusFilter; label: string; count: number; color?: string }> = [
    { id: 'all', label: 'الكل', count: counts.all },
    {
      id: 'debtors',
      label:
        currencyFilter === 'SAR' || currencyFilter === 'YER'
          ? `عليهم مديونية (${currencyFilter})`
          : partyType === 'customer'
            ? 'عليهم مديونية'
            : 'مدينون لنا',
      count: counts.debtors,
      color: 'emerald',
    },
    {
      id: 'creditors',
      label:
        currencyFilter === 'SAR' || currencyFilter === 'YER'
          ? `لهم أرصدة دائنة (${currencyFilter})`
          : partyType === 'customer'
            ? 'لهم أرصدة دائنة'
            : 'مستحق للمورد',
      count: counts.creditors,
      color: 'amber',
    },
    ...(counts.mixed > 0
      ? [{ id: 'mixed' as const, label: 'متعاكس العملات', count: counts.mixed, color: 'amber' }]
      : []),
    { id: 'settled', label: 'رصيد مسوّى', count: counts.settled },
    { id: 'active', label: 'نشط', count: counts.active },
    { id: 'blocked', label: 'محظور', count: counts.blocked, color: 'rose' },
  ];

  const isFiltered =
    activeFilter !== 'all' ||
    currencyFilter !== 'ALL' ||
    selectedCategory !== 'all' ||
    roleFilter !== 'all';

  const [isStatsOpen, toggleStats] = useCollapsibleState(`parties:stats:${partyType}`);

  const effectiveStats: PartyStats = useMemo(() => {
    if (!isStatsOpen) return calculatePartyStats([], partyType);
    if (!isFiltered && stats && stats.totalCount > 0) return stats;
    return calculatePartyStats(filteredParties, partyType);
  }, [isStatsOpen, isFiltered, stats, filteredParties, partyType]);

  const handleResetAll = () => {
    setActiveFilter('all');
    setCurrencyFilter('ALL');
    setSelectedCategory('all');
    setRoleFilter('all');
    setSortBy('name_asc');
  };

  return (
    <div className="animate-in fade-in space-y-1.5 duration-500">
      {onSearchChange && (
        <div data-testid="parties-search-box" className="space-y-1">
          <div className="relative">
            <Search
              size={18}
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              inputMode="search"
              enterKeyHint="search"
              value={searchTerm}
              onChange={e => onSearchChange(e.target.value)}
              placeholder={
                partyType === 'supplier'
                  ? 'ابحث عن مورد بالاسم أو الهاتف أو الفئة...'
                  : 'ابحث عن عميل بالاسم أو الهاتف أو الفئة...'
              }
              className="h-9 w-full rounded-xl border border-slate-200 bg-white pe-10 ps-10 text-xs font-bold text-slate-800 shadow-2xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:text-sm"
            />
            {searchTerm !== '' && (
              <button
                type="button"
                aria-label="مسح البحث"
                onClick={() => onSearchChange('')}
                className="absolute left-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500"
              >
                <X size={15} />
              </button>
            )}
          </div>
          {searchTerm.trim() !== '' && !isLoading && (
            <p className="px-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {parties.length > 0
                ? `نتائج البحث: ${parties.length}`
                : 'لا توجد نتائج مطابقة للبحث'}
            </p>
          )}
        </div>
      )}
      <CollapsibleSection
        storageKey={`parties:stats:${partyType}`}
        isOpen={isStatsOpen}
        onToggle={toggleStats}
        title={
          partyType === 'supplier'
            ? 'البطاقات وإحصائيات الموردين'
            : partyType === 'employee'
              ? 'البطاقات وإحصائيات الموظفين'
              : 'البطاقات وإحصائيات العملاء'
        }
        iconClassName={
          partyType === 'supplier'
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-emerald-600 dark:text-emerald-400'
        }
      >
        <PartiesStats
          stats={effectiveStats}
          type={partyType}
          activeFilter={activeFilter}
          onFilterChange={setActiveFilter}
          activeCurrencyFilter={currencyFilter}
          onCurrencyFilterChange={setCurrencyFilter}
          isFiltered={isFiltered}
          onResetFilters={handleResetAll}
          showFilterControls={false}
        />
      </CollapsibleSection>

      {/* Unified Compact Currency Tabs + Collapsible Filters + View Switcher */}
      <div
        data-testid="parties-currency-filter-bar"
        className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white px-2 py-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {/* Mobile quick selects */}
          <select
            aria-label="فصل حسب العملة"
            value={currencyFilter}
            onChange={e => { setCurrencyFilter(e.target.value as typeof currencyFilter); }}
            className="h-8 w-[calc(50%-3px)] rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 sm:hidden"
          >
            {currencyTabs.map(tab => (
              <option key={tab.id} value={tab.id}>
                {tab.id === 'ALL' ? 'كل العملات' : tab.id === 'MIXED' ? 'SAR+YER' : tab.id} ({tab.count})
              </option>
            ))}
          </select>
          <select
            aria-label="تصفية الحالة"
            value={activeFilter}
            onChange={e => { setActiveFilter(e.target.value as PartyListStatusFilter); }}
            className="h-8 w-[calc(50%-3px)] rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 sm:hidden"
          >
            {chips.map(chip => (
              <option key={chip.id} value={chip.id}>
                {chip.label} ({chip.count})
              </option>
            ))}
          </select>

          {/* Desktop currency tabs */}
          <div className="no-scrollbar hidden flex-nowrap items-center gap-1 overflow-x-auto sm:flex">
            <Coins size={12} className="shrink-0 text-amber-500" />
            {currencyTabs.map(tab => {
              const isSelected = currencyFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCurrencyFilter(tab.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-bold transition-all',
                    isSelected
                      ? tab.id === 'YER'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : tab.id === 'SAR'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : tab.id === 'MIXED'
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'bg-blue-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      'rounded-full px-1 py-0.2 font-mono text-[10px]',
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right controls: Collapsible Filters + Reset + View Switcher */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowAdvancedFilters(prev => !prev)}
              aria-expanded={showAdvancedFilters}
              className={cn(
                'inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold transition-colors',
                showAdvancedFilters || activeFilter !== 'all' || selectedCategory !== 'all' || roleFilter !== 'all'
                  ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              )}
            >
              <Filter size={12} />
              <span>تصفية وفرز</span>
            </button>

            {isFiltered && (
              <button
                type="button"
                onClick={handleResetAll}
                className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                title="إلغاء التصفية"
              >
                <X size={12} />
                <span className="hidden sm:inline">مسح</span>
              </button>
            )}

            <div
              data-testid="parties-view-mode-switcher"
              role="group"
              aria-label="طريقة عرض السجلات"
              className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
            >
              <button
                type="button"
                aria-pressed={displayMode === 'table'}
                onClick={() => handleDisplayModeChange('table')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition-all',
                  displayMode === 'table'
                    ? 'bg-white text-blue-600 shadow-2xs dark:bg-slate-700 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-300'
                )}
                title="عرض كجدول تفصيلي"
              >
                <Table2 size={12} />
                <span>جدول</span>
              </button>
              <button
                type="button"
                aria-pressed={displayMode === 'cards'}
                onClick={() => handleDisplayModeChange('cards')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition-all',
                  displayMode === 'cards'
                    ? 'bg-white text-blue-600 shadow-2xs dark:bg-slate-700 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-300'
                )}
                title="عرض كبطاقات (3 بطائق في الصف)"
              >
                <LayoutGrid size={12} />
                <span>بطائق</span>
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Status, Role, Category & Sort Drawer */}
        {showAdvancedFilters && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200/80 pt-1.5 dark:border-slate-700">
            <div className="flex flex-wrap items-center gap-1">
              {chips.map(chip => {
                const isSelected = activeFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setActiveFilter(chip.id);
                    }}
                    className={cn(
                      'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-bold transition-all',
                      isSelected
                        ? chip.id === 'mixed'
                          ? 'bg-amber-600 text-white shadow-sm'
                          : 'bg-blue-600 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    )}
                  >
                    {chip.id === 'mixed' && <AlertTriangle size={11} />}
                    <span>{chip.label}</span>
                    <span
                      className={cn(
                        'py-0.2 rounded-full px-1 font-mono text-[10px]',
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      )}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(partyType === 'customer' || partyType === 'supplier') && bothCount > 0 && (
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setRoleFilter(prev => (prev === 'only' ? 'all' : 'only'));
                    }}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors',
                      roleFilter === 'only'
                        ? 'bg-white text-blue-600 shadow-2xs dark:bg-slate-700 dark:text-blue-400'
                        : 'text-slate-600 hover:text-slate-800 dark:text-slate-300'
                    )}
                  >
                    {partyType === 'customer' ? 'عملاء فقط' : 'موردون فقط'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRoleFilter(prev => (prev === 'both' ? 'all' : 'both'));
                    }}
                    className={cn(
                      'flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors',
                      roleFilter === 'both'
                        ? 'bg-violet-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-800 dark:text-slate-300'
                    )}
                  >
                    <span>عميل ومورد</span>
                    <span className="font-mono text-[10px] opacity-80">({bothCount})</span>
                  </button>
                </div>
              )}

              {categories.length > 0 && (
                <select
                  value={selectedCategory}
                  onChange={e => {
                    setSelectedCategory(e.target.value);
                  }}
                  className="min-w-0 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">جميع الفئات</option>
                  {categories.map(cat => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center gap-1">
                <ArrowUpDown size={12} className="text-slate-400" />
                <select
                  aria-label="ترتيب القائمة"
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value as PartySortOption)}
                  className="min-w-0 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="name_asc">الاسم (أ-ي)</option>
                  <option value="debt_desc">الأعلى مديونية</option>
                  <option value="credit_desc">الأعلى دائنية</option>
                  <option value="activity_desc">الأحدث نشاطاً</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {displayMode === 'cards' ? (
        <PartiesCardsView
          partyType={partyType}
          parties={sortedParties}
          isLoading={isLoading}
          currencyFilter={currencyFilter}
          isFiltered={isFiltered}
          onResetFilters={handleResetAll}
          onEdit={onEdit}
          {...(onDelete ? { onDelete } : {})}
          {...(onOpenTimeline ? { onOpenTimeline } : {})}
          {...(onViewStatement ? { onViewStatement } : {})}
        />
      ) : (
        <div className="flex min-h-[300px] flex-1 flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-[var(--app-surface)] shadow-sm dark:border-slate-800 md:min-h-[480px]">
          <ExcelTable
            columns={columns}
            data={sortedParties}
            colorTheme={partyType === 'customer' ? 'blue' : 'indigo'}
            isRTL={true}
            showSearch={false}
            isLoading={isLoading}
            pageSize={25}
            resizeStorageKey={`parties-table-${partyType}`}
            emptyMessage={
              partyType === 'customer'
                ? 'لا يوجد عملاء مطابقون للبحث أو الفلاتر الحالية'
                : partyType === 'supplier'
                  ? 'لا يوجد موردون مطابقون للبحث أو الفلاتر الحالية'
                  : 'لا توجد بيانات مطابقة'
            }
            onRowClick={row => {
              const store = useAccompanyingInfoStore.getState();
              if (store.isOpen) {
                store.setTarget({
                  type: partyType === 'supplier' ? 'supplier' : 'customer',
                  id: row.id,
                  title: row.name,
                });
              }
            }}
            onRowDoubleClick={row => {
              onEdit(row);
            }}
          />
        </div>
      )}
    </div>
  );
};
/* eslint-enable max-lines-per-function, complexity */

export default PartiesListView;
