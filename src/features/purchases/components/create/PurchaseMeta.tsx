import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  ChevronDown,
  Coins,
  CreditCard,
  SlidersHorizontal,
  User,
  Warehouse,
  X,
} from 'lucide-react';
import { cn } from '../../../../core/utils';
import { useParties } from '../../../parties/hooks';
import { usePurchaseStore } from '../../store';
import { usePaymentAccounts } from '../../../accounting/hooks/index';
import { useCurrencies } from '../../../settings/hooks';
import { useWarehouses } from '../../../inventory/hooks/useWarehouses';
import {
  resolveAutoExchangeRate,
  getDefaultExchangeOperator,
} from '../../../../core/utils/currencyUtils';
import { findMatchingAccount, isPaymentAccount, isWarehouse } from './meta/purchaseMetaUtils';
import { SupplierHeader } from './meta/SupplierHeader';
import { MetadataGrid } from './meta/MetadataGrid';

const PurchaseMeta: React.FC = () => {
  const {
    supplier,
    setSupplier,
    invoiceNumber,
    issueDate,
    currency,
    exchangeRate,
    warehouseId,
    invoiceType,
    cashboxId,
    notes,
    setMetadata,
  } = usePurchaseStore();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isMetaOpen, setIsMetaOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { data: supplierRows } = useParties('supplier', query, { allBranches: true });
  const suppliers = supplierRows ?? [];
  const { data: cashAccounts } = usePaymentAccounts();
  const paymentAccounts = cashAccounts.filter(isPaymentAccount);
  const { currencies, rates } = useCurrencies();
  const currencyRows = currencies.data ?? [];
  const { data: warehouses } = useWarehouses();
  const warehouseRows = (warehouses ?? []).filter(isWarehouse);
  const prevCurrency = React.useRef(currency);
  const ratesLoaded = React.useRef(false);

  useEffect(() => {
    if (!isMetaOpen) return;
    const handleClickOutside = (event: MouseEvent): void => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsMetaOpen(false);
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setIsMetaOpen(false);
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMetaOpen]);

  const resolveCurrencyRate = React.useCallback(
    (targetCurrency: string) => {
      if (targetCurrency === 'SAR') return 1;
      return resolveAutoExchangeRate(
        targetCurrency,
        rates.data ?? [],
        currencyRows as Array<{ code: string; exchange_operator?: 'multiply' | 'divide' }>
      );
    },
    [rates.data, currencyRows]
  );

  React.useEffect(() => {
    const currencyChanged = prevCurrency.current !== currency;
    const rateRows = rates.data ?? [];
    const ratesJustLoaded = !ratesLoaded.current && rateRows.length > 0;

    if (currency === 'SAR') {
      if (exchangeRate !== 1) {
        setMetadata('exchangeRate', 1);
      }
    } else if (currencyChanged || ratesJustLoaded) {
      setMetadata('exchangeRate', resolveCurrencyRate(currency));
    }

    if (rateRows.length > 0) ratesLoaded.current = true;
    const selectedAcc = paymentAccounts.find(acc => acc.id === cashboxId);
    const selectedAccCurrency = (selectedAcc?.currency_code ?? '').toUpperCase();
    const isCashboxValid = Boolean(selectedAcc) && (selectedAccCurrency === '' || selectedAccCurrency === currency.toUpperCase());
    if ((currencyChanged || !isCashboxValid) && paymentAccounts.length > 0) {
      const matchingAccount = findMatchingAccount(paymentAccounts, currency);
      setMetadata(
        'cashboxId',
        matchingAccount !== undefined ? matchingAccount.id : paymentAccounts[0]?.id ?? ''
      );
    }

    const isWarehouseValid = Boolean(
      warehouseId && warehouseRows.some(w => w.id === warehouseId)
    );
    if (warehouseRows.length > 0 && !isWarehouseValid) {
      const primaryWh = warehouseRows.find(
        w => (w as unknown as { is_primary?: boolean }).is_primary
      );
      const targetWh = primaryWh ?? warehouseRows[0];
      if (targetWh) {
        setMetadata('warehouseId', targetWh.id);
      }
    }

    prevCurrency.current = currency;
  }, [
    currency,
    cashboxId,
    warehouseId,
    warehouseRows,
    paymentAccounts,
    rates.data,
    exchangeRate,
    resolveCurrencyRate,
    setMetadata,
  ]);

  const handleMetadataChange = (field: string, value: string) => {
    setMetadata(field, value);
    if (field === 'currency') {
      prevCurrency.current = value;
      setMetadata('exchangeRate', resolveCurrencyRate(value));
      const matching = findMatchingAccount(paymentAccounts, value);
      if (matching !== undefined) {
        setMetadata('cashboxId', matching.id);
      }
    } else if (field === 'cashboxId') {
      const selected = paymentAccounts.find(acc => acc.id === value);
      const boxCurr = (selected?.currency_code ?? '').toUpperCase();
      if (boxCurr && boxCurr !== currency.toUpperCase()) {
        prevCurrency.current = boxCurr;
        setMetadata('currency', boxCurr);
        setMetadata('exchangeRate', resolveCurrencyRate(boxCurr));
      }
    }
  };

  const currencyObj = currencyRows.find(item => item.code === currency);
  const isDivide =
    currencyObj?.exchange_operator === 'divide' ||
    getDefaultExchangeOperator(currency) === 'divide';
  const isCredit = invoiceType === 'credit';

  const activeCashboxName = useMemo(() => {
    const match = paymentAccounts.find(acc => acc.id === cashboxId);
    return match?.name_ar ?? '';
  }, [paymentAccounts, cashboxId]);

  const activeWarehouseName = useMemo(() => {
    const match = warehouseRows.find(w => w.id === warehouseId);
    return match?.name_ar ?? '';
  }, [warehouseRows, warehouseId]);

  return (
    <div
      ref={wrapperRef}
      className={cn(
        'relative z-40 border-b transition-colors duration-200',
        isCredit
          ? 'border-rose-200 bg-rose-50/80 dark:border-rose-900/60 dark:bg-rose-950/30'
          : 'border-slate-200 bg-blue-50/40 dark:border-slate-800 dark:bg-slate-900/70'
      )}
    >
      {/* Compact Trigger Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5">
        <button
          type="button"
          onClick={() => {
            setIsMetaOpen(prev => {
              const next = !prev;
              if (!next) setIsOpen(false);
              return next;
            });
          }}
          aria-expanded={isMetaOpen}
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-black shadow-2xs transition-all active:scale-95',
            isMetaOpen
              ? 'border-blue-600 bg-blue-600 text-white'
              : isCredit
                ? 'border-rose-300 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300'
                : 'border-slate-300 bg-white text-slate-800 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          )}
        >
          <SlidersHorizontal size={12} />
          <span>بيانات الفاتورة</span>
          <ChevronDown
            size={13}
            className={cn('transition-transform duration-200', isMetaOpen && 'rotate-180')}
          />
        </button>

        {/* Quick Live Summary Pills */}
        <button
          type="button"
          onClick={() => {
            setIsMetaOpen(prev => {
              const next = !prev;
              if (!next) setIsOpen(false);
              return next;
            });
          }}
          className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1 text-[10.5px] font-bold"
        >
          <span
            className={cn(
              'inline-flex max-w-[160px] items-center gap-1 truncate rounded-md border px-2 py-0.5 sm:max-w-[220px]',
              supplier?.name
                ? 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-200'
                : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
            )}
          >
            <User size={10} className="shrink-0" />
            <span className="truncate">{supplier?.name || 'اختر مورداً'}</span>
          </span>

          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-black',
              isCredit
                ? 'bg-rose-600 text-white'
                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
            )}
          >
            {isCredit ? <CreditCard size={10} /> : <Banknote size={10} />}
            <span>{isCredit ? 'آجل' : 'نقدي'}</span>
          </span>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Coins size={10} className="text-amber-500" />
            {currency || 'SAR'}
          </span>

          {activeCashboxName && (
            <span className="hidden max-w-[140px] items-center gap-1 truncate rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 md:inline-flex">
              <span className="truncate">{activeCashboxName}</span>
            </span>
          )}

          {activeWarehouseName && (
            <span className="hidden max-w-[130px] items-center gap-1 truncate rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 lg:inline-flex">
              <Warehouse size={10} className="shrink-0 text-purple-500" />
              <span className="truncate">{activeWarehouseName}</span>
            </span>
          )}

          {invoiceNumber && (
            <span className="hidden shrink-0 items-center gap-1 rounded-md bg-slate-200/70 px-1.5 py-0.5 font-mono text-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:inline-flex">
              #{invoiceNumber}
            </span>
          )}

          {issueDate && (
            <span className="hidden shrink-0 items-center gap-1 rounded-md bg-slate-200/70 px-1.5 py-0.5 font-mono text-slate-600 dark:bg-slate-800 dark:text-slate-400 xl:inline-flex">
              {issueDate}
            </span>
          )}
        </button>
      </div>

      {/* Collapsible Overlay Dropdown Panel */}
      {isMetaOpen && (
        <div
          className={cn(
            'absolute left-0 right-0 top-full z-40 overflow-visible rounded-b-xl border-x border-b-2 shadow-2xl',
            isCredit
              ? 'border-rose-400 bg-white dark:border-rose-700 dark:bg-slate-900'
              : 'border-blue-500/70 bg-white dark:border-slate-700 dark:bg-slate-900'
          )}
        >
          <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50 px-2.5 py-1 dark:border-slate-800 dark:bg-slate-800/60">
            <span className="text-[11px] font-black text-slate-700 dark:text-slate-200">
              تفاصيل وإعدادات فاتورة المشتريات
            </span>
            <button
              type="button"
              onClick={() => {
                setIsMetaOpen(false);
                setIsOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-700 shadow-2xs transition-colors hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <X size={12} />
              <span>إغلاق</span>
            </button>
          </div>
          <SupplierHeader
            supplier={supplier}
            query={query}
            isOpen={isOpen}
            suppliers={suppliers}
            currency={currency}
            setSupplier={setSupplier}
            setQuery={setQuery}
            setIsOpen={setIsOpen}
          />
          <MetadataGrid
            issueDate={issueDate}
            invoiceNumber={invoiceNumber}
            invoiceType={invoiceType}
            cashboxId={cashboxId}
            warehouseId={warehouseId}
            currency={currency}
            exchangeRate={exchangeRate}
            isDivide={isDivide}
            notes={notes}
            paymentAccounts={paymentAccounts}
            warehouses={warehouseRows}
            currencies={currencyRows}
            onChange={handleMetadataChange}
            onRateChange={value => {
              setMetadata('exchangeRate', value);
            }}
          />
        </div>
      )}
    </div>
  );
};

export default PurchaseMeta;
