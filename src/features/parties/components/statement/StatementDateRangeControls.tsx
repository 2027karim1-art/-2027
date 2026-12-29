import type React from 'react';
import { Calendar, X } from 'lucide-react';
import { cn } from '../../../../core/utils';
import { getDateRangeForPreset } from '../../../../core/utils/dateUtils';

interface StatementDateRangeControlsProps {
  startDate: string;
  endDate: string;
  hasDateFilter: boolean;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;
}

export const StatementDateRangeControls: React.FC<StatementDateRangeControlsProps> = ({
  startDate,
  endDate,
  hasDateFilter,
  onStartDateChange,
  onEndDateChange,
}) => {
  const applyQuickRange = (preset: 'today' | 'this_month' | 'this_year' | 'all'): void => {
    if (preset === 'all') {
      onStartDateChange('');
      onEndDateChange('');
      return;
    }
    const range = getDateRangeForPreset(preset);
    onStartDateChange(range.from ?? '');
    onEndDateChange(range.to ?? '');
  };

  const todayRange = getDateRangeForPreset('today');
  const monthRange = getDateRangeForPreset('this_month');
  const yearRange = getDateRangeForPreset('this_year');
  const isToday = startDate === todayRange.from && endDate === todayRange.to;
  const isMonth = startDate === monthRange.from && endDate === monthRange.to;
  const isYear = startDate === yearRange.from && endDate === yearRange.to;

  return (
    <div className="flex flex-nowrap items-center gap-1 rounded border border-[#A9A9A9] bg-white px-1.5 py-0.5 dark:border-slate-700/80 dark:bg-slate-900/60 max-md:w-full max-md:flex-wrap">
      <Calendar size={11} className="hidden shrink-0 text-[#000080]/70 sm:block" />
      <div className="flex items-center gap-0.5">
        <span className="text-[10px] font-bold text-slate-600">من</span>
        <input
          type="date"
          dir="ltr"
          aria-label="من تاريخ"
          value={startDate}
          onChange={e => onStartDateChange(e.target.value)}
          className="w-[106px] rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10.5px] font-bold text-black outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
      </div>
      <div className="flex items-center gap-0.5">
        <span className="text-[10px] font-bold text-slate-600">إلى</span>
        <input
          type="date"
          dir="ltr"
          aria-label="إلى تاريخ"
          value={endDate}
          onChange={e => onEndDateChange(e.target.value)}
          className="w-[106px] rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10.5px] font-bold text-black outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
      </div>
      <div className="flex items-center gap-0.5 border-r border-slate-200 pr-1 dark:border-slate-700">
        <button
          type="button"
          onClick={() => applyQuickRange('today')}
          className={cn(
            'rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors',
            isToday
              ? 'bg-blue-600 text-white'
              : 'text-slate-700 hover:bg-white hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800'
          )}
        >
          اليوم
        </button>
        <button
          type="button"
          onClick={() => applyQuickRange('this_month')}
          className={cn(
            'rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors',
            isMonth && !isToday
              ? 'bg-blue-600 text-white'
              : 'text-slate-700 hover:bg-white hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800'
          )}
        >
          الشهر
        </button>
        <button
          type="button"
          onClick={() => applyQuickRange('this_year')}
          className={cn(
            'rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors',
            isYear && !isMonth && !isToday
              ? 'bg-blue-600 text-white'
              : 'text-slate-700 hover:bg-white hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800'
          )}
        >
          السنة
        </button>
        {hasDateFilter && (
          <button
            type="button"
            onClick={() => applyQuickRange('all')}
            className="inline-flex items-center gap-0.5 rounded bg-rose-50 px-1 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-400"
            title="مسح فلتر التاريخ"
          >
            <X size={10} />
            الكل
          </button>
        )}
      </div>
    </div>
  );
};
