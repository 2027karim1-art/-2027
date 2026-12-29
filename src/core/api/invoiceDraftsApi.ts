import { supabase } from '@/lib/supabaseClient';
import { parseError } from '@/core/utils/errorUtils';
import type { Json } from '@/core/database.types';

export interface SaveInvoiceDraftItem {
  productId?: string | null | undefined;
  description: string;
  quantity: number;
  unitPrice: number;
  costPrice?: number | undefined;
  discountAmount?: number | undefined;
  taxAmount?: number | undefined;
  warehouseId?: string | null | undefined;
}

export interface SaveInvoiceDraftInput {
  companyId: string;
  userId: string;
  type: 'sale' | 'purchase';
  invoiceId?: string | null | undefined;
  branchId?: string | null | undefined;
  partyId?: string | null | undefined;
  paymentMethod?: 'cash' | 'credit' | 'bank' | 'network' | undefined;
  paymentAccountId?: string | null | undefined;
  warehouseId?: string | null | undefined;
  currencyCode?: string | undefined;
  exchangeRate?: number | undefined;
  issueDate?: string | undefined;
  dueDate?: string | null | undefined;
  paidAmount?: number | undefined;
  discountAmount?: number | undefined;
  notes?: string | undefined;
  items: SaveInvoiceDraftItem[];
}

export interface SaveInvoiceDraftResult {
  success: boolean;
  id: string;
  invoice_number: string;
  status: 'draft';
  type: 'sale' | 'purchase';
  items_count: number;
  total_document_amount: number;
  total_amount: number;
  updated: boolean;
}

export const invoiceDraftsApi = {
  saveDraft: async (input: SaveInvoiceDraftInput): Promise<SaveInvoiceDraftResult> => {
    const payload = {
      type: input.type,
      ...(input.invoiceId ? { invoice_id: input.invoiceId } : {}),
      ...(input.branchId ? { branch_id: input.branchId } : {}),
      ...(input.partyId ? { party_id: input.partyId } : {}),
      payment_method: input.paymentMethod ?? 'cash',
      ...(input.paymentAccountId ? { payment_account_id: input.paymentAccountId } : {}),
      ...(input.warehouseId ? { warehouse_id: input.warehouseId } : {}),
      currency_code: (input.currencyCode || 'SAR').toUpperCase(),
      exchange_rate:
        (input.currencyCode || 'SAR').toUpperCase() === 'SAR'
          ? 1
          : input.exchangeRate && input.exchangeRate > 0
            ? input.exchangeRate
            : 1,
      ...(input.issueDate ? { issue_date: input.issueDate } : {}),
      ...(input.dueDate ? { due_date: input.dueDate } : {}),
      paid_amount: Math.max(0, Number(input.paidAmount) || 0),
      discount_amount: Math.max(0, Number(input.discountAmount) || 0),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      items: input.items.map(item => ({
        ...(item.productId ? { product_id: item.productId } : {}),
        description: item.description.trim() || 'صنف',
        quantity: item.quantity,
        unit_price: Math.max(0, Number(item.unitPrice) || 0),
        cost_price: Math.max(0, Number(item.costPrice) || 0),
        discount_amount: Math.max(0, Number(item.discountAmount) || 0),
        tax_amount: Math.max(0, Number(item.taxAmount) || 0),
        ...(item.warehouseId ? { warehouse_id: item.warehouseId } : {}),
      })),
    };

    const { data, error } = await supabase.rpc('save_invoice_draft_v1', {
      p_company_id: input.companyId,
      p_user_id: input.userId,
      p_data: payload as unknown as Json,
    });

    if (error) throw parseError(error);
    const result = data as unknown as SaveInvoiceDraftResult | null;
    if (!result?.success || !result.id) {
      throw new Error('تعذر حفظ المسودة في قاعدة البيانات');
    }
    return result;
  },

  deleteDraft: async (invoiceId: string): Promise<void> => {
    const { error } = await supabase.rpc('delete_invoice_draft_v1', {
      p_invoice_id: invoiceId,
    });
    if (error) throw parseError(error);
  },
};
