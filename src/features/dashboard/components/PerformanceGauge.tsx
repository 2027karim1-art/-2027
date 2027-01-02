import React from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { Target, Award, Star } from 'lucide-react';
import { cn } from '../../../core/utils';
import { useThemeStore } from '../../../lib/themeStore';
import { useContainerReady } from '../../../core/hooks/useContainerReady';

interface PerformanceGaugeProps {
  value: number;
  target: number;
  title?: string;
  /**
   * مُنسِّق مبالغ اختياري لعرض المحقق/الهدف بالعملة (مثل formatCurrency)
   * بدلاً من أرقام مجردة مضللة في سياق مالي.
   */
  formatValue?: (value: number) => string;
  className?: string;
  /** القيمة اليومية الحالية للهدف (0 = غير محدد) */
  dailyTarget?: number;
  /** false عندما لا ينطبق هدف يومي على الفترة (مثل كل الفترات) */
  supported?: boolean;
  onSetDailyTarget?: (v: number) => void;
}

const PerformanceGauge: React.FC<PerformanceGaugeProps> = ({
  value,
  target,
  title = 'أداء المبيعات',
  formatValue,
  className,
  dailyTarget = 0,
  supported = true,
  onSetDailyTarget,
}) => {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const { theme } = useThemeStore();
  const isDark = theme === 'dark';
  const { containerRef, isMounted } = useContainerReady();

  const displayValue = formatValue ? formatValue(value) : value.toLocaleString('en-US');
  const displayTarget = formatValue ? formatValue(target) : target.toLocaleString('en-US');
  const displayRemaining = formatValue
    ? formatValue(target - value)
    : (target - value).toLocaleString('en-US');

  const percentage = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  const remaining = 100 - percentage;

  // Determine color based on performance
  const getColor = (): string => {
    if (percentage >= 80) return '#10b981'; // emerald
    if (percentage >= 60) return '#3b82f6'; // blue
    if (percentage >= 40) return '#f59e0b'; // amber
    return '#ef4444'; // red
  };

  const color = getColor();

  const data = [
    { value: percentage, color },
    { value: remaining, color: '#e2e8f0' },
  ];

  const getStatus = (): { label: string; icon: typeof Award; color: string } => {
    if (percentage >= 80) return { label: 'ممتاز', icon: Award, color: 'text-emerald-500' };
    if (percentage >= 60) return { label: 'جيد جداً', icon: Star, color: 'text-blue-500' };
    if (percentage >= 40) return { label: 'جيد', icon: Target, color: 'text-amber-500' };
    return { label: 'يحتاج تحسين', icon: Target, color: 'text-rose-500' };
  };

  const status = getStatus();

  const editor = editing ? (
    <form
      className="mt-2 flex items-center gap-2"
      onSubmit={e => {
        e.preventDefault();
        onSetDailyTarget?.(Number(draft.replace(/[^0-9.]/g, '')));
        setEditing(false);
      }}
    >
      <input
        autoFocus
        inputMode="numeric"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        placeholder="الهدف اليومي"
        className="h-9 w-32 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-hover)] px-2 text-center text-sm text-[var(--app-text)]"
      />
      <button type="submit" className="h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-white">
        حفظ
      </button>
      <button type="button" onClick={() => setEditing(false)} className="h-9 px-2 text-xs text-[var(--app-text-secondary)]">
        إلغاء
      </button>
    </form>
  ) : null;

  if (!supported || target <= 0) {
    return (
      <div
        className={cn(
          'flex min-h-40 items-center justify-center rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]/80 p-3 backdrop-blur-xl md:min-h-64 md:rounded-2xl md:p-5',
          className
        )}
      >
        <div className="text-center">
          <Target size={24} className="mx-auto mb-1.5 text-[var(--app-text-secondary)] md:h-8 md:w-8 md:mb-2" />
          <p className="text-xs font-bold text-[var(--app-text)] md:text-sm">{title}</p>
          <p className="mt-1 text-[11px] text-[var(--app-text-secondary)]">
            {supported ? 'لم يتم تحديد هدف مبيعات بعد' : 'الهدف اليومي لا ينطبق على هذه الفترة'}
          </p>
          {supported && onSetDailyTarget && !editing && (
            <button
              type="button"
              onClick={() => {
                setDraft('');
                setEditing(true);
              }}
              className="mt-2 h-9 rounded-lg bg-[var(--accent)] px-4 text-xs font-bold text-white"
            >
              تحديد الهدف اليومي
            </button>
          )}
          {editor}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2.5 transition-colors md:p-4',
        className
      )}
    >
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-[var(--app-surface-hover)] p-2 text-[var(--accent)]">
            <Target size={16} />
          </div>
          <h3 className="text-[13px] font-bold text-[var(--app-text)]">{title}</h3>
        </div>
        <div className={cn('flex items-center gap-1', status.color)}>
          <status.icon size={13} />
          <span className="text-[11px] font-semibold">{status.label}</span>
        </div>
      </div>

      {/* Gauge Chart */}
      <div ref={containerRef} className="relative h-40 min-h-[160px] overflow-hidden">
        {isMounted ? (
          <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={120}>
            <PieChart>
              <Pie
                data={data}
                cx="50%"
                cy="75%"
                startAngle={180}
                endAngle={0}
                innerRadius={65}
                outerRadius={85}
                paddingAngle={2}
                dataKey="value"
                stroke="none"
                cornerRadius={4}
              >
                {data.map((_entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={index === 0 ? color : isDark ? '#334155' : '#e2e8f0'}
                  />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full w-full animate-pulse rounded-xl bg-[var(--app-surface-hover)]" />
        )}

        {/* Center Text */}
        <div className="absolute inset-0 flex items-center justify-center pt-10">
          <div className="text-center">
            <p className="font-mono text-2xl font-bold tabular-nums tracking-tight text-[var(--app-text)] md:text-3xl">
              {percentage.toFixed(0)}%
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[var(--app-text-secondary)]">
              من المستهدف
            </p>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 max-md:mt-3">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5 text-center dark:border-white/5 dark:bg-white/5">
          <p className="text-[11px] font-medium text-[var(--app-text-secondary)]">المحقق</p>
          <p dir="ltr" className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--app-text)]">{displayValue}</p>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5 text-center dark:border-white/5 dark:bg-white/5">
          <p className="text-[11px] font-medium text-[var(--app-text-secondary)]">الهدف</p>
          <p dir="ltr" className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--app-text)]">{displayTarget}</p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-3">
        <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/5">
          <div
            className="h-full rounded-full transition-all duration-1000"
            style={{ width: `${percentage}%`, backgroundColor: color }}
          />
        </div>
        <p className="mt-1.5 text-center text-[11px] font-medium text-[var(--app-text-secondary)]">
          {value >= target ? 'تم تحقيق الهدف بنجاح' : `متبقي ${displayRemaining} للوصول للهدف`}
        </p>
        {onSetDailyTarget && !editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(String(dailyTarget || ''));
              setEditing(true);
            }}
            className="mx-auto mt-1 block h-9 px-3 text-xs font-semibold text-[var(--accent)] hover:underline"
          >
            تعديل الهدف اليومي
          </button>
        )}
        <div className="flex justify-center">{editor}</div>
      </div>
    </div>
  );
};

export default PerformanceGauge;
