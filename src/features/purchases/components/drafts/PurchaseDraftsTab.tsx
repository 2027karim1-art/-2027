import { useCallback, useState, type FC } from 'react';
import { FileEdit, Play, Eye, Trash2, RefreshCw } from 'lucide-react';
import { usePurchases } from '../../hooks';
import { purchasesApi } from '../../api';
import { invoiceDraftsApi } from '@/core/api/invoiceDraftsApi';
import { useAuthStore } from '../../../auth/store';
import { useFeedbackStore } from '../../../feedback/store';
import { usePurchaseStore, type PurchaseInvoiceItem } from '../../store';
import { formatCurrency } from '@/core/utils';
import PageLoader from '@/ui/base/PageLoader';
import EmptyState from '@/ui/base/EmptyState';

interface PurchaseDraftRow {
  id: string;
  invoice_number?: string | null;
  issue_date?: string | null;
  total_amount?: number | null;
  total_document_amount?: number | null;
  currency_code?: string | null;
  item_count?: number | null;
  party?: { name?: string | null } | null;
}

interface PurchaseDraftsTabProps {
  searchTerm: string;
  onViewDetails: (id: string) => void;
  onResumeDraft: () => void;
}

interface RawPurchaseDraftItem {
  product_id?: string | null;
  description?: string | null;
  quantity?: number | null;
  unit_price?: number | null;
  cost_price?: number | null;
  discount_amount?: number | null;
  source_warehouse_id?: string | null;
  product?: {
    sku?: string | null;
    name_ar?: string | null;
    part_number?: string | null;
    brand?: string | null;
  } | null;
}

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

function mapDraftItem(item: RawPurchaseDraftItem): PurchaseInvoiceItem {
  const prod = item.product;
  return {
    id: crypto.randomUUID(),
    productId: item.product_id ?? '',
    sku: prod?.sku ?? '',
    partNumber: prod?.part_number ?? '',
    brand: prod?.brand ?? '',
    name: prod?.name_ar ?? item.description ?? 'صنف',
    quantity: num(item.quantity, 1) || 1,
    costPrice: num(item.unit_price ?? item.cost_price, 0),
    discount: num(item.discount_amount, 0),
  };
}

function applyPurchaseDraftToStore(detail: Record<string, unknown>): void {
  const store = usePurchaseStore.getState();
  const party = (detail.party ?? detail.parties) as { id?: string; name?: string } | null | undefined;
  const rawItems = (detail.invoice_items as RawPurchaseDraftItem[] | undefined) ?? [];
  const mappedItems = rawItems.map(mapDraftItem);
  while (mappedItems.length < 6) {
    mappedItems.push({
      id: crypto.randomUUID(),
      productId: '',
      sku: '',
      partNumber: '',
      brand: '',
      name: '',
      quantity: 0,
      costPrice: 0,
      discount: 0,
    });
  }

  const curr = (typeof detail.currency_code === 'string' ? detail.currency_code : 'SAR').toUpperCase();
  const rawRate = num(detail.exchange_rate, 1);
  const firstWh = rawItems.find(it => typeof it.source_warehouse_id === 'string')?.source_warehouse_id;
  const hasDiscount = mappedItems.some(it => it.discount > 0);
  const rawInvoiceNum = typeof detail.invoice_number === 'string' ? detail.invoice_number : '';

  store.loadCartState({
    items: mappedItems,
    supplier:
      party && typeof party.id === 'string' && party.id !== '' && typeof party.name === 'string'
        ? { id: party.id, name: party.name }
        : null,
    currency: curr,
    exchangeRate: curr === 'SAR' ? 1 : rawRate > 0 ? rawRate : 1,
    invoiceType: detail.payment_method === 'credit' ? 'credit' : 'cash',
    cashboxId: typeof detail.payment_account_id === 'string' ? detail.payment_account_id : '',
    warehouseId: typeof firstWh === 'string' ? firstWh : '',
    paidAmount: num(detail.advance_payment, 0),
    notes: typeof detail.notes === 'string' ? detail.notes : '',
    issueDate:
      typeof detail.issue_date === 'string' && detail.issue_date !== ''
        ? detail.issue_date.slice(0, 10)
        : store.issueDate,
    invoiceNumber: rawInvoiceNum.startsWith('DRF-') ? '' : rawInvoiceNum,
    showDiscount: hasDiscount,
    serverDraftId: typeof detail.id === 'string' && detail.id !== '' ? detail.id : null,
    serverDraftNumber: rawInvoiceNum || null,
  });
}

