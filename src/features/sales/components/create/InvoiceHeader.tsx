import { useState, type FC } from 'react';
import {
  Building2,
  FileCheck,
  CheckCircle2,
  QrCode,
  UserRound,
  Wallet,
  Phone,
  Loader2,
  Hash,
} from 'lucide-react';
import { useInvoiceSettings } from '../../../settings/settingsStore';
import { cn, formatCurrency } from '../../../../core/utils';
import type { LedgerDirection } from '../../../../ui/common/ElectronicTotalLedger';

export interface InvoiceHeaderPartyBalance {
  previousAmount: number;
  currency: string;
  status: LedgerDirection;
  isLoading?: boolean | undefined;
  convertedEquivalent?: { amount: number; currency: string } | undefined;
}

interface InvoiceHeaderProps {
  company: {
    name_ar?: string | null;
    name_en?: string | null;
    address?: string | null;
    tax_number?: string | null;
    logo_url?: string | null;
    phone?: string | null;
    [key: string]: unknown;
  } | null;
  documentTypeTitle?: string | undefined;
  isCredit?: boolean | undefined;
  mode?: 'sale' | 'purchase' | undefined;
  invoiceNumber?: string | null | undefined;
  currency?: string | undefined;
  party?: {
    id: string;
    name: string;
    phone?: string | null | undefined;
  } | null | undefined;
  partyBalance?: InvoiceHeaderPartyBalance | null | undefined;
}

const getStatusMeta = (status: LedgerDirection): { label: string; className: string } => {
  if (status === 'debt') {
    return {
      label: 'عليه',
      className: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
    };
  }
  if (status === 'credit') {
    return {
      label: 'له',
      className: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200',
    };
  }
  return {
    label: 'خالص',
    className: 'border-slate-500/50 bg-slate-700/60 text-slate-200',
  };
};

