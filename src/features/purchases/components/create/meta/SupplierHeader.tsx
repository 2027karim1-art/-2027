import React, { useEffect, useMemo, useRef } from 'react';
import { Search, User, Wallet, X } from 'lucide-react';
import { cn, formatCurrency } from '../../../../../core/utils';
import type { SupplierRef } from '../../../store';
import type { Party } from '../../../../parties/types';

export interface SupplierHeaderProps {
  supplier: SupplierRef | null;
  query: string;
  isOpen: boolean;
  suppliers: Party[];
  currency?: string | undefined;
  setSupplier: (supplier: SupplierRef | null) => void;
  setQuery: (query: string) => void;
  setIsOpen: (open: boolean) => void;
}

const getSupplierBalanceDisplay = (
  party: Party,
  activeCurrency: string
): { amount: number; currency: string } | null => {
  const curr = (activeCurrency || 'SAR').toUpperCase();
  const sarBal = party.sar_balance ?? 0;
  const yerBal = party.yer_balance ?? 0;
  const fallbackBal = party.balance ?? 0;

  if (curr === 'YER' && Math.abs(yerBal) >= 0.01) return { amount: yerBal, currency: 'YER' };
  if (curr === 'SAR' && Math.abs(sarBal) >= 0.01) return { amount: sarBal, currency: 'SAR' };
  if (Math.abs(sarBal) >= 0.01) return { amount: sarBal, currency: 'SAR' };
  if (Math.abs(yerBal) >= 0.01) return { amount: yerBal, currency: 'YER' };
  if (Math.abs(fallbackBal) >= 0.01) return { amount: fallbackBal, currency: 'SAR' };
  return null;
};

export const SupplierHeader: React.FC<SupplierHeaderProps> = ({
  supplier,
  query,
  isOpen,
  suppliers,
  currency = 'SAR',
  setSupplier,
  setQuery,
  setIsOpen,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent): void => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [setIsOpen]);

  const visibleSuppliers = suppliers.slice(0, 100);
  const selectedParty = useMemo(
    () => (supplier ? suppliers.find(item => item.id === supplier.id) : undefined),
    [supplier, suppliers]
  );
  const selectedBalInfo = useMemo(
    () => (selectedParty ? getSupplierBalanceDisplay(selectedParty, currency) : null),
    [selectedParty, currency]
  );

  return (
    <div ref={wrapperRef} className="relative border-b border-blue-100/70 dark:border-slate-800">
      {supplier ? (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-600 px-3 py-1.5 text-white max-md:px-2 max-md:py-1">
          <div className="flex min-w-0 items-center gap-2">
            <User size={13} className="shrink-0 text-blue-200" />
            <span className="truncate text-xs font-bold max-md:text-[11px]">
              المورد: {supplier.name}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {selectedParty && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black shadow-2xs',
                  selectedBalInfo
                    ? selectedBalInfo.amount < 0
                      ? 'bg-rose-500/90 text-white'
                      : 'bg-emerald-500/90 text-white'
                    : 'bg-white/20 text-blue-50'
                )}
              >
                <Wallet size={11} className="shrink-0 opacity-90" />
                <span>الرصيد السابق:</span>
                <span dir="ltr" className="font-mono tabular-nums">
                  {selectedBalInfo
                    ? formatCurrency(Math.abs(selectedBalInfo.amount), selectedBalInfo.currency)
                    : '0.00'}
                </span>
                {selectedBalInfo ? (
                  <span className="rounded bg-black/20 px-1 text-[10px]">
                    {selectedBalInfo.amount > 0 ? 'عليه' : 'له'}
                  </span>
                ) : (
                  <span className="rounded bg-black/15 px-1 text-[10px]">خالص</span>
                )}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setSupplier(null);
              }}
              className="rounded p-1 text-blue-100 transition-colors hover:bg-white/20 hover:text-white"
              title="تغيير المورد"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      ) : (
        <div className="relative">
          <label htmlFor="purchase-supplier-search" className="sr-only">
            بحث عن المورد
          </label>
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-blue-400" size={14} />
          <input
            id="purchase-supplier-search"
            type="text"
            value={query}
            onFocus={() => {
              setIsOpen(true);
            }}
            onChange={event => {
              setQuery(event.target.value);
              setIsOpen(true);
            }}
            placeholder="ابحث عن المورد بالاسم أو الهاتف..."
            className="w-full bg-white py-2 pl-3 pr-9 text-xs font-bold text-blue-900 outline-none placeholder:font-normal placeholder:text-slate-400 dark:bg-slate-900 dark:text-white max-md:py-1.5 max-md:text-[11px]"
          />
          {isOpen && (
            <div className="absolute top-full z-50 max-h-64 w-full overflow-y-auto border-2 border-blue-600 bg-[var(--app-surface)] shadow-2xl">
              {visibleSuppliers.length > 0 ? (
                visibleSuppliers.map(item => {
                  const balInfo = getSupplierBalanceDisplay(item, currency);
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => {
                        setSupplier(item);
                        setIsOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-3 border-b px-3 py-2 text-right text-xs font-bold text-slate-800 transition-colors hover:bg-blue-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-blue-900/30"
                    >
                      <div className="flex min-w-0 flex-col items-start">
                        <span className="truncate">{item.name}</span>
                        {item.phone && (
                          <span dir="ltr" className="font-mono text-[10px] font-normal text-slate-400">
                            {item.phone}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-col items-end">
                        {balInfo ? (
                          <span
                            dir="ltr"
                            className={cn(
                              'rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-black tabular-nums',
                              balInfo.amount < 0
                                ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            )}
                          >
                            {formatCurrency(Math.abs(balInfo.amount), balInfo.currency)}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-bold text-slate-400">
                            0.00
                          </span>
                        )}
                        <span
                          className={cn(
                            'mt-0.5 text-[10px] font-black',
                            balInfo
                              ? balInfo.amount < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          )}
                        >
                          {balInfo ? (balInfo.amount > 0 ? 'عليه' : 'له') : 'خالص'}
                        </span>
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-3 text-center text-xs font-medium text-slate-400">
                  لا يوجد موردون مطابقون للبحث
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
