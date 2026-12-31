import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Receipt,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import Card from '../../../../ui/base/Card';
import { cn, formatCurrency } from '../../../../core/utils';
import type { DailyDrawerSummary } from '../../types';

interface BreakdownLineProps {
  label: string;
  amount: number;
  currency: string;
  tone?: 'default' | 'positive' | 'negative' | 'accent';
  bold?: boolean;
}

const BreakdownLine: React.FC<BreakdownLineProps> = ({
  label,
  amount,
  currency,
  tone = 'default',
  bold = false,
}) => (
  <div
    className={cn(
      'flex items-center justify-between gap-2 text-xs',
      bold
        ? 'border-t border-[var(--app-border)] pt-1.5 font-black'
        : 'font-semibold text-[var(--app-text-secondary)]'
    )}
  >
    <span>{label}</span>
    <span
      dir="ltr"
      className={cn(
        'font-mono',
        tone === 'positive' && 'text-emerald-600 dark:text-emerald-400',
        tone === 'negative' && 'text-rose-600 dark:text-rose-400',
        tone === 'accent' && 'text-blue-600 dark:text-blue-400',
        tone === 'default' && 'text-[var(--app-text)]'
      )}
    >
      {tone === 'positive' && amount > 0 ? '+' : ''}
      {formatCurrency(amount, currency)}
    </span>
  </div>
);

/**
 * زر مخفي/قابل للطي لعرض توضيح المبيعات والسندات والمصروفات داخل صفحة المطابقة
 */
export const ReconciliationClarificationDrawer: React.FC<{
  summary: DailyDrawerSummary;
  currency: string;
}> = ({ summary, currency }) => {
  const [isOpen, setIsOpen] = useState(false);

  const cashReceipts = summary.cash_receipts ?? 0;
  const cashDisbursements = summary.cash_disbursements ?? 0;
  const cardReceipts = summary.card_receipts ?? 0;
  const creditSales = summary.credit_sales ?? 0;
  const otherSales = summary.other_sales ?? 0;
  const netCashBonds = cashReceipts - cashDisbursements;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => {
            setIsOpen(prev => !prev);
          }}
          aria-expanded={isOpen}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors',
            isOpen
              ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
              : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:border-blue-500/30 hover:text-[var(--app-text)]'
          )}
        >
          {isOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          <span>{isOpen ? 'إخفاء توضيح المبيعات والسندات والمصروفات' : 'توضيح المبيعات والسندات والمصروفات'}</span>
          {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {isOpen && (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {/* Sales breakdown */}
          <Card className="space-y-2 p-3">
            <div className="flex items-center gap-2 border-b border-[var(--app-border)] pb-1.5">
              <ShoppingBag className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h4 className="text-xs font-black text-[var(--app-text)]">تفصيل المبيعات</h4>
            </div>
            <div className="space-y-1.5">
              <BreakdownLine label="كاش المبيعات" amount={summary.cash_sales} currency={currency} tone="positive" />
              <BreakdownLine label="شركات الصرافة / الحوالات" amount={summary.card_sales} currency={currency} tone="accent" />
              <BreakdownLine label="تحويل بنكي" amount={summary.transfer_sales} currency={currency} />
              <BreakdownLine label="آجل (ذمم)" amount={creditSales} currency={currency} />
              {otherSales > 0 && (
                <BreakdownLine label="طرق دفع أخرى" amount={otherSales} currency={currency} />
              )}
              <BreakdownLine
                label="مرتجعات نقدية"
                amount={summary.returns_cash > 0 ? -summary.returns_cash : 0}
                currency={currency}
                tone="negative"
              />
              <BreakdownLine
                label="إجمالي المبيعات"
                amount={summary.total_sales}
                currency={currency}
                tone="accent"
                bold
              />
            </div>
          </Card>

          {/* Bonds breakdown */}
          <Card className="space-y-2 p-3">
            <div className="flex items-center gap-2 border-b border-[var(--app-border)] pb-1.5">
              <Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h4 className="text-xs font-black text-[var(--app-text)]">تفصيل السندات</h4>
            </div>
            <div className="space-y-1.5">
              <BreakdownLine label="سندات قبض نقدية" amount={cashReceipts} currency={currency} tone="positive" />
              <BreakdownLine label="تحصيلات صرافة" amount={cardReceipts} currency={currency} tone="accent" />
              <BreakdownLine
                label="سندات صرف نقدية"
                amount={cashDisbursements > 0 ? -cashDisbursements : 0}
                currency={currency}
                tone="negative"
              />
              <BreakdownLine
                label="صافي السندات النقدية"
                amount={netCashBonds}
                currency={currency}
                tone={netCashBonds >= 0 ? 'positive' : 'negative'}
                bold
              />
            </div>
          </Card>

          {/* Expenses & Drawer formula */}
          <Card className="space-y-2 p-3">
            <div className="flex items-center gap-2 border-b border-[var(--app-border)] pb-1.5">
              <Wallet className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h4 className="text-xs font-black text-[var(--app-text)]">المصروفات ومعادلة الدرج</h4>
            </div>
            <div className="space-y-1.5">
              <BreakdownLine label="عهدة بداية اليوم" amount={summary.opening_float} currency={currency} />
              <BreakdownLine
                label="مصروفات الدرج النثرية"
                amount={summary.petty_expenses_cash > 0 ? -summary.petty_expenses_cash : 0}
                currency={currency}
                tone="negative"
              />
              <BreakdownLine
                label="صافي المبيعات والسندات النقدية"
                amount={summary.cash_sales + netCashBonds - summary.returns_cash}
                currency={currency}
                tone="positive"
              />
              <BreakdownLine
                label="المتوقع في الدرج"
                amount={summary.expected_cash_in_drawer}
                currency={currency}
                tone="accent"
                bold
              />
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
