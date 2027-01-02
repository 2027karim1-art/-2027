import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { logger } from '../../../core/utils/logger';
import { buildQueryScopeMeta, keepPreviousDataIfSameScope } from '../../../core/lib/queryHelpers';
import { useAuthStore } from '../../auth/store';
import { useBranchFilter } from '../../branches/hooks/useBranchFilter';
import { dashboardApi } from '../api/index';
import type { DashboardDataPayload } from '../models';
import { type DashboardPeriod, getPeriodDates } from '../types';
import {
  DASHBOARD_FALLBACK_DATA,
  type RawDashboardData,
  transformRawDashboardData,
} from './dashboardMappers';

interface UseDashboardDataResult extends DashboardDataPayload {
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => void;
  isFetching: boolean;
  data: DashboardDataPayload | null;
}

export const useDashboardData = (
  period: DashboardPeriod = 'today',
  options?: { enabled?: boolean }
): UseDashboardDataResult => {
  const user = useAuthStore(s => s.user);
  const companyId = user?.company_id;
  const { branchId } = useBranchFilter();
  const isEnabled = options?.enabled ?? true;

  const { dateFrom, dateTo } = useMemo(() => getPeriodDates(period), [period]);

  const rawDataQuery = useQuery({
    queryKey: ['dashboard_raw_data', companyId, branchId, period],
    // الفترة جزء من نطاق الـplaceholder: بدونها كان التبديل من «اليوم» إلى
    // «جميع الأوقات» يعرض أرقام اليوم (أصفاراً حقيقية أحياناً) تحت تسمية
    // «جميع الأوقات» طوال مدة استعلام التجميع البطيء، فيبدو الداشبورد عالقاً
    // على 0.00 رغم أن البيانات موجودة. مع تضمين الفترة يظهر التحميل بدل
    // أرقام فترة أخرى.
    meta: buildQueryScopeMeta(companyId, branchId, period),
    queryFn: async ({ signal }): Promise<RawDashboardData | null> => {
      if (!companyId) return null;
      try {
        const result = await dashboardApi.fetchRawDashboardData(companyId, {
          signal,
          branchId,
          dateFrom,
          dateTo,
        });
        return result as unknown as RawDashboardData;
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        if (err.name === 'AbortError' || signal.aborted) {
          return null;
        }
        logger.warn('hooks', 'Dashboard data fetch failed', {
          message: err.message,
        });
        throw err;
      }
    },
    enabled: Boolean(companyId) && isEnabled,
    placeholderData: keepPreviousDataIfSameScope(companyId, branchId, period),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const processedData = useMemo<DashboardDataPayload | null>(
    () => transformRawDashboardData(rawDataQuery.data),
    [rawDataQuery.data]
  );

  return {
    ...rawDataQuery,
    data: processedData,
    ...(processedData ?? DASHBOARD_FALLBACK_DATA),
  };
};

export default useDashboardData;
