/* eslint-disable complexity, max-lines-per-function, @typescript-eslint/strict-boolean-expressions, @typescript-eslint/prefer-nullish-coalescing, @typescript-eslint/no-unnecessary-condition, @typescript-eslint/explicit-function-return-type, @typescript-eslint/no-misused-promises */
import React, { Suspense, lazy, useState, useEffect, useCallback } from 'react';
import { Users, UserPlus, FileText, BookOpen, LayoutGrid, BarChart3 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useParties, usePartyMutations, usePartiesView } from './hooks';
import type { Party, PartyCurrencyFilter, PartyView, PartyType, PartyFormData } from './types';
import { useAIPrefillStore } from '../ai/store';
import MicroHeader from '../../ui/base/MicroHeader';
import PartyTypeSwitcher from './components/PartyTypeSwitcher';
import CustomerBranchBar from './components/CustomerBranchBar';
import PartiesListView from './components/PartiesListView';
import { usePartiesColumns } from './hooks/usePartiesColumns';
import Button from '../../ui/base/Button';
import PageLoader from '../../ui/base/PageLoader';
import { cn } from '../../core/utils';
import { ROUTES } from '../../core/routes/paths';
import { useTranslation } from '../../lib/hooks/useTranslation';
import FullscreenContainer from '../../ui/base/FullscreenContainer';

const PartyModal = lazy(() => import('./components/PartyModal'));
const StatementView = lazy(() => import('./components/StatementView'));
const LedgerView = lazy(() => import('../accounting/components/reports/LedgerView'));
const CategoriesView = lazy(() => import('./components/CategoriesView'));
const PartyAnalyticsView = lazy(() => import('./components/PartyAnalyticsView'));
const CustomerTimelineModal = lazy(() => import('./components/customers/CustomerTimelineModal'));

interface PartiesPageProps {
  partyType: PartyType;
  title?: string;
  icon?: LucideIcon;
  iconColor?: string;
}

const isPartyView = (value: string): value is PartyView =>
  ['list', 'statements', 'ledger', 'analytics', 'categories'].includes(value);

