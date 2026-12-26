import React, { Suspense, lazy } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AdminHeader } from '../components/layout/AdminHeader';
import { AdminTabs } from '../components/layout/AdminTabs';
import { MetricsOverview } from '../components/dashboard/MetricsOverview';
import { usePlatformMetrics } from '../hooks/useAdminData';
import { ROUTES } from '../../../core/routes/paths';
import { ADMIN_TAB_ITEM, resolveAdminTab } from '../components/layout/adminTabsMeta';
import type { AdminTab } from '../types';

const CompaniesTable = lazy(() =>
  import('../components/companies/CompaniesTable').then(m => ({ default: m.CompaniesTable }))
);
const PlansManager = lazy(() =>
  import('../components/subscriptions/PlansManager').then(m => ({ default: m.PlansManager }))
);
const GlobalUsersDirectory = lazy(() =>
  import('../components/users/GlobalUsersDirectory').then(m => ({
    default: m.GlobalUsersDirectory,
  }))
);
const TelemetryCenter = lazy(() =>
  import('../components/telemetry/TelemetryCenter').then(m => ({ default: m.TelemetryCenter }))
);
const SecurityAuditingHub = lazy(() =>
  import('../components/security/SecurityAuditingHub').then(m => ({
    default: m.SecurityAuditingHub,
  }))
);
const SystemPlatformSettings = lazy(() =>
  import('../components/settings/SystemPlatformSettings').then(m => ({
    default: m.SystemPlatformSettings,
  }))
);

/**
 * AdminHubPage — مركز تحكم المنصة (Super Admin).
 *
 * التنقل مُستضاف في URL (مسار فرعي اختياري بعد /admin) بدل حالة محلية، فيصبح:
 *  - كل تبويب له رابط قابل للمشاركة (deep-linkable).
 *  - أزرار Back/Forward في المتصفح تعمل بشكل صحيح.
 *  - إعادة تحميل الصفحة لا تفقد الموضع الحالي.
 */
export const AdminHubPage: React.FC = () => {
  const navigate = useNavigate();
  const { tab: tabParam } = useParams();
  const activeTab = resolveAdminTab(tabParam);

  const {
    data: metrics,
    isLoading: isMetricsLoading,
    isError: isMetricsError,
    refetch: refetchMetrics,
  } = usePlatformMetrics();

  const handleNavigate = (nextTab: AdminTab): void => {
    if (nextTab === activeTab) return;
    void navigate(ROUTES.ADMIN.ROOT + ADMIN_TAB_ITEM[nextTab].pathSuffix);
  };

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] transition-colors">
      {/* Top Header */}
      <AdminHeader />

      {/* Main Container */}
      <main className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-5">
        {/* Navigation Tabs Bar — تُحدَّد من الـ URL وتوجّه عبر الـ URL */}
        <AdminTabs
          activeTab={activeTab}
          metrics={metrics}
          isMetricsLoading={isMetricsLoading}
          onNavigate={handleNavigate}
          onRefresh={() => refetchMetrics()}
        />

        {/* Tab Content Display */}
        <div className="animate-in fade-in duration-200" key={activeTab}>
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
              </div>
            }
          >
            {activeTab === 'overview' && (
              <MetricsOverview
                metrics={metrics}
                isLoading={isMetricsLoading}
                isError={isMetricsError}
                onRetry={() => refetchMetrics()}
                onNavigateTab={handleNavigate}
              />
            )}

            {activeTab === 'companies' && <CompaniesTable />}

            {activeTab === 'subscriptions' && <PlansManager />}

            {activeTab === 'users' && <GlobalUsersDirectory />}

            {activeTab === 'telemetry' && <TelemetryCenter metrics={metrics} />}

            {activeTab === 'security' && <SecurityAuditingHub />}

            {activeTab === 'settings' && <SystemPlatformSettings />}
          </Suspense>
        </div>
      </main>
    </div>
  );
};

export default AdminHubPage;
