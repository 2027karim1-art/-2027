/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { salesService } from '../service';
import { useAuthStore } from '@/features/auth/store';
import { useFeedbackStore } from '@/features/feedback/store';
import { invalidateByPreset } from '@/lib/invalidation';
import { shouldRetryQuery } from '@/lib/queryClient';
import { syncStore } from '@/core/lib/sync-store';
import { useConnectionStore } from '@/core/store/connectionStore';
import type { CreateInvoiceDTO, UpdateInvoicePayload } from '../types';
import { invoicesApi } from '../api/invoicesApi';

import { useBranchFilter } from '@/features/branches/hooks/useBranchFilter';
import { buildQueryScopeMeta, keepPreviousDataIfSameScope } from '@/core/lib/queryHelpers';

export interface UseInvoicesOptions {
  searchTerm?: string | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  status?: string | undefined;
  paymentMethod?: string | undefined;
  type?: string | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}

const hasNonEmptyStr = (v?: string | null): v is string =>
  v !== undefined && v !== null && v.trim() !== '';

const hasInvoiceSearchFilters = (options?: UseInvoicesOptions): boolean =>
  hasNonEmptyStr(options?.searchTerm) ||
  hasNonEmptyStr(options?.dateFrom) ||
  hasNonEmptyStr(options?.dateTo) ||
  hasNonEmptyStr(options?.status) ||
  hasNonEmptyStr(options?.paymentMethod);

const getErrMsg = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim() !== '') return msg;
  }
  return fallback;
};

export const useInvoices = (options?: UseInvoicesOptions) => {
  const { user } = useAuthStore();
  const companyId = user?.company_id;
  const { branchId } = useBranchFilter();
  const isSearchMode = hasInvoiceSearchFilters(options);

  const normQuery = options?.searchTerm?.trim() ?? '';
  const normDateFrom = options?.dateFrom ?? '';
  const normDateTo = options?.dateTo ?? '';
  const normStatus = options?.status ?? '';
  const normPaymentMethod = options?.paymentMethod ?? '';
  const normType = options?.type ?? 'sale';
  const normPage = options?.page ?? 0;
  const normLimit = options?.limit ?? 50;

  return useQuery({
    queryKey: [
      'invoices',
      companyId,
      branchId,
      normType,
      normQuery,
      normDateFrom,
      normDateTo,
      normStatus,
      normPaymentMethod,
      normPage,
      normLimit,
    ],
    meta: buildQueryScopeMeta(companyId, branchId),
    queryFn: ({ signal }) => {
      if (!hasNonEmptyStr(companyId)) return Promise.resolve([]);
      if (isSearchMode) {
        return salesService.searchSalesInvoices(
          companyId,
          {
            query: options?.searchTerm,
            dateFrom: options?.dateFrom,
            dateTo: options?.dateTo,
            status: options?.status,
            paymentMethod: options?.paymentMethod,
            type: normType,
            branchId,
            page: normPage,
            limit: normLimit,
          },
          signal
        );
      }
      return salesService.fetchSalesLog(companyId, normPage, branchId, normLimit, signal);
    },
    enabled: hasNonEmptyStr(companyId),
    staleTime: isSearchMode ? 60 * 1000 : 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    placeholderData: keepPreviousDataIfSameScope(companyId, branchId),
    retry: (failureCount, error) => shouldRetryQuery(failureCount, error),
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 10000),
    refetchOnWindowFocus: false,
  });
};

export const useSalesStats = (filters?: {
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
}) => {
  const { user } = useAuthStore();
  const companyId = user?.company_id;
  const { branchId } = useBranchFilter();
  return useQuery({
    queryKey: ['sales_stats', companyId, branchId, filters?.dateFrom, filters?.dateTo],
    meta: buildQueryScopeMeta(companyId, branchId),
    queryFn: () =>
      companyId
        ? salesService.getStats(companyId, branchId, filters?.dateFrom, filters?.dateTo)
        : Promise.resolve(null),
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousDataIfSameScope(companyId, branchId),
    refetchOnWindowFocus: false,
  });
};

