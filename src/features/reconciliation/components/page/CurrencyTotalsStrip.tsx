import React, { useMemo } from 'react';
import { Banknote, Coins, Calculator } from 'lucide-react';
import { formatCurrency } from '../../../../core/utils';
import type { DailyDrawerSummary } from '../../types';
import type { CurrencyCashRow } from '../../services/reconciliationService';
import type { ReconciliationPageController } from '../../pages/useReconciliationPageController';

interface TotalsBoxProps {
  title: string;
  value: string;
  subtext: string;
  icon: React.ComponentType<{ className?: string }>;
  cardClass: string;
  iconWrapClass: string;
  valueClass: string;
}

const TotalsBox: React.FC<TotalsBoxProps> = ({
  title,
  value,
  subtext,
  icon: Icon,
  cardClass,
  iconWrapClass,
  valueClass,
}) => (
  <div
    className={`flex items-center gap-3 rounded-xl border p-3 shadow-xs transition-all ${cardClass}`}
  >
    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconWrapClass}`}>
      <Icon className="h-5 w-5" />
    </div>
    <div className="min-w-0 flex-1">
      <p className="truncate text-[11px] font-bold text-[var(--app-text-secondary)]">{title}</p>
      <p dir="ltr" className={`mt-0.5 truncate text-right font-mono text-base font-black sm:text-lg ${valueClass}`}>
        {value}
      </p>
      <p className="mt-0.5 truncate text-[10px] font-semibold text-[var(--app-text-secondary)]">
        {subtext}
      </p>
    </div>
  </div>
);

function findRow(rows: CurrencyCashRow[], code: string): CurrencyCashRow | undefined {
  return rows.find(r => r.currency.toUpperCase() === code);
}

/**
 * شريط الإجماليات الثلاثي:
 * 1) الإجمالي الموجود بالريال السعودي (SAR)
 * 2) الإجمالي الموجود بالريال اليمني (YER)
 * 3) الإجمالي الموحّد بالريال السعودي (السعودي + معادل اليمني)
 */
export const CurrencyTotalsStrip: React.FC<{
  view: ReconciliationPageController['view'];
  summary: DailyDrawerSummary;
  rates: Record<string, number>;
}> = ({ view, summary, rates }) => {
  const { sarTotal, yerTotal, yerInSar, yerRate, combinedSar, expectedSar, expectedYer } = useMemo(() => {
    const sarRow = findRow(view.cashRows, 'SAR');
    const yerRow = findRow(view.cashRows, 'YER');

    const txRows = summary.tx_by_currency ?? [];
    const txSar = txRows.find(r => r.currency_code.toUpperCase() === 'SAR');
    const txYer = txRows.find(r => r.currency_code.toUpperCase() === 'YER');

    const isBaseSar = (view.currency || 'SAR').toUpperCase() === 'SAR';

    const computedSar = sarRow
      ? sarRow.total
      : isBaseSar && view.cashRows.length === 0
        ? view.actualCashCounted
        : 0;
    const computedYer = yerRow ? yerRow.total : 0;

    const rateCandidate = yerRow?.rate ?? rates.YER ?? 0;
    const computedYerInSar = yerRow
      ? yerRow.baseTotal
      : computedYer > 0 && rateCandidate > 0
        ? rateCandidate > 1
          ? computedYer / rateCandidate
          : computedYer * rateCandidate
        : 0;

    const totalBase =
      view.cashRows.length > 0
        ? view.cashRows.reduce((acc, row) => acc + row.baseTotal, 0)
        : computedSar + computedYerInSar;

    return {
      sarTotal: Math.round(computedSar * 100) / 100,
      yerTotal: Math.round(computedYer * 100) / 100,
      yerInSar: Math.round(computedYerInSar * 100) / 100,
      yerRate: rateCandidate,
      combinedSar: Math.round(totalBase * 100) / 100,
      expectedSar: txSar?.net_cash ?? 0,
      expectedYer: txYer?.net_cash ?? 0,
    };
  }, [view.cashRows, view.actualCashCounted, view.currency, summary.tx_by_currency, rates.YER]);

  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <TotalsBox
        title="الإجمالي بالسعودي (SAR)"
        value={formatCurrency(sarTotal, 'SAR')}
        subtext={
          expectedSar !== 0
            ? `المتوقع من الحركة: ${formatCurrency(expectedSar, 'SAR')}`
            : 'المعدود حالياً بالريال السعودي'
        }
        icon={Banknote}
        cardClass="border-emerald-200/80 bg-[var(--app-surface)] dark:border-emerald-900/50"
        iconWrapClass="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        valueClass="text-emerald-700 dark:text-emerald-400"
      />

      <TotalsBox
        title="الإجمالي باليمني (YER)"
        value={formatCurrency(yerTotal, 'YER')}
        subtext={
          yerTotal > 0 && yerInSar > 0
            ? `يعادل ≈ ${formatCurrency(yerInSar, 'SAR')}${yerRate > 0 ? ` (صرف: ${yerRate})` : ''}`
            : expectedYer !== 0
              ? `المتوقع من الحركة: ${formatCurrency(expectedYer, 'YER')}`
              : 'المعدود حالياً بالريال اليمني'
        }
        icon={Coins}
        cardClass="border-amber-200/80 bg-[var(--app-surface)] dark:border-amber-900/50"
        iconWrapClass="bg-amber-500/10 text-amber-600 dark:text-amber-400"
        valueClass="text-amber-700 dark:text-amber-400"
      />

      <TotalsBox
        title="الإجمالي بالريال السعودي (سعودي + يمني)"
        value={formatCurrency(combinedSar, 'SAR')}
        subtext={`${formatCurrency(sarTotal, 'SAR')} + ${formatCurrency(yerInSar, 'SAR')} معادل يمني`}
        icon={Calculator}
        cardClass="border-blue-300 bg-blue-50/60 dark:border-blue-800/70 dark:bg-blue-950/30"
        iconWrapClass="bg-blue-600 text-white"
        valueClass="text-blue-700 dark:text-blue-300"
      />
    </div>
  );
};
