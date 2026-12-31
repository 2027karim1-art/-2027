import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Loader2, Search } from 'lucide-react';
import Modal from '@/ui/base/Modal';
import Button from '@/ui/base/Button';
import { useAuthStore } from '@/features/auth/store';
import { useFeedbackStore } from '@/features/feedback/store';
import { formatLocalDate } from '@/core/utils/dateUtils';
import { partyTransfersApi } from '../api/transfersApi';

interface TransferDebtModalProps {
  isOpen: boolean;
  onClose: () => void;
  fromParty: {
    id: string;
    name: string;
    type?: string;
  } | null;
  defaultCurrency?: string;
  onTransferred?: () => void;
}

export const TransferDebtModal: React.FC<TransferDebtModalProps> = ({
  isOpen,
  onClose,
  fromParty,
  defaultCurrency = 'SAR',
  onTransferred,
}) => {
  const { user } = useAuthStore();
  const { showToast } = useFeedbackStore();
  const queryClient = useQueryClient();
  const companyId = user?.company_id ?? '';

  const [search, setSearch] = useState('');
  const [targetPartyId, setTargetPartyId] = useState('');
  const [amount, setAmount] = useState('');
  const [currencyCode, setCurrencyCode] = useState(
    defaultCurrency && defaultCurrency !== 'ALL' ? defaultCurrency.toUpperCase() : 'SAR'
  );
  const [exchangeRate, setExchangeRate] = useState('1');
  const [accountSide, setAccountSide] = useState<'ar' | 'ap'>(
    fromParty?.type === 'supplier' ? 'ap' : 'ar'
  );
  const [transferDate, setTransferDate] = useState(formatLocalDate(new Date()));
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setTargetPartyId('');
      setAmount('');
      setReason('');
      setCurrencyCode(
        defaultCurrency && defaultCurrency !== 'ALL' ? defaultCurrency.toUpperCase() : 'SAR'
      );
      setExchangeRate('1');
      setAccountSide(fromParty?.type === 'supplier' ? 'ap' : 'ar');
      setTransferDate(formatLocalDate(new Date()));
      idempotencyKeyRef.current = null;
    }
  }, [isOpen, fromParty?.id, fromParty?.type, defaultCurrency]);

  const { data: parties = [], isLoading: isLoadingParties } = useQuery({
    queryKey: ['transferable_parties', companyId, fromParty?.id],
    queryFn: () => partyTransfersApi.listActiveParties(companyId, fromParty?.id),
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

  if (!isOpen || !fromParty) return null;

  const parsedAmount = Number(amount);
  const parsedRate = Number(exchangeRate);
  const canSubmit =
    Boolean(targetPartyId) &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    Number.isFinite(parsedRate) &&
    parsedRate > 0 &&
    !isSubmitting;

  const handleSubmit = async (): Promise<void> => {
    if (submitLockRef.current || !canSubmit || !companyId) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = `debt_trf:${fromParty.id}:${targetPartyId}:${parsedAmount}:${Date.now()}`;
      }
      const res = await partyTransfersApi.transferPartyDebt({
        companyId,
        fromPartyId: fromParty.id,
        toPartyId: targetPartyId,
        amount: parsedAmount,
        currencyCode,
        exchangeRate: currencyCode === 'SAR' ? 1 : parsedRate,
        accountSide,
        reason,
        transferDate,
        idempotencyKey: idempotencyKeyRef.current,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['parties'] }),
        queryClient.invalidateQueries({ queryKey: ['party_statement'] }),
        queryClient.invalidateQueries({ queryKey: ['journal_entries'] }),
      ]);
      showToast(
        `تم تحويل المبلغ بنجاح (قيد التسوية رقم #${res.entry_number ?? '---'})`,
        'success'
      );
      onTransferred?.();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحويل الدين', 'error');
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
      title="تحويل دين / رصيد إلى طرف آخر"
      description={`نقل مبلغ من حساب "${fromParty.name}" إلى حساب طرف آخر بقيد تسوية متوازن`}
      size="lg"
      footer={
        <div className="flex w-full gap-2">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting} className="flex-1">
            إلغاء
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            isLoading={isSubmitting}
            disabled={!canSubmit}
            className="flex-1"
          >
            تأكيد تحويل الدين
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-right">
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/70">
          <button
            type="button"
            onClick={() => setAccountSide('ar')}
            className={`rounded-lg border px-2 py-1.5 font-bold transition-colors ${
              accountSide === 'ar'
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            مديونية عميل (1100)
          </button>
          <button
            type="button"
            onClick={() => setAccountSide('ap')}
            className={`rounded-lg border px-2 py-1.5 font-bold transition-colors ${
              accountSide === 'ap'
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            التزام مورد (2100)
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-1">
            <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
              المبلغ <span className="text-rose-500">*</span>
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="0.00"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
              العملة
            </label>
            <select
              value={currencyCode}
              onChange={e => setCurrencyCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="SAR">SAR</option>
              <option value="YER">YER</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
              سعر الصرف
            </label>
            <input
              type="number"
              min="0.0001"
              step="0.0001"
              disabled={currencyCode === 'SAR'}
              value={currencyCode === 'SAR' ? '1' : exchangeRate}
              onChange={e => setExchangeRate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-bold text-slate-900 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
            الطرف المستلم <span className="text-rose-500">*</span>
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
          <div className="custom-scrollbar max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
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
              placeholder="مثال: تحويل رصيد بناءً على موافقة العميل"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
};