export const PurchaseDraftsTab: FC<PurchaseDraftsTabProps> = ({
  searchTerm,
  onViewDetails,
  onResumeDraft,
}) => {
  const { user } = useAuthStore();
  const { showToast } = useFeedbackStore();
  const [resumingId, setResumingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data, isFetching, refetch } = usePurchases({
    type: 'purchase',
    status: 'draft',
    searchTerm,
    limit: 100,
    page: 0,
  });

  const drafts = (data ?? []) as unknown as PurchaseDraftRow[];

  const handleResume = useCallback(
    (draft: PurchaseDraftRow): void => {
      setResumingId(draft.id);
      void purchasesApi
        .getPurchaseDetails(draft.id, user?.company_id)
        .then(res => {
          if (res.error || !res.data) throw res.error ?? new Error('not_found');
          applyPurchaseDraftToStore(res.data as unknown as Record<string, unknown>);
          showToast(`تم تحميل مسودة المشتريات #${draft.invoice_number ?? 'مسودة'}`, 'success');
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

  const handleDelete = useCallback(
    (draft: PurchaseDraftRow): void => {
      if (!window.confirm(`هل أنت متأكد من حذف المسودة #${draft.invoice_number ?? 'مسودة'}؟`)) {
        return;
      }
      setDeletingId(draft.id);
      void invoiceDraftsApi
        .deleteDraft(draft.id)
        .then(() => {
          if (usePurchaseStore.getState().serverDraftId === draft.id) {
            usePurchaseStore.getState().setMetadata('serverDraftId', null);
            usePurchaseStore.getState().setMetadata('serverDraftNumber', null);
          }
          showToast('تم حذف المسودة بنجاح', 'success');
          void refetch();
        })
        .catch(err => {
          showToast(err instanceof Error ? err.message : 'تعذر حذف المسودة', 'error');
        })
        .finally(() => {
          setDeletingId(null);
        });
    },
    [refetch, showToast]
  );

  if (isFetching && drafts.length === 0) return <PageLoader />;
  if (drafts.length === 0) {
    return (
      <EmptyState
        icon={FileEdit}
        title="لا توجد مسودات مشتريات محفوظة"
        description=""
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 dark:border-amber-900/50 dark:bg-amber-950/30">
        <div className="flex items-center gap-2 text-sm font-extrabold text-amber-900 dark:text-amber-200">
          <FileEdit size={16} />
          <span>مسودات فواتير المشتريات ({drafts.length})</span>
        </div>
        <button
          type="button"
          onClick={() => {
            void refetch();
          }}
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
              <th className="px-3 py-2.5">المورد</th>
              <th className="px-3 py-2.5 text-center">الأصناف</th>
              <th className="px-3 py-2.5 text-center">التاريخ</th>
              <th className="px-3 py-2.5 text-center">الإجمالي</th>
              <th className="px-3 py-2.5 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {drafts.map(draft => {
              const curr = draft.currency_code || 'SAR';
              const displayTotal =
                curr !== 'SAR' && (draft.total_document_amount ?? 0) > 0
                  ? Number(draft.total_document_amount)
                  : Number(draft.total_amount ?? 0);
              return (
                <tr key={draft.id} className="hover:bg-amber-50/40 dark:hover:bg-amber-950/20">
                  <td className="px-3 py-2.5 font-mono text-sm font-extrabold text-blue-700 dark:text-blue-400">
                    #{draft.invoice_number ?? 'مسودة'}
                  </td>
                  <td className="px-3 py-2.5 text-sm font-extrabold text-slate-900 dark:text-white">
                    {draft.party?.name ?? 'مورد عام'}
                  </td>
                  <td className="px-3 py-2.5 text-center font-mono text-xs font-bold text-slate-700 dark:text-slate-300">
                    {draft.item_count ?? 0}
                  </td>
                  <td className="px-3 py-2.5 text-center font-mono text-xs font-bold text-slate-600 dark:text-slate-300">
                    {draft.issue_date ?? '---'}
                  </td>
                  <td
                    className="px-3 py-2.5 text-center font-mono text-sm font-black text-emerald-700 dark:text-emerald-400"
                    dir="ltr"
                  >
                    {formatCurrency(displayTotal, curr)}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        disabled={resumingId === draft.id}
                        onClick={() => {
                          handleResume(draft);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Play size={12} /> استكمال
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onViewDetails(draft.id);
                        }}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300"
                        title="معاينة المسودة"
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === draft.id}
                        onClick={() => {
                          handleDelete(draft);
                        }}
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                        title="حذف المسودة"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default PurchaseDraftsTab;
