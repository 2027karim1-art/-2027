import React from 'react';
import { cn, formatCurrency } from '../../../core/utils';
import type { BondType } from '../types';
import type { BondPartyBalanceSummary } from '../utils/bondPartyBalance';
import type { SelectedInvoiceSnapshot } from '../hooks/useBondForm';
import type { InvoiceSettlementEvaluation } from '../invoiceAllocationGuard';
import {
  ElectronicTotalLedger,
  type ElectronicBalanceSnapshot,
  type LedgerDirection,
} from '../../../ui/common/ElectronicTotalLedger';

interface PartyLike {
  name?: string | null;
}
interface AccountLike {
  name?: string | null;
}

interface BondSummaryProps {
  type: BondType;
  themeTitle: string;
  counterpartyType: string;
  enteredAmount: number;
  selectedCurrency: string;
  settlementCurrency?: string | undefined;
  settlementAmount?: number | undefined;
  selectedCashAccount: AccountLike | null | undefined;
  selectedCounterpartyAccount: AccountLike | null | undefined;
  selectedParty: PartyLike | null | undefined;
  partyBalanceSummary?: BondPartyBalanceSummary | null | undefined;
  selectedInvoiceId: string | null | undefined;
  selectedInvoice?: SelectedInvoiceSnapshot | null | undefined;
  invoiceSettlementPreview?: InvoiceSettlementEvaluation | null | undefined;
}

interface SummaryRowProps {
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
}

const SummaryRow: React.FC<SummaryRowProps> = ({ label, value, valueClassName }) => (
  <div className="flex items-center justify-between text-slate-500">
    <span>{label}</span>
    <span className={cn('font-bold text-slate-900 dark:text-white', valueClassName)}>{value}</span>
  </div>
);

const UNSET_LABEL = 'لم يُحدد بعد';

/** Resolve the counterparty display name for the summary row. */
const resolveCounterpartyName = (
  counterpartyType: string,
  selectedParty: PartyLike | null | undefined,
  selectedCounterpartyAccount: AccountLike | null | undefined
): string => {
  const name =
    counterpartyType === 'party' ? selectedParty?.name : selectedCounterpartyAccount?.name;
  return name ?? UNSET_LABEL;
};

/** True when a specific invoice is linked for settlement. */
const hasLinkedInvoice = (invoiceId: string | null | undefined): boolean =>
  invoiceId !== undefined && invoiceId !== null && invoiceId !== '';

const mapBondStatus = (status?: 'debit' | 'credit' | 'settled'): LedgerDirection => {
  if (status === 'debit') return 'debt';
  if (status === 'credit') return 'credit';
  return 'settled';
};

