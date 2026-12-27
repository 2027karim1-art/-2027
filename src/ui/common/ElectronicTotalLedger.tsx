import type React from 'react';
import { Wallet, ArrowLeft, TrendingUp, TrendingDown, CheckCircle2, Loader2 } from 'lucide-react';
import { cn, formatCurrency } from '../../core/utils';

export type LedgerDirection = 'debt' | 'credit' | 'settled';

export interface ElectronicBalanceSnapshot {
  /** Signed or unsigned amount of previous balance (display uses absAmount). */
  previousAmount: number;
  /** True currency code of the previous balance (e.g. 'SAR', 'YER'). */
  previousCurrency: string;
  /** Accounting direction: 'debt' = عليه (مدين), 'credit' = له (دائن), 'settled' = متوازن. */
  previousStatus: LedgerDirection;
  /** Impact label shown between previous and after (e.g. '+1,200.00' or 'نقدي (0)'). */
  deltaAmount: number;
  /** Currency code of the delta & projected balance (the document currency). */
  documentCurrency: string;
  /** Optional custom label for the delta pill (e.g. 'مسدد نقداً'). */
  deltaLabel?: string | undefined;
  /** Projected signed balance after the current document (canonical: + عليه / - له). */
  afterAmount: number;
  /** Direction of the projected balance after the document. */
  afterStatus: LedgerDirection;
  /** True when the previous balance was converted from a different currency to estimate afterAmount. */
  isApprox?: boolean | undefined;
  /** Loading state while fetching the party's live balance. */
  isLoading?: boolean | undefined;
  /** Label for the after-balance slot (defaults to 'الرصيد بعد الفاتورة'). */
  afterLabel?: string | undefined;
  /** Optional party name displayed as a subtle pill when helpful. */
  partyName?: string | undefined;
}

interface ElectronicTotalLedgerProps {
  /** Heading label above the net total (e.g. 'صافي الفاتورة'). */
  title: string;
  /** Net total amount of the current invoice/bond. */
  totalAmount: number;
  /** Document currency code (e.g. 'SAR', 'YER'). */
  currency: string;
  /** Optional equivalent in base currency (SAR) when document is in a foreign currency. */
  baseEquivalent?: number | undefined;
  /** Exchange rate displayed alongside baseEquivalent. */
  exchangeRate?: number | undefined;
  /** Optional payment mode pill (e.g. 'آجل', 'نقدي', 'قبض', 'صرف'). */
  modeLabel?: string | undefined;
  /** Tone accent for the ledger panel. */
  tone?: 'default' | 'credit' | 'receipt' | 'payment' | 'transfer' | undefined;
  /** Live party balance progression shown inside the dark electronic bar. */
  balanceSnapshot?: ElectronicBalanceSnapshot | null | undefined;
  /** Compact padding variant for narrower side panels (e.g. BondSummary). */
  compact?: boolean | undefined;
}

const getDirectionLabel = (status: LedgerDirection): string => {
  if (status === 'debt') return 'عليه';
  if (status === 'credit') return 'له';
  return 'خالص';
};

const getDirectionBadgeClass = (status: LedgerDirection): string => {
  if (status === 'debt') return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  if (status === 'credit') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  return 'bg-slate-700/60 text-slate-300 border-slate-600/60';
};

const getCurrencyFullLabel = (currency: string): string => {
  const upper = (currency || 'SAR').toUpperCase();
  if (upper === 'YER') return 'الريال اليمني (YER)';
  if (upper === 'SAR') return 'الريال السعودي (SAR)';
  return upper;
};

const TONE_ACCENT: Record<
  NonNullable<ElectronicTotalLedgerProps['tone']>,
  { bar: string; iconBg: string; label: string; badge: string }
