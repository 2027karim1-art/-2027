/* eslint-disable max-lines-per-function, @typescript-eslint/explicit-function-return-type, @typescript-eslint/strict-boolean-expressions, @typescript-eslint/prefer-nullish-coalescing */
import type { Account, LedgerEntry } from '../../../accounting/types';
import { isDebitNormalAccount } from '../../../accounting/utils/ledgerBalance';
import { formatCurrency, formatNumberDisplay } from '@/core/utils';
import { isRentLedgerAccount } from './types';

function describeLedgerEntry(
  refType?: string | null,
  description = ''
): { label: string; hint?: string; className: string } | null {
  const rt = (refType || '').toLowerCase();
  if (rt === 'interbranch_reclassification') {
    return {
      label: 'إقفال / نقل رصيد داخلي',
      hint: 'تسوية قديمة لنقل رصيد الحساب المجمد إلى حساب الإيجار الموحّد (ليست دفعة نقدية جديدة).',
      className: 'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300',
    };
  }
  if (rt === 'accrued_rent_reclassification') {
    return {
      label: 'تصحيح تصنيف التزام',
      hint: 'نقل الرصيد الدائن من حساب المصروف إلى التزام «إيجارات مستحقة غير مدفوعة» (2141020002).',
      className: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300',
    };
  }
  if (rt === 'rent_tree_reclassification') {
    return {
      label: 'تنظيم شجرة الإيجارات',
      hint: 'نقل الرصيد من الحساب الرئيسي السابق (3211020003) إلى الحساب الفرعي المخصص للفرع (ليست حركة نقدية).',
      className: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
    };
  }
  if (rt === 'expense_reclassification') {
    return {
      label: 'تصحيح توجيه دفعة',
      hint: 'نقل مبلغ مسدّد مسبقاً من حساب المصروف إلى حساب المؤجر لمنع التكرار.',
      className: 'border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-300',
    };
  }
  if (rt === 'fx_adjustment') {
    return {
      label: 'تسوية فرق صرف عملة',
      hint: 'معالجة فروقات أسعار الصرف بين الريال اليمني والسعودي (ليست دفعة أو استحقاقاً جديداً).',
      className: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    };
  }
  if (rt === 'recurring_rent_reversal' || rt.includes('void') || rt.includes('reversal') || description.includes('عكس')) {
    return {
      label: 'قيد عكسي',
      hint: 'إلغاء أثر قيد سابق لإصلاح التكرار أو استبداله بشهر آخر.',
      className: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    };
  }
  if (rt === 'recurring_rent') {
    return {
      label: 'استحقاق إيجار شهري',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    };
  }
  if (rt === 'expense') {
    return {
      label: 'سند مصروف',
      className: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
    };
  }
  if (rt === 'invoice' || rt === 'sales_invoice') {
    return {
      label: 'سحب بضاعة (فاتورة)',
      className: 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-300',
    };
  }
  if (rt === 'voucher' || rt === 'payment' || rt === 'payment_bond' || rt === 'receipt' || rt === 'receipt_bond') {
    return {
      label: 'سند نقدي / تحويل',
      className: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
    };
  }
  return null;
}

