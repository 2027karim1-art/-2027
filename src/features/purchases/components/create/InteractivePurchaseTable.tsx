// ============================================
// InteractivePurchaseTable — جدول أصناف فاتورة الشراء
// تم الاستفادة من useColumnResize المشتركة لإزالة الكود المكرر
// ============================================
import React, { useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { usePurchaseStore } from '../../store';
import { useDiscountStore } from '../../../settings/taxDiscountStore';
import { useFeedbackStore } from '../../../feedback/store';
import { AlertTriangle, GitMerge, Plus } from 'lucide-react';
import { CustomizableTableWrapper } from '@/ui/table-settings/TableSettingsButton';
import { useColumnResize } from '../../../../ui/common/hooks/useColumnResize';
import type { Product } from '../../../inventory/types';

const ProductSelectionModal = lazy(
  () => import('../../../sales/components/create/ProductSelectionModal')
);
import {
  PurchaseTableHeader,
  PurchaseTableBody,
  PurchaseTableToolbar,
} from './PurchaseInvoiceTableParts';
import { usePurchaseTableKeyboard } from './usePurchaseTableKeyboard';

const PURCHASE_DEFAULT_WIDTHS = {
  index: 40,
  name: 340,
  partNumber: 125,
  brand: 105,
  quantity: 75,
  costPrice: 100,
  discount: 85,
  total: 165,
};

const InteractivePurchaseTable: React.FC = () => {
  const {
    items,
    warehouseId,
    initializeItems,
    addItem,
    updateItem,
    setProductForRow,
    removeItem,
    mergeDuplicateItems,
    showDiscount,
    toggleColumn,
  } = usePurchaseStore();
  const { discountEnabled } = useDiscountStore();
  const { showToast } = useFeedbackStore();

  const tableRef = useRef<HTMLTableElement>(null);
  // ── Column Resize (مشتركة) ──────────────────────────────────
  const { colWidths, onResizeMouseDown } = useColumnResize({
    storageKey: 'purchase_col_widths',
    defaultWidths: PURCHASE_DEFAULT_WIDTHS,
  });

  // ── Init rows ───────────────────────────────────────────────
  useEffect(() => {
    if (items.length === 0) initializeItems(6);
  }, [initializeItems, items.length]);

  const { modalState, setModalState, handleOpenSearch, handleProductSelect, handleKeyDown } =
    usePurchaseTableKeyboard({
      tableRef,
      itemCount: items.length,
      showDiscount,
      setProductForRow,
      addItem,
    });

  // ── اكتشاف الأصناف المكررة داخل نفس الفاتورة ─────────────────
  const { duplicateCounts, duplicateProductCount, extraDuplicateRows } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (!item.productId) continue;
      counts.set(item.productId, (counts.get(item.productId) ?? 0) + 1);
    }
    let dupProducts = 0;
    let extraRows = 0;
    counts.forEach(c => {
      if (c > 1) {
        dupProducts += 1;
        extraRows += c - 1;
      }
    });
    return {
      duplicateCounts: counts,
      duplicateProductCount: dupProducts,
      extraDuplicateRows: extraRows,
    };
  }, [items]);

  const handleProductSelectWithDuplicateCheck = (product: Product) => {
    const existingIndex = items.findIndex(
      (it, idx) => it.productId === product.id && idx !== modalState.rowIndex
    );
    handleProductSelect(product);
    if (existingIndex !== -1) {
      showToast(
        `تنبيه تكرار: الصنف "${product.name_ar}" مضاف مسبقاً في السطر رقم ${existingIndex + 1} — يمكنك دمجه بضغطة زر`,
        'warning'
      );
    }
  };

  const handleMultipleProductsSelect = (selected: Product[]) => {
    if (selected.length === 0) return;
    let targetRow = modalState.rowIndex;
    const firstProduct = selected[0];
    if (firstProduct) {
      setProductForRow(targetRow, firstProduct);
    }
    for (let i = 1; i < selected.length; i++) {
      const product = selected[i];
      if (!product) continue;
      const currentItems = usePurchaseStore.getState().items;
      const emptyIdx = currentItems.findIndex(
        (it, idx) => idx > targetRow && (!it.productId || it.productId === '')
      );
      if (emptyIdx !== -1) {
        targetRow = emptyIdx;
        setProductForRow(targetRow, product);
      } else {
        addItem();
        targetRow = usePurchaseStore.getState().items.length - 1;
        setProductForRow(targetRow, product);
      }
    }
    setModalState(current => ({ ...current, isOpen: false }));
    showToast(`تم إنزال ${selected.length} صنف في فاتورة المشتريات`, 'success');
  };

  const handleMergeDuplicates = () => {
    const merged = mergeDuplicateItems();
    if (merged > 0) {
      showToast(`تم دمج ${merged} سطر مكرر وتجميع الكميات بنجاح`, 'success');
    }
  };

  // ── Render ─────────────────────────────────────────────────
  return (
    <CustomizableTableWrapper
      tableId="purchases.create_invoice"
      tableTitle="جدول فاتورة المشتريات"
    >
    <div className="flex flex-col overflow-hidden border-y-2 border-blue-600 bg-[var(--app-surface)] max-md:border-y">
      <PurchaseTableToolbar
        discountEnabled={discountEnabled}
        showDiscount={showDiscount}
        onToggleDiscount={() => {
          toggleColumn('showDiscount');
        }}
      />

      {duplicateProductCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2 text-xs font-extrabold">
            <AlertTriangle size={15} className="shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              تم اكتشاف تكرار: يوجد {duplicateProductCount} صنف مكرر ({extraDuplicateRows} سطر إضافي) داخل الفاتورة الحالية.
            </span>
          </div>
          <button
            type="button"
            onClick={handleMergeDuplicates}
            className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1 text-xs font-black text-white shadow-xs transition-all hover:bg-amber-700 active:scale-95"
          >
            <GitMerge size={13} />
            <span>دمج الأصناف المكررة وتجميع الكميات</span>
          </button>
        </div>
      )}

      <div className="custom-scrollbar scroll-x-hint-solid overflow-x-auto max-md:-mx-0.5">
        <table
          ref={tableRef}
          className="w-full min-w-[860px] table-fixed border-collapse max-md:min-w-[540px]"
        >
          <PurchaseTableHeader
            colWidths={colWidths}
            showDiscount={showDiscount}
            onResizeMouseDown={onResizeMouseDown}
          />
          <PurchaseTableBody
            items={items}
            duplicateCounts={duplicateCounts}
            showDiscount={showDiscount}
            onOpenSearch={handleOpenSearch}
            onKeyDown={handleKeyDown}
            onUpdate={updateItem}
            onRemove={removeItem}
          />
        </table>
      </div>

      <div className="flex border-t-2 border-blue-700 bg-blue-600 max-md:border-t">
        <button
          onClick={addItem}
          className="flex flex-1 items-center justify-center gap-2 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-white transition-all hover:bg-blue-700 active:scale-95 max-md:gap-1 max-md:py-1 max-md:text-[10px]"
        >
          <Plus size={14} className="max-md:h-3 max-md:w-3" strokeWidth={4} /> إضافة سطر جديد
        </button>
      </div>

      {modalState.isOpen && (
        <Suspense fallback={null}>
          <ProductSelectionModal
            isOpen={modalState.isOpen}
            onClose={() => {
              setModalState(current => ({ ...current, isOpen: false }));
            }}
            onSelect={handleProductSelectWithDuplicateCheck}
            onSelectMultiple={handleMultipleProductsSelect}
            initialQuery={modalState.query}
            mode="purchase"
            warehouseId={warehouseId}
          />
        </Suspense>
      )}
    </div>
    </CustomizableTableWrapper>
  );
};

export default InteractivePurchaseTable;
