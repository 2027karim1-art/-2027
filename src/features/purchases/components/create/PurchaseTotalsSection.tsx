import React from 'react';
import { AlertTriangle, ArrowRightLeft, HandCoins, Tag, Wallet, X } from 'lucide-react';
import { cn, formatCurrency, toBaseCurrency } from '../../../../core/utils';
import type { PurchaseStoreState } from './purchaseValidation';
import { CalculatorInput } from '@/ui/common/CalculatorInput';

interface PurchaseTotalsSectionProps {
  totals: PurchaseStoreState['totals'];
  invoiceType: 'cash' | 'credit';
  paidAmount: number;
  invoiceDiscount?: number | undefined;
  currency: string;
  exchangeRate?: number | undefined;
  notes?: string | undefined;
  onNotesChange?: ((value: string) => void) | undefined;
  onPaidAmountChange: (value: number) => void;
  onInvoiceDiscountChange?: ((value: number) => void) | undefined;
  onSwitchToYER?: (() => void) | undefined;
}

/**
 * Totals breakdown panel, notes, currency warning, and optional partial-payment input for credit purchases — aligned with Sales InvoiceTotals.
 */
export const PurchaseTotalsSection: React.FC<PurchaseTotalsSectionProps> = ({
  totals,
  invoiceType,
  paidAmount,
  invoiceDiscount = 0,
  currency,
  exchangeRate = 1,
  notes = '',
  onNotesChange,
  onPaidAmountChange,
  onInvoiceDiscountChange,
  onSwitchToYER,
}) => {
  const isForeign = currency !== 'SAR';
  const effectiveRate = exchangeRate && exchangeRate > 0 ? exchangeRate : 1;
  let baseEquivalent = totals.grandTotal;
  if (isForeign) {
    try {
      baseEquivalent = toBaseCurrency({
        amount: totals.grandTotal,
        currency_code: currency,
        exchange_rate: effectiveRate,
      });
    } catch {
      baseEquivalent = effectiveRate > 1 ? totals.grandTotal / effectiveRate : totals.grandTotal * effectiveRate;
    }
  }
  const isSuspiciouslyHighSAR = currency === 'SAR' && totals.grandTotal >= 50000;

  return (
    <div className="rounded-b-2xl border-t-2 border-gray-200 bg-[var(--app-surface)] dark:border-slate-800 print:break-inside-avoid">
      {isSuspiciouslyHighSAR && onSwitchToYER && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300/80 bg-amber-500/10 px-4 py-2 text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="text-[11px] font-black">
              تنبيه تدقيق العملة: إجمالي الفاتورة ({formatCurrency(totals.grandTotal, 'SAR')}) مرتفع بالنسبة للريال السعودي. هل تقصد الريال اليمني (YER)؟
            </span>
          </div>
          <button
            type="button"
            onClick={onSwitchToYER}
            className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1 text-xs font-black text-white shadow-xs transition hover:bg-amber-700"
          >
            <ArrowRightLeft size={13} />
            تحويل العملة إلى ريال يمني (YER)
          </button>
        </div>
      )}

      <div className="flex flex-col items-stretch justify-between lg:flex-row">
        {/* Notes Section (same as Sales InvoiceTotals) */}
        <div className="flex flex-1 flex-col justify-between space-y-2.5 p-2.5 sm:p-4">
          {onNotesChange && (
            <div className="w-full">
              <label
                htmlFor="purchase-invoice-notes"
                className="text-[10px] font-bold uppercase tracking-widest text-gray-400"
              >
                ملاحظات الفاتورة
              </label>
              <textarea
                id="purchase-invoice-notes"
                value={notes}
                onChange={event => {
                  onNotesChange(event.target.value);
                }}
                rows={2}
                placeholder="أدخل أي ملاحظات على فاتورة المشتريات..."
                className="mt-0.5 h-9 w-full resize-none rounded-lg border border-slate-200/50 bg-slate-50/50 p-1.5 text-xs font-bold outline-none focus:border-blue-500/50 dark:border-slate-800 dark:bg-slate-900/40 sm:mt-1 sm:h-14 sm:p-2"
              />
            </div>
          )}
        </div>

        {/* Partial Payment Section for Credit Purchases */}
        {invoiceType === 'credit' && (
          <div className="flex-1 border-t border-slate-200 p-2.5 dark:border-slate-800 lg:border-r lg:border-t-0 lg:p-4">
            <div className="flex flex-col gap-2 rounded-xl border border-amber-200/80 bg-amber-50/50 p-2.5 dark:border-amber-900/40 dark:bg-amber-950/20">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <HandCoins size={14} className="text-amber-600 dark:text-amber-400" />
                  <span className="text-[10px] font-bold uppercase tracking-wider">
                    سداد دفعة نقدية للمورد (اختياري للآجل)
                  </span>
                </div>
                <span className="font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  المتبقي آجل:{' '}
                  {formatCurrency(Math.max(0, totals.grandTotal - (paidAmount || 0)), currency)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <CalculatorInput
                    value={paidAmount || 0}
                    onValueChange={val => {
                      onPaidAmountChange(val < 0 ? 0 : val);
                    }}
                    showKeypadToggle={true}
                    compact={true}
                    allowNegative={false}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-amber-300/80 bg-white py-1.5 pl-10 pr-12 font-mono text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-amber-500/20 dark:border-amber-700/60 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">
                    {currency}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onPaidAmountChange(totals.grandTotal);
                    }}
                    className="rounded-md bg-amber-200/70 px-2 py-1.5 text-[10px] font-bold text-amber-900 transition-colors hover:bg-amber-300 dark:bg-amber-900/60 dark:text-amber-200"
                  >
                    كامل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onPaidAmountChange(Math.round((totals.grandTotal / 2) * 100) / 100);
                    }}
                    className="rounded-md bg-amber-200/70 px-2 py-1.5 text-[10px] font-bold text-amber-900 transition-colors hover:bg-amber-300 dark:bg-amber-900/60 dark:text-amber-200"
                  >
                    50%
                  </button>
                  {paidAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onPaidAmountChange(0);
                      }}
                      className="rounded-md bg-rose-100 px-2 py-1.5 text-[10px] font-bold text-rose-700 transition-colors hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300"
                    >
                      إلغاء
                    </button>
                  )}
                </div>
              </div>

              {paidAmount > totals.grandTotal && (
                <span className="block text-[10px] font-bold text-rose-600">
                  * تنبيه: مبلغ الدفعة أكبر من إجمالي الفاتورة (
                  {formatCurrency(totals.grandTotal, currency)})
                </span>
              )}
            </div>
          </div>
        )}

        {/* Balanced Totals Breakdown & Net Total Column */}
        <div className="flex w-full shrink-0 flex-col border-t border-slate-200 dark:border-slate-800 lg:w-[340px] lg:border-l lg:border-t-0 xl:w-[400px]">
          <div className="grid grid-cols-2">
            <div className="border-b border-l p-2.5 text-right dark:border-slate-800 sm:p-3.5">
              <span className="block text-[11px] font-bold uppercase tracking-widest text-gray-400">
                المجموع الفرعي
              </span>
              <span
                dir="ltr"
                className="font-mono text-sm font-extrabold text-gray-700 dark:text-slate-200 sm:text-base"
              >
                {formatCurrency(totals.subTotal, currency)}
              </span>
            </div>
            <div className="border-b p-2.5 text-right dark:border-slate-800 sm:p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest text-rose-600 dark:text-rose-400">
                  <Tag size={11} />
                  خصم الفاتورة
                </span>
                {invoiceDiscount > 0 && onInvoiceDiscountChange && (
                  <button
                    type="button"
                    onClick={() => onInvoiceDiscountChange(0)}
                    title="إلغاء الخصم"
                    className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 transition-colors hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300"
                  >
                    <X size={10} />
                    مسح
                  </button>
                )}
              </div>
              {onInvoiceDiscountChange ? (
                <div className="relative mt-1">
                  <CalculatorInput
                    value={invoiceDiscount || 0}
                    onValueChange={val => {
                      const clamped = Math.min(Math.max(0, val), Math.max(0, totals.subTotal));
                      onInvoiceDiscountChange(clamped);
                    }}
                    showKeypadToggle={true}
                    compact={true}
                    allowNegative={false}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-rose-300/80 bg-rose-50/40 py-1 pl-8 pr-11 font-mono text-sm font-extrabold text-rose-600 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 dark:border-rose-800/70 dark:bg-rose-950/20 dark:text-rose-300"
                  />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-rose-400">
                    {currency}
                  </span>
                </div>
              ) : (
                <span dir="ltr" className="font-mono text-sm font-extrabold text-rose-500 sm:text-base">
                  {formatCurrency(totals.totalDiscount, currency)}
                </span>
              )}
              {totals.totalDiscount > invoiceDiscount + 0.005 && (
                <span className="mt-0.5 block font-mono text-[10px] font-bold text-rose-500/90">
                  الإجمالي مع خصم الأصناف: {formatCurrency(totals.totalDiscount, currency)}
                </span>
              )}
            </div>
          </div>
          <div className="group relative flex flex-1 flex-col justify-between overflow-hidden bg-slate-950 p-3.5 text-white sm:p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="relative z-10 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="block text-xs font-extrabold uppercase tracking-[0.15em] text-blue-400">
                    صافي الفاتورة
                  </span>
                  <span
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[11px] font-black',
                      currency === 'YER'
                        ? 'border border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                        : 'border border-blue-500/40 bg-blue-500/20 text-blue-300'
                    )}
                  >
                    {currency === 'YER'
                      ? 'الريال اليمني (YER)'
                      : currency === 'SAR'
                        ? 'الريال السعودي (SAR)'
                        : currency}
                  </span>
                </div>
                <h2
                  dir="ltr"
                  className="mt-1.5 font-mono text-2xl font-black leading-none tracking-tight text-white transition-transform duration-300 group-hover:scale-[1.02] sm:text-3xl xl:text-4xl"
                >
                  {formatCurrency(totals.grandTotal, currency)}
                </h2>
                {isForeign && (
                  <p className="mt-1.5 font-mono text-xs font-bold text-amber-300 sm:mt-2 sm:text-sm">
                    المعادل: ≈ {formatCurrency(baseEquivalent, 'SAR')} (صرف {effectiveRate})
                  </p>
                )}
              </div>
              <div className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 shadow-lg shadow-blue-500/40 sm:h-14 sm:w-14 sm:rounded-2xl">
                <Wallet size={24} className="sm:h-7 sm:w-7" />
              </div>
            </div>
            <div className="absolute left-0 top-0 h-1 w-full animate-pulse bg-blue-500" />
          </div>
        </div>
      </div>
    </div>
  );
};
