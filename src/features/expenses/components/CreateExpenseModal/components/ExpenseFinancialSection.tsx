import React from 'react';
import type { UseFormWatch, UseFormSetValue } from 'react-hook-form';
import type { ExpenseFormData } from '../../../types';
import { cn } from '../../../../../core/utils';
import { usePaymentAccounts } from '../../../../accounting/hooks/usePaymentAccounts';
import { filterAccountsByCurrency } from '../../../../accounting/utils/currencyCashboxBinding';

interface ExpenseFinancialSectionProps {
    watch: UseFormWatch<ExpenseFormData>;
    setValue: UseFormSetValue<ExpenseFormData>;
}

export const ExpenseFinancialSection: React.FC<ExpenseFinancialSectionProps> = ({ watch, setValue }) => {
    const { data: paymentAccounts = [] } = usePaymentAccounts();
    const selectedCurrency = watch('currency_code') || 'SAR';
    const selectedAccountId = watch('payment_account_id') || '';
    const currencyAccounts = React.useMemo(
        () => filterAccountsByCurrency(paymentAccounts, selectedCurrency),
        [paymentAccounts, selectedCurrency]
    );

    return (
        <div className="p-5 space-y-4 bg-gray-50/30 dark:bg-slate-950/30">
            <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col">
                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1.5 px-1">طريقة السداد</label>
                    <div className="flex h-[42px] bg-gray-100 dark:bg-slate-800 p-1 rounded-xl border dark:border-slate-700">
                        <button type="button" onClick={() => { setValue('payment_method', 'cash'); }} className={cn("flex-1 rounded-lg text-[10px] font-bold transition-all", watch('payment_method') === 'cash' ? "bg-white dark:bg-slate-600 text-blue-600 shadow-sm" : "text-gray-400")}>كاش</button>
                        <button type="button" onClick={() => { setValue('payment_method', 'bank'); }} className={cn("flex-1 rounded-lg text-[10px] font-bold transition-all", watch('payment_method') === 'bank' ? "bg-white dark:bg-slate-600 text-blue-600 shadow-sm" : "text-gray-400")}>بنكي / صرافة</button>
                    </div>
                </div>
                <div className="flex flex-col">
                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1.5 px-1">حالة القيد</label>
                    <div className="flex h-[42px] bg-gray-100 dark:bg-slate-800 p-1 rounded-xl border dark:border-slate-700">
                        <button type="button" onClick={() => { setValue('status', 'posted'); }} className={cn("flex-1 rounded-lg text-[10px] font-bold transition-all", watch('status') === 'posted' ? "bg-blue-600 text-white shadow-sm" : "text-gray-400")}>مرحل</button>
                        <button type="button" onClick={() => { setValue('status', 'draft'); }} className={cn("flex-1 rounded-lg text-[10px] font-bold transition-all", watch('status') === 'draft' ? "bg-white dark:bg-slate-600 text-gray-800 shadow-sm" : "text-gray-400")}>مسودة</button>
                    </div>
                </div>
            </div>

            {currencyAccounts.length > 0 && (
                <div className="flex flex-col">
                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1.5 px-1">
                        حساب الصرف ({selectedCurrency})
                    </label>
                    <select
                        value={selectedAccountId}
                        onChange={e => setValue('payment_account_id', e.target.value || null)}
                        className="h-[40px] rounded-xl border border-gray-200 bg-white px-3 text-xs font-bold text-gray-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                        {currencyAccounts.map(acc => (
                            <option key={acc.id} value={acc.id}>
                                {acc.code ? `${acc.code} - ` : ''}
                                {acc.name_ar} ({acc.currency_code || selectedCurrency})
                            </option>
                        ))}
                    </select>
                </div>
            )}
        </div>
    );
};
