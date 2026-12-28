import React, { useState } from 'react';
import {
  Layers,
  ScanLine,
  Clock,
  AlertTriangle,
  Warehouse,
  Coins,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react';
import { formatNumberDisplay, cn } from '../../../../core/utils';
import { formatLocalDate } from '../../../../core/utils/dateUtils';
import { firstFilled } from '../../utils/valueCoercion';

export interface AuditSessionInfo {
  status?: string;
  created_at?: string;
  warehouse_name?: string;
  warehouses?: { name_ar?: string; name?: string } | null;
}

interface Props {
  stats: {
    total: number;
    counted: number;
    pending: number;
    discrepancies: number;
    discrepancyValue?: number;
    currency?: string;
  };
  session: AuditSessionInfo;
}

type StatTone = 'blue' | 'emerald' | 'amber' | 'rose' | 'neutral';

const getToneClasses = (tone: StatTone): { border: string; iconBg: string; iconText: string } => {
  switch (tone) {
    case 'blue':
      return {
        border: 'border-l-blue-500',
        iconBg: 'bg-blue-50 dark:bg-blue-950/50',
        iconText: 'text-blue-600 dark:text-blue-400',
      };
    case 'emerald':
      return {
        border: 'border-l-emerald-500',
        iconBg: 'bg-emerald-50 dark:bg-emerald-950/50',
        iconText: 'text-emerald-600 dark:text-emerald-400',
      };
    case 'amber':
      return {
        border: 'border-l-amber-500',
        iconBg: 'bg-amber-50 dark:bg-amber-950/50',
        iconText: 'text-amber-600 dark:text-amber-400',
      };
    case 'rose':
      return {
        border: 'border-l-rose-500',
        iconBg: 'bg-rose-50 dark:bg-rose-950/50',
        iconText: 'text-rose-600 dark:text-rose-400',
      };
    case 'neutral':
      return {
        border: 'border-l-slate-400',
        iconBg: 'bg-slate-100 dark:bg-slate-800',
        iconText: 'text-slate-500 dark:text-slate-400',
      };
  }
};

interface StatBoxProps {
  icon: LucideIcon;
  label: string;
  value: number;
  tone: StatTone;
  formattedValue?: string;
}

const StatBox: React.FC<StatBoxProps> = ({ icon: Icon, label, value, tone, formattedValue }) => {
  const cls = getToneClasses(tone);
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2 border-l border-gray-200/70 bg-[var(--app-surface)]/80 p-2 backdrop-blur-md transition-all hover:bg-[var(--app-surface)] dark:border-slate-800 sm:gap-3 sm:border-l-4 sm:p-3',
        cls.border
      )}
    >
      <div className={cn('hidden shrink-0 rounded-lg p-1.5 sm:block sm:p-2', cls.iconBg)}>
        <Icon size={14} className={cn(cls.iconText, 'sm:h-5 sm:w-5')} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[10px] font-black uppercase tracking-tighter text-gray-500 dark:text-slate-400 sm:text-[11px] sm:tracking-wider">
          {label}
        </p>
        <h4 className="truncate font-mono text-xs font-black leading-tight text-gray-900 dark:text-white sm:text-xl">
          {formattedValue ?? formatNumberDisplay(value)}
        </h4>
      </div>
    </div>
  );
};

interface MobileToggleProps {
  warehouseLabel: string;
  counted: number;
  total: number;
  discrepancies: number;
  isOpen: boolean;
  onToggle: () => void;
}

const AuditStatsMobileBar: React.FC<MobileToggleProps> = ({
  warehouseLabel,
  counted,
  total,
  discrepancies,
  isOpen,
  onToggle,
}) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={isOpen}
    aria-controls="audit-stats-panel"
    className="flex w-full items-center justify-between gap-2 bg-gray-50/80 px-3 py-2 text-right transition-colors hover:bg-gray-100/80 dark:bg-slate-950/60 dark:hover:bg-slate-900/70 md:hidden"
  >
    <div className="flex min-w-0 items-center gap-1.5">
      <Warehouse size={14} className="shrink-0 text-blue-500" />
      <span className="truncate text-[11px] font-black text-gray-800 dark:text-slate-100">
        إحصائيات الجرد · {warehouseLabel}
      </span>
    </div>
    <div className="flex shrink-0 items-center gap-1.5">
      <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
        {formatNumberDisplay(counted)}/{formatNumberDisplay(total)}
      </span>
      {discrepancies > 0 && (
        <span className="rounded-md bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300">
          {formatNumberDisplay(discrepancies)} فرق
        </span>
      )}
      <ChevronDown
        size={15}
        className={cn(
          'text-gray-500 transition-transform duration-200 dark:text-slate-400',
          isOpen && 'rotate-180'
        )}
      />
    </div>
  </button>
);

