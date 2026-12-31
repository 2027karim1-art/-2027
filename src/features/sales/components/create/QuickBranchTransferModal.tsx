import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Minus,
  Plus,
  Trash2,
  AlertTriangle,
  Package,
} from 'lucide-react';
import Modal from '../../../../ui/base/Modal';
import Button from '../../../../ui/base/Button';
import { useWarehouses } from '../../../inventory/hooks/useInventoryManagement';
import { transferService } from '../../../inventory/services/transferService';
import { listCompanyBranches, type BranchListItem } from '../../../branches/api';
import { useAuthStore } from '../../../auth/store';
import { useFeedbackStore } from '../../../feedback/store';
import { parseError } from '../../../../core/utils/errorUtils';
import { cn } from '../../../../core/utils';
import type { SalesCartItem } from '../../storeHelpers';

interface WarehouseOption {
  id: string;
  name_ar?: string;
  name?: string;
  branch_id?: string | null;
}

interface QuickBranchTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  cartItems: SalesCartItem[];
  defaultFromWarehouseId?: string;
  onTransferComplete?: (clearedCart: boolean) => void;
}

interface DraftTransferRow {
  productId: string;
  name: string;
  sku: string;
  quantity: number;
}

function getWarehouseLabel(w: WarehouseOption | undefined): string {
  return w?.name_ar || w?.name || 'المستودع';
}

/**
 * يختار تلقائياً المستودع الرئيسي/المحل التابع للفرع عند اختيار الفرع
 * (الأولوية لـ «المحل»، ثم «الرئيسي»، ثم أول مستودع في الفرع).
 */
function pickDefaultWarehouseForBranch(
  warehouses: WarehouseOption[],
  branchId: string
): WarehouseOption | undefined {
  const branchWhs = warehouses.filter(w => w.branch_id === branchId);
  if (branchWhs.length === 0) return undefined;
  return (
    branchWhs.find(w => getWarehouseLabel(w).includes('المحل')) ??
    branchWhs.find(w => getWarehouseLabel(w).includes('الرئيسي')) ??
    branchWhs[0]
  );
}

/** اختصار أنيق لاسم الفرع للعرض (مثل: «فرع وائل» بدل «فرع وائل النظاري») */
function formatShortBranchName(name: string): string {
  return name.replace(/\s*النظاري\s*$/u, '').trim() || name;
}

/**
 * مناقلة سريعة بين الفروع فقط مباشرةً من شاشة المبيعات.
 * تعرض الفروع فقط (فرع محمد / فرع غمدان / فرع وائل) وتختار مستودع كل فرع تلقائياً،
 * ثم تنفّذ `create_stock_transfer` دون إنشاء فاتورة بيع أو التأثير على الصندوق أو الذمم.
 */
