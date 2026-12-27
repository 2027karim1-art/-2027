import React, { useState, useEffect, useMemo } from 'react';
import TreasurySidebar from './TreasurySidebar';
import LedgerView from '../reports/LedgerView';
import TreasurySummaryStats from './TreasurySummaryStats';
import TreasuryActions from './TreasuryActions';
import EmptyState from '../../../../ui/base/EmptyState';
import { CollapsibleSection } from '../../../../ui/common/CollapsibleSection';
import { Wallet, Info, ArrowLeft } from 'lucide-react';
import CreateBondModal from '../../../bonds/components/CreateBondModal';
import FxRevaluationModal from './FxRevaluationModal';
import { useBondMutation } from '../../../bonds/hooks';
import { useAccounts, useCashboxes, useExchangeCompanies } from '../../hooks/index';
import { useTreasuryMutations } from '../../hooks/useTreasury';
import { useBranchFilter } from '../../../branches/hooks/useBranchFilter';
import { isBranchScopedTreasuryAccount } from '../../utils/branchTreasuryFilter';
import type { BondType } from '../../../bonds/types';

interface Props {
  dateRange: { from: string; to: string };
}

const TreasuryView: React.FC<Props> = ({ dateRange }) => {
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isRevalueModalOpen, setIsRevalueModalOpen] = useState(false);
  const [activeAction, setActiveAction] = useState<BondType>('receipt');

  const { data: accounts } = useAccounts();
  const { data: cashboxes } = useCashboxes();
  const { data: exchanges } = useExchangeCompanies();
  const { branchId } = useBranchFilter();
  const bondMutation = useBondMutation();
  const { revalueCurrency, isRevaluing } = useTreasuryMutations();

  const linkedAccountIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of cashboxes || []) {
      if (c.account_id) ids.add(c.account_id);
    }
    for (const e of exchanges || []) {
      if (e.account_id) ids.add(e.account_id);
    }
    return ids;
  }, [cashboxes, exchanges]);

  // اختيار أول صندوق/شركة صرافة تشغيلية تابعة للفرع النشط (وعند تبديل الفرع يتم التحديث تلقائياً)
  useEffect(() => {
    if (!accounts || accounts.length === 0) return;

    const parentIds = new Set(accounts.map(c => c.parent_id).filter(Boolean));
    const leafTreasuryAccounts = accounts.filter(
      a => !parentIds.has(a.id) && isBranchScopedTreasuryAccount(a, linkedAccountIds, branchId)
    );

    const allowedIds = new Set<string>();
    const byId = new Map(accounts.map(a => [a.id, a]));
    const EXCLUDED_ROOTS = new Set(['1', '1000', 'MZ-1']);
    for (const acc of leafTreasuryAccounts) {
      allowedIds.add(acc.id);
      let pid = acc.parent_id;
      while (pid) {
        const parent = byId.get(pid);
        if (!parent || EXCLUDED_ROOTS.has(parent.code.trim().toUpperCase())) break;
        allowedIds.add(parent.id);
        pid = parent.parent_id;
      }
    }
    if (selectedAccountId && allowedIds.has(selectedAccountId)) {
      return;
    }

    const activeNonZero = [...leafTreasuryAccounts]
      .filter(a => Math.abs(Number(a.balance) || 0) > 0.01)
      .sort((a, b) => Math.abs(Number(b.balance) || 0) - Math.abs(Number(a.balance) || 0))[0];

    const defaultCashbox =
      activeNonZero ||
      leafTreasuryAccounts.find(a => linkedAccountIds.has(a.id) && a.allow_posting) ||
      leafTreasuryAccounts.find(a => a.allow_posting) ||
      leafTreasuryAccounts[0] ||
      null;

    setSelectedAccountId(defaultCashbox ? defaultCashbox.id : null);
  }, [accounts, linkedAccountIds, branchId, selectedAccountId]);

  const selectedAccount = useMemo(
    () => accounts?.find(a => a.id === selectedAccountId),
    [accounts, selectedAccountId]
  );

  const childAccounts = useMemo(
    () => accounts?.filter(a => a.parent_id === selectedAccountId) || [],
    [accounts, selectedAccountId]
  );

  const isParentAccount =
    childAccounts.length > 0 || (selectedAccount ? !selectedAccount.allow_posting : false);

  const handleAction = (action: BondType) => {
    setActiveAction(action);
    setIsModalOpen(true);
  };

  const handleBondSubmit = async (data: any) => {
    try {
      await bondMutation.mutateAsync(data);
      setIsModalOpen(false);
    } catch {
      // Error handled by hook toast
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="flex h-full flex-col items-start gap-4 max-md:gap-3 md:flex-row">
      <aside className="h-full w-full flex-shrink-0 border-s border-[var(--app-border)] bg-[var(--app-surface)] md:w-80 lg:w-96">
        <TreasurySidebar
          onSelectAccount={setSelectedAccountId}
          selectedAccountId={selectedAccountId}
        />
      </aside>
      <main className="w-full flex-1 overflow-y-auto p-4">
        {selectedAccountId ? (
          <div className="animate-in fade-in slide-in-from-bottom-2 space-y-6 duration-500">
            {/* Summary Cards (collapsed by default — skips ledger stats while collapsed) */}
            <CollapsibleSection
              storageKey="treasury:summary_stats"
              title="البطاقات والملخص المالي للصندوق"
              iconClassName="text-blue-600 dark:text-amber-400"
            >
              <TreasurySummaryStats accountId={selectedAccountId} dateRange={dateRange} />
            </CollapsibleSection>

            {/* If parent header account: show informative banner and quick navigation chips */}
            {isParentAccount ? (
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 shadow-sm dark:border-blue-900/40 dark:bg-blue-950/20">
                <div className="flex items-start gap-3">
                  <Info size={18} className="mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" />
                  <div className="flex-1 space-y-2">
                    <div>
                      <h4 className="text-xs font-bold text-blue-900 dark:text-blue-200">
                        حساب رئيسي تجميعي: {selectedAccount?.name} ({selectedAccount?.code})
                      </h4>
                      <p className="text-[11px] text-blue-700 dark:text-blue-300">
                        يعرض كشف الحساب أدناه إجمالي الحركات المجمّعة لكافة الصناديق التابعة له.
                        لإصدار سندات قبض أو صرف أو إجراء تحويلات، يرجى اختيار أحد الصناديق التشغيلية
                        أدناه:
                      </p>
                    </div>
                    {childAccounts.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {childAccounts.map(child => (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => {
                              setSelectedAccountId(child.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-bold text-blue-700 shadow-sm transition hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300 dark:hover:bg-slate-700"
                          >
                            <span>{child.name}</span>
                            <span className="text-[10px] opacity-70">({child.code})</span>
                            <ArrowLeft size={12} className="text-blue-500" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Quick Actions (only available for operational accounts) */
              <div className="border border-[var(--app-border)] bg-[var(--app-surface)] p-4 shadow-sm">
                <h3 className="mb-4 text-base font-bold text-[var(--app-text)]">إجراءات سريعة</h3>
                <TreasuryActions
                  onAction={handleAction}
                  onPrint={handlePrint}
                  showRevalue={
                    !!(selectedAccount?.currency_code && selectedAccount.currency_code !== 'SAR')
                  }
                  onRevalue={() => {
                    setIsRevalueModalOpen(true);
                  }}
                />
              </div>
            )}

            {/* Transactions Table */}
            <div className="overflow-hidden border border-[var(--app-border)] bg-[var(--app-surface)] shadow-sm">
              <LedgerView dateRange={dateRange} accountId={selectedAccountId} />
            </div>
          </div>
        ) : (
          <div className="mx-auto mt-20 max-w-md">
            <EmptyState
              icon={Wallet}
              title="مركز إدارة السيولة"
              description="اختر صندوقاً أو حساباً بنكياً من القائمة لعرض كشف حسابه التفصيلي وإدارة عملياته."
            />
          </div>
        )}
      </main>

      <CreateBondModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
        }}
        type={activeAction}
        onSubmit={handleBondSubmit}
        isSubmitting={bondMutation.isPending}
        defaultAccountId={selectedAccountId}
      />

      <FxRevaluationModal
        isOpen={isRevalueModalOpen}
        onClose={() => {
          setIsRevalueModalOpen(false);
        }}
        account={selectedAccount || null}
        onSubmit={async params => {
          await revalueCurrency(params);
        }}
        isSubmitting={isRevaluing}
      />
    </div>
  );
};

export default TreasuryView;
