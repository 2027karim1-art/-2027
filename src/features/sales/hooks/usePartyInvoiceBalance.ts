import { useMemo } from 'react';
import { useAuthStore } from '../../auth/store';
import { useCustomerCreditAlert } from './useCustomerCreditAlert';
import {
  resolveCustomerBalanceForCurrency,
  type CurrencyBalanceEntry,
} from '../utils/customerBalanceDisplay';
import type { ElectronicBalanceSnapshot, LedgerDirection } from '../../../ui/common/ElectronicTotalLedger';

const EPSILON = 0.005;

export interface ProjectedPartyBalanceParams {
  mode: 'sale' | 'purchase';
  baseBalanceSar: number;
  balancesByCurrency: CurrencyBalanceEntry[];
  invoiceCurrency: string;
  exchangeRate?: number | undefined;
  exchangeOperator?: 'multiply' | 'divide' | undefined;
  invoiceType: 'cash' | 'credit';
  totalAmount: number;
  paidAmount?: number | undefined;
}

export interface ComputedPartyBalance {
  status: LedgerDirection;
  previousAmount: number;
  previousCurrency: string;
  convertedEquivalent?: { amount: number; currency: string } | undefined;
  deltaAmount: number;
  deltaLabel?: string | undefined;
  afterAmount: number;
  afterStatus: LedgerDirection;
  isApprox: boolean;
}

const toDirection = (amount: number): LedgerDirection => {
  if (amount > EPSILON) return 'debt';
  if (amount < -EPSILON) return 'credit';
  return 'settled';
};

/**
 * Pure helper computing canonical previous -> delta -> after balance for sales & purchases.
 * Canonical sign convention across the ERP:
 *   balance > 0 => عليه (مدين - party owes us)
 *   balance < 0 => له (دائن - we owe the party)
 *   - Sale (credit): increases canonical balance (+unpaid)
 *   - Purchase (credit): decreases canonical balance (-unpaid)
 *   - Cash invoice: delta = 0
 */
export function computeProjectedPartyBalance(
  params: ProjectedPartyBalanceParams
): ComputedPartyBalance {
  const {
    mode,
    baseBalanceSar,
    balancesByCurrency,
    invoiceCurrency,
    exchangeRate = 1,
    exchangeOperator,
    invoiceType,
    totalAmount,
    paidAmount = 0,
  } = params;

  const targetCurr = (invoiceCurrency || 'SAR').toUpperCase().trim();
  const resolved = resolveCustomerBalanceForCurrency({
    baseBalanceSar,
    balancesByCurrency,
    invoiceCurrency: targetCurr,
    exchangeRate,
    exchangeOperator,
  });

  const safeTotal = Number.isFinite(totalAmount) && totalAmount > 0 ? totalAmount : 0;
  const safePaid = Number.isFinite(paidAmount) && paidAmount > 0 ? paidAmount : 0;
  const unpaid = invoiceType === 'credit' ? Math.max(0, safeTotal - safePaid) : 0;
  const deltaAmount = mode === 'sale' ? unpaid : -unpaid;
  const deltaLabel =
    invoiceType === 'cash' ? 'نقدي (مسدد)' : unpaid < EPSILON ? 'دفعة كاملة' : undefined;

  let prevInDocCurr = 0;
  let isApprox = false;
  if (resolved.status === 'settled') {
    prevInDocCurr = 0;
  } else if (resolved.matchesInvoiceCurrency) {
    prevInDocCurr = resolved.primaryAmount;
  } else if (resolved.convertedEquivalent) {
    prevInDocCurr = resolved.convertedEquivalent.amount;
    isApprox = true;
  }

  const afterAmount = Math.round((prevInDocCurr + deltaAmount) * 100) / 100;

  return {
    status: resolved.status,
    previousAmount: resolved.primaryAmount,
    previousCurrency: resolved.primaryCurrency,
    convertedEquivalent: resolved.convertedEquivalent,
    deltaAmount,
    deltaLabel,
    afterAmount,
    afterStatus: toDirection(afterAmount),
    isApprox,
  };
}

interface UsePartyInvoiceBalanceOptions {
  mode: 'sale' | 'purchase';
  party?: { id: string; name: string; phone?: string | null } | null | undefined;
  invoiceCurrency: string;
  exchangeRate?: number | undefined;
  exchangeOperator?: 'multiply' | 'divide' | undefined;
  invoiceType: 'cash' | 'credit';
  totalAmount: number;
  paidAmount?: number | undefined;
}

/**
 * Reuses the React-Query cached `useCustomerCreditAlert` (branch-scoped, multi-currency)
 * so header strip and bottom electronic total ledger share a single DB fetch.
 */
export function usePartyInvoiceBalance({
  mode,
  party,
  invoiceCurrency,
  exchangeRate,
  exchangeOperator,
  invoiceType,
  totalAmount,
  paidAmount = 0,
}: UsePartyInvoiceBalanceOptions): {
  isLoading: boolean;
  computed: ComputedPartyBalance | null;
  snapshot: ElectronicBalanceSnapshot | null;
} {
  const companyId = useAuthStore(s => s.user?.company_id);
  const { data, isLoading } = useCustomerCreditAlert(party?.id, companyId);

  const computed = useMemo(() => {
    if (!party?.id || !data) return null;
    return computeProjectedPartyBalance({
      mode,
      baseBalanceSar: data.balance,
      balancesByCurrency: data.balancesByCurrency,
      invoiceCurrency,
      exchangeRate,
      exchangeOperator,
      invoiceType,
      totalAmount,
      paidAmount,
    });
  }, [
    party?.id,
    data,
    mode,
    invoiceCurrency,
    exchangeRate,
    exchangeOperator,
    invoiceType,
    totalAmount,
    paidAmount,
  ]);

  const snapshot = useMemo<ElectronicBalanceSnapshot | null>(() => {
    if (!party?.id) return null;
    const upperCurr = (invoiceCurrency || 'SAR').toUpperCase().trim();
    if (isLoading) {
      return {
        previousAmount: 0,
        previousCurrency: upperCurr,
        previousStatus: 'settled',
        deltaAmount: 0,
        documentCurrency: upperCurr,
        afterAmount: 0,
        afterStatus: 'settled',
        isLoading: true,
        partyName: party.name,
      };
    }
    if (!computed) return null;
    return {
      previousAmount: computed.previousAmount,
      previousCurrency: computed.previousCurrency,
      previousStatus: computed.status,
      deltaAmount: computed.deltaAmount,
      documentCurrency: upperCurr,
      deltaLabel: computed.deltaLabel,
      afterAmount: computed.afterAmount,
      afterStatus: computed.afterStatus,
      isApprox: computed.isApprox,
      afterLabel: 'الرصيد بعد الفاتورة',
      partyName: party.name,
    };
  }, [party?.id, party?.name, invoiceCurrency, isLoading, computed]);

  return { isLoading, computed, snapshot };
}
