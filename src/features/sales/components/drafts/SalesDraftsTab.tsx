import { useCallback, useState, type FC } from 'react';
import { FileEdit, Play, Eye, Trash2, RefreshCw } from 'lucide-react';
import { useInvoices } from '../../hooks/index';
import { salesApi } from '../../api';
import { invoiceDraftsApi } from '@/core/api/invoiceDraftsApi';
import { useAuthStore } from '../../../auth/store';
import { useFeedbackStore } from '../../../feedback/store';
import { useSalesStore, type SalesCartItem } from '../../store';
import { formatCurrency } from '../../../../core/utils';
import PageLoader from '../../../../ui/base/PageLoader';
import EmptyState from '../../../../ui/base/EmptyState';
import { ConfirmModal } from '../../../../ui/base/ConfirmModal';

interface DraftInvoiceItem {
  id: string;
  invoiceNumber: string | null;
  customerName: string;
  itemCount: number;
  date: string;
  total: number;
  currencyCode?: string | null;
}

interface SalesDraftsTabProps {
  searchTerm: string;
  onViewDetails: (id: string) => void;
  onResumeDraft: () => void;
}

interface RawDraftItem {
  product_id?: string | null;
  description?: string | null;
  quantity?: number | null;
  unit_price?: number | null;
  discount_amount?: number | null;
  cost_price?: number | null;
  product?: {
    sku?: string | null;
    name_ar?: string | null;
    part_number?: string | null;
    brand?: string | null;
    cost_price?: number | null;
  } | null;
}

