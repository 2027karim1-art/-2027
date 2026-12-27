import React, { useState, useRef, useEffect, useMemo, useCallback, lazy, Suspense } from 'react';
import { Box, Check, X } from 'lucide-react';
import { useProductMutations } from '../../../inventory/hooks/index';
import type { Product, ProductFormData } from '../../../inventory/types';
import type { StockTransferRequest } from '../../../inventory/hooks/useStockTransferRequests';
import { summarizeProductBranchAvailability } from '../../../inventory/utils/branchStockSummary';
import Modal from '../../../../ui/base/Modal';
import { PaginationBar } from '../../../../ui/common/PaginationBar';
import { useProductTableConfig } from '../../hooks/useProductTableConfig';
import { useProductSelectionTable } from '../../hooks/useProductSelectionTable';
import { useRelatedProducts } from '../../hooks/useRelatedProducts';
import { productService } from '../../../inventory/service';

const ProductDetailModal = lazy(() => import('../../../inventory/components/ProductDetailModal'));
const AddProductModal = lazy(() => import('../../../inventory/components/AddProductModal'));
const CreateBranchTransferRequestModal = lazy(
  () => import('../../../inventory/components/transfers/CreateBranchTransferRequestModal')
);
const IncomingTransferApprovalModal = lazy(
  () => import('../../../inventory/components/transfers/IncomingTransferApprovalModal')
);
import { useBranchFilter } from '../../../branches/hooks/useBranchFilter';
import { useBranches } from '../../../settings/hooks';
import { useAuthStore } from '../../../auth/store';
import { logger } from '../../../../core/utils/logger';
import { useColumnResize } from './useColumnResize';
import { ProductColumnSettingsMenu } from './ProductColumnSettingsMenu';
import { ProductSelectionTableRow } from './ProductSelectionTableRow';
import { ProductSelectionToolbar } from './ProductSelectionToolbar';
import { ProductSelectionCardsGrid } from './ProductSelectionCardsGrid';
import { BranchTransferHeaderBar } from './BranchTransferHeaderBar';
import { RelatedProductsPanel } from './RelatedProductsPanel';
import { ViewModeToggle, useResponsiveViewMode } from '../../../../ui/common/ViewModeToggle';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (product: Product) => void;
  onSelectMultiple?: (products: Product[]) => void;
  initialQuery?: string;
  mode?: 'sale' | 'purchase' | 'quotation';
  warehouseId?: string | null;
}

const FONT_SIZE_CLASSES = { small: 'text-xs', medium: 'text-[14px]', large: 'text-[15.5px]' };
const HEADER_FONT_SIZE_CLASSES = {
  small: 'text-xs',
  medium: 'text-[13px]',
  large: 'text-sm',
};

const ProductSelectionModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onSelect,
  onSelectMultiple,
  initialQuery = '',
  mode = 'sale',
  warehouseId,
}) => {
  const [branchSelection, setBranchSelection] = useState<string | 'ALL' | null>(null);
  const [showBranchMenu, setShowBranchMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [viewMode, setViewMode] = useResponsiveViewMode();
  const branchMenuRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  const { user } = useAuthStore();
  const isManager = user?.role === 'owner' || user?.role === 'admin' || user?.role === 'manager';
  const { branchId: activeBranchId } = useBranchFilter();
  const { data: branches } = useBranches();
  const activeBranches = Array.isArray(branches) ? branches.filter(b => b.status === 'active') : [];

  const isExplicitBranchFilter = branchSelection !== null && branchSelection !== 'ALL';
  const effectiveBranchId =
    branchSelection === 'ALL' ? null : (branchSelection ?? activeBranchId);
  const effectiveWarehouseId = branchSelection !== null ? undefined : warehouseId;
  const canSwitchBranch = isManager || activeBranches.length > 1;

  const {
    localQuery,
    setLocalQuery,
    submittedQuery,
    setSubmittedQuery,
    showInStockOnly,
    setShowInStockOnly,
    products,
    isLoading,
    sortConfig,
    handleSort,
    pageSize,
    setPageSize,
    totalPages,
    safePage,
    setPage,
    paginatedProducts,
    handlePageChange,
    focusedIndex,
    handleHoverRow,
    selectedPreviewProduct,
    tableBodyRef,
    handleKeyDown,
    handleTableKeyDown,
    handleRowClick,
    handleQuickSelect,
  } = useProductSelectionTable({
    isOpen,
    initialQuery,
    effectiveBranchId,
    filterBySelectedBranch: isExplicitBranchFilter,
    warehouseId: effectiveWarehouseId,
    mode,
    onSelect,
  });

  const [viewProduct, setViewProduct] = useState<Product | null>(null);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Map<string, Product>>(() => new Map());
  const [transferRequestState, setTransferRequestState] = useState<{
    isOpen: boolean;
    product: Product | null;
    sourceBranchId: string | null;
  }>({ isOpen: false, product: null, sourceBranchId: null });
  const [incomingReviewRequests, setIncomingReviewRequests] = useState<
    StockTransferRequest[] | null
  >(null);

  useEffect(() => {
    if (!isOpen) {
      setSelectedMap(new Map());
    }
  }, [isOpen]);

  const toggleProductSelection = useCallback((product: Product) => {
    setSelectedMap(prev => {
      const next = new Map(prev);
      if (next.has(product.id)) {
        next.delete(product.id);
      } else {
        next.set(product.id, product);
      }
      return next;
    });
  }, []);

  const allVisibleSelected = useMemo(
    () => paginatedProducts.length > 0 && paginatedProducts.every(p => selectedMap.has(p.id)),
    [paginatedProducts, selectedMap]
  );

  const toggleAllVisible = useCallback(() => {
    setSelectedMap(prev => {
      const next = new Map(prev);
      const allSelected =
        paginatedProducts.length > 0 && paginatedProducts.every(p => next.has(p.id));
      for (const p of paginatedProducts) {
        if (allSelected) {
          next.delete(p.id);
        } else {
          next.set(p.id, p);
        }
      }
      return next;
    });
  }, [paginatedProducts]);

  const handleApplySelectedProducts = useCallback(() => {
    const selectedProducts = Array.from(selectedMap.values());
    if (selectedProducts.length === 0) return;
    if (onSelectMultiple) {
      onSelectMultiple(selectedProducts);
    } else {
      for (const p of selectedProducts) {
        onSelect(p);
      }
    }
    setSelectedMap(new Map());
    onClose();
  }, [selectedMap, onSelectMultiple, onSelect, onClose]);

  const excludeProductIds = useMemo(
    () => paginatedProducts.slice(0, 20).map(p => p.id),
    [paginatedProducts]
  );

  const {
    relation: companionRelation,
    relatedProducts,
    isLoading: isRelatedLoading,
  } = useRelatedProducts({
    searchQuery: submittedQuery,
    selectedProduct: selectedPreviewProduct,
    excludeProductIds,
    effectiveBranchId,
    warehouseId,
    enabled: isOpen,
  });

  const handleRequestFromBranch = (product: Product) => {
    const availability = summarizeProductBranchAvailability(product, effectiveBranchId);
    const bestOtherBranch = availability.stockedBranches.find(
      b => b.branchId && b.branchId !== effectiveBranchId
    );
    setTransferRequestState({
      isOpen: true,
      product,
      sourceBranchId: bestOtherBranch?.branchId ?? null,
    });
  };

  const { saveProduct, isSaving } = useProductMutations();

  const handleAddProduct = async (data: ProductFormData) => {
    try {
      const created = await saveProduct({ data });
      setShowAddProduct(false);

      const mapped = productService.mapRawProducts([created], undefined, effectiveBranchId)[0];
      if (mapped) {
        onSelect(mapped);
        onClose();
      }
    } catch (err) {
      logger.error('ProductSelectionModal', '[ProductSelectionModal] فشل إضافة المنتج:', err);
    }
  };

  const {
    config,
    setColumnWidth,
    toggleColumnVisibility,
    reorderColumn,
    setFontSize,
    resetConfig,
  } = useProductTableConfig();

  const { onMouseDown } = useColumnResize({ setColumnWidth });

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (branchMenuRef.current && !branchMenuRef.current.contains(e.target as Node)) {
        setShowBranchMenu(false);
      }
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
    };
  }, []);

  const visibleColumns = config.columns.filter(c => c.visible);

  const selectedBranchName =
    branchSelection === 'ALL'
      ? 'جميع الفروع'
      : effectiveBranchId !== null
        ? (activeBranches.find(b => b.id === effectiveBranchId)?.name ?? 'فرع محدد')
        : 'جميع الفروع';

  return (
    <>
      {viewProduct && (
        <Suspense fallback={null}>
          <ProductDetailModal
            product={viewProduct}
            onClose={() => {
              setViewProduct(null);
            }}
          />
        </Suspense>
      )}

      <Modal
        isOpen={isOpen}
        onClose={onClose}
        icon={Box}
        size="full"
        hideHeader
        noPadding
        title="مستكشف الأصناف المتقدم"
      >
        <div
          data-clear-black-text="true"
          className="flex h-full w-full flex-col overflow-hidden bg-[var(--app-surface)]"
        >
          {/* Unified Fullscreen Top Header + Live Today-Only Pending Branch Transfers */}
          <BranchTransferHeaderBar
            activeBranchId={effectiveBranchId}
            totalProductsCount={products.length}
            onOpenNewRequest={() =>
              setTransferRequestState({ isOpen: true, product: null, sourceBranchId: null })
            }
            onReviewIncoming={reqs => setIncomingReviewRequests(reqs)}
            onCloseModal={onClose}
          />

          {/* Toolbar */}
          <ProductSelectionToolbar
            onOpenAddProduct={() => {
              setShowAddProduct(true);
            }}
            localQuery={localQuery}
            onQueryChange={setLocalQuery}
            onSearchKeyDown={handleKeyDown}
            showInStockOnly={showInStockOnly}
            onToggleInStockOnly={() => {
              setShowInStockOnly(prev => !prev);
            }}
            isManager={canSwitchBranch}
            branchMenuRef={branchMenuRef}
            showBranchMenu={showBranchMenu}
            onToggleBranchMenu={() => {
              setShowBranchMenu(prev => !prev);
            }}
            localBranchId={effectiveBranchId}
            onSelectBranch={branchId => {
              setBranchSelection(branchId === null ? 'ALL' : branchId);
              setShowBranchMenu(false);
            }}
            selectedBranchName={selectedBranchName}
            activeBranches={activeBranches}
            columnSettingsSlot={
              <div className="flex items-center gap-1.5">
                <ViewModeToggle mode={viewMode} onChange={setViewMode} />
                <ProductColumnSettingsMenu
                  showSettings={showSettings}
                  setShowSettings={setShowSettings}
                  settingsRef={settingsRef}
                  config={config}
                  setFontSize={setFontSize}
                  toggleColumnVisibility={toggleColumnVisibility}
                  reorderColumn={reorderColumn}
                  resetConfig={resetConfig}
                />
              </div>
            }
          />

          {/* Cards Grid or Excel Table */}
          {viewMode === 'cards' ? (
            <ProductSelectionCardsGrid
              products={paginatedProducts}
              isLoading={isLoading}
              effectiveBranchId={effectiveBranchId}
              mode={mode}
              onSelect={handleQuickSelect}
              onViewProduct={setViewProduct}
              onRequestFromBranch={handleRequestFromBranch}
            />
          ) : (
          <div
            className="custom-scrollbar flex-1 overflow-auto outline-none"
            onKeyDown={handleTableKeyDown}
            tabIndex={0}
            role="grid"
            aria-label="قائمة المنتجات"
          >
            <table className="w-full min-w-max table-fixed border-collapse border-spacing-0">
              <thead className="sticky top-0 z-20 border-b-2 border-gray-300 bg-gray-100 shadow-sm dark:border-slate-600 dark:bg-slate-800">
                <tr
                  className={`${
                    HEADER_FONT_SIZE_CLASSES[config.fontSize]
                  } text-right font-black uppercase tracking-tight text-black dark:text-slate-100`}
                >
                  {visibleColumns.map(col => {
                    const isSortable = !['index', 'actions', 'specs'].includes(col.id);
                    const isSorted = sortConfig?.key === col.id;
                    return (
                      <th
                        key={col.id}
                        style={{ width: col.width }}
                        onClick={() => {
                          handleSort(col.id);
                        }}
                        className={`relative select-none border-l border-gray-300 bg-gray-100 p-2 last:border-l-0 dark:border-slate-600 dark:bg-slate-800/80 max-md:p-2 ${
                          col.id === 'index' || col.id === 'stock' || col.id === 'actions'
                            ? 'text-center'
                            : 'pr-4'
                        } ${isSortable ? 'cursor-pointer hover:bg-gray-200 dark:hover:bg-slate-700' : ''}`}
                      >
                        <span className="inline-flex items-center gap-1.5 max-md:gap-1">
                          {col.id === 'index' && (
                            <input
                              type="checkbox"
                              checked={allVisibleSelected}
                              onChange={toggleAllVisible}
                              onClick={e => {
                                e.stopPropagation();
                              }}
                              aria-label="تحديد جميع الأصناف في الصفحة"
                              title="تحديد/إلغاء تحديد كل أصناف الصفحة"
                              className="h-3.5 w-3.5 cursor-pointer rounded border-slate-400 text-emerald-600 accent-emerald-600 focus:ring-emerald-500"
                            />
                          )}
                          {col.id === 'price'
                            ? mode === 'purchase'
                              ? 'سعر الشراء'
                              : 'سعر البيع'
                            : col.label}
                          {isSorted && (
                            <span className="text-blue-500">
                              {sortConfig.direction === 'asc' ? '▲' : '▼'}
                            </span>
                          )}
                        </span>
                        {col.id !== 'index' && (
                          <div
                            onMouseDown={e => {
                              onMouseDown(e, col.id, col.width);
                            }}
                            className="absolute left-0 top-0 z-30 -ml-1 h-full w-2 cursor-col-resize transition-colors hover:bg-blue-500/40"
                          />
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody ref={tableBodyRef} className="divide-y divide-gray-200 dark:divide-slate-700">
                {isLoading ? (
                  <tr>
                    <td
                      colSpan={visibleColumns.length}
                      className="animate-pulse p-10 text-center text-[10px] font-bold text-gray-400 max-md:p-5"
                    >
                      جاري تحميل المنتجات...
                    </td>
                  </tr>
                ) : products.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleColumns.length}
                      className="p-10 text-center text-sm text-gray-300 max-md:p-5"
                    >
                      لا توجد نتائج مطابقة
                    </td>
                  </tr>
                ) : (
                  paginatedProducts.map((p, idx) => (
                    <ProductSelectionTableRow
                      key={p.id}
                      product={p}
                      index={(safePage - 1) * pageSize + idx}
                      visibleColumns={visibleColumns}
                      effectiveBranchId={effectiveBranchId}
                      mode={mode}
                      fontSizeClass={FONT_SIZE_CLASSES[config.fontSize]}
                      isFocused={focusedIndex === idx}
                      isSelected={selectedMap.has(p.id)}
                      onSelect={handleQuickSelect}
                      onToggleSelect={toggleProductSelection}
                      onViewProduct={setViewProduct}
                      onRequestFromBranch={handleRequestFromBranch}
                      onRowClick={handleRowClick}
                      onMouseEnter={() => {
                        handleHoverRow(idx);
                      }}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
          )}

          {/* Multi-select Bulk Drop Action Bar */}
          {selectedMap.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-emerald-500 bg-emerald-50 px-4 py-2 text-emerald-950 shadow-inner dark:border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-100">
              <div className="flex items-center gap-2 text-xs font-black">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-emerald-600 px-2 font-mono text-xs text-white">
                  {selectedMap.size}
                </span>
                <span>تم تحديد {selectedMap.size} صنف</span>
                <span className="hidden text-[11px] font-bold text-emerald-700/80 dark:text-emerald-300/80 sm:inline">
                  — اضغط Ctrl + نقر لإضافة أو إزالة أصناف أخرى (تبقى محفوظة عند تغيير البحث)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMap(new Map());
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <X size={13} />
                  <span>إلغاء التحديد</span>
                </button>
                <button
                  type="button"
                  onClick={handleApplySelectedProducts}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-black text-white shadow-sm transition-colors hover:bg-emerald-700 active:scale-95"
                >
                  <Check size={14} strokeWidth={3} />
                  <span>إنزال الأصناف المحددة ({selectedMap.size})</span>
                </button>
              </div>
            </div>
          )}

          {/* Smart Companion / Related Products Panel */}
          <RelatedProductsPanel
            relation={companionRelation}
            relatedProducts={relatedProducts}
            isLoading={isRelatedLoading}
            mode={mode}
            onSelectProduct={onSelect}
            onRequestFromBranch={handleRequestFromBranch}
            onSearchChipClick={term => {
              setLocalQuery(term);
              setSubmittedQuery(term);
            }}
          />

          {/* Status bar with pagination */}
          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            pageSize={pageSize}
            totalResults={products.length}
            onPageChange={handlePageChange}
            onPageSizeChange={s => {
              setPageSize(s);
              setPage(1);
            }}
            extraInfo={
              <>
                {showInStockOnly && <span className="text-emerald-500">• عرض المتوفر فقط</span>}
                {effectiveBranchId !== null && (
                  <span className="text-indigo-500">• {selectedBranchName}</span>
                )}
              </>
            }
          />
        </div>
      </Modal>

      {/* Add New Product Modal */}
      {showAddProduct && (
        <Suspense fallback={null}>
          <AddProductModal
            isOpen={showAddProduct}
            onClose={() => {
              setShowAddProduct(false);
            }}
            onSubmit={handleAddProduct}
            isSubmitting={isSaving}
          />
        </Suspense>
      )}

      {/* Branch Transfer Request Modal (reuses existing system — zero duplication) */}
      {transferRequestState.isOpen && (
        <Suspense fallback={null}>
          <CreateBranchTransferRequestModal
            isOpen={transferRequestState.isOpen}
            onClose={() =>
              setTransferRequestState({ isOpen: false, product: null, sourceBranchId: null })
            }
            initialProduct={transferRequestState.product}
            initialSourceBranchId={transferRequestState.sourceBranchId}
            requesterBranchId={effectiveBranchId}
          />
        </Suspense>
      )}

      {/* Incoming Branch Transfer Approval Modal */}
      {incomingReviewRequests && incomingReviewRequests.length > 0 && (
        <Suspense fallback={null}>
          <IncomingTransferApprovalModal
            isOpen={true}
            requests={incomingReviewRequests}
            onClose={() => setIncomingReviewRequests(null)}
          />
        </Suspense>
      )}
    </>
  );
};

export default ProductSelectionModal;
