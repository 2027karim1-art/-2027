/**
 * تعديل بيانات منتج موجود مباشرةً أثناء جلسة الجرد المفتوحة،
 * مع تحديث صف الجرد لحظياً دون المساس بالكمية الدفترية أو الكمية المجرودة الحيّة.
 */
import { useCallback, useRef, useState } from 'react';
import { useFeedbackStore } from '../../feedback/store';
import { inventoryService } from '../service';
import type { AuditItemTarget } from '../components/audit/AuditItemsTable';
import type { Product, ProductFormData } from '../types';
import { itemProductId, type AuditItems } from '../utils/auditItemHelpers';
import { firstFilled, toNumber, toText } from '../utils/valueCoercion';

interface CategoryLike {
  id?: string | null;
  name?: string | null;
}

const mapDbRowToEditableProduct = (
  raw: Record<string, unknown>,
  companyId: string,
  expectedQty: number
): Product => {
  const nameAr = firstFilled(toText(raw.name_ar), toText(raw.name));
  const now = new Date().toISOString();
  const cost = toNumber(raw.cost_price ?? raw.purchase_price);
  const sale = toNumber(raw.sale_price ?? raw.selling_price);

  return {
    id: toText(raw.id),
    name: nameAr,
    name_ar: nameAr,
    sku: toText(raw.sku),
    part_number: toText(raw.part_number),
    brand: toText(raw.brand),
    size: toText(raw.size),
    specifications: firstFilled(toText(raw.specifications), toText(raw.description)),
    alternative_numbers: toText(raw.alternative_numbers),
    barcode: toText(raw.barcode),
    item_type: toText(raw.item_type, 'stock'),
    image_url: typeof raw.image_url === 'string' ? raw.image_url : null,
    cost_price: cost,
    purchase_price: toNumber(raw.purchase_price ?? cost),
    selling_price: sale,
    sale_price: sale,
    min_stock_level: toNumber(raw.min_stock_level),
    is_core: raw.is_core === true,
    stock_quantity: expectedQty,
    unit: toText(raw.unit, 'piece'),
    category_id: typeof raw.category_id === 'string' ? raw.category_id : null,
    category: toText(raw.category),
    location: toText(raw.location),
    created_at: toText(raw.created_at, now),
    updated_at: toText(raw.updated_at, now),
    company_id: toText(raw.company_id, companyId),
  } as unknown as Product;
};

export interface UseAuditProductEditOptions {
  companyId: string;
  isCompleted: boolean;
  displayItems: AuditItems;
  categories?: CategoryLike[] | null | undefined;
  saveProduct: (input: { data: ProductFormData; id?: string }) => Promise<unknown>;
  syncItems: (items: AuditItems) => void;
}

export interface UseAuditProductEditReturn {
  editingProduct: Product | null;
  handleEditItem: (target: AuditItemTarget) => void;
  closeEditProduct: () => void;
  handleUpdateProduct: (formData: ProductFormData) => void;
}

export const useAuditProductEdit = ({
  companyId,
  isCompleted,
  displayItems,
  categories,
  saveProduct,
  syncItems,
}: UseAuditProductEditOptions): UseAuditProductEditReturn => {
  const { showToast } = useFeedbackStore();
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const loadingRef = useRef(false);

  const handleEditItem = useCallback(
    (target: AuditItemTarget): void => {
      if (isCompleted || !target.productId || loadingRef.current) return;
      loadingRef.current = true;
      void (async () => {
        try {
          const { data } = await inventoryService.getProductById(target.productId);
          if (!data || typeof data !== 'object') {
            showToast('تعذر تحميل بيانات الصنف للتعديل', 'error');
            return;
          }
          const matchedItem = displayItems.find(item => itemProductId(item) === target.productId);
          const expectedQty = toNumber(matchedItem?.expected_quantity);
          setEditingProduct(
            mapDbRowToEditableProduct(data as unknown as Record<string, unknown>, companyId, expectedQty)
          );
        } catch (error: unknown) {
          showToast(error instanceof Error ? error.message : 'تعذر تحميل بيانات الصنف', 'error');
        } finally {
          loadingRef.current = false;
        }
      })();
    },
    [isCompleted, displayItems, companyId, showToast]
  );

  const closeEditProduct = useCallback((): void => {
    setEditingProduct(null);
  }, []);

  const handleUpdateProduct = useCallback(
    (formData: ProductFormData): void => {
      if (!editingProduct?.id) return;
      const targetId = editingProduct.id;
      void (async () => {
        try {
          await saveProduct({ id: targetId, data: formData });

          const resolvedName = firstFilled(toText(formData.name), toText(formData.name_ar));
          const resolvedCategoryName =
            formData.category && Array.isArray(categories)
              ? categories.find(c => c.id === formData.category)?.name
              : undefined;

          const updatedItems = displayItems.map(item => {
            if (itemProductId(item) !== targetId) return item;
            const prevProduct = (item.products ?? {}) as Record<string, unknown>;
            const nextCost =
              formData.cost_price !== undefined && formData.cost_price !== ''
                ? toNumber(formData.cost_price)
                : prevProduct.cost_price;

            return {
              ...item,
              products: {
                ...prevProduct,
                name: resolvedName !== '' ? resolvedName : prevProduct.name,
                name_ar: resolvedName !== '' ? resolvedName : prevProduct.name_ar,
                sku:
                  formData.sku !== undefined && toText(formData.sku) !== ''
                    ? toText(formData.sku)
                    : prevProduct.sku,
                part_number:
                  formData.part_number !== undefined
                    ? toText(formData.part_number) || null
                    : prevProduct.part_number,
                brand:
                  formData.brand !== undefined
                    ? toText(formData.brand) || null
                    : prevProduct.brand,
                size:
                  formData.size !== undefined
                    ? toText(formData.size) || null
                    : prevProduct.size,
                category: resolvedCategoryName ?? prevProduct.category,
                cost_price: nextCost,
                purchase_price: nextCost,
              },
            };
          });

          syncItems(updatedItems);
          setEditingProduct(null);
        } catch (error: unknown) {
          showToast(error instanceof Error ? error.message : 'فشل في تعديل بيانات الصنف', 'error');
        }
      })();
    },
    [editingProduct, saveProduct, categories, displayItems, syncItems, showToast]
  );

  return {
    editingProduct,
    handleEditItem,
    closeEditProduct,
    handleUpdateProduct,
  };
};
