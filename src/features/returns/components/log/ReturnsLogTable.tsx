import type React from 'react';
import { ChevronLeft, ChevronRight, Eye, RotateCcw } from 'lucide-react';
import { cn, formatCurrency } from '../../../../core/utils';
import { CustomizableTableWrapper } from '../../../../ui/table-settings/TableSettingsButton';
import type { ReturnReportRow } from '../../../reports/hooks/returnsNormalizers';
import {
  RETURNS_LOG_PAGE_SIZE,
  getReasonLabel,
  getStatusBadge,
} from './returnsLogHelpers';

interface ReturnsLogTableProps {
  rows: ReturnReportRow[];
  totalRows: number;
  isLoading: boolean;
  safePage: number;
  totalPages: number;
  onOpenRow: (row: ReturnReportRow) => void;
  onPageChange: (updater: (prev: number) => number) => void;
}

export const ReturnsLogTable: React.FC<ReturnsLogTableProps> = ({
  rows,
  totalRows,
  isLoading,
  safePage,
  totalPages,
  onOpenRow,
  onPageChange,
}) => {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-sm">
      <CustomizableTableWrapper tableId="returns.log_table" tableTitle="سجل المرتجعات">
        <div className="table-scroll-viewport overflow-x-auto">
          <table className="w-full border-collapse text-right">
            <thead>
              <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-hover)] text-[11px] font-bold text-[var(--app-text-secondary)]">
                <th className="px-3 py-2.5">رقم المرتجع</th>
                <th className="px-3 py-2.5">النوع</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">العميل / المورد</th>
                <th className="px-3 py-2.5 text-center">الفاتورة الأصلية</th>
                <th className="px-3 py-2.5 text-center">الأصناف</th>
                <th className="px-3 py-2.5">سبب الإرجاع</th>
                <th className="px-3 py-2.5 text-left">المبلغ</th>
                <th className="px-3 py-2.5 text-center">الحالة</th>
                <th className="px-3 py-2.5 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--app-border)]">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center">
                    <div className="inline-flex items-center gap-2 text-xs font-bold text-[var(--app-text-secondary)]">
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-rose-500 border-t-transparent" />
                      جاري تحميل سجل المرتجعات...
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center gap-2 text-[var(--app-text-secondary)]">
                      <RotateCcw className="h-8 w-8 opacity-30" />
                      <p className="text-xs font-bold">لا توجد مرتجعات مطابقة لمعايير البحث</p>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map(row => {
                  const statusBadge = getStatusBadge(row.status);
                  const code = row.currency_code || 'SAR';
                  const isForeign = code !== 'SAR';
                  const baseSar = Number(row.total_amount ?? 0);
                  const rate = Number(row.exchange_rate ?? 1);
                  const docAmount =
                    isForeign && rate > 0 && rate !== 1
                      ? Math.round((baseSar / rate) * 100) / 100
                      : baseSar;

                  return (
                    <tr
                      key={`${row.kind}-${row.id}`}
                      onClick={() => onOpenRow(row)}
                      className="cursor-pointer transition-colors hover:bg-[var(--app-surface-hover)]"
                    >
                      <td className="px-3 py-2 font-mono text-xs font-bold text-[var(--app-text)]">
                        {row.invoice_number || '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold',
                            row.kind === 'sale'
                              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                              : 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                          )}
                        >
                          {row.kind === 'sale' ? 'مرتجع مبيعات' : 'مرتجع مشتريات'}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-[var(--app-text-secondary)]">
                        {row.issue_date || '—'}
                      </td>
                      <td className="px-3 py-2 text-xs font-semibold text-[var(--app-text)]">
                        {row.party?.name || 'عميل نقدي'}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span className="rounded bg-[var(--app-surface-hover)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--app-text-secondary)]">
                          {row.reference_invoice?.invoice_number || 'غير مرتبط'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center font-mono text-xs font-semibold text-[var(--app-text-secondary)]">
                        {row.invoice_items?.length ?? 0}
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-2 text-xs text-[var(--app-text-secondary)]">
                        {getReasonLabel(row.return_reason)}
                      </td>
                      <td className="px-3 py-2 text-left">
                        <span className="font-mono text-xs font-bold text-[var(--app-text)]">
                          {formatCurrency(docAmount, code)}
                        </span>
                        {isForeign && (
                          <span className="block font-mono text-[10px] text-[var(--app-text-secondary)]">
                            ≈ {formatCurrency(baseSar, 'SAR')}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={cn(
                            'inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold',
                            statusBadge.className
                          )}
                        >
                          {statusBadge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onOpenRow(row);
                          }}
                          className="inline-flex items-center justify-center rounded-lg border border-[var(--app-border)] p-1.5 text-[var(--app-text-secondary)] transition-colors hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-blue-600"
                          title="عرض تفاصيل المرتجع"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CustomizableTableWrapper>

      {/* Pagination Footer */}
      {totalRows > RETURNS_LOG_PAGE_SIZE && (
        <div className="flex items-center justify-between border-t border-[var(--app-border)] bg-[var(--app-surface-hover)] px-3.5 py-2">
          <span className="text-[11px] font-semibold text-[var(--app-text-secondary)]">
            عرض {(safePage - 1) * RETURNS_LOG_PAGE_SIZE + 1}–
            {Math.min(safePage * RETURNS_LOG_PAGE_SIZE, totalRows)} من أصل {totalRows} مرتجع
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => onPageChange(p => Math.max(1, p - 1))}
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-1 text-[var(--app-text)] disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="px-2 font-mono text-xs font-bold text-[var(--app-text)]">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(p => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-1 text-[var(--app-text)] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
