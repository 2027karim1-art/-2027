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
  if (status === 'debt') return 'bg-rose-500/25 text-rose-100 border-rose-300/45';
  if (status === 'credit') return 'bg-emerald-500/25 text-emerald-100 border-emerald-300/45';
  return 'bg-white/15 text-sky-100 border-white/25';
};

const getCurrencyFullLabel = (currency: string): string => {
  const upper = (currency || 'SAR').toUpperCase();
  if (upper === 'YER') return 'الريال اليمني (YER)';
  if (upper === 'SAR') return 'الريال السعودي (SAR)';
  return upper;
};

const TONE_ACCENT: Record<
  NonNullable<ElectronicTotalLedgerProps['tone']>,
  { surface: string; bar: string; iconBg: string; label: string; badge: string }
> = {
  default: {
    surface: 'bg-gradient-to-br from-[#1F4E78] via-[#1A4266] to-[#122D46]',
    bar: 'from-sky-400 via-emerald-300 to-amber-300',
    iconBg: 'bg-white/15 ring-1 ring-white/25',
    label: 'text-sky-200',
    badge: 'border-sky-300/40 bg-sky-400/20 text-sky-100',
  },
  credit: {
    surface: 'bg-gradient-to-br from-[#881337] via-[#5B1830] to-[#1C324A]',
    bar: 'from-rose-400 via-amber-300 to-rose-500',
    iconBg: 'bg-rose-500/30 ring-1 ring-rose-300/30',
    label: 'text-rose-200',
    badge: 'border-rose-300/45 bg-rose-500/25 text-rose-100',
  },
  receipt: {
    surface: 'bg-gradient-to-br from-[#065F46] via-[#0C5048] to-[#163A52]',
    bar: 'from-emerald-300 via-teal-300 to-sky-300',
    iconBg: 'bg-emerald-500/30 ring-1 ring-emerald-300/30',
    label: 'text-emerald-200',
    badge: 'border-emerald-300/45 bg-emerald-500/25 text-emerald-100',
  },
  payment: {
    surface: 'bg-gradient-to-br from-[#9F1239] via-[#6B1A33] to-[#1C324A]',
    bar: 'from-rose-300 via-amber-300 to-rose-400',
    iconBg: 'bg-rose-500/30 ring-1 ring-rose-300/30',
    label: 'text-rose-200',
    badge: 'border-rose-300/45 bg-rose-500/25 text-rose-100',
  },
  transfer: {
    surface: 'bg-gradient-to-br from-[#1E40AF] via-[#1F4E78] to-[#122D46]',
    bar: 'from-sky-300 via-blue-300 to-cyan-300',
    iconBg: 'bg-sky-400/25 ring-1 ring-sky-200/30',
    label: 'text-sky-200',
    badge: 'border-sky-300/45 bg-sky-400/20 text-sky-100',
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
        'group relative flex flex-1 flex-col justify-between overflow-hidden text-white shadow-inner',
        accent.surface,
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
                  ? 'border-emerald-300/45 bg-emerald-400/20 text-emerald-100'
                  : 'border-sky-300/45 bg-sky-400/20 text-sky-100'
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
            <p className="mt-1 font-mono text-[11px] font-bold tabular-nums text-amber-200">
              المعادل: ≈ {formatCurrency(baseEquivalent, 'SAR')}
              {exchangeRate ? ` (صرف ${exchangeRate})` : ''}
            </p>
          )}
        </div>

        <div
          className={cn(
            'relative z-10 flex shrink-0 items-center justify-center rounded-xl text-white shadow-md',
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
          className="relative z-10 mt-2.5 border-t border-white/15 pt-2.5"
        >
          {balanceSnapshot.isLoading ? (
            <div className="flex items-center gap-2 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-sky-100">
              <Loader2 size={13} className="animate-spin text-sky-200" />
              <span>جاري احتساب الرصيد السابق والجديد...</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              {balanceSnapshot.partyName && (
                <div className="flex items-center justify-between text-[10px] text-sky-100/80">
                  <span className="truncate font-bold text-white">
                    {balanceSnapshot.partyName}
                  </span>
                  {balanceSnapshot.isApprox && (
                    <span className="shrink-0 font-mono text-[10px] text-amber-200">
                      تحويل تقريبي
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                {/* 1. Previous Balance */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 sm:flex-col sm:items-start sm:gap-0.5">
                  <span className="text-[10px] font-bold text-sky-100/80">الرصيد السابق</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      dir="ltr"
                      data-testid="electronic-ledger-prev"
                      className="font-mono text-xs font-black tabular-nums text-white"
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
                        ? 'border-white/20 bg-white/10 text-sky-100'
                        : balanceSnapshot.deltaAmount > 0
                          ? 'border-amber-300/50 bg-amber-400/20 text-amber-100'
                          : 'border-emerald-300/50 bg-emerald-400/20 text-emerald-100'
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
                  <ArrowLeft size={12} className="hidden text-white/50 sm:block" />
                </div>

                {/* 3. Projected Balance After Document */}
                <div
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 sm:flex-col sm:items-start sm:gap-0.5',
                    balanceSnapshot.afterStatus === 'debt'
                      ? 'border-rose-300/55 bg-rose-500/25'
                      : balanceSnapshot.afterStatus === 'credit'
                        ? 'border-emerald-300/55 bg-emerald-500/25'
                        : 'border-white/20 bg-white/10'
                  )}
                >
                  <span className="flex items-center gap-1 text-[10px] font-bold text-white/90">
                    {balanceSnapshot.afterStatus === 'settled' && (
                      <CheckCircle2 size={10} className="text-emerald-300" />
                    )}
                    {balanceSnapshot.afterLabel ?? 'الرصيد بعد الفاتورة'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span
                      dir="ltr"
                      data-testid="electronic-ledger-after"
                      className="font-mono text-xs font-black tabular-nums text-white sm:text-[13px]"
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
