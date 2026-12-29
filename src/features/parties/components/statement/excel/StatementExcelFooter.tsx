import React from 'react';
import { cn } from '@/core/utils';
import { tafqeet } from '@/core/utils/tafqeet';
import {
  formatClassicBalance,
  formatStatementNumber,
  getCurrencyArabicLabel,
  type CurrencyFooterTotal,
  type ExcelDensityStyles,
} from './statementExcelHelpers';

interface StatementExcelFooterProps {
  totals: CurrencyFooterTotal[];
  density: ExcelDensityStyles;
  gridBorder: string;
}

export const StatementExcelFooter: React.FC<StatementExcelFooterProps> = ({
  totals,
  density,
  gridBorder,
}) => {
  if (totals.length === 0) return null;
  const isMultiCurrency = totals.length > 1;

  return (
    <tfoot className="sticky bottom-0 z-10 border-t border-[#A9A9A9] bg-[#F0F8FF] font-bold shadow-[0_-2px_6px_rgba(15,23,42,0.06)] dark:border-slate-600 dark:bg-slate-900">
      {totals.map(ct => {
        const currencyLabel = getCurrencyArabicLabel(ct.currency);
        const balanceStatusLabel =
          ct.closingBalance > 0.005 ? 'مدين' : ct.closingBalance < -0.005 ? 'دائن' : 'متوازن';
        const tafqeetWords = tafqeet(Math.abs(ct.closingBalance), currencyLabel);

        return (
          <React.Fragment key={ct.currency}>
            {/* Row 1: المجموع ( الكلي ) */}
            <tr className={cn('bg-[#F0F8FF] text-[#FF0000] dark:bg-slate-900 dark:text-red-400', density.footerText)}>
              <td className={cn('no-print py-0.5', gridBorder)} />
              <td
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-1.5 py-1 text-center font-mono text-[12px] font-extrabold text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                {isMultiCurrency ? ct.currency : `${ct.count} حركة`}
              </td>
              {/* Total Debit */}
              <td
                dir="ltr"
                title={formatStatementNumber(ct.debit)}
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-1.5 py-0.5 text-left font-mono font-bold tabular-nums text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                {formatStatementNumber(ct.debit)}
              </td>
              {/* Total Credit */}
              <td
                dir="ltr"
                title={formatStatementNumber(ct.credit)}
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-1.5 py-0.5 text-left font-mono font-bold tabular-nums text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                {formatStatementNumber(ct.credit)}
              </td>
              {/* Balance col spacer */}
              <td className={cn('px-1.5 py-0.5', gridBorder)} />
              {/* Label */}
              <td
                colSpan={2}
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-2 py-0.5 text-center font-bold text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                المجموع ( الكلي ){isMultiCurrency ? ` — ${currencyLabel}` : ''}
              </td>
              {/* Total Quantity */}
              <td
                dir="ltr"
                title={ct.totalQuantity > 0 ? formatStatementNumber(ct.totalQuantity) : undefined}
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-1.5 py-0.5 text-left font-mono font-bold tabular-nums text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                {ct.totalQuantity > 0 ? formatStatementNumber(ct.totalQuantity) : ''}
              </td>
              {/* Unit Price spacer */}
              <td className={cn('px-1.5 py-0.5', gridBorder)} />
              {/* Total Items Value */}
              <td
                dir="ltr"
                title={ct.totalItemsValue > 0 ? formatStatementNumber(ct.totalItemsValue) : undefined}
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-1.5 py-0.5 text-left font-mono font-bold tabular-nums text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                {ct.totalItemsValue > 0 ? formatStatementNumber(ct.totalItemsValue) : ''}
              </td>
              <td className={cn('no-print px-1.5 py-0.5', gridBorder)} />
            </tr>

            {/* Row 2: الرصيد ( الكلي ) */}
            <tr className={cn('bg-[#F0F8FF] text-[#FF0000] dark:bg-slate-900 dark:text-red-400', density.footerText)}>
              <td className={cn('no-print py-0.5', gridBorder)} />
              <td className={cn('px-1.5 py-0.5', gridBorder)} />
              <td
                dir="ltr"
                colSpan={3}
                title={formatClassicBalance(ct.closingBalance)}
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-1.5 py-0.5 text-center font-mono font-bold tabular-nums text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                {formatClassicBalance(ct.closingBalance)}
              </td>
              <td
                colSpan={2}
                className={cn(
                  'overflow-hidden truncate whitespace-nowrap px-2 py-0.5 text-center font-bold text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                الرصيد ( الكلي ){isMultiCurrency ? ` — ${currencyLabel}` : ''}
              </td>
              <td colSpan={3} className={cn('px-1.5 py-0.5', gridBorder)} />
              <td
                className={cn(
                  'no-print overflow-hidden truncate whitespace-nowrap px-1 py-0.5 text-center text-[11px] font-bold text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                {balanceStatusLabel}
              </td>
            </tr>

            {/* Row 3: التفقيط (Amount in Arabic Words) */}
            <tr className="bg-[#F0F8FF] dark:bg-slate-900">
              <td
                colSpan={11}
                className={cn(
                  'overflow-hidden px-3 py-0.5 text-right text-[11.5px] font-bold text-[#FF0000] dark:text-red-400',
                  gridBorder
                )}
              >
                الرصيد: [ {balanceStatusLabel} ] فقط {tafqeetWords} لا غير
              </td>
            </tr>
          </React.Fragment>
        );
      })}
    </tfoot>
  );
};
