import React from 'react';
import { Trash2, Calendar, Receipt } from 'lucide-react';
import ExcelTable from '../../../ui/common/ExcelTable';
import { toBaseCurrency } from '../../../core/utils';
import type { Expense } from '../types';
import EmptyState from '../../../ui/base/EmptyState';
import { exportGenericTableToExcel } from '../../../core/utils/genericExcelExporter';

interface ExpenseTableProps {
  expenses: Expense[];
  isLoading: boolean;
  onDelete: (id: string) => void;
  onViewLedger?: (categoryId?: string) => void;
}

interface ExpenseWithLegacyRef extends Expense {
  voucher_no?: string | null;
  reference_no?: string | null;
  notes?: string | null;
}

const getExpenseVoucherRef = (row: Expense): string => {
  const legacy = row as ExpenseWithLegacyRef;
  return row.voucher_number || legacy.voucher_no || legacy.reference_no || '—';
};

const getExpenseStatement = (row: Expense): string => {
  const legacy = row as ExpenseWithLegacyRef;
  const text = (row.description || legacy.notes || '').trim();
  return text.length > 0 ? text : '—';
};

const getStatusBadge = (status: Expense['status']): { label: string; className: string } => {
  if (status === 'void') {
    return {
      label: 'ملغي',
      className:
        'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    };
  }
  if (status === 'paid') {
    return {
      label: 'مدفوع',
      className:
        'border-emerald-100 bg-emerald-50 text-emerald-700 dark:border-emerald-900/30 dark:bg-emerald-900/20 dark:text-emerald-400',
    };
  }
  if (status === 'posted') {
    return {
      label: 'مرحل',
      className:
        'border-blue-100 bg-blue-50 text-blue-700 dark:border-blue-900/30 dark:bg-blue-900/20 dark:text-blue-400',
    };
  }
  return {
    label: 'مسودة',
    className:
      'border-gray-200 bg-gray-50 text-gray-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400',
  };
};

const ExpenseTable: React.FC<ExpenseTableProps> = ({
  expenses,
  isLoading,
  onDelete,
  onViewLedger,
}) => {
  const handleExport = (): void => {
    const headers = ['رقم السند', 'التاريخ', 'التصنيف', 'البيان', 'المبلغ', 'العملة', 'الحالة'];
    const rows = expenses.map(e => [
      getExpenseVoucherRef(e),
      e.expense_date,
      e.category_name,
      getExpenseStatement(e),
      e.amount,
      e.currency_code,
      getStatusBadge(e.status).label,
    ]);
    void exportGenericTableToExcel({
      title: 'سجل المصروفات',
      subtitle: `إجمالي السجلات: ${String(expenses.length)}`,
      headers,
      rows,
      colorTheme: 'orange',
    });
  };

  const columns = [
    {
      header: 'رقم السند',
      accessor: (row: Expense) => (
        <span dir="ltr" className="font-mono text-xs font-bold text-gray-500 dark:text-slate-400">
          {getExpenseVoucherRef(row)}
        </span>
      ),
      width: '105px',
      sortKey: 'voucher_number',
    },
    {
      header: 'التاريخ',
      accessor: (row: Expense) => (
        <div className="flex items-center gap-1.5 font-mono text-xs text-gray-600 dark:text-slate-400">
          <Calendar size={13} className="shrink-0 opacity-50" />
          <span dir="ltr">{row.expense_date}</span>
        </div>
      ),
      width: '115px',
      sortKey: 'expense_date',
    },
    {
      header: 'التصنيف',
      accessor: (row: Expense) => (
        <span className="inline-flex max-w-[180px] truncate rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {row.category_name || 'عام'}
        </span>
      ),
      width: '170px',
      sortKey: 'category_name',
    },
    {
      header: 'البيان',
      accessor: (row: Expense) => {
        const statement = getExpenseStatement(row);
        return (
          <span
            title={statement === '—' ? undefined : statement}
            className="line-clamp-2 text-xs font-semibold text-gray-800 dark:text-slate-200"
          >
            {statement}
          </span>
        );
      },
      sortKey: 'description',
    },
    {
      header: 'المبلغ',
      accessor: (row: Expense) => {
        const baseAmount = toBaseCurrency(row);
        return (
          <div className="flex flex-col items-end">
            <span
              dir="ltr"
              className="font-mono text-xs font-bold leading-none text-rose-600 dark:text-rose-400 sm:text-sm"
            >
              {row.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              <span className="ml-1 text-[10px] font-bold text-gray-400">{row.currency_code}</span>
            </span>
            {row.currency_code !== 'SAR' && (
              <span dir="ltr" className="mt-0.5 font-mono text-[10px] font-bold text-blue-500">
                ≈ {baseAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })} SAR
              </span>
            )}
          </div>
        );
      },
      width: '140px',
      className: 'text-left',
      sortKey: 'amount',
    },
    {
      header: 'الحالة',
      accessor: (row: Expense) => {
        const badge = getStatusBadge(row.status);
        return (
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
          >
            {badge.label}
          </span>
        );
      },
      width: '80px',
      className: 'text-center',
    },
    {
      header: 'إجراءات',
      accessor: (row: Expense) => (
        <div className="flex items-center justify-center gap-1">
          {onViewLedger !== undefined && row.category_id !== '' && (
            <button
              type="button"
              onClick={() => {
                onViewLedger(row.category_id);
              }}
              className="p-1.5 text-gray-400 transition-colors hover:text-blue-600 dark:hover:text-blue-400"
              title="كشف حساب التصنيف"
            >
              <Receipt size={14} />
            </button>
          )}
          {row.status !== 'void' && row.is_journal_sourced !== true && (
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    'هل أنت متأكد من إلغاء هذا المصروف؟ سيتم إنشاء قيد عكسي تلقائياً.'
                  )
                ) {
                  onDelete(row.id);
                }
              }}
              className="p-1.5 text-gray-300 transition-colors hover:text-red-500 dark:text-slate-600 dark:hover:text-red-400"
              title="إلغاء المصروف"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ),
      width: '76px',
      className: 'text-center',
    },
  ];

  if (!isLoading && expenses.length === 0) {
    return (
      <EmptyState
        icon={Receipt}
        title="لا توجد مصروفات"
        description="لم يتم تسجيل أي مصروفات في هذه الفترة."
      />
    );
  }

  return (
    <div className="flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-2xl border border-gray-100 bg-[var(--app-surface)] shadow-sm transition-colors dark:border-slate-800">
      <ExcelTable
        columns={columns}
        data={expenses}
        colorTheme="orange"
        title="سجل المصروفات"
        onExport={handleExport}
      />
    </div>
  );
};

export default ExpenseTable;
