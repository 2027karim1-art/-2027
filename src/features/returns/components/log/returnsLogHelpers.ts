import { formatLocalDate } from '../../../../core/utils/dateUtils';

export type TabFilter = 'all' | 'sale' | 'purchase';
export type PeriodPreset = 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';

export const RETURNS_LOG_PAGE_SIZE = 50;

export const getStatusBadge = (status: string | null): { label: string; className: string } => {
  switch (status) {
    case 'posted':
      return {
        label: 'مرحّل',
        className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
      };
    case 'paid':
      return {
        label: 'مدفوع',
        className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
      };
    case 'draft':
    case 'pending':
      return {
        label: 'مسودة',
        className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
      };
    case 'cancelled':
    case 'void':
      return {
        label: 'ملغي',
        className: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
      };
    default:
      return {
        label: status || '—',
        className: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20',
      };
  }
};

export const getReasonLabel = (reason: string | null): string => {
  if (!reason) return '—';
  switch (reason) {
    case 'defective':
      return 'منتج تالف';
    case 'not_as_described':
      return 'غير مطابق';
    case 'wrong_item':
      return 'صنف خاطئ';
    case 'quality_issue':
      return 'مشكلة جودة';
    case 'changed_mind':
      return 'تغيير رأي';
    case 'expired':
      return 'منتهي الصلاحية';
    case 'other':
      return 'أخرى';
    default:
      return reason;
  }
};

export const resolveDateBounds = (
  period: PeriodPreset,
  customStart: string,
  customEnd: string
): { startDate?: string; endDate?: string } => {
  if (period === 'all') return {};
  const now = new Date();
  const today = formatLocalDate(now);
  switch (period) {
    case 'today':
      return { startDate: today, endDate: today };
    case 'week': {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      return { startDate: formatLocalDate(d), endDate: today };
    }
    case 'month': {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
      return { startDate: formatLocalDate(d), endDate: today };
    }
    case 'year':
      return { startDate: formatLocalDate(new Date(now.getFullYear(), 0, 1)), endDate: today };
    case 'custom':
      return {
        ...(customStart ? { startDate: customStart } : {}),
        ...(customEnd ? { endDate: customEnd } : {}),
      };
  }
};
