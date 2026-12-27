import React, { useEffect, useState } from 'react';
import { GitMerge, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import Button from '../../../ui/base/Button';
import { cn } from '../../../core/utils';
import {
  useDuplicateProductGroups,
  useMergeDuplicateProduct,
  useMergeProductsBatch,
} from '../hooks/useProductDuplicates';
import type {
  DuplicateProductGroup,
  DuplicateProductItem,
  MergeProductOverrides,
} from '../api/productMergeApi';
import { QuickProductMergeTab } from './merge/QuickProductMergeTab';
import { ManualProductMergeTab } from './merge/ManualProductMergeTab';
import { AutoDuplicatesMergeTab } from './merge/AutoDuplicatesMergeTab';
import { ManualMergeConfirmModal } from './merge/ManualMergeConfirmModal';

const PAGE_SIZE = 25;
type MergeCenterTab = 'quick' | 'manual' | 'auto';

interface ConfirmModalState {
  source: 'manual' | 'auto';
  items: DuplicateProductItem[];
  initialMasterId: string;
}

const DuplicateProductsMergeView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MergeCenterTab>('quick');

  // Auto duplicates state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pageIdx, setPageIdx] = useState(0);
  const [selectedMasters, setSelectedMasters] = useState<Record<string, string>>({});
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  // Manual merge basket state (persists across searches & tab switches)
  const [manualBasket, setManualBasket] = useState<DuplicateProductItem[]>([]);
  const [manualMasterId, setManualMasterId] = useState<string>('');
  const [confirmModalState, setConfirmModalState] = useState<ConfirmModalState | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPageIdx(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading, isFetching, isError, refetch } = useDuplicateProductGroups({
    search: debouncedSearch,
    limit: PAGE_SIZE,
    offset: pageIdx * PAGE_SIZE,
  });

  const mergeMutation = useMergeDuplicateProduct();
  const batchMergeMutation = useMergeProductsBatch();

  const groups = data?.groups ?? [];
  const totalGroups = data?.total_groups ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalGroups / PAGE_SIZE));

  const getMasterId = (group: DuplicateProductGroup): string => {
    const key = `${group.norm_pn}::${group.norm_brand}::${group.category_name ?? ''}`;
    const chosen = selectedMasters[key];
    if (chosen && group.items.some(i => i.id === chosen)) return chosen;
    return group.items[0]?.id ?? '';
  };

  const handleConfirmMerge = async (masterId: string, duplicateId: string) => {
    try {
      await mergeMutation.mutateAsync({ masterId, duplicateId });
      setConfirmKey(null);
    } catch {
      // Handled via mutation onError toast
    }
  };

  const handleToggleManualItem = (item: DuplicateProductItem) => {
    setManualBasket(prev => {
      const exists = prev.some(i => i.id === item.id);
      if (exists) {
        const next = prev.filter(i => i.id !== item.id);
        if (manualMasterId === item.id) {
          setManualMasterId(next[0]?.id ?? '');
        }
        return next;
      }
      const next = [...prev, item];
      if (!manualMasterId || !next.some(i => i.id === manualMasterId)) {
        setManualMasterId(next[0].id);
      }
      return next;
    });
  };

  const handleRemoveManualItem = (id: string) => {
    setManualBasket(prev => {
      const next = prev.filter(i => i.id !== id);
      if (manualMasterId === id) {
        setManualMasterId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  const handleClearManualBasket = () => {
    setManualBasket([]);
    setManualMasterId('');
  };

  const handleTransferGroupToManual = (group: DuplicateProductGroup) => {
    const groupMasterId = getMasterId(group);
    setManualBasket(prev => {
      const byId = new Map<string, DuplicateProductItem>();
      prev.forEach(item => byId.set(item.id, item));
      group.items.forEach(item => byId.set(item.id, item));
      return Array.from(byId.values());
    });
    setManualMasterId(prevId => prevId || groupMasterId || group.items[0]?.id || '');
    setActiveTab('manual');
  };

  const handleExecuteBatchMerge = async (payload: {
    masterId: string;
    duplicateIds: string[];
    overrides: MergeProductOverrides;
  }) => {
    try {
      await batchMergeMutation.mutateAsync(payload);
      if (confirmModalState?.source === 'manual') {
        const mergedIds = new Set(payload.duplicateIds);
        setManualBasket(prev => prev.filter(i => !mergedIds.has(i.id)));
      }
      setConfirmModalState(null);
    } catch {
      // Handled via mutation onError toast
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--app-bg)] p-2 md:p-3">
      <div className="flex h-full w-full flex-col gap-2 overflow-hidden">
        {/* Compact Full-Width Header with Mode Tabs */}
        <div className="flex flex-none flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-400">
              <GitMerge size={18} />
            </div>
            <div>
              <h2 className="text-sm font-black leading-tight text-[var(--app-text)]">
                مركز مراجعة ودمج الأصناف (الدمج اليدوي والتكرارات التلقائية)
              </h2>
              <p className="mt-0.5 text-[11px] font-semibold text-[var(--app-text-secondary)]">
                دمج يدوي مرن برقم القطعة والاسم والشركة والمقاس والأرقام البديلة، أو مراجعة المجموعات المكررة تلقائياً (
                <strong className="font-mono text-xs font-black text-orange-600 dark:text-orange-400">
                  {totalGroups.toLocaleString()}
                </strong>{' '}
                مجموعة).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switcher */}
            <div className="flex items-center rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('quick')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-black transition-all',
                  activeTab === 'quick'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                )}
              >
                <GitMerge size={13} />
                <span>الدمج السريع</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manual')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-black transition-all',
                  activeTab === 'manual'
                    ? 'bg-orange-600 text-white shadow-2xs'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                )}
              >
                <SlidersHorizontal size={13} />
                <span>البحث المتقدم</span>
                {manualBasket.length > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-black',
                      activeTab === 'manual'
                        ? 'bg-white/25 text-white'
                        : 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300'
                    )}
                  >
                    {manualBasket.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('auto')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-black transition-all',
                  activeTab === 'auto'
                    ? 'bg-orange-600 text-white shadow-2xs'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                )}
              >
                <GitMerge size={13} />
                <span>التكرارات التلقائية</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-black',
                    activeTab === 'auto'
                      ? 'bg-white/25 text-white'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  )}
                >
                  {totalGroups.toLocaleString()}
                </span>
              </button>
            </div>

            {activeTab === 'auto' && (
              <>
                <div className="relative w-64 max-w-full sm:w-72">
                  <Search
                    size={14}
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--app-text-secondary)]"
                  />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                    placeholder="بحث برقم القطعة، الشركة، البدائل..."
                    className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] py-1.5 pl-3 pr-9 text-xs font-bold text-[var(--app-text)] focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void refetch();
                  }}
                  isLoading={isFetching}
                  leftIcon={<RefreshCw size={14} />}
                >
                  تحديث
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Tab Body */}
        {activeTab === 'quick' ? (
          <QuickProductMergeTab
            isSubmitting={batchMergeMutation.isPending}
            onQuickMerge={async ({ master, duplicates }) => {
              await batchMergeMutation.mutateAsync({
                masterId: master.id,
                duplicateIds: duplicates.map(d => d.id),
                overrides: {},
              });
            }}
            onOpenDetailedConfirm={(items, masterId) => {
              setConfirmModalState({
                source: 'manual',
                items,
                initialMasterId: masterId,
              });
            }}
          />
        ) : activeTab === 'manual' ? (
          <ManualProductMergeTab
            selectedItems={manualBasket}
            masterId={manualMasterId}
            onToggleItem={handleToggleManualItem}
            onSetMasterId={setManualMasterId}
            onRemoveItem={handleRemoveManualItem}
            onClearSelection={handleClearManualBasket}
            onOpenConfirmModal={() => {
              if (manualBasket.length < 2) return;
              setConfirmModalState({
                source: 'manual',
                items: manualBasket,
                initialMasterId: manualMasterId || manualBasket[0].id,
              });
            }}
          />
        ) : (
          <AutoDuplicatesMergeTab
            groups={groups}
            totalGroups={totalGroups}
            pageIdx={pageIdx}
            pageSize={PAGE_SIZE}
            totalPages={totalPages}
            isLoading={isLoading}
            isFetching={isFetching}
            isError={isError}
            confirmKey={confirmKey}
            isMergePending={mergeMutation.isPending}
            pendingDuplicateId={mergeMutation.variables?.duplicateId}
            getMasterId={getMasterId}
            onSelectMaster={(groupKey, masterId) => {
              setSelectedMasters(prev => ({ ...prev, [groupKey]: masterId }));
              setConfirmKey(null);
            }}
            onSetConfirmKey={setConfirmKey}
            onConfirmMerge={(masterId, duplicateId) => {
              void handleConfirmMerge(masterId, duplicateId);
            }}
            onTransferGroupToManual={handleTransferGroupToManual}
            onOpenBatchConfirm={(items, initialMasterId) => {
              setConfirmModalState({ source: 'auto', items, initialMasterId });
            }}
            onPageChange={setPageIdx}
            onRetry={() => {
              void refetch();
            }}
          />
        )}
      </div>

      {/* Shared Manual / Batch Merge Review Modal */}
      {confirmModalState && (
        <ManualMergeConfirmModal
          isOpen={true}
          items={confirmModalState.items}
          initialMasterId={confirmModalState.initialMasterId}
          isSubmitting={batchMergeMutation.isPending}
          onClose={() => {
            if (!batchMergeMutation.isPending) setConfirmModalState(null);
          }}
          onConfirm={handleExecuteBatchMerge}
        />
      )}
    </div>
  );
};

export default DuplicateProductsMergeView;
