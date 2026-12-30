import React, { useState, useEffect, useRef } from 'react';
import { ClipboardCheck, Database, CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import { useWarehouses, useInventoryMutations, useAuditSessions } from '../hooks/index';
import Button from '../../../ui/base/Button';
import Modal from '../../../ui/base/Modal';
import { cn } from '../../../core/utils';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../../../core/routes/paths';
import { formatLocalDate } from '../../../core/utils/dateUtils';

interface StartAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const StartAuditModal: React.FC<StartAuditModalProps> = ({ isOpen, onClose }) => {
  const { data: warehouses } = useWarehouses();
  const { startAudit, isStartingAudit } = useInventoryMutations();
  // تمرير null لتجاوز فلتر المستودع المفرد وعرض عدد الجلسات النشطة لكل مستودع
  const { data: auditSessions } = useAuditSessions(null);
  const navigate = useNavigate();
  const isSubmittingRef = useRef(false);

  const today = formatLocalDate(new Date());
  const [formData, setFormData] = useState<{
    title: string;
    warehouse_id: string;
    session_type: 'regular' | 'opening';
  }>({
    title: `جرد افتتاحي - ${today}`,
    warehouse_id: '',
    session_type: 'opening',
  });

  const handleSelectSessionType = (nextType: 'regular' | 'opening') => {
    setFormData(prev => {
      const isDefaultTitle =
        prev.title === `جرد دوري - ${today}` || prev.title === `جرد افتتاحي - ${today}`;
      return {
        ...prev,
        session_type: nextType,
        title: isDefaultTitle
          ? nextType === 'opening'
            ? `جرد افتتاحي - ${today}`
            : `جرد دوري - ${today}`
          : prev.title,
      };
    });
  };

  useEffect(() => {
    if (!formData.warehouse_id || !warehouses) return;
    const stillValid = (warehouses as Array<{ id: string }>).some(
      w => w.id === formData.warehouse_id
    );
    if (!stillValid) {
      setFormData(prev => ({ ...prev, warehouse_id: '' }));
    }
  }, [warehouses, formData.warehouse_id]);

  if (!isOpen) return null;

  const getActiveCountForWarehouse = (warehouseId: string) =>
    auditSessions?.filter(s => s.warehouse_id === warehouseId && s.status === 'active').length ?? 0;

  const selectedWarehouseActiveCount = formData.warehouse_id
    ? getActiveCountForWarehouse(formData.warehouse_id)
    : 0;

  const handleStart = () => {
    if (isSubmittingRef.current || isStartingAudit) return;
    if (!formData.warehouse_id || !formData.title.trim()) return;

    isSubmittingRef.current = true;
    startAudit(formData, {
      onSuccess: (session: { id?: string } | null) => {
        onClose();
        if (session?.id) {
          navigate(ROUTES.DASHBOARD.INVENTORY_AUDIT_SESSION.replace(':sessionId', session.id));
        }
      },
      onSettled: () => {
        isSubmittingRef.current = false;
      },
    });
  };

  const footerContent = (
    <>
      <Button variant="outline" onClick={onClose} className="flex-1">
        إلغاء
      </Button>
      <Button
        onClick={handleStart}
        isLoading={isStartingAudit}
        disabled={isStartingAudit || !formData.warehouse_id || !formData.title.trim()}
        className="flex-1"
      >
        بدء الجلسة الآن
      </Button>
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      icon={ClipboardCheck}
      title="بدء جلسة جرد ميداني"
      description="إنشاء تقرير لمطابقة الكميات الفعلية مع المسجلة بالنظام"
      footer={footerContent}
      size="xl"
    >
      <div className="space-y-6">
        <div className="flex gap-4 rounded-xl border border-blue-100 bg-blue-50 p-4 dark:border-blue-900/20 dark:bg-blue-900/10">
          <Info size={24} className="flex-shrink-0 text-blue-600" />
          <p className="text-xs font-bold leading-relaxed text-blue-800 dark:text-blue-300">
            يفضل استخدام باركود الأصناف أثناء الجرد لزيادة الدقة وسرعة الإنجاز.
          </p>
        </div>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="mr-1 text-xs font-bold uppercase text-gray-400">
              نوع جلسة الجرد والتوجيه المحاسبي
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleSelectSessionType('opening')}
                className={cn(
                  'rounded-xl border p-3 text-right transition-all',
                  formData.session_type === 'opening'
                    ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20 dark:border-emerald-500 dark:bg-emerald-950/30'
                    : 'border-gray-100 bg-white hover:border-gray-200 dark:border-slate-700 dark:bg-slate-800'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-gray-900 dark:text-slate-100">
                    جرد افتتاحي (حساب 3200)
                  </span>
                  {formData.session_type === 'opening' && (
                    <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />
                  )}
                </div>
                <p className="mt-1 text-[10px] font-bold leading-snug text-gray-500 dark:text-slate-400">
                  لإثبات بضاعة أول المدة مقابل الأرصدة الافتتاحية دون التأثير على المصروفات أو الأرباح.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectSessionType('regular')}
                className={cn(
                  'rounded-xl border p-3 text-right transition-all',
                  formData.session_type === 'regular'
                    ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-900/20'
                    : 'border-gray-100 bg-white hover:border-gray-200 dark:border-slate-700 dark:bg-slate-800'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-gray-900 dark:text-slate-100">
                    جرد دوري عادي (حساب 5200)
                  </span>
                  {formData.session_type === 'regular' && (
                    <CheckCircle2 size={16} className="text-blue-600 dark:text-blue-400" />
                  )}
                </div>
                <p className="mt-1 text-[10px] font-bold leading-snug text-gray-500 dark:text-slate-400">
                  لتسوية فروقات الجرد الدوري المعتاد (عجز / فائض) على المصروفات التشغيلية.
                </p>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="mr-1 text-xs font-bold uppercase text-gray-400">اسم جلسة الجرد</label>
            <input
              type="text"
              value={formData.title}
              onChange={e => {
                setFormData({ ...formData, title: e.target.value });
              }}
              className="w-full rounded-lg border bg-gray-50 px-4 py-3 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="space-y-1.5">
            <label className="mr-1 text-xs font-bold uppercase text-gray-400">
              المستودع المستهدف
            </label>
            <div className="grid grid-cols-1 gap-2">
              {warehouses?.map((w: { id: string; name_ar?: string; name?: string }) => {
                const activeCount = getActiveCountForWarehouse(w.id);
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setFormData({ ...formData, warehouse_id: w.id });
                    }}
                    className={cn(
                      'flex items-center justify-between rounded-xl border p-3.5 text-right transition-all',
                      formData.warehouse_id === w.id
                        ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-500/20 dark:bg-blue-900/20'
                        : 'border-gray-100 bg-white dark:border-slate-700 dark:bg-slate-800'
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <Database
                        size={18}
                        className={formData.warehouse_id === w.id ? 'text-blue-600' : 'text-gray-400'}
                      />
                      <span className="text-sm font-bold">{w.name_ar || w.name}</span>
                      {activeCount > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                          {activeCount} {activeCount === 1 ? 'جلسة نشطة' : 'جلسات نشطة'}
                        </span>
                      )}
                    </div>
                    {formData.warehouse_id === w.id && (
                      <CheckCircle2 size={20} className="text-blue-600" />
                    )}
                  </button>
                );
              })}
            </div>
            {selectedWarehouseActiveCount > 0 && (
              <div className="mt-2 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/40 dark:bg-amber-950/30">
                <AlertTriangle size={18} className="mt-0.5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
                <p className="text-[11px] font-bold leading-relaxed text-amber-800 dark:text-amber-200">
                  يوجد حالياً {selectedWarehouseActiveCount}{' '}
                  {selectedWarehouseActiveCount === 1 ? 'جلسة جرد نشطة' : 'جلسات جرد نشطة'} لهذا المستودع.
                  يمكنك فتح جلسة جديدة مستقلة لهذا الجهاز الآن (ستكون معزولة عن الأجهزة الأخرى ولا يمكن لغير هذا الهاتف الدخول إليها)؛ يُفضَّل عدم جرد نفس الصنف في جلستين في نفس الوقت لتجنب استبدال الكمية عند الاعتماد.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default StartAuditModal;
