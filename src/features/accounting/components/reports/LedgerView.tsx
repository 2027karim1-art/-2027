import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowDownUp,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  AlertTriangle,
} from 'lucide-react';
import { useAccounts, useLedger } from '../../hooks/index';
import type { LedgerEntry } from '../../types/index';
import {
  cn,
  formatCurrency,
  formatLocalDate,
  formatNumberDisplay,
  getLocalYearStart,
} from '../../../../core/utils';
import { tafqeet } from '@/core/utils/tafqeet';
import EmptyState from '../../../../ui/base/EmptyState';
import ShareButton from '../../../../ui/common/ShareButton';
import SearchableAccountSelector from '../../../../ui/common/SearchableAccountSelector';
import { useEntityInspectorStore } from '@/features/entity-inspector/store';
import { useFeedbackStore } from '@/features/feedback/store';
import {
  computeLedgerSummary,
  extractLedgerCurrencyBuckets,
  getAccountNatureArabic,
  getLedgerBalanceLabel,
} from '../../utils/ledgerBalance';
import { exportLedgerToExcel } from '../../utils/ledgerExcelExporter';
import {
  formatStatementNumber,
  getCurrencyArabicLabel,
} from '@/features/parties/components/statement/excel/statementExcelHelpers';

interface Props {
  dateRange?: { from: string; to: string } | undefined;
  accountId?: string | null | undefined;
  showAccountSelector?: boolean | undefined;
  showDateControls?: boolean | undefined;
}

type LedgerColKey =
  | 'date'
  | 'entryNumber'
  | 'debit'
  | 'credit'
  | 'balance'
  | 'description'
  | 'party'
  | 'actions';

const COL_ORDER: ReadonlyArray<LedgerColKey> = [
  'date',
  'entryNumber',
  'debit',
  'credit',
  'balance',
  'description',
  'party',
  'actions',
];

const DEFAULT_COL_WIDTHS = new Map<LedgerColKey, number>([
  ['date', 104],
  ['entryNumber', 92],
  ['debit', 118],
  ['credit', 118],
  ['balance', 132],
  ['description', 310],
  ['party', 165],
  ['actions', 62],
]);

const MIN_COL_WIDTHS = new Map<LedgerColKey, number>([
  ['date', 84],
  ['entryNumber', 70],
  ['debit', 84],
  ['credit', 84],
  ['balance', 94],
  ['description', 160],
  ['party', 96],
  ['actions', 48],
]);

const COL_WIDTHS_STORAGE_KEY = 'erp_general_ledger_col_widths_v1';

const readSavedColWidths = (): Map<LedgerColKey, number> => {
  const next = new Map(DEFAULT_COL_WIDTHS);
  try {
    const raw = localStorage.getItem(COL_WIDTHS_STORAGE_KEY);
    if (!raw) return next;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const key of COL_ORDER) {
      const val = Number(parsed[key]);
      const min = MIN_COL_WIDTHS.get(key) ?? 48;
      if (Number.isFinite(val) && val >= min && val <= 900) {
        next.set(key, Math.round(val));
      }
    }
  } catch {
    // ignore storage errors
  }
  return next;
};

const magnitude = (value: number): number => (value < 0 ? -value : value);
const isPositiveAmount = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && value > 0;
const differsByMoreThanCent = (a: number, b: number): boolean => a - b > 0.01 || b - a > 0.01;

const formatLedgerClassicBalance = (balance: number, accountType?: string): string => {
  const formatted = formatStatementNumber(magnitude(balance));
  if (Math.abs(balance) <= 0.005) return '0.00';
  const { label } = getLedgerBalanceLabel(balance, accountType);
  return `${formatted} ${label}`;
};

const resolveInspectableTarget = (
  row: LedgerEntry
): { type: 'invoice' | 'bond'; id: string } | null => {
  const refId = row.reference_id ?? '';
  if (!refId) return null;
  const refType = (row.reference_type ?? '').toLowerCase();
  if (
    refType.includes('invoice') ||
    refType.includes('sale') ||
    refType.includes('purchase') ||
    refType.includes('return')
  ) {
    return { type: 'invoice', id: refId };
  }
  if (
    refType.includes('bond') ||
    refType.includes('payment') ||
    refType.includes('receipt') ||
    refType.includes('voucher') ||
    refType.includes('transfer')
  ) {
    return { type: 'bond', id: refId };
  }
  return null;
};

