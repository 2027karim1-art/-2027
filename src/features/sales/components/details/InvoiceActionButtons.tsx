import React from 'react';
import {
  Download,
  FileSpreadsheet,
  RotateCcw,
  Loader2,
  Share2,
  X,
  Printer,
  Edit,
  ArrowLeftRight,
} from 'lucide-react';
import type { InvoiceWithDetails } from '../../api';
import { PrintStampToggle } from '@/ui/print/PrintStampToggle';

interface InvoiceActionButtonsProps {
  invoice: InvoiceWithDetails | null | undefined;
  onClose: () => void;
  onExportPDF: () => void;
  onExportExcel: () => void;
  onPrint?: (() => void) | undefined;
  onShare?: (() => void) | undefined;
  onToggleReturn: () => void;
  onEdit?: () => void;
  onTransfer?: (() => void) | undefined;
  isExporting: boolean;
  issuedByName: string;
  printRef: React.RefObject<HTMLDivElement>;
}

interface ExportGroupProps {
  onExportPDF: () => void;
  onExportExcel: () => void;
  onPrint?: (() => void) | undefined;
  onShare?: (() => void) | undefined;
  isExporting: boolean;
}

const ExportGroup: React.FC<ExportGroupProps> = ({
  onExportPDF,
  onExportExcel,
  onPrint = () => {
    window.print();
  },
  onShare,
  isExporting,
}) => (
  <div className="flex flex-1 flex-wrap items-center gap-1 sm:gap-1.5">
    <PrintStampToggle />
    <button
      type="button"
      onClick={onPrint}
      disabled={isExporting}
      className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-slate-900 px-2.5 py-1.5 text-[11px] font-black text-white shadow-xs transition-all hover:bg-black active:scale-95 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100 sm:flex-none sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs"
      title="طباعة الفاتورة مباشرة"
    >
      <Printer size={13} />
      <span>طباعة</span>
    </button>

    {onShare !== undefined && (
      <button
        type="button"
        onClick={onShare}
        disabled={isExporting}
        className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[11px] font-bold text-emerald-700 shadow-xs transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/60 sm:flex-none sm:px-2.5 sm:py-2 sm:text-xs"
        title="مشاركة عبر واتساب"
      >
        {isExporting ? <Loader2 className="animate-spin" size={13} /> : <Share2 size={13} />}
        <span>مشاركة</span>
      </button>
    )}

    <button
      type="button"
      onClick={onExportExcel}
      disabled={isExporting}
      className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-300/80 bg-emerald-600 px-2 py-1.5 text-[11px] font-bold text-white shadow-xs transition-colors hover:bg-emerald-500 disabled:opacity-50 sm:flex-none sm:px-2.5 sm:py-2 sm:text-xs"
      title="تصدير إلى Excel"
    >
      <FileSpreadsheet size={13} />
      <span>Excel</span>
    </button>

    <button
      type="button"
      onClick={onExportPDF}
      disabled={isExporting}
      className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-blue-600 px-2.5 py-1.5 text-[11px] font-black text-white shadow-md shadow-blue-500/20 transition-colors hover:bg-blue-500 disabled:opacity-50 sm:flex-none sm:gap-1.5 sm:px-3 sm:py-2 sm:text-xs"
      title="تصدير ملف PDF"
    >
      {isExporting ? <Loader2 className="animate-spin" size={13} /> : <Download size={13} />}
      <span>PDF</span>
    </button>
  </div>
);

const ReturnButton: React.FC<{ isReturn: boolean; onToggleReturn: () => void }> = ({
  isReturn,
  onToggleReturn,
}) => (
  <button
    type="button"
    onClick={onToggleReturn}
    disabled={isReturn}
    className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-bold text-rose-700 shadow-xs transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-900/30 dark:text-rose-300 dark:hover:bg-rose-900/50 sm:flex-none"
  >
    <RotateCcw size={14} />
    <span>{isReturn ? 'مرتجع' : 'إرجاع'}</span>
  </button>
);

const InvoiceActionButtons: React.FC<InvoiceActionButtonsProps> = ({
  invoice,
  onClose,
  onExportPDF,
  onExportExcel,
  onPrint,
  onShare,
  onToggleReturn,
  onEdit,
  onTransfer,
  isExporting,
}) => {
  if (!invoice) return null;

  const isReturn = invoice.type === 'sale_return';
  const canTransfer =
    Boolean(onTransfer) &&
    invoice.status !== 'void' &&
    invoice.status !== 'cancelled' &&
    Boolean((invoice as { party_id?: string | null }).party_id);

  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-1.5 sm:gap-2">
      <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
        <button
          type="button"
          onClick={onClose}
          className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          <X size={14} />
          <span>إغلاق</span>
        </button>

        {!invoice.invoice_number?.endsWith('-INT') && (
          <ReturnButton isReturn={isReturn} onToggleReturn={onToggleReturn} />
        )}

        {onEdit && invoice.type === 'sale' && invoice.status !== 'void' && (
          <button
            type="button"
            onClick={onEdit}
            className="flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/60"
            title="تعديل بيانات وأصناف الفاتورة وتسوية القيود"
          >
            <Edit size={14} />
            <span>تعديل الفاتورة</span>
          </button>
        )}

        {canTransfer && onTransfer && (
          <button
            type="button"
            onClick={onTransfer}
            className="flex items-center gap-1 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 transition-colors hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
            title="نقل الفاتورة إلى عميل أو طرف آخر بقيد تسوية متوازن"
          >
            <ArrowLeftRight size={14} />
            <span>تحويل لطرف آخر</span>
          </button>
        )}
      </div>

      <ExportGroup
        onExportPDF={onExportPDF}
        onExportExcel={onExportExcel}
        onPrint={onPrint}
        onShare={onShare}
        isExporting={isExporting}
      />
    </div>
  );
};

export default InvoiceActionButtons;
