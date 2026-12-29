/* eslint-disable complexity, max-lines-per-function, @typescript-eslint/no-confusing-void-expression, @typescript-eslint/strict-boolean-expressions, @typescript-eslint/prefer-nullish-coalescing, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access */
import React from 'react';
import { ArrowRight, FileText, Printer, Receipt, Sparkles, UserCheck, Wallet } from 'lucide-react';
import type { Account } from '../../../accounting/types';
import { isDebitNormalAccount } from '../../../accounting/utils/ledgerBalance';
import type { DatePreset } from '@/core/types/invoiceSearch';
import { getDateRangeForPreset } from '@/core/utils/dateUtils';
import { formatCurrency } from '@/core/utils';
import Button from '@/ui/base/Button';
import SearchableAccountSelector from '@/ui/common/SearchableAccountSelector';
import ShareButton from '@/ui/common/ShareButton';
import { DATE_PRESETS, type AccountFilterType, type LedgerMetrics } from './types';

interface ExpenseLedgerToolbarProps {
  onBackToList?: (() => void) | undefined;
  accountFilterType: AccountFilterType;
  setAccountFilterType: (type: AccountFilterType) => void;
  filteredAccounts: Account[];
  selectedAccountId: string;
  setSelectedAccountId: (id: string) => void;
  datePreset: DatePreset;
  setDatePreset: (preset: DatePreset) => void;
  dateFrom?: string | undefined;
  setDateFrom: (date?: string) => void;
  dateTo?: string | undefined;
  setDateTo: (date?: string) => void;
  selectedAccount?: Account | null | undefined;
  ledgerLength: number;
  ledgerMetrics: LedgerMetrics;
  onPrint: () => void;
  categories: any[];
}

