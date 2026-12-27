import { purchasesApi } from './api';
import type { CreatePurchaseDTO, PurchaseInvoiceResponse, PurchaseStats } from './types';
import { purchaseAccountingService } from './services/purchaseAccounting';
import { messagingService } from '../notifications/messagingService';
import { validatePurchasePayload, assertValid } from '../../core/utils/validationUtils';
import { logger } from '../../core/utils/logger';
import { resolveStrictPaymentAccount, type RoutableAccount } from '../../core/utils/accountRouting';
import { batchLookupParties, fetchAllQueryPages, runOrderedRangeQuery } from '../../core/utils/dataFetching';
import { accountsService } from '../accounting/services/accountsService';
import { supabase } from '../../lib/supabaseClient';

type PurchaseListResponse = Awaited<ReturnType<typeof purchasesApi.getPurchases>>;
export type PurchaseListRow = NonNullable<PurchaseListResponse['data']>[number];
export interface SupplierAnalyticsRow {
  name: string;
  value: number;
}

export interface PurchaseTrendRow {
  date: string;
  amount: number;
}

export interface PurchaseStatsFilters {
  branchId?: string | null | undefined;
  startDate?: string | null | undefined;
  endDate?: string | null | undefined;
  currency?: 'ALL' | 'SAR' | 'YER' | undefined;
  paymentType?: 'ALL' | 'cash' | 'credit' | 'bank' | 'network' | undefined;
}

/** Returns base-currency (SAR) purchase amount directly since invoices.total_amount is stored in base SAR. */
const safeToBase = (purchase: { total_amount?: number | string | null }): number => {
  const amt = Number(purchase.total_amount);
  return Number.isFinite(amt) ? amt : 0;
};

export { purchasesApi };

