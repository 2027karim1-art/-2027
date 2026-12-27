import React, { useMemo, useState } from 'react';
import {
  RotateCcw,
  Plus,
  Download,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
} from 'lucide-react';
import { formatCurrency, normalizeSearch } from '../../../core/utils';
import { exportReturnsToExcel } from '../../../core/utils/returnsExcelExporter';
import { DEFAULT_COMPANY_NAME_EN } from '../../../core/branding';
import { useSalesReturns } from '../../sales/hooks/useSalesReturns';
import { usePurchaseReturns } from '../../purchases/hooks/usePurchaseReturns';
import {
  normalizeSalesReturn,
  normalizePurchaseReturn,
  type ReturnReportRow,
} from '../../reports/hooks/returnsNormalizers';
import { AdvancedReturnModal } from '../components/AdvancedReturnModal';
import InvoiceDetailsModal from '../../sales/components/details/InvoiceDetailsModal';
import { PurchaseDetailsModal } from '../../purchases/components/PurchaseDetailsModal';
import type { ReturnType as ModalReturnType } from '../types';
import {
  RETURNS_LOG_PAGE_SIZE,
  getReasonLabel,
  resolveDateBounds,
  type PeriodPreset,
  type TabFilter,
} from '../components/log/returnsLogHelpers';
import { ReturnsLogFilters } from '../components/log/ReturnsLogFilters';
import { ReturnsLogTable } from '../components/log/ReturnsLogTable';

const ReturnsLogPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabFilter>('all');
  const [period, setPeriod] = useState<PeriodPreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  // Modals
  const [createModalType, setCreateModalType] = useState<ModalReturnType | null>(null);
  const [selectedSaleReturnId, setSelectedSaleReturnId] = useState<string | null>(null);
  const [selectedPurchaseReturnId, setSelectedPurchaseReturnId] = useState<string | null>(null);

  const dateBounds = useMemo(
    () => resolveDateBounds(period, customStart, customEnd),
    [period, customStart, customEnd]
  );

  const {
    data: salesReturns,
    isLoading: isLoadingSales,
    refetch: refetchSales,
  } = useSalesReturns({
    startDate: dateBounds.startDate,
    endDate: dateBounds.endDate,
  });

  const {
    data: purchaseReturns,
    isLoading: isLoadingPurchases,
    refetch: refetchPurchases,
  } = usePurchaseReturns();

  const isLoading = isLoadingSales || isLoadingPurchases;

  const allNormalized = useMemo<ReturnReportRow[]>(() => {
    const sales = (salesReturns ?? []).map(normalizeSalesReturn);
    const purchases = (purchaseReturns ?? []).map(normalizePurchaseReturn);

    return [...sales, ...purchases].sort((a, b) => {
      const dateA = a.issue_date || a.created_at || '';
      const dateB = b.issue_date || b.created_at || '';
      if (dateB !== dateA) return dateB.localeCompare(dateA);
      return (b.created_at || '').localeCompare(a.created_at || '');
    });
  }, [salesReturns, purchaseReturns]);

  const filteredRows = useMemo(() => {
    const term = normalizeSearch(searchQuery);
    return allNormalized.filter(row => {
      if (row.status === 'void' || row.status === 'cancelled') {
        if (statusFilter !== row.status) return false;
      }
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (dateBounds.startDate && row.issue_date && row.issue_date < dateBounds.startDate) {
        return false;
      }
      if (dateBounds.endDate && row.issue_date && row.issue_date > dateBounds.endDate) {
        return false;
      }
      if (term) {
        const hay = [
          row.invoice_number,
          row.party?.name,
          row.reference_invoice?.invoice_number,
          row.return_reason,
          getReasonLabel(row.return_reason),
          row.notes,
        ]
          .filter(Boolean)
          .map(v => normalizeSearch(String(v)))
          .join(' ');
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [allNormalized, statusFilter, dateBounds.startDate, dateBounds.endDate, searchQuery]);

  const tabRows = useMemo(() => {
    if (activeTab === 'all') return filteredRows;
    return filteredRows.filter(r => r.kind === activeTab);
  }, [filteredRows, activeTab]);

  const stats = useMemo(() => {
    let salesCount = 0;
    let salesTotal = 0;
    let purchaseCount = 0;
    let purchaseTotal = 0;

    for (const r of filteredRows) {
      const amount = Number(r.total_amount ?? 0) || 0;
      if (r.kind === 'sale') {
        salesCount += 1;
        salesTotal += amount;
      } else {
        purchaseCount += 1;
        purchaseTotal += amount;
      }
    }

    return {
      totalCount: salesCount + purchaseCount,
      totalAmount: salesTotal + purchaseTotal,
      salesCount,
      salesTotal,
      purchaseCount,
      purchaseTotal,
    };
  }, [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(tabRows.length / RETURNS_LOG_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => tabRows.slice((safePage - 1) * RETURNS_LOG_PAGE_SIZE, safePage * RETURNS_LOG_PAGE_SIZE),
    [tabRows, safePage]
  );

  const handleOpenRow = (row: ReturnReportRow) => {
    if (row.kind === 'sale') {
      setSelectedSaleReturnId(row.id);
    } else {
      setSelectedPurchaseReturnId(row.id);
    }
  };

  const handleExportExcel = async () => {
    const totalAmount = tabRows.reduce((sum, r) => sum + (Number(r.total_amount ?? 0) || 0), 0);
    await exportReturnsToExcel({
      companyName: DEFAULT_COMPANY_NAME_EN,
      returns: tabRows.map(r => ({
        invoiceNumber: r.invoice_number ?? '',
        issueDate: r.issue_date ?? '',
        customerName: r.party?.name ?? '',
        referenceInvoice: r.reference_invoice?.invoice_number ?? '',
        returnReason: getReasonLabel(r.return_reason),
        items: r.invoice_items?.length ?? 0,
        totalAmount: Number(r.total_amount ?? 0),
        currencyCode: r.currency_code ?? 'SAR',
        status: r.status ?? 'posted',
        notes: r.notes ?? '',
      })),
      summary: {
        totalReturns: totalAmount,
        totalAmount,
        averageAmount: tabRows.length > 0 ? totalAmount / tabRows.length : 0,
        count: tabRows.length,
      },
      type: activeTab === 'purchase' ? 'purchase' : 'sales',
    });
  };

  const handleReturnCreated = () => {
    setCreateModalType(null);
    void refetchSales();
    void refetchPurchases();
  };

  const resetFilters = () => {
    setActiveTab('all');
    setPeriod('all');
    setCustomStart('');
    setCustomEnd('');
    setStatusFilter('all');
    setSearchQuery('');
    setPage(1);
  };

  const hasActiveFilters =
    activeTab !== 'all' || period !== 'all' || statusFilter !== 'all' || searchQuery.trim() !== '';

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-3 p-3 sm:p-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2.5 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400">
            <RotateCcw className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-black text-[var(--app-text)] sm:text-base">سجل المرتجعات</h1>
            <p className="text-[10px] font-semibold text-[var(--app-text-secondary)]">
              سجل موحّد لمرتجعات المبيعات ومرتجعات المشتريات مع الفواتير المرجعية
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCreateModalType('sale')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-rose-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>مرتجع مبيعات</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateModalType('purchase')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-violet-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>مرتجع مشتريات</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={tabRows.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-hover)] px-2.5 py-1.5 text-xs font-bold text-[var(--app-text)] transition-colors hover:bg-emerald-500/10 hover:text-emerald-600 disabled:opacity-40"
            title="تصدير إلى Excel"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">تصدير</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-hover)] px-2.5 py-1.5 text-xs font-bold text-[var(--app-text)] transition-colors hover:bg-blue-500/10 hover:text-blue-600"
            title="طباعة"
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">طباعة</span>
          </button>
        </div>
      </div>

      {/* High-Density KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--app-text-secondary)]">
              إجمالي المرتجعات
            </span>
            <span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
              {stats.totalCount} عملية
            </span>
          </div>
          <div className="mt-1 font-mono text-base font-black text-[var(--app-text)]">
            {formatCurrency(stats.totalAmount, 'SAR')}
          </div>
        </div>

        <div className="rounded-xl border border-rose-500/20 bg-[var(--app-surface)] px-3.5 py-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
              <ArrowDownLeft className="h-3.5 w-3.5" />
              مرتجعات المبيعات
            </span>
            <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
              {stats.salesCount}
            </span>
          </div>
          <div className="mt-1 font-mono text-base font-black text-rose-600 dark:text-rose-400">
            {formatCurrency(stats.salesTotal, 'SAR')}
          </div>
        </div>

        <div className="rounded-xl border border-violet-500/20 bg-[var(--app-surface)] px-3.5 py-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-[11px] font-bold text-violet-600 dark:text-violet-400">
              <ArrowUpRight className="h-3.5 w-3.5" />
              مرتجعات المشتريات
            </span>
            <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[10px] font-bold text-violet-600 dark:text-violet-400">
              {stats.purchaseCount}
            </span>
          </div>
          <div className="mt-1 font-mono text-base font-black text-violet-600 dark:text-violet-400">
            {formatCurrency(stats.purchaseTotal, 'SAR')}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--app-text-secondary)]">
              متوسط قيمة المرتجع
            </span>
            <FileText className="h-3.5 w-3.5 text-[var(--app-text-secondary)]" />
          </div>
          <div className="mt-1 font-mono text-base font-black text-[var(--app-text)]">
            {formatCurrency(
              stats.totalCount > 0 ? stats.totalAmount / stats.totalCount : 0,
              'SAR'
            )}
          </div>
        </div>
      </div>

      {/* Filters & Tabs Bar */}
      <ReturnsLogFilters
        activeTab={activeTab}
        totalCount={stats.totalCount}
        salesCount={stats.salesCount}
        purchaseCount={stats.purchaseCount}
        searchQuery={searchQuery}
        period={period}
        statusFilter={statusFilter}
        customStart={customStart}
        customEnd={customEnd}
        hasActiveFilters={hasActiveFilters}
        onTabChange={tab => {
          setActiveTab(tab);
          setPage(1);
        }}
        onSearchChange={val => {
          setSearchQuery(val);
          setPage(1);
        }}
        onPeriodChange={nextPeriod => {
          setPeriod(nextPeriod);
          setPage(1);
        }}
        onStatusChange={status => {
          setStatusFilter(status);
          setPage(1);
        }}
        onCustomStartChange={val => {
          setCustomStart(val);
          setPage(1);
        }}
        onCustomEndChange={val => {
          setCustomEnd(val);
          setPage(1);
        }}
        onResetFilters={resetFilters}
      />

      {/* Main Dense Table */}
      <ReturnsLogTable
        rows={paginatedRows}
        totalRows={tabRows.length}
        isLoading={isLoading}
        safePage={safePage}
        totalPages={totalPages}
        onOpenRow={handleOpenRow}
        onPageChange={setPage}
      />

      {/* Create Sales / Purchase Return Modal */}
      {createModalType !== null && (
        <AdvancedReturnModal
          isOpen={true}
          onClose={() => setCreateModalType(null)}
          returnType={createModalType}
          onSuccess={handleReturnCreated}
        />
      )}

      {/* View Sales Return Details */}
      <InvoiceDetailsModal
        invoiceId={selectedSaleReturnId}
        onClose={() => setSelectedSaleReturnId(null)}
      />

      {/* View Purchase Return Details */}
      <PurchaseDetailsModal
        invoiceId={selectedPurchaseReturnId}
        onClose={() => setSelectedPurchaseReturnId(null)}
      />
    </div>
  );
};

export default ReturnsLogPage;