export const ExpenseLedgerToolbar: React.FC<ExpenseLedgerToolbarProps> = ({
  onBackToList,
  accountFilterType,
  setAccountFilterType,
  filteredAccounts,
  selectedAccountId,
  setSelectedAccountId,
  datePreset,
  setDatePreset,
  dateFrom,
  setDateFrom,
  dateTo,
  setDateTo,
  selectedAccount,
  ledgerLength,
  ledgerMetrics,
  onPrint,
  categories,
}) => {
  const [showCategories, setShowCategories] = React.useState(false);

  return (
    <div className="no-print flex flex-col gap-1.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {onBackToList && (
            <button
              type="button"
              onClick={onBackToList}
              className="flex items-center gap-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2 py-1 text-xs font-bold text-[var(--app-text)] hover:bg-[var(--app-surface-hover)]"
            >
              <ArrowRight size={13} />
              <span>القائمة</span>
            </button>
          )}
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            <FileText size={14} />
          </span>
          <h3 className="text-xs font-black text-[var(--app-text)]">
            كشف حساب المصروفات والعهد
          </h3>
        </div>

        {/* Quick Account Scope Filter Tabs */}
        <div className="flex flex-wrap rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] p-0.5">
          <button
            type="button"
            onClick={() => setAccountFilterType('all')}
            className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition-all ${
              accountFilterType === 'all'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            الكل
          </button>
          <button
            type="button"
            onClick={() => setAccountFilterType('expense')}
            className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition-all ${
              accountFilterType === 'expense'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            <Receipt size={11} />
            <span>مصروفات</span>
          </button>
          <button
            type="button"
            onClick={() => setAccountFilterType('employee')}
            className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition-all ${
              accountFilterType === 'employee'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            <UserCheck size={11} />
            <span>رواتب وعهد</span>
          </button>
          <button
            type="button"
            onClick={() => setAccountFilterType('rent')}
            className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition-all ${
              accountFilterType === 'rent'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            <FileText size={11} />
            <span>إيجارات</span>
          </button>
          <button
            type="button"
            onClick={() => setAccountFilterType('cash')}
            className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition-all ${
              accountFilterType === 'cash'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            <Wallet size={11} />
            <span>الصناديق</span>
          </button>
        </div>
      </div>

      {/* Account Selector, Date Range & Actions Row */}
      <div className="grid grid-cols-1 gap-1.5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <SearchableAccountSelector
            accounts={filteredAccounts}
            selectedId={selectedAccountId}
            onSelect={setSelectedAccountId}
            placeholder="ابحث برقم أو اسم الحساب..."
            className="w-full"
          />
        </div>

        <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:flex-wrap lg:col-span-4">
          {DATE_PRESETS.map(preset => {
            const isActive = datePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setDatePreset(preset.id);
                  const range = getDateRangeForPreset(preset.id);
                  setDateFrom(range.from);
                  setDateTo(range.to);
                }}
                className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[10.5px] font-bold transition-all ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          {categories.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCategories(prev => !prev)}
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[10.5px] font-bold transition-colors ${
                showCategories
                  ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
              }`}
            >
              <Sparkles size={10} />
              <span>فئات</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-1.5 lg:col-span-3">
          {selectedAccount && ledgerLength > 0 && (
            <>
              {(() => {
                const accountCurrency = (selectedAccount.currency_code || 'SAR').toUpperCase();
                const isForeignAccount =
                  accountCurrency !== 'SAR' && ledgerMetrics.closingForeignBalance !== undefined;
                const isDebitNormal = isDebitNormalAccount(selectedAccount.type);
                const isCredit = isDebitNormal
                  ? ledgerMetrics.closingBalance < 0
                  : ledgerMetrics.closingBalance > 0;
                const isZero =
                  ledgerMetrics.closingBalance > -0.001 && ledgerMetrics.closingBalance < 0.001;
                const closingMagnitude =
                  ledgerMetrics.closingBalance < 0
                    ? -ledgerMetrics.closingBalance
                    : ledgerMetrics.closingBalance;
                const closingForeignMag = Math.abs(ledgerMetrics.closingForeignBalance ?? 0);
                const balText = isZero
                  ? 'متزن (خالص)'
                  : isCredit
                    ? `له: ${formatCurrency(isForeignAccount ? closingForeignMag : closingMagnitude, isForeignAccount ? accountCurrency : 'SAR')}`
                    : `عليه: ${formatCurrency(isForeignAccount ? closingForeignMag : closingMagnitude, isForeignAccount ? accountCurrency : 'SAR')}`;
                const debitStr =
                  isForeignAccount && (ledgerMetrics.totalDebitForeign ?? 0) > 0
                    ? formatCurrency(ledgerMetrics.totalDebitForeign ?? 0, accountCurrency)
                    : formatCurrency(ledgerMetrics.totalDebit);
                const creditStr =
                  isForeignAccount && (ledgerMetrics.totalCreditForeign ?? 0) > 0
                    ? formatCurrency(ledgerMetrics.totalCreditForeign ?? 0, accountCurrency)
                    : formatCurrency(ledgerMetrics.totalCredit);

                return (
                  <ShareButton
                    size="sm"
                    showLabel
                    eventType="ledger"
                    title={`كشف حساب ${selectedAccount.name}`}
                    message={`📒 كشف حساب مالي - ${selectedAccount.name} (${selectedAccount.code})\n━━━━━━━━━━━━━━\n📕 إجمالي ما عليه: ${debitStr}\n📗 إجمالي ما له: ${creditStr}\n💰 صافي الرصيد: ${balText}\n📅 الفترة: من ${dateFrom || 'البداية'} إلى ${dateTo || 'الآن'}`}
                  />
                );
              })()}
              <Button
                onClick={onPrint}
                variant="outline"
                size="sm"
                leftIcon={<Printer size={13} />}
              >
                طباعة
              </Button>
            </>
          )}
        </div>
      </div>

      {datePreset === 'custom' && (
        <div className="border-[var(--app-border)]/60 flex flex-wrap items-center gap-2 border-t pt-1.5">
          <div className="flex items-center gap-1">
            <span className="text-[11px] font-bold text-[var(--app-text-secondary)]">من:</span>
            <input
              type="date"
              dir="ltr"
              value={dateFrom || ''}
              onChange={e => setDateFrom(e.target.value)}
              className="h-7 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 font-mono text-xs font-bold text-[var(--app-text)]"
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[11px] font-bold text-[var(--app-text-secondary)]">إلى:</span>
            <input
              type="date"
              dir="ltr"
              value={dateTo || ''}
              onChange={e => setDateTo(e.target.value)}
              className="h-7 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] px-2 font-mono text-xs font-bold text-[var(--app-text)]"
            />
          </div>
        </div>
      )}

      {showCategories && categories.length > 0 && (
        <div className="border-[var(--app-border)]/40 flex flex-wrap items-center gap-1 border-t pt-1.5">
          {categories.map((cat: any) => {
            if (!cat.account_id) return null;
            const isSelected = selectedAccountId === cat.account_id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedAccountId(String(cat.account_id))}
                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-all ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950 dark:text-blue-300'
                    : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text-secondary)] hover:border-blue-400 hover:text-[var(--app-text)]'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
