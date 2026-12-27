/**
 * Multi-View Keep-Alive Container — حاوية الشاشات متعددة العرض.
 *
 * تضمن بقاء الشاشات المفتوحة حية في الذاكرة (Keep-Alive) عند التنقل بين التبويبات
 * تماماً مثل أوراق شيتات الإكسل، بحيث لا يتم تصفير الفواتير أو المدخلات أو مواضع التمرير.
 *
 * @module ui/layout/tabs/MultiViewContainer
 */

import React, { useRef, useMemo, useLayoutEffect } from 'react';
import { useOutlet, useLocation } from 'react-router-dom';
import { useWorkspaceTabStore, type WorkspaceTab } from '../../../core/store/workspaceTabStore';
import { useBreakpoint } from '../../../lib/hooks/useBreakpoint';
import { ErrorBoundary } from '../../../core/components/ErrorBoundary';
import PageLoader from '../../base/PageLoader';
import { cn } from '../../../core/utils';

/**
 * Maximum number of screens kept alive at once (active tab + 1 previous tab).
 *
 * Every kept-alive tab holds its React Query observers, timers, charts and DOM.
 * Evicting immediately whenever the cache exceeds `MAX_MOUNTED_TABS` prevents
 * DOM bloat (thousands of hidden nodes, duplicate headings, and orphaned inputs)
 * while still keeping back-and-forth switching between two screens instant.
 */
const MAX_MOUNTED_TABS = 3;

interface CacheEntry {
  view: React.ReactNode;
  lastUsed: number;
}

/**
 * Drops views of closed tabs and strictly enforces the keep-alive budget.
 * Uses a Map (no dynamic object keys) and returns `true` when it changed the
 * cache so the caller can re-render.
 */
function pruneViewCache(
  cache: Map<string, CacheEntry>,
  openIds: Set<string>,
  dirtyIds: Set<string>,
  activeTabId: string
): boolean {
  let changed = false;

  for (const id of Array.from(cache.keys())) {
    if (!openIds.has(id) && id !== activeTabId) {
      cache.delete(id);
      changed = true;
    }
  }

  if (cache.size <= MAX_MOUNTED_TABS) return changed;

  // Hard LRU cap: evict least-recently-used non-active clean tabs immediately
  // (no idle grace window that allows rapid navigation to accumulate 15+ mounted DOM trees).
  const evictable = Array.from(cache.entries())
    .filter(([id]) => id !== activeTabId && !dirtyIds.has(id))
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed)
    .slice(0, cache.size - MAX_MOUNTED_TABS);

  for (const [id] of evictable) {
    cache.delete(id);
    changed = true;
  }

  return changed;
}

interface TabPanelContentProps {
  children: React.ReactNode;
  tabKey: string;
}

/**
 * ⚡ Insulated Tab Content Wrapper:
 * Frozen from parent visibility toggles so that hiding an inactive tab
 * (style.display = 'none') does NOT reconcile or re-render child components.
 */
const TabPanelContent = React.memo(function TabPanelContent({ children }: TabPanelContentProps) {
  return (
    <ErrorBoundary inline disableAutoReload showDetails>
      <React.Suspense fallback={<PageLoader />}>{children}</React.Suspense>
    </ErrorBoundary>
  );
});

interface TabPanelProps {
  tabId: string;
  isActive: boolean;
  children: React.ReactNode;
}

/**
 * ⚡ Custom comparator for TabPanel memoization:
 * 1. If tab ID changed -> re-render
 * 2. If active status changed (switched to/from this tab) -> re-render container style only
 * 3. If the tab was inactive and remains inactive -> SKIP re-render completely!
 *    (Zero background re-renders across hidden tabs when user navigates or writes).
 * 4. If active -> only re-render if children changed.
 */