const str = (v: string | null | undefined, fallback = ''): string => v ?? fallback;
const num = (v: number | null | undefined, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

function mapDraftItem(it: RawDraftItem): SalesCartItem {
  const prod = it.product;
  const price = num(it.unit_price, 0);
  return {
    id: crypto.randomUUID(),
    productId: str(it.product_id),
    sku: str(prod?.sku),
    name: str(prod?.name_ar, str(it.description, 'صنف')),
    partNumber: str(prod?.part_number),
    brand: str(prod?.brand),
    quantity: num(it.quantity, 1) || 1,
    basePrice: price,
    price,
    discount: num(it.discount_amount, 0),
    costPrice: num(it.cost_price, num(prod?.cost_price, 0)),
  };
}

function applyDraftCustomer(detail: Record<string, unknown>): void {
  const { setCustomer, setMetadata } = useSalesStore.getState();
  const party = (detail.parties ?? detail.party) as
    | { id?: string; name?: string; phone?: string | null }
    | null
    | undefined;
  if (
    party !== null &&
    party !== undefined &&
    typeof party.id === 'string' &&
    party.id !== '' &&
    typeof party.name === 'string' &&
    party.name !== ''
  ) {
    const phone = typeof party.phone === 'string' && party.phone !== '' ? party.phone : undefined;
    setCustomer({ id: party.id, name: party.name, ...(phone !== undefined ? { phone } : {}) });
  }
  setMetadata('invoiceType', detail.payment_method === 'credit' ? 'credit' : 'cash');
}

function applyDraftToStore(detail: Record<string, unknown>): void {
  const { resetCart, setMetadata, calculateTotals } = useSalesStore.getState();
  resetCart();
  applyDraftCustomer(detail);
  const curr = (typeof detail.currency_code === 'string' ? detail.currency_code : 'SAR').toUpperCase();
  const rawRate = Number(detail.exchange_rate);
  const safeRate = curr === 'SAR' ? 1 : Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1;
  setMetadata('currency', curr);
  setMetadata('exchangeRate', safeRate);
  setMetadata('exchangeOperator', curr === 'YER' && safeRate > 1 ? 'divide' : 'multiply');
  if (typeof detail.issue_date === 'string' && detail.issue_date !== '') {
    setMetadata('issueDate', detail.issue_date.slice(0, 10));
  }
  if (typeof detail.payment_account_id === 'string' && detail.payment_account_id !== '') {
    setMetadata('cashboxId', detail.payment_account_id);
  }
  const advance = Number(detail.advance_payment);
  if (Number.isFinite(advance) && advance > 0) {
    setMetadata('paidAmount', advance);
  }
  if (typeof detail.notes === 'string') setMetadata('notes', detail.notes);
  if (typeof detail.id === 'string' && detail.id !== '') {
    setMetadata('serverDraftId', detail.id);
  }
  if (typeof detail.invoice_number === 'string' && detail.invoice_number !== '') {
    setMetadata('serverDraftNumber', detail.invoice_number);
  }
  const rawItems = (detail.invoice_items as RawDraftItem[] | undefined) ?? [];
  if (rawItems.length > 0) {
    const firstWh = (rawItems[0] as { source_warehouse_id?: string | null } | undefined)
      ?.source_warehouse_id;
    if (typeof firstWh === 'string' && firstWh !== '') {
      setMetadata('warehouseId', firstWh);
    }
    const mapped = rawItems.map(item => ({
      ...mapDraftItem(item),
      ...(typeof (item as { source_warehouse_id?: string | null }).source_warehouse_id === 'string'
        ? { sourceWarehouseId: (item as { source_warehouse_id: string }).source_warehouse_id }
        : {}),
    }));
    const hasDiscount = mapped.some(it => it.discount > 0);
    useSalesStore.setState({ items: mapped, ...(hasDiscount ? { showDiscount: true } : {}) });
  }
  calculateTotals();
}

const DraftRow: FC<{
  draft: DraftInvoiceItem;
  isResuming: boolean;
  isDeleting: boolean;
  onResume: (draft: DraftInvoiceItem) => void;
  onView: (id: string) => void;
  onDelete: (draft: DraftInvoiceItem) => void;
}> = ({ draft, isResuming, isDeleting, onResume, onView, onDelete }) => (
  <tr className="hover:bg-amber-50/40 dark:hover:bg-amber-950/20">
    <td className="px-3 py-2.5 font-mono text-sm font-extrabold text-blue-700 dark:text-blue-400">
      #{draft.invoiceNumber ?? 'مسودة'}
    </td>
    <td className="px-3 py-2.5 text-sm font-extrabold text-slate-900 dark:text-white">
      {draft.customerName}
    </td>
    <td className="px-3 py-2.5 text-center font-mono text-xs font-bold text-slate-700 dark:text-slate-300">
      {draft.itemCount}
    </td>
    <td className="px-3 py-2.5 text-center font-mono text-xs font-bold text-slate-600 dark:text-slate-300">
      {draft.date}
    </td>
    <td className="px-3 py-2.5 text-center font-mono text-sm font-black text-emerald-700 dark:text-emerald-400" dir="ltr">
      {formatCurrency(draft.total, draft.currencyCode ?? 'SAR')}
    </td>
    <td className="px-3 py-2.5">
      <div className="flex items-center justify-center gap-1.5">
        <button
          type="button"
          disabled={isResuming}
          onClick={() => { onResume(draft); }}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          <Play size={12} /> استكمال
        </button>
        <button
          type="button"
          onClick={() => { onView(draft.id); }}
          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300"
          title="معاينة المسودة"
        >
          <Eye size={14} />
        </button>
        <button
          type="button"
          disabled={isDeleting}
          onClick={() => { onDelete(draft); }}
          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
          title="حذف المسودة"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </td>
  </tr>
);

const DraftsTable: FC<{
  drafts: DraftInvoiceItem[];
  resumingId: string | null;
  deletingId: string | null;
  onRefresh: () => void;
  onResume: (draft: DraftInvoiceItem) => void;
  onViewDetails: (id: string) => void;
  onDelete: (draft: DraftInvoiceItem) => void;
}> = ({ drafts, resumingId, deletingId, onRefresh, onResume, onViewDetails, onDelete }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 dark:border-amber-900/50 dark:bg-amber-950/30">
      <div className="flex items-center gap-2 text-sm font-extrabold text-amber-900 dark:text-amber-200">
        <FileEdit size={16} />
        <span>مسودات فواتير المبيعات ({drafts.length})</span>
      </div>
      <button
        type="button"
        onClick={onRefresh}
        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
      >
        <RefreshCw size={13} /> تحديث
      </button>
    </div>
    <div className="overflow-x-auto overscroll-x-contain overscroll-y-auto touch-pan-x touch-pan-y touch-pinch-zoom rounded-xl border border-slate-200 bg-[var(--app-surface)] shadow-sm dark:border-slate-800">
      <table className="w-full text-right text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-black text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <tr>
            <th className="px-3 py-2.5">رقم المسودة</th>
            <th className="px-3 py-2.5">العميل</th>
            <th className="px-3 py-2.5 text-center">الأصناف</th>
            <th className="px-3 py-2.5 text-center">التاريخ</th>
            <th className="px-3 py-2.5 text-center">الإجمالي</th>
            <th className="px-3 py-2.5 text-center">إجراءات</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {drafts.map(draft => (
            <DraftRow
              key={draft.id}
              draft={draft}
              isResuming={resumingId === draft.id}
              isDeleting={deletingId === draft.id}
              onResume={onResume}
              onView={onViewDetails}
              onDelete={onDelete}
            />
          ))}
        </tbody>
      </table>
    </div>
  </div>
);

function useResumeDraft(onResumeDraft: () => void): {
  resumingId: string | null;
  handleResume: (draft: DraftInvoiceItem) => void;
} {
  const { user } = useAuthStore();
  const { showToast } = useFeedbackStore();
  const [resumingId, setResumingId] = useState<string | null>(null);

  const handleResume = useCallback(
    (draft: DraftInvoiceItem): void => {
      setResumingId(draft.id);
      void salesApi
        .getInvoiceDetails(draft.id, user?.company_id)
        .then(res => {
          const record = res as unknown as Record<string, unknown>;
          const detail = (record.data as Record<string, unknown> | undefined) ?? record;
          applyDraftToStore(detail);
          showToast(`تم تحميل المسودة #${draft.invoiceNumber ?? 'مسودة'} لاستكمال التحرير`, 'success');
          onResumeDraft();
        })
        .catch(() => {
          showToast('تعذر تحميل بيانات المسودة', 'error');
        })
        .finally(() => {
          setResumingId(null);
        });
    },
    [user?.company_id, showToast, onResumeDraft]
  );

  return { resumingId, handleResume };
}

export const SalesDraftsTab: FC<SalesDraftsTabProps> = ({
  searchTerm,
  onViewDetails,
  onResumeDraft,
}) => {
  const { showToast } = useFeedbackStore();
  const { resumingId, handleResume } = useResumeDraft(onResumeDraft);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DraftInvoiceItem | null>(null);
  const { data, isFetching, refetch } = useInvoices({
    type: 'sale',
    status: 'draft',
    searchTerm,
    limit: 100,
    page: 0,
  });
  const drafts: DraftInvoiceItem[] = data ?? [];

  const handleDelete = useCallback((draft: DraftInvoiceItem): void => {
    setDeleteTarget(draft);
  }, []);

  const confirmDelete = useCallback((): void => {
    if (!deleteTarget) return;
    const draft = deleteTarget;
    setDeletingId(draft.id);
    void invoiceDraftsApi
      .deleteDraft(draft.id)
      .then(() => {
        if (useSalesStore.getState().serverDraftId === draft.id) {
          useSalesStore.getState().setMetadata('serverDraftId', null);
          useSalesStore.getState().setMetadata('serverDraftNumber', null);
        }
        showToast('تم حذف المسودة بنجاح', 'success');
        void refetch();
      })
      .catch(err => {
        showToast(err instanceof Error ? err.message : 'تعذر حذف المسودة', 'error');
      })
      .finally(() => {
        setDeletingId(null);
        setDeleteTarget(null);
      });
  }, [deleteTarget, refetch, showToast]);

  if (isFetching && drafts.length === 0) return <PageLoader />;
  if (drafts.length === 0) {
    return (
      <EmptyState
        icon={FileEdit}
        title="لا توجد مسودات مبيعات محفوظة"
        description=""
      />
    );
  }

  return (
    <>
      <DraftsTable
        drafts={drafts}
        resumingId={resumingId}
        deletingId={deletingId}
        onRefresh={() => { void refetch(); }}
        onResume={handleResume}
        onViewDetails={onViewDetails}
        onDelete={handleDelete}
      />
      <ConfirmModal
        isOpen={deleteTarget !== null}
        onClose={() => {
          if (!deletingId) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
        title="حذف مسودة المبيعات"
        message={`هل أنت متأكد من حذف المسودة #${deleteTarget?.invoiceNumber ?? 'مسودة'}؟`}
        confirmLabel="حذف المسودة"
        cancelLabel="إلغاء"
        variant="danger"
        isLoading={Boolean(deletingId)}
      />
    </>
  );
};

export default SalesDraftsTab;