const LedgerView: React.FC<Props> = ({
  dateRange: externalDateRange,
  accountId,
  showAccountSelector = true,
  showDateControls = !externalDateRange,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlAccountId = searchParams.get('accountId') ?? '';
  const urlFrom = searchParams.get('from') ?? '';
  const urlTo = searchParams.get('to') ?? '';

  const { data: accounts } = useAccounts();
  const { showToast } = useFeedbackStore();
  const [internalAccountId, setInternalAccountId] = useState<string>(urlAccountId);
  const [internalDateRange, setInternalDateRange] = useState<{ from: string; to: string }>(() => ({
    from: urlFrom || getLocalYearStart(),
    to: urlTo || formatLocalDate(),
  }));
  const [selectedCurrency, setSelectedCurrency] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [chronological, setChronological] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [colWidths, setColWidths] = useState<Map<LedgerColKey, number>>(() => readSavedColWidths());
  const activeResizeRef = useRef<{ key: LedgerColKey; startX: number; startW: number } | null>(
    null
  );

  const dateRange = externalDateRange ?? internalDateRange;

  useEffect(() => {
    if (urlAccountId) setInternalAccountId(urlAccountId);
  }, [urlAccountId]);

  useEffect(() => {
    if (externalDateRange) return;
    if (urlFrom || urlTo) {
      setInternalDateRange(prev => ({
        from: urlFrom || prev.from,
        to: urlTo || prev.to,
      }));
    }
  }, [urlFrom, urlTo, externalDateRange]);

  const effectiveAccountId: string =
    accountId !== null && accountId !== undefined && accountId !== ''
      ? accountId
      : internalAccountId;

  useEffect(() => {
    setSelectedCurrency('ALL');
    setSearchTerm('');
  }, [effectiveAccountId]);

  const handleSetDateRange = useCallback(
    (nextRange: { from: string; to: string }) => {
      setInternalDateRange(nextRange);
      if (showDateControls && !externalDateRange) {
        setSearchParams(
          prev => {
            const next = new URLSearchParams(prev);
            if (nextRange.from) next.set('from', nextRange.from);
            else next.delete('from');
            if (nextRange.to) next.set('to', nextRange.to);
            else next.delete('to');
            return next;
          },
          { replace: true }
        );
      }
    },
    [showDateControls, externalDateRange, setSearchParams]
  );

  const handleSelectAccount = useCallback(
    (nextId: string) => {
      setInternalAccountId(nextId);
      if (showAccountSelector && (accountId ?? '') === '') {
        setSearchParams(
          prev => {
            const next = new URLSearchParams(prev);
            if (nextId) next.set('accountId', nextId);
            else next.delete('accountId');
            return next;
          },
          { replace: true }
        );
      }
    },
    [showAccountSelector, accountId, setSearchParams]
  );

  const { data: ledger, isLoading } = useLedger(
    effectiveAccountId || null,
    dateRange.from,
    dateRange.to
  );

  const selectedAccount = accounts?.find(a => a.id === effectiveAccountId);
  const selectedAccountName = selectedAccount?.name ?? '';
  const selectedAccountCode = selectedAccount?.code ?? '';
  const selectedAccountCurrency = (selectedAccount?.currency_code ?? 'SAR').toUpperCase();
  const selectedAccountType = selectedAccount?.type;

  const availableCurrencies = useMemo(
    () => extractLedgerCurrencyBuckets(ledger ?? [], selectedAccountCurrency, selectedAccountType),
    [ledger, selectedAccountCurrency, selectedAccountType]
  );

  const summary = useMemo(
    () =>
      computeLedgerSummary({
        entries: ledger ?? [],
        accountCurrency: selectedAccountCurrency,
        accountType: selectedAccountType,
        selectedCurrency,
        searchTerm,
        chronological,
      }),
    [ledger, selectedAccountCurrency, selectedAccountType, selectedCurrency, searchTerm, chronological]
  );

  // Column Resize (RTL-safe pointer drag)
  const persistColWidths = useCallback((next: Map<LedgerColKey, number>) => {
    try {
      localStorage.setItem(COL_WIDTHS_STORAGE_KEY, JSON.stringify(Object.fromEntries(next)));
    } catch {
      // ignore storage errors
    }
  }, []);

  const startColResize = useCallback(
    (key: LedgerColKey, e: React.PointerEvent<HTMLSpanElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const startW = colWidths.get(key) ?? DEFAULT_COL_WIDTHS.get(key) ?? 90;
      activeResizeRef.current = { key, startX: e.clientX, startW };
      document.body.style.cursor = 'col-resize';

      const onMove = (ev: PointerEvent) => {
        const cur = activeResizeRef.current;
        if (!cur) return;
        const delta = cur.startX - ev.clientX;
        const minW = MIN_COL_WIDTHS.get(cur.key) ?? 48;
        const nextW = Math.max(minW, Math.min(720, Math.round(cur.startW + delta)));
        setColWidths(prev => {
          if (prev.get(cur.key) === nextW) return prev;
          const copy = new Map(prev);
          copy.set(cur.key, nextW);
          return copy;
        });
      };

      const onUp = () => {
        document.body.style.cursor = '';
        activeResizeRef.current = null;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setColWidths(latest => {
          persistColWidths(latest);
          return latest;
        });
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [colWidths, persistColWidths]
  );

  const resetAllWidths = useCallback(() => {
    const defaults = new Map(DEFAULT_COL_WIDTHS);
    setColWidths(defaults);
    try {
      localStorage.removeItem(COL_WIDTHS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const resetSingleWidth = useCallback(
    (key: LedgerColKey) => {
      setColWidths(prev => {
        const copy = new Map(prev);
        copy.set(key, DEFAULT_COL_WIDTHS.get(key) ?? 90);
        persistColWidths(copy);
        return copy;
      });
    },
    [persistColWidths]
  );

  const hasCustomWidths = COL_ORDER.some(
    key => colWidths.get(key) !== DEFAULT_COL_WIDTHS.get(key)
  );
  const totalTableWidth = COL_ORDER.reduce(
    (sum, key) => sum + (colWidths.get(key) ?? DEFAULT_COL_WIDTHS.get(key) ?? 90),
    0
  );

  const gridBorder = 'border border-[#A9A9A9] dark:border-slate-700';
  const activeCurrencyLabel = getCurrencyArabicLabel(summary.displayCurrency);
  const closingStatus = getLedgerBalanceLabel(summary.closingBalance, selectedAccountType);
  const closingTafqeet = tafqeet(
    magnitude(summary.isForeignView ? summary.closingForeignBalance : summary.closingBalance),
    activeCurrencyLabel
  );

  const today = formatLocalDate();
  const yearStart = getLocalYearStart();
  const currentYear = new Date().getFullYear();
  const datePresets = [
    { key: 'today', label: 'اليوم', from: today, to: today },
    { key: 'year', label: `${currentYear}`, from: yearStart, to: today },
    {
      key: 'prev',
      label: `${currentYear - 1}`,
      from: `${currentYear - 1}-01-01`,
      to: `${currentYear - 1}-12-31`,
    },
    { key: 'all', label: 'الكل', from: '2000-01-01', to: today },
  ];

  const handleOpenDocument = (row: LedgerEntry) => {
    const target = resolveInspectableTarget(row);
    if (!target) return;
    useEntityInspectorStore.getState().open({
      type: target.type,
      id: target.id,
      label: row.entry_number > 0 ? `#${row.entry_number}` : row.description,
    });
  };

  const handleExportExcel = async () => {
    if (!effectiveAccountId || isExporting) return;
    setIsExporting(true);
    try {
      await exportLedgerToExcel({
        accountName: selectedAccountName,
        accountCode: selectedAccountCode,
        accountType: selectedAccountType,
        currencyCode: summary.displayCurrency,
        isForeignView: summary.isForeignView,
        dateFrom: dateRange.from,
        dateTo: dateRange.to,
        openingBalance: summary.openingBalance,
        openingForeignBalance: summary.openingForeignBalance,
        rows: summary.rows,
        totalDebit: summary.totalDebit,
        totalCredit: summary.totalCredit,
        closingBalance: summary.closingBalance,
        closingForeignBalance: summary.closingForeignBalance,
        reconciles: summary.reconciles,
      });
      showToast('تم تصدير دفتر الأستاذ إلى Excel بنجاح', 'success');
    } catch {
      showToast('تعذّر تصدير ملف Excel', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="print-area flex h-full min-h-0 flex-col gap-1.5">
      {/* Compact Top Control Bar */}
      <div className="no-print flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {showAccountSelector && (accountId ?? '') === '' && (
          <div className="min-w-[240px] flex-1">
            <SearchableAccountSelector
              accounts={accounts ?? []}
              selectedId={internalAccountId}
              onSelect={handleSelectAccount}
              placeholder="اختر حساباً من شجرة الحسابات..."
              className="w-full"
            />
          </div>
        )}

        {showDateControls && (
          <div className="flex flex-wrap items-center gap-1">
            {datePresets.map(p => {
              const active = dateRange.from === p.from && dateRange.to === p.to;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => handleSetDateRange({ from: p.from, to: p.to })}
                  className={cn(
                    'rounded px-2 py-1 text-xs font-extrabold transition-colors',
                    active
                      ? 'bg-[#000080] text-white dark:bg-blue-600'
                      : 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                  )}
                >
                  {p.label}
                </button>
              );
            })}
            <input
              type="date"
              dir="ltr"
              value={dateRange.from}
              onChange={e => handleSetDateRange({ from: e.target.value, to: dateRange.to })}
              className="h-8 rounded border border-slate-300 bg-white px-1.5 font-mono text-xs font-bold text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <span className="text-xs font-bold text-slate-500">←</span>
            <input
              type="date"
              dir="ltr"
              value={dateRange.to}
              onChange={e => handleSetDateRange({ from: dateRange.from, to: e.target.value })}
              className="h-8 rounded border border-slate-300 bg-white px-1.5 font-mono text-xs font-bold text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        )}

        {effectiveAccountId && (
          <>
            <div className="relative w-44 max-w-full">
              <Search
                size={13}
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-500"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="بحث بالقيد أو البيان..."
                className="h-8 w-full rounded border border-slate-300 bg-slate-50 pl-2 pr-7 text-xs font-bold text-black outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => setChronological(prev => !prev)}
              title="تبديل ترتيب الحركات"
              className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 text-xs font-extrabold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <ArrowDownUp size={13} />
              <span className="hidden sm:inline">{chronological ? 'تصاعدي' : 'الأحدث أولاً'}</span>
            </button>

            {hasCustomWidths && (
              <button
                type="button"
                onClick={resetAllWidths}
                title="إعادة عرض الأعمدة الافتراضي"
                className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RotateCcw size={12} />
                <span className="hidden sm:inline">إعادة الأعمدة</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                void handleExportExcel();
              }}
              disabled={isLoading || isExporting}
              title="تصدير إلى Excel (.xlsx)"
              className="inline-flex h-8 items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            >
              {isExporting ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <FileSpreadsheet size={13} />
              )}
              <span className="hidden sm:inline">Excel</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              title="طباعة"
              className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 text-xs font-extrabold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Printer size={13} />
            </button>

            {summary.rows.length > 0 && (
              <ShareButton
                size="sm"
                showLabel
                eventType="ledger"
                title={`دفتر الأستاذ: ${selectedAccountName}`}
                message={`📒 دفتر الأستاذ العام\n━━━━━━━━━━━━━━\n📋 الحساب: ${selectedAccountName} (${selectedAccountCode})\n📅 الفترة: ${dateRange.from} → ${dateRange.to}\n📗 إجمالي المدين: ${formatCurrency(summary.totalDebit)}\n📕 إجمالي الدائن: ${formatCurrency(summary.totalCredit)}\n💰 الرصيد الختامي: ${formatLedgerClassicBalance(summary.closingBalance, selectedAccountType)}`}
              />
            )}
          </>
        )}
      </div>

      {/* Multi-currency Split Pills (nature-aware, preserves opening balance!) */}
      {effectiveAccountId && !isLoading && availableCurrencies.length > 1 && (
        <div className="no-print flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
            فصل العملة:
          </span>
          <button
            type="button"
            onClick={() => setSelectedCurrency('ALL')}
            className={cn(
              'rounded px-2.5 py-0.5 text-xs font-extrabold transition-colors',
              selectedCurrency === 'ALL'
                ? 'bg-[#000080] text-white dark:bg-blue-600'
                : 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
            )}
          >
            الكل ({(ledger ?? []).filter(r => r.entry_number > 0 || r.journal_entry_id !== '').length})
          </button>
          {availableCurrencies.map(curr => (
            <button
              key={curr.code}
              type="button"
              onClick={() => setSelectedCurrency(curr.code)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-0.5 text-xs font-extrabold transition-colors',
                selectedCurrency === curr.code
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
              )}
            >
              <span>{curr.code}</span>
              <span className="font-mono text-[11.5px] opacity-90" dir="ltr">
                ({curr.count}) · {formatStatementNumber(magnitude(curr.net))}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Main Classic Al-Meezan Ledger Grid */}
      {effectiveAccountId ? (
        isLoading ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-slate-200 bg-white p-12 dark:border-slate-800 dark:bg-slate-900">
            <Loader2 className="animate-spin text-[#000080] dark:text-blue-400" size={32} />
          </div>
        ) : (
          <div
            data-table-scroll="true"
            className="custom-scrollbar min-h-0 flex-1 overflow-auto overscroll-x-contain overscroll-y-auto rounded-lg border border-[#A9A9A9] bg-[#FFFAF0] shadow-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <table
              role="grid"
              aria-label={`دفتر الأستاذ: ${selectedAccountName}`}
              style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}
              className="alnadary-table classic-almeezan-statement table-fixed border-collapse text-right text-[14px]"
            >
              <colgroup>
                {COL_ORDER.map(key => (
                  <col
                    key={key}
                    style={{ width: `${colWidths.get(key) ?? DEFAULT_COL_WIDTHS.get(key) ?? 90}px` }}
                    className={key === 'actions' ? 'no-print' : undefined}
                  />
                ))}
              </colgroup>

              <thead className="sticky top-0 z-20 select-none">
                {/* Banner Row (#F5F5F5 / #000080 Navy) */}
                <tr className="classic-banner-row bg-[#F5F5F5] text-[14px] font-extrabold text-[#000080] dark:bg-slate-800 dark:text-sky-200">
                  <th colSpan={5} className={cn('truncate px-2.5 py-1.5 text-center', gridBorder)}>
                    <span>دفتر الأستاذ: </span>
                    <span>{selectedAccountName}</span>
                    {selectedAccountCode && (
                      <span dir="ltr" className="mr-2 font-mono text-[13px] font-extrabold">
                        ({selectedAccountCode})
                      </span>
                    )}
                  </th>
                  <th colSpan={3} className={cn('truncate px-2.5 py-1.5 text-center', gridBorder)}>
                    <span>{getAccountNatureArabic(selectedAccountType)}</span>
                    <span className="mx-1.5">|</span>
                    <span>{activeCurrencyLabel}</span>
                    <span className="mx-1.5">|</span>
                    <span dir="ltr" className="font-mono text-[12.5px]">
                      {dateRange.from} → {dateRange.to}
                    </span>
                  </th>
                </tr>

                {/* Resizable Column Headers (#FAEBD7 / #000000 Bold 14px) */}
                <tr className="classic-col-header-row bg-[#FAEBD7] text-[14px] font-extrabold text-black dark:bg-slate-800/95 dark:text-slate-100">
                  {(
                    [
                      { key: 'date', label: 'التاريخ' },
                      { key: 'entryNumber', label: 'رقم القيد' },
                      { key: 'debit', label: 'مدين' },
                      { key: 'credit', label: 'دائن' },
                      { key: 'balance', label: 'الرصيد' },
                      { key: 'description', label: 'البيان' },
                      { key: 'party', label: 'العميل / المورد' },
                      { key: 'actions', label: 'عرض', noPrint: true },
                    ] as ReadonlyArray<{ key: LedgerColKey; label: string; noPrint?: boolean }>
                  ).map(col => (
                    <th
                      key={col.key}
                      className={cn(
                        'relative overflow-hidden truncate whitespace-nowrap px-2 py-1.5 text-center font-extrabold',
                        col.noPrint && 'no-print',
                        gridBorder
                      )}
                    >
                      <span>{col.label}</span>
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        onPointerDown={e => startColResize(col.key, e)}
                        onDoubleClick={() => resetSingleWidth(col.key)}
                        title="اسحب لتغيير عرض العمود"
                        className="no-print absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize touch-none hover:bg-[#00008B]/60 active:bg-[#00008B]"
                      />
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {/* Opening Balance Row (top in chronological view) */}
                {chronological && (
                  <tr className="classic-row-summary bg-[#FFFAF0] font-extrabold text-black dark:bg-slate-900/75 dark:text-slate-100">
                    <td
                      dir="ltr"
                      className={cn('px-2 py-1.5 text-center font-mono text-[13px]', gridBorder)}
                    >
                      {dateRange.from ? dateRange.from.replace(/-/g, '/') : ''}
                    </td>
                    <td className={cn('px-2 py-1.5 text-center', gridBorder)}>—</td>
                    <td className={cn('px-2 py-1.5', gridBorder)} />
                    <td className={cn('px-2 py-1.5', gridBorder)} />
                    <td
                      dir="ltr"
                      title={formatLedgerClassicBalance(summary.openingBalance, selectedAccountType)}
                      className={cn(
                        'truncate px-2 py-1.5 text-left font-mono text-[13.5px] font-extrabold tabular-nums',
                        gridBorder
                      )}
                    >
                      {formatLedgerClassicBalance(
                        summary.isForeignView ? summary.openingForeignBalance : summary.openingBalance,
                        selectedAccountType
                      )}
                    </td>
                    <td colSpan={2} className={cn('px-2 py-1.5 text-right font-extrabold', gridBorder)}>
                      الرصيد السابق (أول المدة)
                    </td>
                    <td className={cn('no-print px-1 py-1', gridBorder)} />
                  </tr>
                )}

                {summary.rows.length === 0 ? (
                  <tr className="bg-[#FFFAF0] dark:bg-slate-950">
                    <td
                      colSpan={8}
                      className={cn(
                        'py-14 text-center text-[14px] font-extrabold text-[#000080] dark:text-slate-300',
                        gridBorder
                      )}
                    >
                      لا توجد حركات مسجلة لهذا الحساب في الفترة المحددة.
                    </td>
                  </tr>
                ) : (
                  summary.rows.map((row, idx) => {
                    const isCredit = row.credit_amount > 0 && row.debit_amount === 0;
                    const isDebit = row.debit_amount > 0;
                    const rowClass = isCredit
                      ? 'classic-row-credit text-[#00008B] dark:text-sky-300'
                      : isDebit
                        ? 'classic-row-debit text-[#800000] dark:text-rose-300'
                        : 'classic-row-summary text-black dark:text-slate-100';
                    const inspectTarget = resolveInspectableTarget(row);
                    const hasForeignBal =
                      summary.isForeignView &&
                      row.foreign_balance !== undefined &&
                      row.foreign_balance !== null;
                    const isReversal =
                      (row.reference_type ?? '').includes('void') ||
                      (row.reference_type ?? '').includes('return') ||
                      row.description.includes('عكس');

                    return (
                      <tr
                        key={`${row.journal_entry_id}-${row.entry_number}-${idx}`}
                        className={cn('bg-[#FFFAF0] transition-colors dark:bg-slate-950', rowClass)}
                      >
                        <td
                          dir="ltr"
                          className={cn(
                            'truncate whitespace-nowrap px-2 py-1.5 text-center font-mono text-[13.5px] font-bold',
                            gridBorder
                          )}
                        >
                          {row.date ? row.date.replace(/-/g, '/') : ''}
                        </td>
                        <td
                          dir="ltr"
                          className={cn(
                            'truncate whitespace-nowrap px-2 py-1.5 text-center font-mono text-[13.5px] font-extrabold',
                            gridBorder
                          )}
                        >
                          {row.entry_number > 0 ? (
                            inspectTarget ? (
                              <button
                                type="button"
                                onClick={() => handleOpenDocument(row)}
                                className="hover:underline"
                                title="معاينة المستند"
                              >
                                #{formatNumberDisplay(row.entry_number)}
                              </button>
                            ) : (
                              `#${formatNumberDisplay(row.entry_number)}`
                            )
                          ) : (
                            '—'
                          )}
                        </td>
                        <td
                          dir="ltr"
                          title={row.debit_amount > 0 ? formatStatementNumber(row.debit_amount) : undefined}
                          className={cn(
                            'truncate whitespace-nowrap px-2 py-1.5 text-left font-mono text-[13.5px] font-extrabold tabular-nums',
                            gridBorder
                          )}
                        >
                          {row.debit_amount > 0 ? (
                            <div>
                              <div>{formatStatementNumber(row.debit_amount)}</div>
                              {isPositiveAmount(row.foreign_amount) &&
                                differsByMoreThanCent(row.debit_amount, row.foreign_amount) && (
                                  <div className="text-[11px] opacity-80">
                                    ({formatStatementNumber(row.foreign_amount)} {row.currency_code})
                                  </div>
                                )}
                            </div>
                          ) : (
                            ''
                          )}
                        </td>
                        <td
                          dir="ltr"
                          title={row.credit_amount > 0 ? formatStatementNumber(row.credit_amount) : undefined}
                          className={cn(
                            'truncate whitespace-nowrap px-2 py-1.5 text-left font-mono text-[13.5px] font-extrabold tabular-nums',
                            gridBorder
                          )}
                        >
                          {row.credit_amount > 0 ? (
                            <div>
                              <div>{formatStatementNumber(row.credit_amount)}</div>
                              {isPositiveAmount(row.foreign_amount) &&
                                differsByMoreThanCent(row.credit_amount, row.foreign_amount) && (
                                  <div className="text-[11px] opacity-80">
                                    ({formatStatementNumber(row.foreign_amount)} {row.currency_code})
                                  </div>
                                )}
                            </div>
                          ) : (
                            ''
                          )}
                        </td>
                        <td
                          dir="ltr"
                          title={formatLedgerClassicBalance(row.balance, selectedAccountType)}
                          className={cn(
                            'truncate whitespace-nowrap px-2 py-1.5 text-left font-mono text-[13.5px] font-extrabold tabular-nums',
                            gridBorder
                          )}
                        >
                          <div>
                            {formatLedgerClassicBalance(
                              hasForeignBal ? (row.foreign_balance ?? row.balance) : row.balance,
                              selectedAccountType
                            )}
                          </div>
                          {hasForeignBal && (
                            <div className="text-[11px] opacity-75">
                              ≈ {formatStatementNumber(magnitude(row.balance))} ر.س
                            </div>
                          )}
                        </td>
                        <td
                          title={row.description}
                          className={cn('classic-desc-cell overflow-hidden px-2 py-1.5 text-right', gridBorder)}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {inspectTarget ? (
                              <button
                                type="button"
                                onClick={() => handleOpenDocument(row)}
                                className="min-w-0 truncate text-right font-extrabold hover:underline"
                              >
                                {row.description}
                              </button>
                            ) : (
                              <span className="min-w-0 truncate font-extrabold">
                                {row.description}
                              </span>
                            )}
                            {isReversal && (
                              <span className="shrink-0 rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-extrabold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                عكسي
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          title={row.party_name ?? undefined}
                          className={cn('truncate px-2 py-1.5 text-right font-bold', gridBorder)}
                        >
                          {(() => {
                            const partyId = row.party_id;
                            const partyName = row.party_name;
                            if (partyId && partyName) {
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    useEntityInspectorStore.getState().open({
                                      type: 'party',
                                      id: partyId,
                                      label: partyName,
                                    })
                                  }
                                  className="truncate hover:underline"
                                >
                                  {partyName}
                                </button>
                              );
                            }
                            return partyName || '';
                          })()}
                        </td>
                        <td
                          className={cn(
                            'classic-actions-cell no-print px-1 py-1 text-center',
                            gridBorder
                          )}
                        >
                          {inspectTarget && (
                            <button
                              type="button"
                              onClick={() => handleOpenDocument(row)}
                              title="معاينة المستند"
                              className="rounded p-1 hover:bg-blue-100 dark:hover:bg-slate-800"
                            >
                              <Eye size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}

                {/* Opening Balance Row (bottom when newest-first) */}
                {!chronological && (
                  <tr className="classic-row-summary bg-[#FFFAF0] font-extrabold text-black dark:bg-slate-900/75 dark:text-slate-100">
                    <td
                      dir="ltr"
                      className={cn('px-2 py-1.5 text-center font-mono text-[13px]', gridBorder)}
                    >
                      {dateRange.from ? dateRange.from.replace(/-/g, '/') : ''}
                    </td>
                    <td className={cn('px-2 py-1.5 text-center', gridBorder)}>—</td>
                    <td className={cn('px-2 py-1.5', gridBorder)} />
                    <td className={cn('px-2 py-1.5', gridBorder)} />
                    <td
                      dir="ltr"
                      title={formatLedgerClassicBalance(summary.openingBalance, selectedAccountType)}
                      className={cn(
                        'truncate px-2 py-1.5 text-left font-mono text-[13.5px] font-extrabold tabular-nums',
                        gridBorder
                      )}
                    >
                      {formatLedgerClassicBalance(
                        summary.isForeignView ? summary.openingForeignBalance : summary.openingBalance,
                        selectedAccountType
                      )}
                    </td>
                    <td colSpan={2} className={cn('px-2 py-1.5 text-right font-extrabold', gridBorder)}>
                      الرصيد السابق (أول المدة)
                    </td>
                    <td className={cn('no-print px-1 py-1', gridBorder)} />
                  </tr>
                )}
              </tbody>

              {/* Classic Footer (#F0F8FF / #FF0000 Extrabold) with Reconciliation Status */}
              <tfoot className="sticky bottom-0 z-10 border-t border-[#A9A9A9] bg-[#F0F8FF] text-[14px] font-extrabold text-[#FF0000] dark:border-slate-600 dark:bg-slate-900 dark:text-red-400">
                <tr>
                  <td
                    colSpan={2}
                    className={cn('truncate px-2 py-1 text-center font-mono text-[12.5px]', gridBorder)}
                  >
                    {summary.rows.length} حركة
                  </td>
                  <td
                    dir="ltr"
                    title={formatStatementNumber(summary.totalDebit)}
                    className={cn('truncate px-2 py-1 text-left font-mono tabular-nums', gridBorder)}
                  >
                    {formatStatementNumber(summary.totalDebit)}
                  </td>
                  <td
                    dir="ltr"
                    title={formatStatementNumber(summary.totalCredit)}
                    className={cn('truncate px-2 py-1 text-left font-mono tabular-nums', gridBorder)}
                  >
                    {formatStatementNumber(summary.totalCredit)}
                  </td>
                  <td
                    dir="ltr"
                    title={formatLedgerClassicBalance(summary.closingBalance, selectedAccountType)}
                    className={cn('truncate px-2 py-1 text-left font-mono tabular-nums', gridBorder)}
                  >
                    {formatLedgerClassicBalance(
                      summary.isForeignView ? summary.closingForeignBalance : summary.closingBalance,
                      selectedAccountType
                    )}
                  </td>
                  <td colSpan={3} className={cn('truncate px-2.5 py-1 text-right', gridBorder)}>
                    <span className="ml-2">المجموع (الختامي): {closingStatus.label}</span>
                    {summary.reconciles ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 size={12} /> مطابق
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-extrabold text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                        <AlertTriangle size={12} /> فرق مطابقة
                      </span>
                    )}
                  </td>
                </tr>
                <tr>
                  <td
                    colSpan={8}
                    className={cn('truncate px-3 py-1 text-center text-[13px] font-extrabold', gridBorder)}
                  >
                    فقط {closingTafqeet} لا غير — الرصيد ({closingStatus.label})
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )
      ) : (
        (accountId ?? '') === '' && (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <EmptyState
              icon={FileText}
              title="دفتر الأستاذ العام"
              description="اختر حساباً من القائمة لعرض كشف الحركة التفصيلي"
            />
          </div>
        )
      )}
    </div>
  );
};

export default LedgerView;