/** Executive summary card shown before the bond is committed. */
export const BondSummary: React.FC<BondSummaryProps> = ({
  type,
  themeTitle,
  counterpartyType,
  enteredAmount,
  selectedCurrency,
  settlementCurrency,
  settlementAmount,
  selectedCashAccount,
  selectedCounterpartyAccount,
  selectedParty,
  partyBalanceSummary,
  selectedInvoiceId,
  selectedInvoice,
  invoiceSettlementPreview,
}) => {
  const effectiveSettleCur = (settlementCurrency || selectedCurrency).toUpperCase();
  const isCross =
    counterpartyType === 'party' &&
    effectiveSettleCur !== (selectedCurrency || 'SAR').toUpperCase() &&
    typeof settlementAmount === 'number';
  const prevDir = partyBalanceSummary?.previousDirection;
  const prevCurr = partyBalanceSummary?.previous.primaryCurrency ?? effectiveSettleCur;
  const effectiveAfterDir = partyBalanceSummary?.afterDirection;
  const effectiveAfterAmount = partyBalanceSummary?.afterInBondCurrency ?? 0;
  const effectiveDeltaAmount = isCross ? settlementAmount : enteredAmount;
  const signedDelta =
    type === 'receipt' ? -effectiveDeltaAmount : type === 'payment' ? effectiveDeltaAmount : 0;

  const balanceSnapshot: ElectronicBalanceSnapshot | null =
    counterpartyType === 'party' &&
    prevDir &&
    effectiveAfterDir &&
    (type === 'receipt' || type === 'payment')
      ? {
          previousAmount: prevDir.absAmount,
          previousCurrency: prevCurr,
          previousStatus: mapBondStatus(prevDir.status),
          deltaAmount: signedDelta,
          documentCurrency: effectiveSettleCur,
          afterAmount: effectiveAfterAmount,
          afterStatus: mapBondStatus(effectiveAfterDir.status),
          afterLabel: 'الرصيد بعد السند',
          partyName: selectedParty?.name ?? undefined,
          isApprox: Boolean(
            partyBalanceSummary?.previous &&
              !partyBalanceSummary.previous.matchesInvoiceCurrency &&
              partyBalanceSummary.convertedAfterApprox
          ),
        }
      : null;

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/30 sm:rounded-3xl sm:p-5">
      <h4 className="text-xs font-black text-slate-800 dark:text-slate-200">
        ملخص السند قبل الاعتماد
      </h4>
      <div className="space-y-2 text-xs">
        <SummaryRow label="نوع العملية:" value={themeTitle} />
        <SummaryRow
          label={type === 'transfer' ? 'الحساب المحول منه (المصدر):' : 'الصندوق / الحساب:'}
          value={selectedCashAccount?.name ?? UNSET_LABEL}
        />
        <SummaryRow
          label={type === 'transfer' ? 'الحساب المحول إليه (الوجهة):' : 'الطرف المقابل:'}
          value={resolveCounterpartyName(
            counterpartyType,
            selectedParty,
            selectedCounterpartyAccount
          )}
        />
        {type === 'transfer' && selectedCashAccount?.name && selectedCounterpartyAccount?.name && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-1.5 text-[11px] font-black text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
            تحويل من {selectedCashAccount.name} إلى {selectedCounterpartyAccount.name}
          </div>
        )}
        {isCross && (
          <SummaryRow
            label={`المبلغ المخصوم (${effectiveSettleCur}):`}
            value={
              <span dir="ltr" className="font-mono text-indigo-700 dark:text-indigo-300">
                {formatCurrency(settlementAmount, effectiveSettleCur)}
              </span>
            }
          />
        )}
        {hasLinkedInvoice(selectedInvoiceId) && (
          <>
            <SummaryRow
              label="الفاتورة المرتبطة:"
              value={
                selectedInvoice
                  ? `#${selectedInvoice.invoiceNumber} (${
                      invoiceSettlementPreview?.mode === 'partial'
                        ? 'سداد جزئي'
                        : invoiceSettlementPreview?.mode === 'full'
                          ? 'سداد كامل'
                          : selectedInvoice.currency
                    })`
                  : 'نعم (محددة للسداد)'
              }
              valueClassName={cn(
                'font-mono font-bold',
                invoiceSettlementPreview?.mode === 'partial'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-blue-600 dark:text-blue-400'
              )}
            />
            {selectedInvoice && invoiceSettlementPreview && (
              <SummaryRow
                label="المتبقي على الفاتورة بعد السند:"
                value={
                  <span dir="ltr" className="font-mono">
                    {formatCurrency(invoiceSettlementPreview.remainingAfter, selectedInvoice.currency)}
                  </span>
                }
                valueClassName={
                  invoiceSettlementPreview.remainingAfter > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              />
            )}
          </>
        )}
      </div>

      <ElectronicTotalLedger
        compact
        title={
          type === 'receipt'
            ? 'صافي سند القبض'
            : type === 'payment'
              ? 'صافي سند الصرف'
              : 'مبلغ التحويل'
        }
        totalAmount={enteredAmount}
        currency={selectedCurrency}
        modeLabel={type === 'receipt' ? 'قبض' : type === 'payment' ? 'صرف' : 'تحويل'}
        tone={type}
        balanceSnapshot={balanceSnapshot}
      />
    </div>
  );
};

export default BondSummary;