export const useCreateInvoice = () => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { showToast } = useFeedbackStore();
  const { branchId } = useBranchFilter();

  return useMutation({
    mutationFn: async (data: CreateInvoiceDTO) => {
      if (!user?.company_id || !user?.id) throw new Error('Missing auth context');
      const finalData = { ...data, branchId: data.branchId ?? branchId };
      return await salesService.processNewSale(user.company_id, user.id, finalData);
    },
    onSuccess: res => {
      if (res?.status === 'offline_queued') {
        const ref = res.invoice_number ? ` (${res.invoice_number})` : '';
        showToast(
          `تم حفظ الفاتورة محلياً بالمرجع${ref} — ستُرحَّل تلقائياً عند عودة الإنترنت`,
          'info'
        );
        return;
      }
      showToast(`تم اعتماد الفاتورة بنجاح`, 'success');
      invalidateByPreset(queryClient, 'sale');
    },
    onError: (error, variables) => {
      const err = error as { message?: string; status?: number };
      const isFetchError =
        typeof err?.message === 'string' && err.message.includes('Failed to fetch');
      const isNetworkError = err?.status === 0;
      const edgeAvailable = useConnectionStore.getState().edgeAvailable;

      if (!edgeAvailable && (!navigator.onLine || isFetchError || isNetworkError)) {
        // Unified offline queue (sync-store) only when Branch Local Edge is unavailable
        void syncStore.enqueue({
          mutationKey: ['sales', 'create'],
          variables: {
            ...variables,
            branchId: variables.branchId ?? branchId,
            company_id: user?.company_id,
            user_id: user?.id,
          },
        });
        showToast('تم حفظ الفاتورة محلياً. سيتم مزامنتها عند عودة الاتصال.', 'info');
        return;
      }

      showToast(err?.message || 'فشل في إصدار الفاتورة', 'error');
    },
  });
};

const invalidateInvoiceMutationQueries = (queryClient: ReturnType<typeof useQueryClient>) => {
  invalidateByPreset(queryClient, 'sale');
  void queryClient.invalidateQueries({ queryKey: ['invoices'] });
  void queryClient.refetchQueries({ queryKey: ['invoices'], type: 'active' });
  void queryClient.invalidateQueries({ queryKey: ['party_statement_v4'] });
  void queryClient.invalidateQueries({ queryKey: ['statement_batch_details_v2'] });
  void queryClient.invalidateQueries({ queryKey: ['parties'] });
  void queryClient.invalidateQueries({ queryKey: ['party_balances'] });
  void queryClient.invalidateQueries({ queryKey: ['sales_stats'] });
  void queryClient.invalidateQueries({ queryKey: ['customer_credit_alert'] });
  void queryClient.invalidateQueries({ queryKey: ['products'] });
  void queryClient.invalidateQueries({ queryKey: ['product_stock'] });
  void queryClient.invalidateQueries({ queryKey: ['item_movement'] });
  void queryClient.invalidateQueries({ queryKey: ['inventory_movements_feed'] });
  void queryClient.invalidateQueries({ queryKey: ['journals'] });
};

const patchUpdatedInvoiceRow = (params: {
  row: Record<string, unknown>;
  vars: UpdateInvoicePayload;
  newCurrency: string;
  newBaseTotal: number;
  newDocTotal: number;
  rpcRes: { exchange_rate?: number; status?: string };
}): Record<string, unknown> => {
  const { row, vars, newCurrency, newBaseTotal, newDocTotal, rpcRes } = params;
  if (row.id !== vars.invoiceId) return row;
  const isForeign = newCurrency !== 'SAR';
  const displayTotal =
    isForeign && Number.isFinite(newDocTotal) && newDocTotal > 0 ? newDocTotal : newBaseTotal;
  return {
    ...row,
    currencyCode: newCurrency,
    currency_code: newCurrency,
    ...(rpcRes.exchange_rate !== undefined && rpcRes.exchange_rate > 0
      ? { exchange_rate: rpcRes.exchange_rate }
      : {}),
    total: displayTotal,
    baseTotal: newBaseTotal,
    total_amount: newBaseTotal,
    total_document_amount:
      Number.isFinite(newDocTotal) && newDocTotal > 0 ? newDocTotal : newBaseTotal,
    ...(hasNonEmptyStr(rpcRes.status) ? { status: rpcRes.status } : {}),
    paymentMethod: vars.paymentMethod,
    payment_method: vars.paymentMethod,
  };
};

