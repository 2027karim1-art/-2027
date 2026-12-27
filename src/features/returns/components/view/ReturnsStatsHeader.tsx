import React from 'react';
import { RefreshCw, RotateCcw, FileText, Truck } from 'lucide-react';
import { formatCurrency } from '../../../../core/utils';
import { CollapsibleSection } from '../../../../ui/common/CollapsibleSection';

interface StatsProps {
    returnCount: number;
    totalReturns: number;
    avgReturn: number;
    pendingCount: number;
    type: 'sales' | 'purchase';
}

interface StatCardProps {
    icon: React.ReactNode;
    label: string;
    value: string | number;
    cardClass: string;
    iconClass: string;
    textClass: string;
}

// كلاسات Tailwind ثابتة حتى يلتقطها JIT (لا فئات ديناميكية)
const StatCard: React.FC<StatCardProps> = ({ icon, label, value, cardClass, iconClass, textClass }) => (
    <div className={cardClass}>
        <div className="mb-0.5 flex items-center gap-1 sm:mb-1 sm:gap-2">
            {icon ? <span className={`hidden shrink-0 sm:inline ${iconClass}`}>{icon}</span> : null}
            <span className={`truncate text-[10px] font-bold sm:text-xs ${textClass}`}>{label}</span>
        </div>
        <p dir="ltr" className={`truncate text-right font-mono text-xs font-black sm:text-xl md:text-2xl ${textClass}`}>{value}</p>
    </div>
);

const RED_CLASS = 'min-w-0 bg-gradient-to-br from-red-50 to-red-100 dark:from-red-900/20 dark:to-red-800/20 rounded-lg sm:rounded-xl p-1.5 sm:p-3.5 border border-red-200 dark:border-red-800';
const BLUE_CLASS = 'min-w-0 bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/20 dark:to-blue-800/20 rounded-lg sm:rounded-xl p-1.5 sm:p-3.5 border border-blue-200 dark:border-blue-800';
const YELLOW_CLASS = 'min-w-0 bg-gradient-to-br from-yellow-50 to-yellow-100 dark:from-yellow-900/20 dark:to-yellow-800/20 rounded-lg sm:rounded-xl p-1.5 sm:p-3.5 border border-yellow-200 dark:border-yellow-800';
const RED_TEXT = 'text-red-600 dark:text-red-400';
const BLUE_TEXT = 'text-blue-600 dark:text-blue-400';
const YELLOW_TEXT = 'text-yellow-600 dark:text-yellow-400';

export const ReturnsStatsHeader: React.FC<StatsProps> = ({
    returnCount,
    totalReturns,
    avgReturn,
    pendingCount,
    type
}) => {
    return (
        <CollapsibleSection
            storageKey={`returns:stats:${type}`}
            title={type === 'sales' ? 'بطاقات وإحصائيات مرتجعات المبيعات' : 'بطاقات وإحصائيات مرتجعات المشتريات'}
            iconClassName="text-red-600 dark:text-red-400"
            className="mb-2 sm:mb-4"
        >
        <div data-stat-cards="" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-3">
            <StatCard
                cardClass={RED_CLASS}
                icon={<RotateCcw size={18} />}
                iconClass={RED_TEXT}
                textClass={RED_TEXT}
                label="عدد المرتجعات"
                value={returnCount || 0}
            />
            <StatCard
                cardClass={RED_CLASS}
                icon={type === 'sales' ? <FileText size={18} /> : <Truck size={18} />}
                iconClass={RED_TEXT}
                textClass={RED_TEXT}
                label="إجمالي المرتجعات"
                value={type === 'sales' ? formatCurrency(totalReturns, 'SAR') : totalReturns.toFixed(2)}
            />
            <StatCard
                cardClass={BLUE_CLASS}
                icon={<FileText size={18} />}
                iconClass={BLUE_TEXT}
                textClass={BLUE_TEXT}
                label="متوسط المرتجع"
                value={type === 'sales' ? formatCurrency(avgReturn, 'SAR') : avgReturn.toFixed(2)}
            />
            <StatCard
                cardClass={YELLOW_CLASS}
                icon={<RefreshCw size={18} />}
                iconClass={YELLOW_TEXT}
                textClass={YELLOW_TEXT}
                label="قيد الانتظار"
                value={pendingCount || 0}
            />
        </div>
        </CollapsibleSection>
    );
};
