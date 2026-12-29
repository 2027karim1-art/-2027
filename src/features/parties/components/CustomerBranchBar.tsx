import type React from 'react';
import { Building2, Lock } from 'lucide-react';
import type { PartyType } from '../types';
import { useCustomerBranchScope } from '../../branches/hooks/useCustomerBranchScope';
import { cn } from '../../../core/utils';

interface CustomerBranchBarProps {
  partyType: PartyType;
}

const SUPPORTED_PARTY_TYPES = new Set<PartyType>(['customer', 'supplier', 'both', 'employee', 'all']);

const resolveScopeLabel = (partyType: PartyType): string => {
  if (partyType === 'customer') return 'عملاء الفرع:';
  if (partyType === 'supplier') return 'موردو الفرع:';
  if (partyType === 'employee') return 'موظفو الفرع:';
  return 'أطراف الفرع:';
};

const BranchTabsList: React.FC<{
  activeBranches: Array<{ id: string; name: string }>;
  branchId: string | null;
  onSelect: (id: string, name: string) => void;
}> = ({ activeBranches, branchId, onSelect }) => (
  <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="فروع العملاء">
    {activeBranches.map(branch => (
      <button
        key={branch.id}
        type="button"
        role="tab"
        aria-selected={branch.id === branchId}
        onClick={() => {
          onSelect(branch.id, branch.name);
        }}
        className={cn(
          'rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all',
          branch.id === branchId
            ? 'bg-emerald-600 text-white shadow-xs'
            : 'border border-gray-200 bg-gray-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/30'
        )}
      >
        {branch.name}
      </button>
    ))}
  </div>
);

export const CustomerBranchBar: React.FC<CustomerBranchBarProps> = ({ partyType }) => {
  const { branchId, branchName, canSwitchBranches, activeBranches, selectCustomerBranch } =
    useCustomerBranchScope();

  if (!SUPPORTED_PARTY_TYPES.has(partyType) || activeBranches.length === 0) return null;

  const lockedLabel =
    (branchName !== null && branchName !== '' ? branchName : null) ??
    activeBranches.find(b => b.id === branchId)?.name ??
    'الفرع النشط';

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/80 bg-white/80 px-3 py-1 text-xs dark:border-slate-800 dark:bg-slate-900/70"
      aria-label="نطاق فرع الأطراف"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
          <Building2 size={13} className="text-emerald-600 dark:text-emerald-400" />
          <span>{resolveScopeLabel(partyType)}</span>
        </span>
        {canSwitchBranches && activeBranches.length > 1 ? (
          <BranchTabsList
            activeBranches={activeBranches}
            branchId={branchId}
            onSelect={selectCustomerBranch}
          />
        ) : (
          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Lock size={11} />
            <span>{lockedLabel}</span>
          </span>
        )}
      </div>
    </div>
  );
};

export default CustomerBranchBar;