export function getExpenseLedgerColumns(selectedAccount?: Account | null) {
  const code = selectedAccount?.code || '';
  const name = selectedAccount?.name || '';
  const accountCurrency = (selectedAccount?.currency_code || 'SAR').toUpperCase();
  const isForeignAccount = accountCurrency !== 'SAR';
  const isDebitNormal = isDebitNormalAccount(selectedAccount?.type);
  const isEmployeeOrCustody =
    code.startsWith('140') ||
    name.includes('راتب') ||
    name.includes('عهدة') ||
    name.includes('سلفة');
  const isRentAccount = isRentLedgerAccount(code, name);
  const isCashbox = code.startsWith('101') || code.startsWith('102') || name.includes('صندوق');

  const debitTitle = isRentAccount
    ? 'عليه (+) دفعات / سحبيات'
    : isEmployeeOrCustody
      ? 'عليه (+) صرف سلفة / نقدية / عهدة'
      : isCashbox
        ? 'وارد للصندوق (إيداع +)'
        : 'عليه (+) صرف / استحقاق';

  const creditTitle = isRentAccount
    ? 'له (-) استحقاق الإيجار'
    : isEmployeeOrCustody
      ? 'له (-) استحقاق راتب / تسديد عهدة'
      : isCashbox
        ? 'منصرف من الصندوق (دفع -)'
        : 'له (-) سداد / تسوية';

  return [
    {
      header: 'التاريخ',
      accessor: (row: LedgerEntry) => (
        <span dir="ltr" className="font-mono text-xs font-bold text-gray-700 dark:text-slate-300">
          {row.date}
        </span>
      ),
      width: '105px',
    },
    {
      header: 'رقم القيد',
      accessor: (row: LedgerEntry) =>
        row.entry_number > 0 ? (
          <span dir="ltr" className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
            #{formatNumberDisplay(row.entry_number)}
          </span>
        ) : (
          <span className="text-gray-400">-</span>
        ),
      width: '90px',
    },
    {
      header: 'البيان والتفاصيل',
      accessor: (row: LedgerEntry) => {
        const isOpeningRow = row.entry_number === 0 && row.description === 'رصيد افتتاحي';
        const openingIsCredit = isDebitNormal ? row.balance < 0 : row.balance > 0;
        const entryMeta = isOpeningRow ? null : describeLedgerEntry(row.reference_type, row.description);
        const text = isOpeningRow
          ? 'رصيد سابق مرحّل'
          : row.description.trim() || entryMeta?.label || 'حركة مالية بدون بيان';

        return (
          <div className="space-y-1 py-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-gray-900 dark:text-slate-100">{text}</span>
              {isOpeningRow && (
                <span
                  className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-black ${
                    openingIsCredit
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  }`}
                >
                  {openingIsCredit ? 'مستحق له — رصيد سابق' : 'متبقي عليه — رصيد سابق'}
                </span>
              )}
              {entryMeta && (
                <span
                  className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${entryMeta.className}`}
                >
                  {entryMeta.label}
                </span>
              )}
              {row.party_name && (
                <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
                  {row.party_name}
                </span>
              )}
            </div>
            {entryMeta?.hint && (
              <p className="text-[11px] font-medium leading-snug text-gray-500 dark:text-slate-400">
                {entryMeta.hint}
              </p>
            )}
          </div>
        );
      },
    },
    {
      header: debitTitle,
      accessor: (row: LedgerEntry) => (
        <div className="space-y-0.5 text-left">
          <div
            dir="ltr"
            className={`font-mono text-xs font-bold ${
              row.debit_amount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-gray-300 dark:text-slate-600'
            }`}
          >
            {row.debit_amount > 0 ? formatCurrency(row.debit_amount) : '-'}
          </div>
          {row.debit_amount > 0 && (
            <div className="flex items-center gap-1">
              <span className="rounded bg-rose-50 px-1 py-0.5 text-[10px] font-extrabold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                عليه (+)
              </span>
            </div>
          )}
          {row.foreign_amount &&
          row.foreign_amount > 0 &&
          (row.debit_amount - row.foreign_amount > 0.01 ||
            row.foreign_amount - row.debit_amount > 0.01) ? (
            <div
              dir="ltr"
              className="font-mono text-[10px] font-semibold text-rose-700/80 dark:text-rose-400/80"
            >
              ({formatCurrency(row.foreign_amount, row.currency_code)})
            </div>
          ) : null}
        </div>
      ),
      className: 'w-36',
      footer: (data: LedgerEntry[]) => {
        const sarTotal = data.reduce((sum, row) => sum + (row.debit_amount || 0), 0);
        const foreignTotal = isForeignAccount
          ? data.reduce(
              (sum, row) =>
                row.debit_amount > 0 &&
                (row.currency_code || '').toUpperCase() === accountCurrency &&
                (row.foreign_amount ?? 0) > 0
                  ? sum + (row.foreign_amount ?? 0)
                  : sum,
              0
            )
          : 0;
        return (
          <div className="flex flex-col items-start gap-0.5 text-left">
            <span className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
              إجمالي عليه (+)
            </span>
            <span dir="ltr" className="font-mono text-xs font-black text-rose-700 dark:text-rose-400">
              {foreignTotal > 0 ? formatCurrency(foreignTotal, accountCurrency) : formatCurrency(sarTotal)}
            </span>
          </div>
        );
      },
    },
    {
      header: creditTitle,
      accessor: (row: LedgerEntry) => (
        <div className="space-y-0.5 text-left">
          <div
            dir="ltr"
            className={`font-mono text-xs font-bold ${
              row.credit_amount > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-gray-300 dark:text-slate-600'
            }`}
          >
            {row.credit_amount > 0 ? formatCurrency(row.credit_amount) : '-'}
          </div>
          {row.credit_amount > 0 && (
            <div className="flex items-center gap-1">
              <span className="rounded bg-emerald-50 px-1 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                له (-)
              </span>
            </div>
          )}
          {row.foreign_amount &&
          row.foreign_amount > 0 &&
          (row.credit_amount - row.foreign_amount > 0.01 ||
            row.foreign_amount - row.credit_amount > 0.01) ? (
            <div
              dir="ltr"
              className="font-mono text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-400/80"
            >
              ({formatCurrency(row.foreign_amount, row.currency_code)})
            </div>
          ) : null}
        </div>
      ),
      className: 'w-36',
      footer: (data: LedgerEntry[]) => {
        const sarTotal = data.reduce((sum, row) => sum + (row.credit_amount || 0), 0);
        const foreignTotal = isForeignAccount
          ? data.reduce(
              (sum, row) =>
                row.credit_amount > 0 &&
                (row.currency_code || '').toUpperCase() === accountCurrency &&
                (row.foreign_amount ?? 0) > 0
                  ? sum + (row.foreign_amount ?? 0)
                  : sum,
              0
            )
          : 0;
        return (
          <div className="flex flex-col items-start gap-0.5 text-left">
            <span className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
              إجمالي له (-)
            </span>
            <span
              dir="ltr"
              className="font-mono text-xs font-black text-emerald-700 dark:text-emerald-400"
            >
              {foreignTotal > 0 ? formatCurrency(foreignTotal, accountCurrency) : formatCurrency(sarTotal)}
            </span>
          </div>
        );
      },
    },
    {
      header: 'الرصيد التراكمي (له / عليه)',
      accessor: (row: LedgerEntry) => {
        const isCredit = isDebitNormal ? row.balance < 0 : row.balance > 0;
        const isZero = row.balance > -0.001 && row.balance < 0.001;
        const isForeign = Boolean(
          row.foreign_balance !== undefined && row.currency_code && row.currency_code !== 'SAR'
        );

        if (isZero) {
          return (
            <div className="py-1 text-left">
              <span className="inline-flex items-center rounded-md bg-gray-100 px-2 py-0.5 font-mono text-[10px] font-bold text-gray-600 dark:bg-slate-800 dark:text-slate-300">
                متزن (خالص)
              </span>
            </div>
          );
        }

        const badgeText = isCredit ? 'له' : 'عليه';

        return (
          <div className="space-y-0.5 text-left">
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                  isCredit
                    ? 'border border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                {badgeText}
              </span>
              <span
                dir="ltr"
                className={`font-mono text-xs font-black ${
                  isCredit
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {isForeign
                  ? formatCurrency(
                      (row.foreign_balance ?? 0) < 0
                        ? -(row.foreign_balance ?? 0)
                        : (row.foreign_balance ?? 0),
                      row.currency_code
                    )
                  : formatCurrency(row.balance < 0 ? -row.balance : row.balance)}
              </span>
            </div>
            {isForeign && (
              <div dir="ltr" className="font-mono text-[10px] text-gray-400">
                ≈ {formatCurrency(row.balance < 0 ? -row.balance : row.balance, 'SAR')}
              </div>
            )}
          </div>
        );
      },
      className: 'w-44 bg-gray-50/50 dark:bg-slate-800/40',
      footer: (data: LedgerEntry[]) => {
        const lastRow = data.length > 0 ? data[data.length - 1] : null;
        const finalBal = lastRow ? lastRow.balance : 0;
        const finalForeign = lastRow?.foreign_balance;
        const useForeign = isForeignAccount && finalForeign !== undefined;
        const isCredit = isDebitNormal ? finalBal < 0 : finalBal > 0;
        const isZero = finalBal > -0.001 && finalBal < 0.001;
        const displayMag = useForeign
          ? Math.abs(finalForeign ?? 0)
          : finalBal < 0
            ? -finalBal
            : finalBal;

        return (
          <div className="flex flex-col items-start gap-0.5 text-left">
            <span className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
              صافي الرصيد
            </span>
            {isZero ? (
              <span className="text-xs font-bold text-gray-500">متزن (خالص)</span>
            ) : (
              <div className="flex items-center gap-1">
                <span
                  className={`rounded px-1 text-[10px] font-black ${
                    isCredit
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                  }`}
                >
                  {isCredit ? 'له' : 'عليه'}
                </span>
                <span
                  dir="ltr"
                  className={`font-mono text-xs font-black ${
                    isCredit
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {formatCurrency(displayMag, useForeign ? accountCurrency : 'SAR')}
                </span>
              </div>
            )}
          </div>
        );
      },
    },
  ];
}