export const QuickBranchTransferModal: React.FC<QuickBranchTransferModalProps> = ({
  isOpen,
  onClose,
  cartItems,
  defaultFromWarehouseId,
  onTransferComplete,
}) => {
  const { user } = useAuthStore();
  const { showToast } = useFeedbackStore();
  const queryClient = useQueryClient();
  const companyId = user?.company_id ?? '';

  const { data: warehousesRaw } = useWarehouses(null);
  const warehouses = useMemo(
    () => (Array.isArray(warehousesRaw) ? (warehousesRaw as WarehouseOption[]) : []),
    [warehousesRaw]
  );

  const { data: branches = [] } = useQuery<BranchListItem[]>({
    queryKey: ['company_branches_for_transfer', companyId],
    queryFn: () => listCompanyBranches(companyId),
    enabled: isOpen && Boolean(companyId),
    staleTime: 5 * 60 * 1000,
  });

  const [fromBranchId, setFromBranchId] = useState('');
  const [toBranchId, setToBranchId] = useState('');
  const [rows, setRows] = useState<DraftTransferRow[]>([]);
  const [notes, setNotes] = useState('');
  const [clearCartAfter, setClearCartAfter] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const validCart = cartItems
      .filter(i => Boolean(i.productId) && Number(i.quantity) > 0)
      .map(i => ({
        productId: i.productId,
        name: i.name || i.sku || 'صنف',
        sku: i.sku || '',
        quantity: Number(i.quantity),
      }));
    setRows(validCart);
    setNotes('');
    setClearCartAfter(true);
    idempotencyKeyRef.current = null;
  }, [isOpen, cartItems]);

  useEffect(() => {
    if (!isOpen || branches.length === 0) return;
    const defaultWh = warehouses.find(w => w.id === defaultFromWarehouseId);
    const initialBranchId =
      defaultWh?.branch_id && branches.some(b => b.id === defaultWh.branch_id)
        ? defaultWh.branch_id
        : (user?.branch_id && branches.some(b => b.id === user.branch_id)
            ? user.branch_id
            : (branches[0]?.id ?? ''));
    setFromBranchId(initialBranchId);
    setToBranchId(prev => (prev && prev !== initialBranchId ? prev : ''));
  }, [isOpen, branches, warehouses, defaultFromWarehouseId, user?.branch_id]);

  if (!isOpen) return null;

  const fromBranch = branches.find(b => b.id === fromBranchId);
  const toBranch = branches.find(b => b.id === toBranchId);
  const destinationBranches = branches.filter(b => b.id !== fromBranchId);

  // Use the exact active sales warehouse if it belongs to the source branch
  const fromWarehouse = (() => {
    if (!fromBranchId) return undefined;
    const explicit = warehouses.find(
      w => w.id === defaultFromWarehouseId && w.branch_id === fromBranchId
    );
    return explicit ?? pickDefaultWarehouseForBranch(warehouses, fromBranchId);
  })();
  const toWarehouse = toBranchId
    ? pickDefaultWarehouseForBranch(warehouses, toBranchId)
    : undefined;

  const totalUnits = rows.reduce((sum, r) => sum + (Number.isFinite(r.quantity) ? r.quantity : 0), 0);
  const rowProductIds = useMemo(() => rows.map(r => r.productId), [rows]);

  const { data: availableStockMap = {}, isFetching: isLoadingStock } = useQuery<
    Record<string, number>
  >({
    queryKey: ['quick_transfer_available_stock', companyId, fromWarehouse?.id, rowProductIds],
    queryFn: () =>
      transferService.getAvailableStockForWarehouse(
        companyId,
        fromWarehouse?.id ?? '',
        rowProductIds
      ),
    enabled: isOpen && Boolean(companyId) && Boolean(fromWarehouse?.id) && rowProductIds.length > 0,
    staleTime: 10 * 1000,
  });

  const shortageItems = useMemo(
    () =>
      !isLoadingStock && Boolean(fromWarehouse?.id)
        ? rows.filter(r => (availableStockMap[r.productId] ?? 0) < r.quantity)
        : [],
    [rows, availableStockMap, isLoadingStock, fromWarehouse?.id]
  );

  const canSubmit =
    Boolean(companyId && user?.id) &&
    Boolean(fromWarehouse?.id) &&
    Boolean(toWarehouse?.id) &&
    fromWarehouse?.id !== toWarehouse?.id &&
    rows.length > 0 &&
    rows.every(r => Number.isFinite(r.quantity) && r.quantity > 0) &&
    shortageItems.length === 0 &&
    !isSubmitting;

  const updateRowQty = (productId: string, nextQty: number) => {
    setRows(prev =>
      prev.map(r => (r.productId === productId ? { ...r, quantity: Math.max(1, nextQty) } : r))
    );
  };

  const removeRow = (productId: string) => {
    setRows(prev => prev.filter(r => r.productId !== productId));
  };

  const handleSubmit = async (): Promise<void> => {
    if (
      submitLockRef.current ||
      !canSubmit ||
      !companyId ||
      !user?.id ||
      !fromWarehouse?.id ||
      !toWarehouse?.id
    ) {
      return;
    }
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      if (!idempotencyKeyRef.current) {
        const rand =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        idempotencyKeyRef.current = `quick_trf:${rand}`;
      }

      await transferService.createTransfer({
        company_id: companyId,
        user_id: user.id,
        from_warehouse_id: fromWarehouse.id,
        to_warehouse_id: toWarehouse.id,
        items: rows.map(r => ({ product_id: r.productId, quantity: r.quantity })),
        notes:
          notes.trim() ||
          `مناقلة سريعة من ${formatShortBranchName(fromBranch?.name ?? 'الفرع')} إلى ${formatShortBranchName(toBranch?.name ?? 'الفرع')}`,
        idempotency_key: idempotencyKeyRef.current,
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transfers'] }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['products_paginated'] }),
        queryClient.invalidateQueries({ queryKey: ['products_search'] }),
        queryClient.invalidateQueries({ queryKey: ['stocked_products'] }),
        queryClient.invalidateQueries({ queryKey: ['warehouse_products'] }),
      ]);

      showToast(
        `تمت مناقلة ${rows.length} صنف (${totalUnits} قطعة) إلى ${formatShortBranchName(toBranch?.name ?? 'الفرع')}`,
        'success'
      );
      onTransferComplete?.(clearCartAfter);
      onClose();
    } catch (err) {
      showToast(`فشلت المناقلة: ${parseError(err).message}`, 'error');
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
      title="مناقلة سريعة بين الفروع"
      description="مناقلة مخزنية نقية مباشرة من سلة البيع — لا تؤثر على المبيعات أو الصندوق أو الذمم"
      size="lg"
      footer={
        <div className="flex w-full items-center gap-2">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting} className="min-w-[96px]">
            إلغاء
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            isLoading={isSubmitting}
            disabled={!canSubmit}
            variant="success"
            className="flex-1 font-black"
          >
            {toBranch
              ? `مناقلة إلى ${formatShortBranchName(toBranch.name)} (${totalUnits} قطعة)`
              : `اختر الفرع المستلم أولاً`}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-right">
        {/* Visual Transfer Route Banner */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl border border-emerald-200/80 bg-gradient-to-l from-emerald-50 via-white to-blue-50/70 p-3 dark:border-emerald-900/50 dark:from-emerald-950/30 dark:via-slate-900 dark:to-blue-950/30">
          <div className="min-w-0">
            <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
              من فرع (المصدر)
            </span>
            <p className="truncate text-sm font-black text-slate-900 dark:text-slate-100">
              {fromBranch ? formatShortBranchName(fromBranch.name) : '...'}
            </p>
            {fromWarehouse && (
              <span className="mt-0.5 inline-block rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {getWarehouseLabel(fromWarehouse)}
              </span>
            )}
          </div>

          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
            <ArrowLeft size={16} />
          </div>

          <div className="min-w-0 text-left">
            <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
              إلى فرع (المستلم)
            </span>
            <p
              className={cn(
                'truncate text-sm font-black',
                toBranch
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-400 dark:text-slate-500'
              )}
            >
              {toBranch ? formatShortBranchName(toBranch.name) : 'لم يُختر بعد'}
            </p>
            {toWarehouse && (
              <span className="mt-0.5 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                {getWarehouseLabel(toWarehouse)}
              </span>
            )}
          </div>
        </div>

        {/* Source Branch Quick Switcher (only shown if more than 1 branch) */}
        {branches.length > 2 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              تغيير فرع المصدر:
            </span>
            {branches.map(b => {
              const isFrom = fromBranchId === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setFromBranchId(b.id);
                    if (toBranchId === b.id) setToBranchId('');
                  }}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition-colors',
                    isFrom
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-blue-500 dark:bg-blue-600'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  )}
                >
                  {formatShortBranchName(b.name)}
                </button>
              );
            })}
          </div>
        )}

        {/* Destination Branch Cards — BRANCHES ONLY */}
        <div className="space-y-1.5">
          <label className="block text-xs font-black text-slate-800 dark:text-slate-200">
            اختر الفرع المستلم <span className="text-rose-500">*</span>
          </label>
          {destinationBranches.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle size={15} />
              <span>لا توجد فروع أخرى متاحة للمناقلة</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {destinationBranches.map(b => {
                const selected = toBranchId === b.id;
                const branchWh = pickDefaultWarehouseForBranch(warehouses, b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setToBranchId(b.id)}
                    className={cn(
                      'group flex items-center justify-between rounded-2xl border-2 px-3.5 py-3 text-right transition-all active:scale-[0.99]',
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 shadow-sm ring-2 ring-emerald-500/20 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-emerald-700'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors',
                          selected
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-500 group-hover:bg-emerald-100 group-hover:text-emerald-700 dark:bg-slate-700 dark:text-slate-300'
                        )}
                      >
                        <Building2 size={18} />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black">
                          {formatShortBranchName(b.name)}
                        </p>
                        {branchWh && (
                          <p className="truncate text-[10px] font-bold text-slate-500 dark:text-slate-400">
                            الاستلام في: {getWarehouseLabel(branchWh)}
                          </p>
                        )}
                      </div>
                    </div>
                    {selected && (
                      <CheckCircle2 size={20} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Cart Items with Touch-Friendly Quantity Stepper */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-slate-200">
              <Package size={14} className="text-blue-600 dark:text-blue-400" />
              الأصناف المراد مناقلتها
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {rows.length} صنف • {totalUnits} قطعة
            </span>
          </div>

          {shortageItems.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>
                لا يوجد رصيد متاح كافٍ في «{getWarehouseLabel(fromWarehouse)}» لـ{' '}
                {shortageItems.length === 1 ? 'صنف واحد' : `${shortageItems.length} أصناف`}.
                عدّل الكمية أو قم بتوريد/جرد الرصيد أولاً.
              </span>
            </div>
          )}

          {rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs font-bold text-slate-400 dark:border-slate-700">
              لا توجد أصناف في السلة حالياً
            </div>
          ) : (
            <div className="custom-scrollbar max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-700 dark:bg-slate-900/50">
              {rows.map(row => {
                const avail = availableStockMap[row.productId] ?? 0;
                const isShort = !isLoadingStock && Boolean(fromWarehouse?.id) && avail < row.quantity;
                return (
                <div
                  key={row.productId}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 shadow-xs',
                    isShort
                      ? 'border-rose-300 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/25'
                      : 'border-slate-200/80 bg-white dark:border-slate-700 dark:bg-slate-800'
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-black text-slate-900 dark:text-slate-100">
                      {row.name}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {row.sku && (
                        <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          {row.sku}
                        </span>
                      )}
                      {!isLoadingStock && fromWarehouse?.id && (
                        <span
                          className={cn(
                            'inline-block rounded px-1.5 py-0.5 text-[10px] font-black',
                            isShort
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          )}
                        >
                          المتاح: {avail}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => updateRowQty(row.productId, row.quantity - 1)}
                      disabled={row.quantity <= 1}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200"
                      aria-label="إنقاص الكمية"
                    >
                      <Minus size={12} />
                    </button>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={row.quantity}
                      onChange={e => updateRowQty(row.productId, Number(e.target.value))}
                      className="h-7 w-12 rounded-lg border border-slate-300 bg-white text-center font-mono text-xs font-black text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => updateRowQty(row.productId, row.quantity + 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200"
                      aria-label="زيادة الكمية"
                    >
                      <Plus size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeRow(row.productId)}
                      className="mr-1 rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="إزالة الصنف"
                      aria-label="إزالة الصنف"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Notes & Auto-clear toggle */}
        <div className="space-y-2">
          <input
            type="text"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="ملاحظة أو سبب المناقلة (اختياري)..."
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
          />

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
            <input
              type="checkbox"
              checked={clearCartAfter}
              onChange={e => setClearCartAfter(e.target.checked)}
              className="h-4 w-4 rounded accent-emerald-600"
            />
            <span>تفريغ سلة المبيعات تلقائياً بعد نجاح المناقلة (لمنع البيع المزدوج)</span>
          </label>
        </div>
      </div>
    </Modal>
  );
};
