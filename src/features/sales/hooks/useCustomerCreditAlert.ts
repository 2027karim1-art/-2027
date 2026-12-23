import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabaseClient';
import { fetchAllRpcPages } from '../../../core/utils/dataFetching';
import { useBranchFilter } from '../../branches/hooks/useBranchFilter';

export interface CustomerCreditAlertData {
  partyId: string;
  partyName: string;
  phone?: string | null;
  status?: string | null;
  creditLimit: number;
  paymentTermsDays: number;
  balance: number; // Positive = customer owes us (debt), Negative = we owe customer (credit)
  balancesByCurrency: Array<{
    currency_code: string;
    balance: number;
  }>;
  lastPayment?: {
    id: string;
    amount: number;
    currency_code: string;
    payment_date: string;
    payment_number?: string | null;
    payment_method?: string | null;
  } | null;
}

const hasNonEmptyStr = (v?: string | null): v is string =>
  v !== undefined && v !== null && v !== '';

async function fetchScopedPartyBalances(
  companyId: string,
  customerId: string,
  branchId: string | null | undefined
): Promise<{
  baseBal: { hasRow: boolean; balance: number };
  balancesByCurrency: Array<{ currency_code: string; balance: number }>;
}> {
  if (hasNonEmptyStr(branchId)) {
    // Single RPC call: fn_canonical_party_balances is just a wrapper around
    // fn_canonical_party_currency_balances summing base_balance, so calling
    // both in parallel doubled DB load for every customer selection.
    const res = await fetchAllRpcPages<{
      party_id: string;
      currency_code: string | null;
      currency_balance: number | null;
      base_balance: number | null;
    }>(
      supabase,
      'fn_canonical_party_currency_balances',
      { p_company_id: companyId, p_branch_id: branchId },
      ['party_id', 'currency_code']
    );
    if (res.error !== null) throw new Error(res.error.message ?? 'RPC currency balance error');
    const partyRows = res.data.filter(r => r.party_id === customerId);
    const totalBase = partyRows.reduce((sum, r) => sum + (Number(r.base_balance) || 0), 0);
    return {
      baseBal: { hasRow: true, balance: Math.round(totalBase * 100) / 100 },
      balancesByCurrency: partyRows.map(r => ({
        currency_code: hasNonEmptyStr(r.currency_code) ? r.currency_code : 'SAR',
        balance: r.currency_balance ?? 0,
      })),
    };
  }

  const [baseRes, currRes] = await Promise.all([
    supabase
      .from('party_balances')
      .select('balance')
      .eq('company_id', companyId)
      .eq('party_id', customerId)
      .maybeSingle(),
    supabase
      .from('party_balances_by_currency')
      .select('currency_code, balance')
      .eq('company_id', companyId)
      .eq('party_id', customerId),
  ]);
  if (baseRes.error !== null) throw new Error(baseRes.error.message);
  if (currRes.error !== null) throw new Error(currRes.error.message);
  return {
    baseBal: { hasRow: baseRes.data !== null, balance: baseRes.data?.balance ?? 0 },
    balancesByCurrency: currRes.data.map(b => ({
      currency_code: hasNonEmptyStr(b.currency_code) ? b.currency_code : 'SAR',
      balance: b.balance ?? 0,
    })),
  };
}

function mapLastPaymentRow(row: {
  id: string;
  amount: number;
  currency_code: string | null;
  payment_date: string;
  payment_number: string | null;
  payment_method: string | null;
} | null): NonNullable<CustomerCreditAlertData['lastPayment']> | null {
  if (row === null) return null;
  return {
    id: row.id,
    amount: row.amount || 0,
    currency_code: hasNonEmptyStr(row.currency_code) ? row.currency_code : 'SAR',
    payment_date: row.payment_date,
    payment_number: row.payment_number,
    payment_method: row.payment_method,
  };
}

async function loadCustomerCreditAlert(
  companyId: string,
  customerId: string,
  branchId: string | null | undefined
): Promise<CustomerCreditAlertData | null> {
  let paymentQuery = supabase
    .from('payments')
    .select('id, amount, currency_code, payment_date, payment_number, payment_method')
    .eq('company_id', companyId)
    .eq('party_id', customerId)
    .eq('type', 'receipt')
    .neq('status', 'void')
    .is('deleted_at', null);

  if (hasNonEmptyStr(branchId)) paymentQuery = paymentQuery.eq('branch_id', branchId);

  const [partyRes, scopedBalances, lastPaymentRes] = await Promise.all([
    supabase
      .from('parties')
      .select('id, name, phone, status, credit_limit, payment_terms_days')
      .eq('id', customerId)
      .eq('company_id', companyId)
      .maybeSingle(),
    fetchScopedPartyBalances(companyId, customerId, branchId),
    paymentQuery.order('payment_date', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const { baseBal, balancesByCurrency } = scopedBalances;

  if (partyRes.error !== null) throw new Error(partyRes.error.message);
  if (partyRes.data === null) return null;
  const p = partyRes.data;
  const computedBalance = baseBal.hasRow
    ? baseBal.balance
    : balancesByCurrency.filter(b => b.currency_code.toUpperCase() === 'SAR').reduce((s, b) => s + b.balance, 0);

  return {
    partyId: p.id,
    partyName: p.name,
    phone: p.phone,
    status: p.status,
    creditLimit: p.credit_limit ?? 0,
    paymentTermsDays: p.payment_terms_days ?? 30,
    balance: computedBalance,
    balancesByCurrency,
    lastPayment: mapLastPaymentRow(lastPaymentRes.data),
  };
}

/**
 * useCustomerCreditAlert
 * Fetches the customer's previous balance (branch-scoped overall + multi-currency) and the last payment/receipt.
 */
export const useCustomerCreditAlert = (
  customerId?: string | null,
  companyId?: string | null
): UseQueryResult<CustomerCreditAlertData | null> => {
  const { branchId } = useBranchFilter();

  return useQuery<CustomerCreditAlertData | null>({
    queryKey: ['customer_credit_alert', companyId, branchId, customerId],
    queryFn: async () => {
      if (!hasNonEmptyStr(customerId) || !hasNonEmptyStr(companyId)) return null;
      return await loadCustomerCreditAlert(companyId, customerId, branchId);
    },
    enabled: hasNonEmptyStr(customerId) && hasNonEmptyStr(companyId),
    staleTime: 30 * 1000,
  });
};