export const useUpdateInvoice = () => {
  const queryClient = useQueryClient();
  const { showToast } = useFeedbackStore();

  return useMutation({
    mutationFn: async (payload: UpdateInvoicePayload) => {
      return await invoicesApi.updateInvoice(payload);
    },
    onSuccess: (res, vars) => {
      showToast('تم تعديل الفاتورة وتحديث القيود والمخزون بنجاح', 'success');

      const rpcRes = (res ?? {}) as {
        total_amount?: number;
        total_document_amount?: number;
        currency_code?: string;
        exchange_rate?: number;
        status?: string;
      };
      const newBaseTotal = Number(rpcRes.total_amount);
      const newDocTotal = Number(rpcRes.total_document_amount);
      const fallbackCurr = hasNonEmptyStr(vars.currency) ? vars.currency : 'SAR';
      const newCurrency = (rpcRes.currency_code ?? fallbackCurr).toUpperCase();

      if (Number.isFinite(newBaseTotal) && newBaseTotal >= 0) {
        queryClient.setQueriesData<unknown>({ queryKey: ['invoices'] }, (old: unknown) => {
          if (!Array.isArray(old)) return old;
          return old.map((row: Record<string, unknown>) =>
            patchUpdatedInvoiceRow({ row, vars, newCurrency, newBaseTotal, newDocTotal, rpcRes })
          );
        });
      }

      queryClient.removeQueries({ queryKey: ['invoice_details', vars.invoiceId] });
      void queryClient.invalidateQueries({ queryKey: ['invoice_nav_boundaries'] });
      void queryClient.invalidateQueries({ queryKey: ['invoice_nav_adjacent'] });
      invalidateInvoiceMutationQueries(queryClient);
    },
    onError: (error: unknown) => {
      showToast(getErrMsg(error, 'فشل في تعديل الفاتورة'), 'error');
    },
  });
};

export const useMergeInvoices = () => {
  const queryClient = useQueryClient();
  const { showToast } = useFeedbackStore();

  return useMutation({
    mutationFn: async (payload: {
      invoiceIds: string[];
      targetCurrency?: string | undefined;
      exchangeRate?: number | undefined;
      targetDate?: string | undefined;
      notes?: string | undefined;
      combineDuplicateProducts?: boolean | undefined;
    }) => {
      return await invoicesApi.mergeInvoices(payload);
    },
    onSuccess: (res, vars) => {
      vars.invoiceIds.forEach(id => {
        queryClient.removeQueries({ queryKey: ['invoice_details', id] });
      });
      showToast(
        `تم دمج ${String(res.merged_count)} فواتير بنجاح في الفاتورة #${res.primary_invoice_number}`,
        'success'
      );
      invalidateInvoiceMutationQueries(queryClient);
    },
    onError: (error: unknown) => {
      showToast(getErrMsg(error, 'فشل في دمج الفواتير المحددة'), 'error');
    },
  });
};

export const useBulkConvertInvoicesCurrency = () => {
  const queryClient = useQueryClient();
  const { showToast } = useFeedbackStore();

  return useMutation({
    mutationFn: async (payload: {
      invoiceIds: string[];
      targetCurrency: string;
      exchangeRate: number;
    }) => {
      return await invoicesApi.bulkConvertInvoicesCurrency(payload);
    },
    onSuccess: (res, vars) => {
      vars.invoiceIds.forEach(id => {
        queryClient.removeQueries({ queryKey: ['invoice_details', id] });
      });
      showToast(
        `تم تحويل عملة ${String(res.converted_count)} فاتورة إلى ${res.target_currency} بنجاح`,
        'success'
      );
      invalidateInvoiceMutationQueries(queryClient);
    },
    onError: (error: unknown) => {
      showToast(getErrMsg(error, 'فشل في تحويل عملة الفواتير المحددة'), 'error');
    },
  });
};
