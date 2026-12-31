import { supabase } from '@/lib/supabaseClient';
import { parseError } from '@/core/utils/errorUtils';

export interface TransferInvoicePartyParams {
  companyId: string;
  invoiceId: string;
  toPartyId: string;
  reason?: string;
  transferDate?: string;
  idempotencyKey?: string;
}

export interface TransferPartyDebtParams {
  companyId: string;
  fromPartyId: string;
  toPartyId: string;
  amount: number;
  currencyCode: string;
  exchangeRate?: number;
  accountSide?: 'ar' | 'ap';
  reason?: string;
  transferDate?: string;
  idempotencyKey?: string;
}

export interface PartyTransferResult {
  success: boolean;
  idempotent_replay?: boolean;
  transfer_id: string;
  journal_entry_id: string | null;
  entry_number: number | null;
  invoice_id?: string;
  invoice_number?: string;
  from_party_id: string;
  to_party_id: string;
  amount: number;
  currency_code: string;
  base_amount: number;
  account_side?: 'ar' | 'ap';
}

export interface TransferablePartyOption {
  id: string;
  name: string;
  phone: string | null;
  type: string;
  status: string;
}

function createIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${rand}`;
}

export const partyTransfersApi = {
  /** جلب قائمة الأطراف النشطة المتاحة للتحويل إليها */
  listActiveParties: async (
    companyId: string,
    excludePartyId?: string
  ): Promise<TransferablePartyOption[]> => {
    let query = supabase
      .from('parties')
      .select('id, name, phone, type, status')
      .eq('company_id', companyId)
      .eq('status', 'active')
      .is('deleted_at', null)
      .order('name', { ascending: true })
      .limit(5000);

    if (excludePartyId) {
      query = query.neq('id', excludePartyId);
    }

    const { data, error } = await query;
    if (error) throw parseError(error);
    return (data ?? []) as TransferablePartyOption[];
  },

  /** نقل فاتورة كاملة إلى طرف آخر مع قيد إعادة تصنيف مزدوج متوازن */
  transferInvoiceParty: async (
    params: TransferInvoicePartyParams
  ): Promise<PartyTransferResult> => {
    const key = params.idempotencyKey ?? createIdempotencyKey('inv_trf');
    const { data, error } = await supabase.rpc('transfer_invoice_party', {
      p_company_id: params.companyId,
      p_invoice_id: params.invoiceId,
      p_to_party_id: params.toPartyId,
      p_reason: params.reason?.trim() || null,
      p_transfer_date: params.transferDate || null,
      p_idempotency_key: key,
    });
    if (error) throw parseError(error);
    return data as unknown as PartyTransferResult;
  },

  /** تحويل مبلغ دين/رصيد بين طرفين عبر قيد إعادة تصنيف مزدوج متوازن */
  transferPartyDebt: async (params: TransferPartyDebtParams): Promise<PartyTransferResult> => {
    const key = params.idempotencyKey ?? createIdempotencyKey('debt_trf');
    const { data, error } = await supabase.rpc('transfer_party_debt', {
      p_company_id: params.companyId,
      p_from_party_id: params.fromPartyId,
      p_to_party_id: params.toPartyId,
      p_amount: params.amount,
      p_currency_code: params.currencyCode,
      p_exchange_rate: params.exchangeRate ?? 1,
      p_account_side: params.accountSide ?? 'ar',
      p_reason: params.reason?.trim() || null,
      p_transfer_date: params.transferDate || null,
      p_idempotency_key: key,
    });
    if (error) throw parseError(error);
    return data as unknown as PartyTransferResult;
  },
};
