/* eslint-disable complexity, max-lines-per-function, @typescript-eslint/consistent-type-imports, @typescript-eslint/array-type, @typescript-eslint/explicit-function-return-type, @typescript-eslint/no-confusing-void-expression, @typescript-eslint/strict-boolean-expressions, @typescript-eslint/prefer-nullish-coalescing, jsx-a11y/label-has-associated-control, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/restrict-template-expressions, @typescript-eslint/no-unnecessary-condition */
import React, { useMemo, useState } from 'react';
import { Building2, Loader2 } from 'lucide-react';
import { exportGenericTableToExcel } from '@/core/utils/genericExcelExporter';
import EmptyState from '@/ui/base/EmptyState';
import ExcelTable from '@/ui/common/ExcelTable';
import { useAccounts, useLedger } from '../../accounting/hooks';
import { isDebitNormalAccount } from '../../accounting/utils/ledgerBalance';
import { useExpenseCategories } from '../hooks';
import { ExpenseLedgerPrintHeader } from './ledger/ExpenseLedgerPrintHeader';
import { ExpenseLedgerSummaryCards } from './ledger/ExpenseLedgerSummaryCards';
import { ExpenseLedgerToolbar } from './ledger/ExpenseLedgerToolbar';
import { getExpenseLedgerColumns } from './ledger/expenseLedgerColumns';
import { isRentLedgerAccount, type AccountFilterType, type LedgerMetrics } from './ledger/types';
import type { DatePreset } from '@/core/types/invoiceSearch';
import { getDateRangeForPreset } from '@/core/utils/dateUtils';

interface Props {
  initialAccountId?: string | null;
  onBackToList?: () => void;
}

