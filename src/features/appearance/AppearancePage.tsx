import React, { useState, useMemo } from 'react';
import {
  Palette,
  Crown,
  Droplets,
  Type,
  Wand2,
  Save,
  RotateCcw,
  Sparkles,
  Filter,
  PanelLeft,
  LayoutTemplate,
  Monitor,
} from 'lucide-react';
import { useThemeStore } from '../../lib/themeStore';
import type { UiLayout } from '../../lib/themeStore';
import { THEME_PRESETS } from './constants';
import ThemePresetCard from './components/ThemePresetCard';
import ModeSelector from './components/ModeSelector';
import type { AppearanceTab, ThemeMode } from './types';
import { useFeedbackStore } from '../feedback/store';
import MicroHeader from '../../ui/base/MicroHeader';
import ColorCustomizer from './components/ColorCustomizer';
import FontSelector from './components/FontSelector';
import EffectsCustomizer from './components/EffectsCustomizer';
import { cn } from '../../core/utils';

type ToneFilter = 'all' | 'light' | 'dark';

const LAYOUT_OPTIONS: Array<{
  id: UiLayout;
  label: string;
  hint: string;
  icon: typeof Palette;
}> = [
  { id: 'auto', label: 'تلقائي', hint: 'يتبع الثيم', icon: Sparkles },
  { id: 'modern', label: 'حديث', hint: 'شريط جانبي', icon: PanelLeft },
  { id: 'classic', label: 'كلاسيكي', hint: 'قوائم وشريط أوامر', icon: LayoutTemplate },
];

