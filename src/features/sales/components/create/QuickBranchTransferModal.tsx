import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, CheckCircle2, Database, Trash2, AlertTriangle } from 'lucide-react';
import Modal from '../../../../ui/base/Modal';
import Button from '../../../../ui/base/Button';
import { useWarehouses } from '../../../inventory/hooks/useInventoryManagement';
import { transferService } from '../../../inventory/services/transferService';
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

/**
 * مناقلة سريعة لفرع/مستودع آخر مباشرةً من شاشة المبيعات.
 * تسحب الأصناف الموجودة في سلة البيع الحالية وتنفّذ `create_stock_transfer`
 * دون إنشاء فاتورة بيع وهمية أو التأثير على الصندوق أو الذمم.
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
  const { data: warehousesRaw } = useWarehouses(null);
  const warehouses = useMemo(
    () => (Array.isArray(warehousesRaw) ? (warehousesRaw as WarehouseOption[]) : []),
    [warehousesRaw]
  );

  const [fromWh, setFromWh] = useState('');
  const [toWh, setToWh] = useState('');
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

    const initialFrom =
      defaultFromWarehouseId && warehouses.some(w => w.id === defaultFromWarehouseId)
        ? defaultFromWarehouseId
        : (warehouses[0]?.id ?? '');
    setFromWh(initialFrom);

    const otherWarehouses = warehouses.filter(w => w.id !== initialFrom);
    setToWh(otherWarehouses.length === 1 ? (otherWarehouses[0]?.id ?? '') : '');
  }, [isOpen, cartItems, defaultFromWarehouseId, warehouses]);

  if (!isOpen) return null;

  const destinationOptions = warehouses.filter(w => w.id !== fromWh);
  const canSubmit =
    Boolean(user?.company_id && user?.id) &&
    Boolean(fromWh) &&
    Boolean(toWh) &&
    fromWh !== toWh &&
    rows.length > 0 &&
    rows.every(r => Number.isFinite(r.quantity) && r.quantity > 0) &&
    !isSubmitting;

  const updateRowQty = (productId: string, nextQty: number) => {
    setRows(prev =>
      prev.map(r => (r.productId === productId ? { ...r, quantity: Math.max(0, nextQty) } : r))
    );
  };

  const removeRow = (productId: string) => {
    setRows(prev => prev.filter(r => r.productId !== productId));
  };

  const handleSubmit = async (): Promise<void> => {
    if (submitLockRef.current || !canSubmit || !user?.company_id || !user?.id) return;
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
        company_id: user.company_id,
        user_id: user.id,
        from_warehouse_id: fromWh,
        to_warehouse_id: toWh,
        items: rows.map(r => ({ product_id: r.productId, quantity: r.quantity })),
        notes: notes.trim() || 'مناقلة سريعة من شاشة المبيعات',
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

      showToast(`تمت مناقلة ${rows.length} صنف بنجاح دون إنشاء فاتورة بيع`, 'success');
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
      title="مناقلة سريعة إلى فرع / مستودع آخر"
      description="تحويل الأصناف الموجودة في السلة كمناقلة مخزنية مباشرة بدلاً من فاتورة بيع"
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
            variant="success"
            className="flex-1"
          >
            تنفيذ المناقلة ({rows.length} صنف)
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-right">
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 p-2.5 text-[11px] font-bold text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
          <ArrowLeftRight size={15} className="mt-0.5 shrink-0" />
          <span>
            تُنفَّذ كمناقلة مخزنية نقية بين المستودعات (لا تؤثر على المبيعات أو الصندوق أو مديونية العملاء).
          </span>
        </div>

        {/* Source warehouse */}
        <div className="space-y-1">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
            من مستودع (المصدر)
          </label>
          <select
            value={fromWh}
            onChange={e => {
              const nextFrom = e.target.value;
              setFromWh(nextFrom);
              if (toWh === nextFrom) setToWh('');
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
          >
            {warehouses.map(w => (
              <option key={w.id} value={w.id}>
                {w.name_ar || w.name || 'مستودع'}
              </option>
            ))}
          </select>
        </div>

        {/* Destination warehouse — one-tap buttons */}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
            إلى فرع / مستودع (المستلم) <span className="text-rose-500">*</span>
          </label>
          {destinationOptions.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs font-bold text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle size={14} />
              <span>لا يوجد مستودع آخر للمناقلة إليه</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {destinationOptions.map(w => {
                const selected = toWh === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setToWh(w.id)}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-3 py-2.5 text-right text-xs font-bold transition-all',
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500/20 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    )}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Database size={14} className={selected ? 'text-emerald-600' : 'text-slate-400'} />
                      <span className="truncate">{w.name_ar || w.name || 'مستودع'}</span>
                    </span>
                    {selected && <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Items list pulled from sales cart */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
            <span>الأصناف المراد مناقلتها ({rows.length})</span>
          </div>
          {rows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs font-bold text-slate-400 dark:border-slate-700">
              لا توجد أصناف في السلة حالياً
            </div>
          ) : (
            <div className="custom-scrollbar max-h-48 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-1.5 dark:border-slate-700">
              {rows.map(row => (
                <div
                  key={row.productId}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/70"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                      {row.name}
                    </p>
                    {row.sku && (
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {row.sku}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={row.quantity}
                      onChange={e => updateRowQty(row.productId, Number(e.target.value))}
                      className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-center font-mono text-xs font-black text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => removeRow(row.productId)}
                      className="rounded-md p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="إزالة الصنف"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <input
          type="text"
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder="ملاحظة أو سبب المناقلة (اختياري)..."
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
        />

        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
          <input
            type="checkbox"
            checked={clearCartAfter}
            onChange={e => setClearCartAfter(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-emerald-600"
          />
          <span>تفريغ سلة المبيعات تلقائياً بعد نجاح المناقلة (لمنع البيع المزدوج)</span>
        </label>
      </div>
    </Modal>
  );
};
