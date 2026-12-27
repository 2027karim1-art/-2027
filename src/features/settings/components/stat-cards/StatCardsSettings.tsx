import React, { useState } from 'react';
import { LayoutGrid, RotateCcw, Check } from 'lucide-react';
import { collapseAllSections } from '../../../../ui/common/CollapsibleSection';
import { useStatCardsStore } from '../../statCardsStore';
import { useDeclutterStore } from '../../declutterStore';

export const StatCardsSettings: React.FC = () => {
  const hideOnPhone = useStatCardsStore(s => s.hideOnPhone);
  const setHideOnPhone = useStatCardsStore(s => s.setHideOnPhone);
  const declutter = useDeclutterStore(s => s.hideOnPhone);
  const setDeclutter = useDeclutterStore(s => s.setHideOnPhone);
  const [collapsedAllDone, setCollapsedAllDone] = useState(false);

  const handleCollapseAll = (): void => {
    collapseAllSections();
    setCollapsedAllDone(true);
    window.setTimeout(() => setCollapsedAllDone(false), 2500);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-3 p-4" dir="rtl">
      <div className="flex items-center gap-2">
        <LayoutGrid size={16} className="text-blue-600" />
        <h2 className="text-sm font-bold text-[var(--app-text)]">البطاقات الإحصائية والرسوم البيانية</h2>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3">
        <div className="min-w-0">
          <div className="text-xs font-bold text-[var(--app-text)]">
            طي جميع البطاقات والإحصائيات والرسوم البيانية
          </div>
          <p className="mt-1 text-[10px] text-[var(--app-text-muted)]">
            أصبحت جميع البطاقات الإحصائية والرسوم البيانية مطوية اختيارياً بشكل افتراضي على الحاسوب
            والهاتف، ولا تظهر إلا عند الضغط على «إظهار». استخدم هذا الزر لإعادة طي أي أقسام قمت
            بفتحها سابقاً.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCollapseAll}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-hover)] px-3 py-1.5 text-xs font-bold text-[var(--app-text)] transition-colors hover:border-blue-400 hover:text-blue-600"
        >
          {collapsedAllDone ? <Check size={14} className="text-emerald-600" /> : <RotateCcw size={14} />}
          <span>{collapsedAllDone ? 'تمت إعادة الطي' : 'طي الكل'}</span>
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3">
        <div className="min-w-0">
          <div className="text-xs font-bold text-[var(--app-text)]">
            إخفاء البطاقات الإحصائية في وضع الهاتف
          </div>
          <p className="mt-1 text-[10px] text-[var(--app-text-muted)]">
            يخفي بطاقات الإحصائيات غير المطوية على الهاتف لتخفيف الازدحام. الأقسام التي تفتحها يدوياً
            بزر «إظهار» تبقى ظاهرة.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={hideOnPhone}
          aria-label="إخفاء البطاقات الإحصائية في وضع الهاتف"
          onClick={() => {
            setHideOnPhone(!hideOnPhone);
          }}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
            hideOnPhone ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-600'
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
              hideOnPhone ? 'right-0.5' : 'right-[1.375rem]'
            }`}
          />
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3">
        <div className="min-w-0">
          <div className="text-xs font-bold text-[var(--app-text)]">
            إخفاء المكونات غير الضرورية في وضع الهاتف
          </div>
          <p className="mt-1 text-[10px] text-[var(--app-text-muted)]">
            يخفي أزرار تكبير وتصغير الجداول والأدوات الثانوية على الهاتف. لا يؤثر على الحاسوب ولا على
            البيانات.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={declutter}
          aria-label="إخفاء المكونات غير الضرورية في وضع الهاتف"
          onClick={() => {
            setDeclutter(!declutter);
          }}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
            declutter ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-600'
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
              declutter ? 'right-0.5' : 'right-[1.375rem]'
            }`}
          />
        </button>
      </div>
      <p className="text-[10px] text-[var(--app-text-muted)]">
        الحالة الحالية: {hideOnPhone ? 'مخفية على الهاتف' : 'ظاهرة في كل الصفحات'}
      </p>
    </div>
  );
};

export default StatCardsSettings;