const getDiscrepancyTone = (val: number): StatTone => {
  if (val > 0) return 'emerald';
  if (val < 0) return 'rose';
  return 'neutral';
};

interface AuditStatsGridProps {
  stats: Props['stats'];
  warehouseLabel: string;
  startedAt: string;
  isMobileOpen: boolean;
}

const AuditStatsGrid: React.FC<AuditStatsGridProps> = ({
  stats,
  warehouseLabel,
  startedAt,
  isMobileOpen,
}) => {
  const hasValue = stats.discrepancyValue !== undefined;
  const rawVal = stats.discrepancyValue ?? 0;
  const val = Number.isFinite(rawVal) ? rawVal : 0;
  const valFormatted = `${val > 0 ? '+' : ''}${formatNumberDisplay(val)} ${firstFilled(stats.currency, 'ر.س')}`;

  return (
    <div
      id="audit-stats-panel"
      className={cn(
        isMobileOpen ? 'grid' : 'hidden',
        'grid-cols-2 border-t border-gray-200/70 dark:border-slate-800 sm:grid-cols-3 md:grid md:border-t-0',
        hasValue ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
      )}
    >
      <div className="col-span-2 flex items-center justify-between border-b border-gray-200/70 bg-gray-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60 sm:col-span-3 lg:col-span-1 lg:flex-col lg:items-start lg:justify-center lg:border-b-0 lg:border-l lg:p-3">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <Warehouse size={14} className="shrink-0 text-blue-500 sm:h-4 sm:w-4" />
          <h3 className="truncate text-[11px] font-black uppercase tracking-wider text-gray-700 dark:text-slate-200 sm:text-xs">
            {warehouseLabel}
          </h3>
        </div>
        <p className="shrink-0 text-[10px] font-bold text-gray-500 dark:text-slate-400 lg:mt-1">
          بدء: {startedAt ? formatLocalDate(startedAt) : '—'}
        </p>
      </div>
      <StatBox icon={Layers} label="الإجمالي" value={stats.total} tone="blue" />
      <StatBox icon={ScanLine} label="مجرود" value={stats.counted} tone="emerald" />
      <StatBox icon={Clock} label="المتبقي" value={stats.pending} tone="amber" />
      <StatBox icon={AlertTriangle} label="أصناف بها فرق" value={stats.discrepancies} tone="rose" />
      {hasValue && (
        <StatBox
          icon={Coins}
          label="صافي الأثر المالي"
          value={val}
          formattedValue={valFormatted}
          tone={getDiscrepancyTone(val)}
        />
      )}
    </div>
  );
};

const AuditStats: React.FC<Props> = ({ stats, session }) => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const warehouseLabel = firstFilled(
    session.warehouse_name,
    session.warehouses?.name_ar,
    'غير محدد'
  );
  const startedAt = firstFilled(session.created_at);

  const toggleMobile = (): void => {
    setIsMobileOpen(prev => !prev);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200/60 bg-[var(--app-surface)] shadow-sm dark:border-slate-800 sm:rounded-2xl">
      <AuditStatsMobileBar
        warehouseLabel={warehouseLabel}
        counted={stats.counted}
        total={stats.total}
        discrepancies={stats.discrepancies}
        isOpen={isMobileOpen}
        onToggle={toggleMobile}
      />
      <AuditStatsGrid
        stats={stats}
        warehouseLabel={warehouseLabel}
        startedAt={startedAt}
        isMobileOpen={isMobileOpen}
      />
    </div>
  );
};

export default React.memo(AuditStats);