function areTabPanelPropsEqual(prevProps: TabPanelProps, nextProps: TabPanelProps): boolean {
  if (prevProps.tabId !== nextProps.tabId) return false;
  if (prevProps.isActive !== nextProps.isActive) return false;
  if (!prevProps.isActive && !nextProps.isActive) return true;
  return prevProps.children === nextProps.children;
}

/** Memoized panel: hidden tabs must never re-render with the container. */
const TabPanel = React.memo(function TabPanel({ tabId, isActive, children }: TabPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!isActive && panelRef.current?.contains(document.activeElement)) {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
  }, [isActive]);

  return (
    <div
      ref={panelRef}
      id={`tabpanel-${tabId.replace(/[^a-zA-Z0-9_-]/g, '_')}`}
      role="tabpanel"
      aria-hidden={!isActive}
      inert={!isActive}
      className={cn('h-full min-h-0 w-full flex-1 flex-col', isActive ? 'flex' : 'hidden')}
      style={{ display: isActive ? 'flex' : 'none' }}
    >
      <TabPanelContent tabKey={tabId}>{children}</TabPanelContent>
    </div>
  );
}, areTabPanelPropsEqual);

function useViewsCache(
  activeTabId: string,
  outlet: React.ReactNode,
  tabs: WorkspaceTab[],
  tabsKey: string
): React.RefObject<Map<string, CacheEntry>> {
  const viewsCacheRef = useRef<Map<string, CacheEntry>>(new Map());

  // Always keep the active tab's cached view synchronized with the live outlet
  if (activeTabId !== '' && outlet !== null && outlet !== undefined) {
    viewsCacheRef.current.set(activeTabId, { view: outlet, lastUsed: Date.now() });
  }

  // Prune directly during render without an extra post-render useEffect + forceUpdate cycle
  const openIds = useMemo(() => new Set(tabsKey.split('|').filter(Boolean)), [tabsKey]);
  const dirtyIds = useMemo(
    () => new Set(tabs.filter(t => t.isDirty === true).map(t => t.id)),
    [tabs]
  );
  pruneViewCache(viewsCacheRef.current, openIds, dirtyIds, activeTabId);

  return viewsCacheRef;
}

export const MultiViewContainer: React.FC = () => {
  const outlet = useOutlet();
  const location = useLocation();
  const isDesktop = useBreakpoint('md');

  const tabs = useWorkspaceTabStore(s => s.tabs);
  const storeActiveTabId = useWorkspaceTabStore(s => s.activeTabId);
  const isEnabled = useWorkspaceTabStore(s => s.isEnabled);

  // Synchronize active tab ID with current route immediately to prevent double-render lag
  const activeTabId = location.pathname || storeActiveTabId;
  const tabsKey = useWorkspaceTabStore(s => s.tabs.map(t => t.id).join('|'));

  const viewsCacheRef = useViewsCache(activeTabId, outlet, tabs, tabsKey);
  const tabIds = useMemo(() => {
    const ids = tabsKey.split('|').filter(Boolean);
    if (activeTabId !== '' && !ids.includes(activeTabId)) {
      ids.push(activeTabId);
    }
    return ids;
  }, [tabsKey, activeTabId]);

  if (!isDesktop || !isEnabled) {
    return (
      <ErrorBoundary inline disableAutoReload showDetails>
        <React.Suspense fallback={<PageLoader />}>{outlet}</React.Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <div className="relative flex min-h-0 w-full flex-1 flex-col">
      {tabIds.map(tabId => {
        const isActive = tabId === activeTabId;
        const cached = viewsCacheRef.current.get(tabId);
        // Active tab ALWAYS renders the live outlet so navigation is instant and reactive
        const viewContent = isActive ? outlet : cached?.view;

        // إذا لم يتم فتح هذه الشاشة بعد وليست نشطة، لا نحجز لها عناصر في الـ DOM
        if (viewContent === null || viewContent === undefined) return null;

        return (
          <TabPanel key={tabId} tabId={tabId} isActive={isActive}>
            {viewContent}
          </TabPanel>
        );
      })}
    </div>
  );
};