> = {
  default: {
    bar: 'from-blue-500 via-cyan-400 to-indigo-500',
    iconBg: 'bg-blue-600 shadow-blue-500/35',
    label: 'text-blue-400',
    badge: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
  },
  credit: {
    bar: 'from-rose-500 via-amber-400 to-rose-600',
    iconBg: 'bg-rose-600 shadow-rose-500/35',
    label: 'text-rose-300',
    badge: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
  },
  receipt: {
    bar: 'from-emerald-500 via-teal-400 to-emerald-600',
    iconBg: 'bg-emerald-600 shadow-emerald-500/35',
    label: 'text-emerald-400',
    badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  payment: {
    bar: 'from-rose-500 via-orange-400 to-rose-600',
    iconBg: 'bg-rose-600 shadow-rose-500/35',
    label: 'text-rose-400',
    badge: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  transfer: {
    bar: 'from-indigo-500 via-blue-400 to-cyan-500',
    iconBg: 'bg-indigo-600 shadow-indigo-500/35',
    label: 'text-indigo-300',
    badge: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200',
  },
};

export const ElectronicTotalLedger: React.FC<ElectronicTotalLedgerProps> = ({
  title,
  totalAmount,
  currency,
  baseEquivalent,
  exchangeRate,
  modeLabel,
  tone = 'default',
  balanceSnapshot,
  compact = false,
}) => {
  const upperCurrency = (currency || 'SAR').toUpperCase();
  const isForeign = upperCurrency !== 'SAR' && typeof baseEquivalent === 'number';
  const accent = TONE_ACCENT[tone];

  return (
    <div
      className={cn(
        'group relative flex flex-1 flex-col justify-between overflow-hidden bg-slate-950 text-white',
        compact ? 'rounded-2xl p-3' : 'p-2.5 sm:p-4'
      )}
    >
      {/* Top electronic metallic accent line */}
      <div className={cn('absolute left-0 right-0 top-0 h-[3px] bg-gradient-to-r', accent.bar)} />

      {/* Current Document Net Total Row */}
      <div className="relative z-10 flex items-start justify-between gap-2.5 pt-0.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                'block font-black uppercase tracking-[0.12em]',
                compact ? 'text-[10px]' : 'text-[10px] sm:text-[11px]',
                accent.label
              )}
            >
              {title}
            </span>
            <span
              className={cn(
                'rounded-md border px-1.5 py-0.5 text-[10px] font-black',
                upperCurrency === 'YER'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-blue-500/40 bg-blue-500/15 text-blue-300'
              )}
            >
              {getCurrencyFullLabel(upperCurrency)}
            </span>
            {modeLabel && (
              <span className={cn('rounded-md border px-1.5 py-0.5 text-[10px] font-black', accent.badge)}>
                {modeLabel}
              </span>
            )}
          </div>

          <h2
            dir="ltr"
            data-testid="electronic-ledger-total"
            className={cn(
              'mt-1 font-mono font-black leading-none tracking-tight tabular-nums text-white transition-transform duration-300 group-hover:scale-[1.01]',
              compact ? 'text-xl sm:text-2xl' : 'text-xl sm:text-2xl lg:text-[1.75rem]'
            )}
          >
            {formatCurrency(totalAmount, upperCurrency)}
          </h2>

          {isForeign && (
            <p className="mt-1 font-mono text-[11px] font-bold tabular-nums text-amber-300">
              المعادل: ≈ {formatCurrency(baseEquivalent, 'SAR')}
              {exchangeRate ? ` (صرف ${exchangeRate})` : ''}
            </p>
          )}
        </div>

        <div
          className={cn(
            'relative z-10 flex shrink-0 items-center justify-center rounded-xl text-white shadow-lg',
            compact ? 'h-9 w-9' : 'h-9 w-9 sm:h-11 sm:w-11',
            accent.iconBg
          )}
        >
          <Wallet size={compact ? 17 : 20} />
        </div>
      </div>

      {/* Electronic Live Account Progression (Previous -> Delta -> After) */}
      {balanceSnapshot && (
        <div
          data-testid="electronic-ledger-balances"
          className="relative z-10 mt-2.5 border-t border-slate-800/90 pt-2.5"
        >
          {balanceSnapshot.isLoading ? (
            <div className="flex items-center gap-2 rounded-lg bg-slate-900/90 px-2.5 py-1.5 text-[11px] font-bold text-slate-400">
              <Loader2 size={13} className="animate-spin text-blue-400" />
              <span>جاري احتساب الرصيد السابق والجديد...</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              {balanceSnapshot.partyName && (
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="truncate font-bold text-slate-300">
                    {balanceSnapshot.partyName}
                  </span>
                  {balanceSnapshot.isApprox && (
                    <span className="shrink-0 font-mono text-[10px] text-amber-400/90">
                      تحويل تقريبي
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                {/* 1. Previous Balance */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 sm:flex-col sm:items-start sm:gap-0.5">
                  <span className="text-[10px] font-bold text-slate-400">الرصيد السابق</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      dir="ltr"
                      data-testid="electronic-ledger-prev"
                      className="font-mono text-xs font-black tabular-nums text-slate-100"
                    >
                      {formatCurrency(
                        Math.abs(balanceSnapshot.previousAmount),
                        balanceSnapshot.previousCurrency
                      )}
                    </span>
                    <span
                      className={cn(
                        'rounded border px-1 py-0 text-[10px] font-black',
                        getDirectionBadgeClass(balanceSnapshot.previousStatus)
                      )}
                    >
                      {getDirectionLabel(balanceSnapshot.previousStatus)}
                    </span>
                  </div>
                </div>

                {/* 2. Current Document Effect Indicator */}
                <div className="flex items-center justify-center gap-1 px-1 text-[10px] font-black">
                  <span
                    dir="ltr"
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono tabular-nums',
                      Math.abs(balanceSnapshot.deltaAmount) < 0.005
                        ? 'border-slate-700 bg-slate-900 text-slate-400'
                        : balanceSnapshot.deltaAmount > 0
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                          : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    )}
                  >
                    {balanceSnapshot.deltaLabel ? (
                      balanceSnapshot.deltaLabel
                    ) : Math.abs(balanceSnapshot.deltaAmount) < 0.005 ? (
                      '0.00'
                    ) : (
                      <>
                        {balanceSnapshot.deltaAmount > 0 ? (
                          <TrendingUp size={11} />
                        ) : (
                          <TrendingDown size={11} />
                        )}
                        {balanceSnapshot.deltaAmount > 0 ? '+' : '-'}
                        {formatCurrency(
                          Math.abs(balanceSnapshot.deltaAmount),
                          balanceSnapshot.documentCurrency
                        )}
                      </>
                    )}
                  </span>
                  <ArrowLeft size={12} className="hidden text-slate-600 sm:block" />
                </div>

                {/* 3. Projected Balance After Document */}
                <div
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 sm:flex-col sm:items-start sm:gap-0.5',
                    balanceSnapshot.afterStatus === 'debt'
                      ? 'border-rose-500/50 bg-rose-950/50'
                      : balanceSnapshot.afterStatus === 'credit'
                        ? 'border-emerald-500/50 bg-emerald-950/50'
                        : 'border-slate-700 bg-slate-900/90'
                  )}
                >
                  <span className="flex items-center gap-1 text-[10px] font-bold text-slate-300">
                    {balanceSnapshot.afterStatus === 'settled' && (
                      <CheckCircle2 size={10} className="text-emerald-400" />
                    )}
                    {balanceSnapshot.afterLabel ?? 'الرصيد بعد الفاتورة'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span
                      dir="ltr"
                      data-testid="electronic-ledger-after"
                      className={cn(
                        'font-mono text-xs font-black tabular-nums sm:text-[13px]',
                        balanceSnapshot.afterStatus === 'debt'
                          ? 'text-rose-200'
                          : balanceSnapshot.afterStatus === 'credit'
                            ? 'text-emerald-200'
                            : 'text-slate-100'
                      )}
                    >
                      {balanceSnapshot.isApprox ? '≈ ' : ''}
                      {formatCurrency(
                        Math.abs(balanceSnapshot.afterAmount),
                        balanceSnapshot.documentCurrency
                      )}
                    </span>
                    <span
                      className={cn(
                        'rounded border px-1 py-0 text-[10px] font-black',
                        getDirectionBadgeClass(balanceSnapshot.afterStatus)
                      )}
                    >
                      {getDirectionLabel(balanceSnapshot.afterStatus)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