const InvoiceHeader: FC<InvoiceHeaderProps> = ({
  company,
  documentTypeTitle,
  isCredit = false,
  mode = 'sale',
  invoiceNumber,
  currency,
  party,
  partyBalance,
}) => {
  const settings = useInvoiceSettings();
  const [logoError, setLogoError] = useState(false);

  const nameAr = settings.company_name_ar || company?.name_ar || 'اسم المنشأة';
  const taxNumber = company?.tax_number || '';
  const companyPhone = company?.phone || '';
  const logoSrc = !logoError ? company?.logo_url || null : null;

  const isPurchase = mode === 'purchase';
  const docTitle =
    documentTypeTitle ||
    (isPurchase
      ? isCredit
        ? 'فاتورة مشتريات آجلة'
        : 'فاتورة مشتريات'
      : isCredit
        ? 'فاتورة مبيعات آجلة'
        : 'فاتورة مبيعات');

  const partyRoleLabel = isPurchase ? 'المورد' : 'العميل';
  const defaultPartyLabel = isPurchase ? 'لم يُحدد مورد بعد' : 'عميل نقدي عام';
  const statusMeta = partyBalance ? getStatusMeta(partyBalance.status) : null;

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-t-2xl border-b px-2.5 py-1.5 text-white shadow-md transition-colors duration-300 md:px-3 md:py-2',
        isCredit
          ? 'border-rose-400/50 bg-gradient-to-l from-[#7F1D1D] via-[#5F1D2C] to-[#1F4E78]'
          : isPurchase
            ? 'border-[#3B6EA5]/60 bg-gradient-to-l from-[#1E3A5F] via-[#1A3556] to-[#142942]'
            : 'border-[#2E6292]/60 bg-gradient-to-l from-[#1F4E78] via-[#1B4367] to-[#13324D]'
      )}
    >
      {/* Top electronic accent strip */}
      <div
        className={cn(
          'absolute left-0 right-0 top-0 h-[3px]',
          isCredit
            ? 'bg-gradient-to-r from-rose-400 via-amber-300 to-rose-500'
            : isPurchase
              ? 'bg-gradient-to-r from-sky-400 via-blue-300 to-cyan-300'
              : 'bg-gradient-to-r from-sky-400 via-emerald-300 to-amber-300'
        )}
      />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-0.5">
        {/* Right: Compact Brand Identity + Document Type Pill */}
        <div className="flex min-w-0 items-center gap-2">
          {logoSrc ? (
            <div className="relative hidden h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/25 bg-white p-0.5 shadow-sm md:flex">
              <img
                src={logoSrc}
                alt={nameAr}
                onError={() => {
                  setLogoError(true);
                }}
                className="h-full w-full object-contain"
              />
            </div>
          ) : (
            <div
              className={cn(
                'hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/25 text-white shadow-sm md:flex',
                isPurchase ? 'bg-sky-500/30' : 'bg-white/15'
              )}
            >
              <Building2 size={16} />
            </div>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="hidden items-center gap-1 text-sm font-black tracking-tight text-white md:flex">
                <span className="truncate">{nameAr}</span>
                <CheckCircle2 size={13} className="shrink-0 text-emerald-300" />
              </h1>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-black',
                  isCredit
                    ? 'border-rose-300/50 bg-rose-500/25 text-rose-100'
                    : isPurchase
                      ? 'border-sky-300/45 bg-sky-400/20 text-sky-100'
                      : 'border-emerald-300/45 bg-emerald-400/20 text-emerald-100'
                )}
              >
                <FileCheck size={11} />
                <span>{docTitle}</span>
              </span>
            </div>

            {(companyPhone || taxNumber) && (
              <div className="mt-0.5 hidden flex-wrap items-center gap-1.5 text-[10px] font-medium text-sky-100/80 lg:flex">
                {companyPhone && (
                  <span dir="ltr" className="font-mono text-sky-50">
                    {companyPhone}
                  </span>
                )}
                {taxNumber && (
                  <>
                    {companyPhone && <span className="text-white/40">•</span>}
                    <span className="inline-flex items-center gap-1 font-mono text-sky-50">
                      <QrCode size={10} className="text-emerald-300" />
                      {taxNumber}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Center: Live Electronic Selected Party & Account HUD */}
        <div
          data-testid="electronic-header-party-hud"
          className={cn(
            'flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border px-2.5 py-1 transition-all md:max-w-xl',
            party?.id
              ? isCredit
                ? 'border-rose-300/40 bg-white/10 shadow-inner'
                : 'border-sky-200/35 bg-white/10 shadow-inner'
              : 'border-white/15 bg-[#0F2940]/45'
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-lg',
                party?.id
                  ? isPurchase
                    ? 'bg-sky-400/25 text-sky-100'
                    : 'bg-white/20 text-white'
                  : 'bg-white/10 text-sky-100/75'
              )}
            >
              <UserRound size={13} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 text-[10px] font-bold text-sky-100/80">
                  {partyRoleLabel}:
                </span>
                <span
                  className={cn(
                    'truncate text-xs font-black',
                    party?.id ? 'text-white' : 'text-sky-100/75'
                  )}
                >
                  {party?.name || defaultPartyLabel}
                </span>
              </div>
              {party?.phone && (
                <div className="hidden items-center gap-1 font-mono text-[10px] text-sky-100/75 sm:flex" dir="ltr">
                  <Phone size={9} />
                  <span>{party.phone}</span>
                </div>
              )}
            </div>
          </div>

          {party?.id && partyBalance && (
            <div className="flex shrink-0 items-center gap-1.5 border-r border-white/20 pr-2">
              <Wallet size={12} className="hidden text-sky-200 sm:block" />
              {partyBalance.isLoading ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-100">
                  <Loader2 size={11} className="animate-spin text-sky-200" />
                  جاري الجلب...
                </span>
              ) : (
                <div className="flex flex-col items-end leading-tight">
                  <div className="flex items-center gap-1">
                    <span className="hidden text-[10px] font-bold text-sky-100/80 sm:inline">
                      الحساب:
                    </span>
                    <span
                      dir="ltr"
                      data-testid="electronic-header-balance"
                      className={cn(
                        'font-mono text-xs font-black tabular-nums',
                        partyBalance.status === 'debt'
                          ? 'text-rose-200'
                          : partyBalance.status === 'credit'
                            ? 'text-emerald-200'
                            : 'text-white'
                      )}
                    >
                      {formatCurrency(Math.abs(partyBalance.previousAmount), partyBalance.currency)}
                    </span>
                    {statusMeta && (
                      <span
                        className={cn(
                          'rounded border px-1 py-0 text-[10px] font-black',
                          statusMeta.className
                        )}
                      >
                        {statusMeta.label}
                      </span>
                    )}
                  </div>
                  {partyBalance.convertedEquivalent && (
                    <span dir="ltr" className="font-mono text-[10px] text-amber-200 tabular-nums">
                      ≈ {formatCurrency(Math.abs(partyBalance.convertedEquivalent.amount), partyBalance.convertedEquivalent.currency)}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Left: Invoice Number & Currency Electronic Badges */}
        <div className="hidden shrink-0 items-center gap-1.5 sm:flex" dir="ltr">
          {invoiceNumber && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-[#0F2940]/55 px-2 py-1 font-mono text-[11px] font-black tabular-nums text-white">
              <Hash size={11} className="text-sky-300" />
              {invoiceNumber}
            </span>
          )}
          {currency && (
            <span
              className={cn(
                'rounded-lg border px-2 py-1 font-mono text-[10px] font-black',
                currency.toUpperCase() === 'YER'
                  ? 'border-emerald-300/45 bg-emerald-500/20 text-emerald-100'
                  : 'border-sky-300/45 bg-sky-500/20 text-sky-100'
              )}
            >
              {currency.toUpperCase()}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default InvoiceHeader;