const AppearancePage: React.FC = () => {
  const {
    mode,
    setMode,
    activePresetId,
    setPreset,
    draftSettings,
    accentColor,
    font,
    radius,
    fontSize,
    shadowStrength,
    glassBlur,
    glassOpacity,
    uiLayout,
    setUiLayout,
    saveAppearanceSettings,
    revertAppearanceSettings,
  } = useThemeStore();

  const [activeTab, setActiveTab] = useState<AppearanceTab>('premium');
  const [toneFilter, setToneFilter] = useState<ToneFilter>('all');
  const { showToast } = useFeedbackStore();

  const hasUnsavedChanges = useMemo(
    () =>
      draftSettings.accentColor !== accentColor ||
      draftSettings.font !== font ||
      draftSettings.radius !== radius ||
      draftSettings.fontSize !== fontSize ||
      draftSettings.shadowStrength !== shadowStrength ||
      draftSettings.glassBlur !== glassBlur ||
      draftSettings.glassOpacity !== glassOpacity,
    [draftSettings, accentColor, font, radius, fontSize, shadowStrength, glassBlur, glassOpacity]
  );

  const handleSave = () => {
    saveAppearanceSettings();
    showToast('تم حفظ إعدادات المظهر بنجاح!', 'success');
  };

  const handleRevert = () => {
    revertAppearanceSettings();
    showToast('تم التراجع عن التغييرات غير المحفوظة', 'info');
  };

  const handlePresetSelect = (id: string) => {
    setPreset(id);
    showToast('تم تطبيق النمط المختار ✨', 'success');
  };

  const handleModeChange = (newMode: ThemeMode) => {
    setMode(newMode);
    const modeName = newMode === 'light' ? 'النهاري' : newMode === 'dark' ? 'الليلي' : 'التلقائي';
    showToast(`تم التبديل إلى الوضع ${modeName}`, 'info');
  };

  // فلترة الثيمات بناءً على الطابع (الكل / فاتح / داكن)
  const filteredPresets = useMemo(() => {
    if (toneFilter === 'light') return THEME_PRESETS.filter(p => !p.isDark);
    if (toneFilter === 'dark') return THEME_PRESETS.filter(p => p.isDark);
    return THEME_PRESETS;
  }, [toneFilter]);

  const TABS = [
    { id: 'premium', label: 'الأنماط الرسمية', icon: Crown },
    { id: 'colors', label: 'الألوان المخصصة', icon: Droplets },
    { id: 'fonts', label: 'الخطوط', icon: Type },
    { id: 'effects', label: 'التأثيرات', icon: Wand2 },
  ];

  const TONE_FILTERS: Array<{ id: ToneFilter; label: string; emoji: string }> = [
    { id: 'all', label: `الكل (${THEME_PRESETS.length})`, emoji: '🎨' },
    { id: 'light', label: 'فاتح', emoji: '☀️' },
    { id: 'dark', label: 'داكن', emoji: '🌙' },
  ];

  const renderContent = () => {
    switch (activeTab) {
      case 'premium':
        return (
          <div className="animate-in fade-in space-y-6 duration-500">
            {/* Clean Tone Filter Pills (الكل / فاتح / داكن) */}
            <div className="flex flex-wrap items-center gap-2">
              <Filter size={14} className="text-gray-400" />
              {TONE_FILTERS.map(item => (
                <button
                  key={item.id}
                  onClick={() => {
                    setToneFilter(item.id);
                  }}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-[10px] font-bold tracking-wide transition-all duration-300 md:px-4 md:py-2 md:text-xs',
                    toneFilter === item.id
                      ? 'border-blue-600 bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                      : 'border-gray-100 bg-[var(--app-surface)] text-gray-500 hover:border-blue-200 dark:border-slate-800 dark:text-slate-400 dark:hover:border-blue-800'
                  )}
                >
                  <span>{item.emoji}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            {/* Clean Unified Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
              {filteredPresets.map(preset => (
                <ThemePresetCard
                  key={preset.id}
                  preset={preset}
                  isActive={activePresetId === preset.id}
                  onSelect={handlePresetSelect}
                />
              ))}
            </div>

            {filteredPresets.length === 0 && (
              <div className="py-12 text-center">
                <span className="text-4xl">🎨</span>
                <p className="mt-3 text-sm font-bold text-gray-400 dark:text-slate-500">
                  لا توجد أنماط لهذا التصنيف في الوضع الحالي
                </p>
              </div>
            )}
          </div>
        );
      case 'colors':
        return <ColorCustomizer />;
      case 'fonts':
        return <FontSelector />;
      case 'effects':
        return <EffectsCustomizer />;
      default:
        return null;
    }
  };

  return (
    <div className="flex h-full flex-col bg-gray-50 dark:bg-slate-950">
      <MicroHeader
        title="تخصيص هوية النظام"
        icon={Palette}
        iconColor="text-blue-500"
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={id => {
          setActiveTab(id as AppearanceTab);
        }}
      />

      <div className="custom-scrollbar flex-1 overflow-y-auto p-4 pb-24 md:p-6">
        <div className="mx-auto max-w-none space-y-6 md:space-y-8">
          <div className="rounded-2xl border-2 border-gray-100 bg-[var(--app-surface)] p-4 shadow-sm dark:border-slate-800 md:rounded-[2.5rem] md:p-6">
            <div className="mb-3 flex items-center gap-2 px-1 md:mb-4">
              <span className="h-4 w-1.5 rounded-full bg-blue-600"></span>
              <h3 className="text-[11px] font-bold uppercase tracking-widest text-gray-400 md:text-sm">
                نمط العرض الافتراضي
              </h3>
            </div>
            <ModeSelector activeMode={mode} onChange={handleModeChange} />
          </div>

          <div className="rounded-2xl border-2 border-gray-100 bg-[var(--app-surface)] p-4 shadow-sm dark:border-slate-800 md:rounded-[2.5rem] md:p-6">
            <div className="mb-3 flex items-center gap-2 px-1 md:mb-4">
              <span className="h-4 w-1.5 rounded-full bg-amber-500"></span>
              <h3 className="text-[11px] font-bold text-gray-400 md:text-sm">شكل الواجهة</h3>
            </div>
            <div role="radiogroup" aria-label="شكل الواجهة" className="grid grid-cols-3 gap-2">
              {LAYOUT_OPTIONS.map(option => {
                const Icon = option.icon;
                const isActive = uiLayout === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    onClick={() => {
                      setUiLayout(option.id);
                    }}
                    className={cn(
                      'flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-2.5 transition-all active:scale-95',
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                        : 'border-gray-100 text-[var(--app-text-secondary)] hover:border-gray-200 dark:border-slate-800'
                    )}
                  >
                    <Icon size={16} />
                    <span className="text-[11px] font-bold">{option.label}</span>
                    <span className="text-[10px] font-semibold opacity-70">{option.hint}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 flex items-center gap-1.5 px-1 text-[10px] font-semibold text-[var(--app-text-secondary)]">
              <Monitor size={11} className="shrink-0" />
              الشكل الكلاسيكي يُطبَّق على الشاشات العريضة (1024px فأعلى)؛ ما دونها يبقى على الشكل الحديث.
            </p>
          </div>

          {renderContent()}
        </div>
      </div>

      {/* Unsaved Changes Bar */}
      <div
        className={cn(
          'fixed bottom-0 left-0 right-0 z-50 px-4 transition-transform duration-500',
          hasUnsavedChanges ? 'translate-y-[-1.5rem]' : 'translate-y-full'
        )}
      >
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-slate-950/95 p-3 shadow-2xl ring-1 ring-blue-500/20 backdrop-blur-2xl md:rounded-[2.5rem] md:p-4">
            <div className="flex items-center gap-3 pr-2">
              <div className="h-2 w-2 animate-pulse rounded-full bg-amber-500"></div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-white md:text-xs">
                تعديلات غير محفوظة
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleRevert}
                className="flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2 text-[10px] font-bold uppercase tracking-tighter text-white transition-all hover:bg-white/10 md:rounded-2xl md:px-5 md:py-2.5"
              >
                <RotateCcw size={14} /> تراجع
              </button>
              <button
                onClick={handleSave}
                className="flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2 text-[10px] font-bold uppercase tracking-tighter text-white shadow-lg shadow-blue-500/20 transition-all hover:bg-blue-700 md:rounded-2xl md:px-8 md:py-2.5"
              >
                <Save size={14} /> حفظ الإعدادات
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppearancePage;