export const purchasesService = {
  getPurchases: async (
    companyId: string,
    branchId?: string | null,
    limit = 80,
    signal?: AbortSignal
  ) => {
    const { data, error } = await purchasesApi.getPurchases(companyId, branchId, limit, signal);
    if (error) throw error;
    type RawRow = NonNullable<typeof data>[number];
    return (data ?? []).map((row: RawRow) => {
      const party = row.party as { phone?: string | null } | null;
      const items = Array.isArray(row.invoice_items) ? row.invoice_items : [];
      return {
        ...row,
        party_phone: party?.phone ?? null,
        matched_items: items.map(item => {
          const prod = item.product as {
            name_ar?: string | null;
            sku?: string | null;
            part_number?: string | null;
            brand?: string | null;
          } | null;
          return {
            id: item.id,
            product_id: item.product_id ?? '',
            product_name: prod?.name_ar ?? item.description ?? 'صنف غير محدد',
            sku: prod?.sku ?? null,
            part_number: prod?.part_number ?? null,
            brand: prod?.brand ?? null,
            quantity: item.quantity ?? 0,
            unit_price: (item.cost_price ?? item.unit_price) ?? 0,
            total: item.total ?? 0,
            is_direct_match: false,
          };
        }),
      };
    });
  },

  searchPurchases: async (
    companyId: string,
    params: {
      query?: string | undefined;
      dateFrom?: string | undefined;
      dateTo?: string | undefined;
      status?: string | undefined;
      paymentMethod?: string | undefined;
      branchId?: string | null | undefined;
      type?: string | undefined;
      page?: number | undefined;
      limit?: number | undefined;
    },
    signal?: AbortSignal
  ) => {
    const page = params.page ?? 0;
    const limit = params.limit ?? 80;
    const offset = page * limit;

    const rows = await purchasesApi.searchPurchasesAdvanced(
      companyId,
      {
        type: params.type,
        query: params.query,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        status: params.status,
        paymentMethod: params.paymentMethod,
        branchId: params.branchId,
        limit,
        offset,
      },
      signal
    );

    return rows.map(r => ({
      id: r.id,
      invoice_number: r.invoice_number,
      party: r.party_name ? { name: r.party_name, phone: r.party_phone ?? null } : null,
      party_phone: r.party_phone ?? null,

      issue_date: r.issue_date,
      total_amount: r.total_amount ?? 0,
      total_document_amount: r.total_document_amount ?? null,
      currency_code: r.currency_code,
      exchange_rate: r.exchange_rate ?? 1,
      status: r.status,
      type: r.type,
      payment_method: r.payment_method,
      notes: r.notes ?? null,
      reference_invoice_id: r.reference_invoice_id ?? null,
      reference_invoice: null as { id: string; invoice_number: string } | null,
      return_reason: null as string | null,
      created_at: r.issue_date,
      invoice_items: [] as Array<{
        id: string;
        product_id: string | null;
        cost_price: number | null;
        quantity: number;
        unit_price: number;
        total: number;
        description: string | null;
        product: {
          id: string;
          name_ar: string | null;
          sku: string | null;
          part_number: string | null;
          brand: string | null;
        } | null;
      }>,

      item_count: r.item_count ?? 0,
      matched_items: Array.isArray(r.matched_items)
        ? r.matched_items.map((item) => ({
            id: item.id ?? '',
            product_id: item.product_id ?? '',
            product_name: item.product_name ?? '',
            sku: item.sku ?? null,
            part_number: item.part_number ?? null,
            brand: item.brand ?? null,
            quantity: item.quantity ?? 0,
            unit_price: item.unit_price ?? 0,
            total: item.total ?? 0,
            is_direct_match: Boolean(item.is_direct_match),
          }))
        : [],
      total_matching_count: r.total_matching_count ?? 0,
    }));
  },

  processPurchase: async (data: CreatePurchaseDTO, companyId: string, userId: string) => {
    assertValid(
      validatePurchasePayload({
        items: data.items.map(i => ({
          productId: i.productId,
          quantity: i.quantity,
          costPrice: i.costPrice,
        })),
        issueDate: data.issueDate,
        ...(data.currency ? { currencyCode: data.currency } : {}),
        ...(data.exchangeRate !== undefined ? { exchangeRate: data.exchangeRate } : {}),
      })
    );

    // Strict multi-currency and payment method resolution:
    // - Credit (آجل): credits AP (2100). If paidAmount > 0, cashAccountId is also resolved to fund down payment
    // - Cash (نقداً): resolved strictly to currency cashbox (SAR -> صندوق الريال السعودي, YER -> صندوق الريال اليمني)
    let finalCashAccountId = data.cashAccountId;
    const hasPartialPayment = (data.paidAmount ?? 0) > 0;
    const shouldResolveCashbox =
      !data.bankAccountId && (data.paymentMethod === 'cash' || hasPartialPayment);
    if (shouldResolveCashbox) {
      const accounts = await accountsService.getAccounts(companyId);
      finalCashAccountId = resolveStrictPaymentAccount(
        accounts as unknown as RoutableAccount[],
        'cash',
        data.currency || 'SAR',
        data.cashAccountId
      );
    }

    const enhancedData: CreatePurchaseDTO = {
      ...data,
      cashAccountId:
        data.paymentMethod === 'credit' && !hasPartialPayment ? undefined : finalCashAccountId,
      bankAccountId:
        data.paymentMethod === 'credit' && !hasPartialPayment ? undefined : data.bankAccountId,
    };

    const result = await purchasesApi.createPurchaseRPC(companyId, userId, enhancedData);

    {
      const typedResult = result as unknown as PurchaseInvoiceResponse;
      // Include per-line discounts so notifications match the screen total.
      const totalAmount = data.items.reduce(
        (sum, item) => sum + Math.max(0, item.quantity * item.costPrice - (item.discount ?? 0)),
        0
      );

      // Fire-and-forget verification: warns if the RPC did not create the
      // journal entry (never blocks the save flow).
      void purchaseAccountingService.handleNewPurchase(
        typedResult.id,
        data,
        companyId,
        userId,
        totalAmount
      );

      messagingService.notify(
        companyId,
        'purchase',
        {
          invoiceNumber: typedResult.invoice_number,
          supplierName: 'مورد',
          amount: totalAmount,
          currency: data.currency ?? 'YER',
          date: new Date().toLocaleDateString('en-GB'),
          paymentMethod: data.paymentMethod,
          itemCount: data.items.length,
        },
        typedResult.id
      );
    }

    return result;
  },

  processPurchaseReturn: async (data: CreatePurchaseDTO, companyId: string, userId: string) =>
    purchasesApi.createPurchaseReturnRPC(companyId, userId, data),

  getStats: async (
    companyId: string,
    branchIdOrFilters?: string | null | PurchaseStatsFilters
  ): Promise<PurchaseStats> => {
    const filters: PurchaseStatsFilters =
      typeof branchIdOrFilters === 'string' || branchIdOrFilters === null
        ? { branchId: branchIdOrFilters }
        : (branchIdOrFilters ?? {});

    const { data, error } = await supabase.rpc('get_purchases_stats_summary', {
      p_company_id: companyId,
      ...(filters.branchId ? { p_branch_id: filters.branchId } : {}),
      ...(filters.startDate ? { p_date_from: filters.startDate } : {}),
      ...(filters.endDate ? { p_date_to: filters.endDate } : {}),
      ...(filters.currency && filters.currency !== 'ALL' ? { p_currency: filters.currency } : {}),
      ...(filters.paymentType && filters.paymentType !== 'ALL'
        ? { p_payment_method: filters.paymentType }
        : {}),
    });

    if (error) {
      logger.error('PurchaseService', 'Error fetching purchase stats summary RPC', {
        companyId,
        error,
      });
      throw error;
    }

    const row = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const num = (k: string): number => Number(row[k]) || 0;

    return {
      invoiceCount: num('invoice_count'),
      returnCount: num('return_count'),
      pendingPaymentCount: num('pending_payment_count'),
      grossPurchases: num('gross_purchases'),
      netPurchases: num('net_purchases'),
      totalPurchases: num('net_purchases'),
      totalReturns: num('total_returns'),
      supplierBondsPaid: num('supplier_bonds_paid'),
      totalPaid: num('total_paid'),
      cashPurchases: num('cash_purchases'),
      creditPurchases: num('credit_purchases'),
      totalDebt: Math.max(0, num('total_debt')),
      totalPurchasesSAR: num('total_purchases_sar'),
      totalPurchasesYER: num('total_purchases_yer'),
      totalDebtSAR: Math.max(0, num('total_debt_sar')),
      totalDebtYER: Math.max(0, num('total_debt_yer')),
      cashPurchasesSAR: num('cash_purchases_sar'),
      cashPurchasesYER: num('cash_purchases_yer'),
      creditPurchasesSAR: num('credit_purchases_sar'),
      creditPurchasesYER: num('credit_purchases_yer'),
    };
  },

  getAnalytics: async (
    companyId: string,
    branchIdOrFilters?: string | null | PurchaseStatsFilters
  ) => {
    const filters: PurchaseStatsFilters =
      typeof branchIdOrFilters === 'string' || branchIdOrFilters === null
        ? { branchId: branchIdOrFilters }
        : (branchIdOrFilters ?? {});

    interface PurchaseAnalyticsInvoiceRow {
      id: string;
      type: string;
      total_amount: number | null;
      total_document_amount: number | null;
      issue_date: string;
      currency_code: string | null;
      exchange_rate: number | null;
      party_id: string | null;
    }

    const { data: invRows, error } = await fetchAllQueryPages<PurchaseAnalyticsInvoiceRow>(
      async (from, to) => {
        let query = supabase
          .from('invoices')
          .select(
            'id, type, total_amount, total_document_amount, issue_date, currency_code, exchange_rate, party_id'
          )
          .eq('company_id', companyId)
          .eq('type', 'purchase')
          .neq('status', 'void')
          .neq('status', 'cancelled')
          .is('deleted_at', null);

        if (filters.branchId !== undefined && filters.branchId !== null && filters.branchId !== '') {
          query = query.eq('branch_id', filters.branchId);
        }
        if (filters.currency !== undefined && filters.currency !== 'ALL') {
          query = query.eq('currency_code', filters.currency);
        }
        if (filters.paymentType !== undefined && filters.paymentType !== 'ALL') {
          query = query.eq('payment_method', filters.paymentType);
        }
        if (filters.startDate !== undefined && filters.startDate !== null && filters.startDate !== '') {
          query = query.gte('issue_date', filters.startDate);
        }
        if (filters.endDate !== undefined && filters.endDate !== null && filters.endDate !== '') {
          query = query.lte('issue_date', filters.endDate);
        }

        return await runOrderedRangeQuery<PurchaseAnalyticsInvoiceRow>(
          query.order('id', { ascending: true }),
          from,
          to,
          ''
        );
      }
    );
    if (error !== null && error !== undefined) {
      logger.error('PurchaseService', 'Error fetching purchase analytics', { companyId, error });
      return { topSuppliers: [], chartData: [] };
    }

    const supplierMap = new Map<string, { name: string; value: number }>();
    const trendMap = new Map<string, number>();

    for (const r of invRows) {
      const amt = r.total_amount ?? 0;
      const docAmt = r.total_document_amount ?? 0;
      const curr = (r.currency_code ?? 'SAR').toUpperCase();
      // invoices.total_amount is ALREADY in base currency (SAR) in the database;
      // when filtered by a single foreign currency, use total_document_amount if present.
      const baseAmt =
        filters.currency !== undefined && filters.currency !== 'ALL'
          ? curr !== 'SAR' && docAmt > 0
            ? docAmt
            : amt
          : amt;

      const partyId = r.party_id;
      if (partyId !== null && partyId !== '') {
        const sEntry = supplierMap.get(partyId) ?? { name: 'مورد', value: 0 };
        sEntry.value += baseAmt;
        supplierMap.set(partyId, sEntry);
      }

      const day = r.issue_date;
      if (day !== '') {
        trendMap.set(day, (trendMap.get(day) ?? 0) + baseAmt);
      }
    }

    // Fast decoupled batch lookup for top 8 supplier names
    const topSupplierEntries = Array.from(supplierMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .slice(0, 8);
    const topSupplierIds = topSupplierEntries.map(([id]) => id);

    if (topSupplierIds.length > 0) {
      const partyMap = await batchLookupParties(topSupplierIds, supabase);
      for (const entry of topSupplierEntries) {
        const found = partyMap.get(entry[0]);
        if (found) entry[1].name = found.name;
      }
    }

    const topSuppliers: SupplierAnalyticsRow[] = topSupplierEntries.map(([, v]) => ({
      name: v.name,
      value: v.value,
    }));

    const chartData: PurchaseTrendRow[] = Array.from(trendMap.entries())
      .map(([date, amount]) => ({ date, amount }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return { topSuppliers, chartData };
  },

  getPurchaseReturns: async (companyId: string, branchId?: string | null) => {
    const { data, error } = await purchasesApi.getPurchaseReturnsOnly(companyId, branchId);
    if (error) throw error;
    return data || [];
  },

  findDuplicatePurchaseInvoice: async (
    companyId: string,
    params: {
      invoiceNumber?: string;
      supplierId?: string | null;
      issueDate?: string;
      grandTotal: number;
      branchId?: string | null;
    }
  ) => purchasesApi.findDuplicatePurchaseInvoice(companyId, params),

  getPurchaseReturnsStats: async (companyId: string, branchId?: string | null) => {
    const { data, error } = await fetchAllQueryPages<{
      id: string;
      status: string | null;
      total_amount: number | string | null;
      total_document_amount: number | string | null;
      currency_code: string | null;
      exchange_rate: number | string | null;
    }>((from, to) => {
      let query = supabase
        .from('invoices')
        .select('id, status, total_amount, total_document_amount, currency_code, exchange_rate')
        .eq('company_id', companyId)
        .eq('type', 'purchase_return')
        .is('deleted_at', null);
      if (branchId !== null && branchId !== undefined && branchId.trim() !== '') {
        query = query.eq('branch_id', branchId);
      }
      return runOrderedRangeQuery(query, from, to, 'id');
    });
    if (error) {
      logger.error('PurchaseService', 'Error in getPurchaseReturnsStats', { error });
      throw error;
    }

    const returns = data.filter(
      p => p.status !== 'void' && p.status !== 'cancelled'
    );
    const totalReturns = returns.reduce((sum, purchase) => sum + safeToBase(purchase), 0);
    const pendingCount = returns.filter(
      purchase => purchase.status === 'draft' || purchase.status === 'pending'
    ).length;

    return {
      returnCount: returns.length,
      totalReturns,
      pendingCount,
    };
  },
};
