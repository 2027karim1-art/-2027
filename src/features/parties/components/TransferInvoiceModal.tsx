import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Loader2, Search, AlertTriangle } from 'lucide-react';
import Modal from '@/ui/base/Modal';
import Button from '@/ui/base/Button';
import { useAuthStore } from '@/features/auth/store';
import { useFeedbackStore } from '@/features/feedback/store';
import { formatLocalDate } from '@/core/utils/dateUtils';
import { formatCurrency } from '@/core/utils';
import { partyTransfersApi } from '../api/transfersApi';

interface TransferInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: {
    id: string;
    invoice_number?: string | null;
    party_id?: string | null;
    party_name?: string | null;
    total_amount?: number | string | null;
    currency_code?: string | null;
    type?: string | null;
    payment_method?: string | null;
  } | null;
  onTransferred?: () => void;
}

export const TransferInvoiceModal: React.FC<TransferInvoiceModalProps> = ({
  isOpen,
  onClose,
  invoice,
  onTransferred,
}) => {
  const { user } = useAuthStore();
  const { showToast } = useFeedbackStore();
  const queryClient = useQueryClient();
  const companyId = user?.company_id ?? '';

  const [search, setSearch] = useState('');
  const [targetPartyId, setTargetPartyId] = useState('');
  const [transferDate, setTransferDate] = useState(formatLocalDate(new Date()));
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setTargetPartyId('');
      setReason('');
      setTransferDate(formatLocalDate(new Date()));
      idempotencyKeyRef.current = null;
    }
  }, [isOpen, invoice?.id]);

  const { data: parties = [], isLoading: isLoadingParties } = useQuery({
    queryKey: ['transferable_parties', companyId, invoice?.party_id],
    queryFn: () => partyTransfersApi.listActiveParties(companyId, invoice?.party_id ?? undefined),
    enabled: isOpen && Boolean(companyId),
    staleTime: 60 * 1000,
  });

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return parties.slice(0, 60);
    return parties
      .filter(p => p.name.toLowerCase().includes(q) || (p.phone ?? '').includes(q))
      .slice(0, 60);
  }, [parties, search]);

  const selectedParty = useMemo(
    () => parties.find(p => p.id === targetPartyId) ?? null,
    [parties, targetPartyId]
  );

  if (!isOpen || !invoice) return null;

  const amount = Number(invoice.total_amount ?? 0);
  const currency = (invoice.currency_code || 'SAR').toUpperCase();
  const isCash = (invoice.payment_method ?? 'cash') === 'cash';

  const handleSubmit = async (): Promise<void> => {
    if (submitLockRef.current || isSubmitting || !companyId || !targetPartyId) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = `inv_trf:${invoice.id}:${targetPartyId}:${Date.now()}`;
      }
      const res = await partyTransfersApi.transferInvoiceParty({
        companyId,
        invoiceId: invoice.id,
        toPartyId: targetPartyId,
        reason,
        transferDate,
        idempotencyKey: idempotencyKeyRef.current,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['invoices'] }),
        queryClient.invalidateQueries({ queryKey: ['invoice_details', invoice.id] }),
        queryClient.invalidateQueries({ queryKey: ['parties'] }),
        queryClient.invalidateQueries({ queryKey: ['party_statement'] }),
        queryClient.invalidateQueries({ queryKey: ['journal_entries'] }),
      ]);
      showToast(
        res.entry_number
          ? `تم تحويل الفاتورة بنجاح وإنشاء قيد التسوية رقم #${res.entry_number}`
          : 'تم تحويل الفاتورة بنجاح',
        'success'
      );
      onTransferred?.();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحويل الفاتورة', 'error');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      icon={ArrowLeftRight}
      title={`تحويل الفاتورة #${invoice.invoice_number || ''} إلى عميل آخر`}
      description="نقل ملكية الفاتورة مع قيد إعادة تصنيف مزدوج متوازن دون المساس بالقيود التاريخية أو المخزون"
      size="lg"
      footer={
        <div className="flex w-full gap-2">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting} className="flex-1">
            إلغاء
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            isLoading={isSubmitting}
            disabled={isSubmitting || !targetPartyId}
            className="flex-1"
          >
            تأكيد تحويل الفاتورة
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-right">
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/70">
          <div>
            <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
              الطرف الحالي
            </span>
            <span className="font-black text-slate-900 dark:text-slate-100">
              {invoice.party_name || 'غير محدد'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
              قيمة الفاتورة
            </span>
            <span dir="ltr" className="font-mono font-black text-blue-700 dark:text-blue-400">
              {formatCurrency(amount, currency)}
            </span>
          </div>
        </div>

        {isCash && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] font-bold text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>هذه فاتورة نقدية — سيتم نقل اسم العميل على الفاتورة دون إنشاء قيد ذمم.</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
            العميل / الطرف المستلم <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="ابحث بالاسم أو رقم الهاتف..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-xs font-bold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div className="custom-scrollbar max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
            {isLoadingParties ? (
              <div className="flex items-center justify-center p-4 text-xs font-bold text-slate-400">
                <Loader2 size={14} className="ml-1 animate-spin" /> جاري تحميل الأطراف...
              </div>
            ) : filteredParties.length === 0 ? (
              <div className="p-3 text-center text-xs text-slate-400">لا توجد نتائج مطابقة</div>
            ) : (
              filteredParties.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setTargetPartyId(p.id)}
                  className={`flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-right text-xs transition-colors last:border-b-0 dark:border-slate-800 ${
                    targetPartyId === p.id
                      ? 'bg-blue-50 font-black text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  <span className="mr-2 shrink-0 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {p.phone || (p.type === 'supplier' ? 'مورد' : p.type === 'both' ? 'عميل/مورد' : 'عميل')}
                  </span>
                </button>
              ))
            )}
          </div>
          {selectedParty && (
            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
              المحدد: {selectedParty.name}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
              تاريخ التحويل
            </label>
            <input
              type="date"
              value={transferDate}
              onChange={e => setTransferDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
              السبب / البيان
            </label>
            <input
              type="text"
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="مثال: تصحيح تسجيل فاتورة"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
};