export const ExpenseLedgerView: React.FC<Props> = ({ initialAccountId, onBackToList }) => {
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useExpenseCategories();

  const [selectedAccountId, setSelectedAccountId] = useState<string>(initialAccountId || '');
  const [datePreset, setDatePreset] = useState<DatePreset>('this_year');
  const [dateFrom, setDateFrom] = useState<string | undefined>(
    () => getDateRangeForPreset('this_year').from
  );
  const [dateTo, setDateTo] = useState<string | undefined>(
    () => getDateRangeForPreset('this_year').to
  );
  const [accountFilterType, setAccountFilterType] = useState<AccountFilterType>('all');

  // Sync initial account ID only when prop or reference lists change
  React.useEffect(() => {
    if (!initialAccountId || accounts.length === 0) return;

    const directAcc = accounts.find(a => a.id === initialAccountId);
    if (directAcc) {
      setSelectedAccountId(directAcc.id);
      return;
    }

    const matchedCat = categories.find((c: any) => c.id === initialAccountId);
    if (matchedCat?.account_id) {
      const catAcc = accounts.find(a => a.id === matchedCat.account_id);
      if (catAcc) {
        setSelectedAccountId(catAcc.id);
      }
    }
  }, [initialAccountId, accounts, categories]);

  // Auto-select default operational expense account when none is selected
  React.useEffect(() => {
    if (accounts.length === 0) return;
    if (selectedAccountId && accounts.some(a => a.id === selectedAccountId)) return;

    const firstLinkedCategoryAccId = categories.find((c: any) => c.account_id)?.account_id;
    const defaultExp =
      (firstLinkedCategoryAccId ? accounts.find(a => a.id === firstLinkedCategoryAccId) : undefined) ||
      accounts.find(a => a.code === '3211020011') ||
      accounts.find(a => a.code === '3211020021') ||
      accounts.find(a => a.code === '3211020022') ||
      accounts.find(a => a.code === '3211020024') ||
      accounts.find(a => a.code === '5600') ||
      accounts.find(a => a.code === '5300') ||
      accounts.find(a => a.code.startsWith('5') && !a.code.startsWith('51')) ||
      accounts[0];
    if (defaultExp) {
      setSelectedAccountId(defaultExp.id);
    }
  }, [accounts, categories, selectedAccountId]);

  const { data: ledger = [], isLoading: isLoadingLedger } = useLedger(
    selectedAccountId || null,
    dateFrom,
    dateTo
  );

  const selectedAccount = useMemo(
    () => accounts.find(a => a.id === selectedAccountId),
    [accounts, selectedAccountId]
  );

  // Filter accounts for the selector tabs
  const filteredAccounts = useMemo(() => {
    if (accountFilterType === 'expense') {
      return accounts.filter(a => {
        const code = (a.code || '').toUpperCase();
        if (
          code === '5100' ||
          code.startsWith('51') ||
          code.startsWith('MZ-5') ||
          code.startsWith('312') ||
          code.startsWith('MZ-312')
        ) {
          return false;
        }
        return a.type === 'expense' || code.startsWith('5') || code === 'MZ-1211209';
      });
    }
    if (accountFilterType === 'employee') {
      return accounts.filter(
        a => a.code.startsWith('140') || a.name.includes('راتب') || a.name.includes('عمال')
      );
    }
    if (accountFilterType === 'rent') {
      return accounts.filter(a => isRentLedgerAccount(a.code, a.name));
    }
    if (accountFilterType === 'cash') {
      return accounts.filter(
        a => a.code.startsWith('101') || a.code.startsWith('102') || a.name.includes('صندوق')
      );
    }
    return accounts;
  }, [accounts, accountFilterType]);

  // Opening & Closing calculations
  const ledgerMetrics: LedgerMetrics = useMemo(() => {
    const accountCurrency = (selectedAccount?.currency_code || 'SAR').toUpperCase();
    const isForeignAccount = accountCurrency !== 'SAR';
    const totalDebit = ledger.reduce((sum, r) => sum + (r.debit_amount || 0), 0);
    const totalCredit = ledger.reduce((sum, r) => sum + (r.credit_amount || 0), 0);
    const totalDebitForeign = isForeignAccount
      ? ledger.reduce(
          (sum, r) =>
            r.debit_amount > 0 &&
            (r.currency_code || '').toUpperCase() === accountCurrency &&
            (r.foreign_amount ?? 0) > 0
              ? sum + (r.foreign_amount ?? 0)
              : sum,
          0
        )
      : undefined;
    const totalCreditForeign = isForeignAccount
      ? ledger.reduce(
          (sum, r) =>
            r.credit_amount > 0 &&
            (r.currency_code || '').toUpperCase() === accountCurrency &&
            (r.foreign_amount ?? 0) > 0
              ? sum + (r.foreign_amount ?? 0)
              : sum,
          0
        )
      : undefined;
    const openingRow = ledger.find(r => r.entry_number === 0 && r.description === 'رصيد افتتاحي');
    const lastRow = ledger.length > 0 ? ledger[ledger.length - 1] : null;
    const closingBalance = lastRow ? lastRow.balance : 0;
    const closingForeignBalance = lastRow ? lastRow.foreign_balance : undefined;

    return {
      totalDebit,
      totalCredit,
      closingBalance,
      closingForeignBalance,
      totalDebitForeign,
      totalCreditForeign,
      openingBalance: openingRow ? openingRow.balance : undefined,
      openingForeignBalance: openingRow ? openingRow.foreign_balance : undefined,
      count: ledger.length,
    };
  }, [ledger, selectedAccount?.currency_code]);

  const handleExport = () => {
    if (!selectedAccount || ledger.length === 0) return;
    const accountCurrency = (selectedAccount.currency_code || 'SAR').toUpperCase();
    const isForeignAccount = accountCurrency !== 'SAR';
    const headers = isForeignAccount
      ? [
          'التاريخ',
          'رقم القيد',
          'البيان والتفاصيل',
          'الطرف',
          `عليه (${accountCurrency})`,
          `له (${accountCurrency})`,
          `الرصيد التراكمي (${accountCurrency})`,
          'المعادل بالريال السعودي (SAR)',
        ]
      : [
          'التاريخ',
          'رقم القيد',
          'البيان والتفاصيل',
          'الطرف',
          'عليه (صرف +)',
          'له (سداد -)',
          'الرصيد التراكمي (له / عليه)',
        ];
    const isDebitNormal = isDebitNormalAccount(selectedAccount.type);
    const rows = ledger.map(r => {
      const isCredit = isDebitNormal ? r.balance < 0 : r.balance > 0;
      const isZero = r.balance > -0.001 && r.balance < 0.001;
      const statusText = isZero ? 'متزن' : isCredit ? 'له' : 'عليه';
      if (isForeignAccount) {
        const matchesForeign = (r.currency_code || '').toUpperCase() === accountCurrency && (r.foreign_amount ?? 0) > 0;
        const debitVal = r.debit_amount > 0 ? (matchesForeign ? (r.foreign_amount ?? 0) : r.debit_amount) : 0;
        const creditVal = r.credit_amount > 0 ? (matchesForeign ? (r.foreign_amount ?? 0) : r.credit_amount) : 0;
        const foreignBal = r.foreign_balance ?? 0;
        const absForeignBal = foreignBal < 0 ? -foreignBal : foreignBal;
        const absSarBal = r.balance < 0 ? -r.balance : r.balance;
        return [
          r.date,
          r.entry_number > 0 ? `#${r.entry_number}` : '-',
          r.entry_number === 0 && r.description === 'رصيد افتتاحي' ? 'رصيد سابق مرحّل' : r.description,
          r.party_name || '-',
          debitVal,
          creditVal,
          `${statusText}: ${absForeignBal} ${accountCurrency}`,
          `${statusText}: ${absSarBal} SAR`,
        ];
      }
      return [
        r.date,
        r.entry_number > 0 ? `#${r.entry_number}` : '-',
        r.description,
        r.party_name || '-',
        r.debit_amount,
        r.credit_amount,
        `${statusText}: ${r.balance < 0 ? -r.balance : r.balance}`,
      ];
    });

    void exportGenericTableToExcel({
      title: `كشف حساب المصروفات: ${selectedAccount.name} (${selectedAccount.code})`,
      subtitle: dateFrom && dateTo ? `الفترة: من ${dateFrom} إلى ${dateTo}` : 'كشف حساب تفصيلي',
      headers,
      rows,
      colorTheme: 'orange',
    });
  };

  const handlePrint = () => {
    window.print();
  };

  const columns = useMemo(() => getExpenseLedgerColumns(selectedAccount), [selectedAccount]);

  return (
    <div className="print-area flex flex-col space-y-4">
      {/* Printable Header - Visible only on Print */}
      <ExpenseLedgerPrintHeader
        selectedAccount={selectedAccount}
        dateFrom={dateFrom}
        dateTo={dateTo}
      />

      {/* Control Toolbar - Hidden on Print */}
      <ExpenseLedgerToolbar
        onBackToList={onBackToList}
        accountFilterType={accountFilterType}
        setAccountFilterType={setAccountFilterType}
        filteredAccounts={filteredAccounts}
        selectedAccountId={selectedAccountId}
        setSelectedAccountId={setSelectedAccountId}
        datePreset={datePreset}
        setDatePreset={setDatePreset}
        dateFrom={dateFrom}
        setDateFrom={setDateFrom}
        dateTo={dateTo}
        setDateTo={setDateTo}
        selectedAccount={selectedAccount}
        ledgerLength={ledger.length}
        ledgerMetrics={ledgerMetrics}
        onPrint={handlePrint}
        categories={categories}
      />

      {/* Selected Account Header Summary & KPI Cards */}
      <ExpenseLedgerSummaryCards selectedAccount={selectedAccount} ledgerMetrics={ledgerMetrics} />

      {/* Ledger Table */}
      {selectedAccountId ? (
        isLoadingLedger ? (
          <div className="flex min-h-[360px] flex-1 items-center justify-center rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)]">
            <Loader2 className="animate-spin text-blue-600" size={32} />
          </div>
        ) : (
          <div className="flex min-h-[480px] flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xs">
            <ExcelTable
              columns={columns}
              data={ledger}
              colorTheme="blue"
              title={
                selectedAccount
                  ? `كشف حساب: ${selectedAccount.name} (${selectedAccount.code})`
                  : 'كشف الحساب'
              }
              onExport={handleExport}
            />
          </div>
        )
      ) : (
        <EmptyState
          icon={Building2}
          title="اختر حساباً لعرض كشف الحساب التفصيلي"
          description="يمكنك اختيار أي حساب مصروفات تشغيلية، أو حساب موظف (مستحقات رواتب)، أو حساب صندوق نقدي لمراجعة حركاته ودفتر الأستاذ."
        />
      )}
    </div>
  );
};

export default ExpenseLedgerView;