const PartiesPage: React.FC<PartiesPageProps> = ({ partyType, title, icon, iconColor }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useTranslation();
  const {
    activeView,
    setActiveView,
    searchTerm,
    setSearchTerm,
    isModalOpen,
    editingParty,
    handleEdit,
    handleAddNew,
    handleCloseModal,
  } = usePartiesView();

  const handleTabChange = useCallback(
    (nextTab: PartyView) => {
      setActiveView(nextTab);
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          if (nextTab === 'list') {
            next.delete('tab');
            next.delete('party');
            next.delete('currency');
            next.delete('from');
            next.delete('to');
          } else {
            next.set('tab', nextTab);
            if (nextTab !== 'statements') {
              next.delete('party');
              next.delete('currency');
            }
            if (nextTab !== 'statements' && nextTab !== 'ledger') {
              next.delete('from');
              next.delete('to');
            }
            if (nextTab !== 'ledger') {
              next.delete('accountId');
            }
          }
          return next;
        },
        { replace: true }
      );
    },
    [setActiveView, setSearchParams]
  );

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && isPartyView(tabParam)) {
      setActiveView(tabParam);
    }
    if (searchParams.get('action') === 'new') {
      handleAddNew();
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setActiveView, handleAddNew, setSearchParams]);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isZenMode, setIsZenMode] = useState(false);
  const [currencyFilter, setCurrencyFilter] = useState<PartyCurrencyFilter>('ALL');
  const [selectedPartyForStatementId, setSelectedPartyForStatementId] = useState<string>(
    () => searchParams.get('party') || ''
  );
  const [selectedStatementCurrency, setSelectedStatementCurrency] = useState<string>(
    () => searchParams.get('currency') || 'ALL'
  );

  const openPartyStatement = useCallback(
    (party: Party, currencyCode?: string) => {
      const nextCurr = currencyCode || 'ALL';
      setSelectedPartyForStatementId(party.id);
      setSelectedStatementCurrency(nextCurr);
      setActiveView('statements');
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'statements');
          next.set('party', party.id);
          if (nextCurr && nextCurr !== 'ALL') {
            next.set('currency', nextCurr);
          } else {
            next.delete('currency');
          }
          return next;
        },
        { replace: true }
      );
    },
    [setActiveView, setSearchParams]
  );

  const {
    data: parties,
    isLoading,
    isError,
    refetch,
    stats,
  } = useParties(partyType, searchTerm, {
    includeStats: activeView === 'analytics',
  });
  const { saveParty, deleteParty, isSaving } = usePartyMutations(partyType);

  // Modal states
  const [selectedCustomer, setSelectedCustomer] = useState<Party | null>(null);
  const [isTimelineOpen, setIsTimelineOpen] = useState(false);

  // AI Prefill Logic
  const consumePrefill = useAIPrefillStore(s => s.consumePrefill);
  const [prefillData, setPrefillData] = useState<Partial<PartyFormData> | null>(null);

  React.useEffect(() => {
    const intent = partyType === 'customer' ? 'create_customer' : 'create_supplier';
    const aiData = consumePrefill(intent);
    if (aiData?.entities) {
      setPrefillData({
        name: aiData.entities.partyName || '',
      });
      handleAddNew();
    }
  }, [partyType, consumePrefill, handleAddNew]);

  const defaultTitle =
    partyType === 'customer'
      ? t('customer_management')
      : partyType === 'employee'
        ? 'إدارة الموظفين'
        : t('supplier_management');
  const displayTitle = title || defaultTitle;
  const displayIcon = icon || Users;
  const displayIconColor =
    iconColor ||
    (partyType === 'customer'
      ? 'text-emerald-600'
      : partyType === 'employee'
        ? 'text-purple-600'
        : 'text-blue-600');

  const columns = usePartiesColumns({
    partyType,
    currencyFilter,
    onEdit: handleEdit,
    onDelete: deleteParty,
    onOpenTimeline: party => {
      setSelectedCustomer(party);
      setIsTimelineOpen(true);
    },
    onViewStatement: (party, currencyCode) => {
      openPartyStatement(party, currencyCode);
    },
  });

  const headerActions = (
    <div className="flex items-center gap-1.5 md:gap-2">
      <Button
        onClick={handleAddNew}
        variant={partyType === 'customer' ? 'success' : 'primary'}
        size="sm"
        leftIcon={<UserPlus size={14} />}
      >
        {partyType === 'customer'
          ? t('new_customer')
          : partyType === 'employee'
            ? 'موظف جديد'
            : t('new_supplier')}
      </Button>
    </div>
  );

  const renderContent = () => {
    switch (activeView) {
      case 'list':
        if (isError) {
          return (
            <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-center dark:border-rose-900/40 dark:bg-rose-950/20">
              <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
                تعذر تحميل قائمة البيانات. يرجى التحقق من الاتصال والمحاولة مرة أخرى.
              </p>
              <Button onClick={() => void refetch()} variant="outline" size="sm">
                إعادة المحاولة
              </Button>
            </div>
          );
        }
        return (
          <PartiesListView
            partyType={partyType}
            parties={parties}
            isLoading={isLoading}
            stats={stats}
            columns={columns}
            onEdit={handleEdit}
            onDelete={deleteParty}
            onOpenTimeline={party => {
              setSelectedCustomer(party);
              setIsTimelineOpen(true);
            }}
            onViewStatement={openPartyStatement}
            currencyFilter={currencyFilter}
            onCurrencyFilterChange={setCurrencyFilter}
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
          />
        );
      case 'statements':
        return (
          <Suspense fallback={<PageLoader />}>
            <StatementView
              partyType={partyType}
              initialPartyId={selectedPartyForStatementId}
              initialCurrency={selectedStatementCurrency}
            />
          </Suspense>
        );
      case 'ledger':
        return (
          <Suspense fallback={<PageLoader />}>
            <LedgerView showAccountSelector showDateControls />
          </Suspense>
        );
      case 'analytics':
        return (
          <Suspense fallback={<PageLoader />}>
            <PartyAnalyticsView
              partyType={partyType}
              parties={parties}
              isLoading={isLoading}
              onViewStatement={(party, currencyCode) => {
                openPartyStatement(party, currencyCode);
              }}
            />
          </Suspense>
        );
      case 'categories':
        return (
          <Suspense fallback={<PageLoader />}>
            <CategoriesView partyType={partyType} />
          </Suspense>
        );
      default:
        return null;
    }
  };

  return (
    <FullscreenContainer
      isMaximized={isMaximized}
      onToggleMaximize={() => {
        setIsMaximized(false);
        setIsZenMode(false);
      }}
      isZenMode={isZenMode}
    >
      <div className="font-cairo flex h-full flex-col bg-[#f8fafc] dark:bg-slate-950">
        <MicroHeader
          title={displayTitle}
          icon={displayIcon}
          iconColor={displayIconColor}
          actions={headerActions}
          searchPlaceholder={t('search_by_name_phone_category')}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          tabs={[
            { id: 'list', label: t('records'), icon: Users },
            { id: 'statements', label: t('account_statements'), icon: FileText },
            { id: 'ledger', label: 'دفتر الأستاذ', icon: BookOpen },
            { id: 'analytics', label: 'التحليلات والائتمان', icon: BarChart3 },
            { id: 'categories', label: t('categories'), icon: LayoutGrid },
          ]}
          activeTab={activeView}
          onTabChange={id => {
            if (isPartyView(id)) {
              handleTabChange(id);
            }
          }}
          isMaximized={isMaximized}
          onToggleMaximize={() => {
            setIsMaximized(!isMaximized);
            if (isMaximized) setIsZenMode(false);
          }}
          isZenMode={isZenMode}
          onToggleZen={() => {
            setIsZenMode(!isZenMode);
          }}
        />

        {/* Type switcher & branch bar — hidden on statements & ledger tabs to maximize grid height */}
        {activeView !== 'statements' && activeView !== 'ledger' && (
          <>
            <PartyTypeSwitcher
              partyType={partyType}
              onSwitch={type => {
                void navigate(
                  type === 'customer'
                    ? ROUTES.DASHBOARD.CLIENTS
                    : type === 'employee'
                      ? ROUTES.DASHBOARD.EMPLOYEES
                      : ROUTES.DASHBOARD.SUPPLIERS
                );
              }}
              customerCount={
                partyType === 'customer' ? (stats?.totalCount ?? parties?.length) : undefined
              }
              supplierCount={
                partyType === 'supplier' ? (stats?.totalCount ?? parties?.length) : undefined
              }
              employeeCount={
                partyType === 'employee' ? (stats?.totalCount ?? parties?.length) : undefined
              }
            />

            <CustomerBranchBar partyType={partyType} />
          </>
        )}

        <div
          className={cn(
            'relative z-20 flex flex-1 flex-col overflow-hidden',
            isZenMode ? 'bg-[var(--app-surface)]' : ''
          )}
        >
          <div
            className={cn(
              'custom-scrollbar min-h-0 flex-1',
              activeView === 'statements' || activeView === 'ledger'
                ? 'flex min-h-0 flex-col overflow-hidden p-1 md:p-1.5'
                : 'overflow-y-auto px-2 pb-16 pt-1.5 md:px-3 md:pb-20 md:pt-2'
            )}
          >
            {renderContent()}
          </div>
        </div>

        <Suspense fallback={null}>
          {isModalOpen && (
            <PartyModal
              isOpen={isModalOpen}
              onClose={handleCloseModal}
              onSubmit={data => {
                const payload: { data: PartyFormData; id?: string } = { data };
                if (editingParty?.id) {
                  payload.id = editingParty.id;
                }
                saveParty(payload, {
                  onSuccess: () => {
                    handleCloseModal();
                    setPrefillData(null);
                  },
                });
              }}
              isSubmitting={isSaving}
              initialData={editingParty}
              prefillData={prefillData}
              partyType={partyType}
            />
          )}

          {/* Customer Timeline Modal */}
          {isTimelineOpen && (
            <CustomerTimelineModal
              isOpen={isTimelineOpen}
              onClose={() => {
                setIsTimelineOpen(false);
                setSelectedCustomer(null);
              }}
              customer={selectedCustomer}
            />
          )}
        </Suspense>
      </div>
    </FullscreenContainer>
  );
};

export default PartiesPage;
