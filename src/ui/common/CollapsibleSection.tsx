import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, ChevronDown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/core/utils';

const STORAGE_PREFIX = 'alndari:collapsible:';
export const COLLAPSE_ALL_EVENT = 'alndari:collapse-all';

function readInitialOpen(storageKey: string, defaultOpen: boolean): boolean {
  try {
    if (typeof window === 'undefined') return defaultOpen;
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
    if (raw === '1') return true;
    if (raw === '0') return false;
    return defaultOpen;
  } catch {
    return defaultOpen;
  }
}

function writeOpenState(storageKey: string, isOpen: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, isOpen ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function collapseAllSections(): void {
  try {
    if (typeof window === 'undefined') return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(k => window.localStorage.removeItem(k));
    window.dispatchEvent(new CustomEvent(COLLAPSE_ALL_EVENT));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function useCollapsibleState(
  storageKey: string,
  defaultOpen = false
): [boolean, () => void] {
  const [isOpen, setIsOpen] = useState<boolean>(() => readInitialOpen(storageKey, defaultOpen));

  useEffect(() => {
    const handleCollapseAll = (): void => {
      setIsOpen(false);
    };
    window.addEventListener(COLLAPSE_ALL_EVENT, handleCollapseAll);
    return () => {
      window.removeEventListener(COLLAPSE_ALL_EVENT, handleCollapseAll);
    };
  }, []);

  const toggle = useCallback(() => {
    setIsOpen(prev => {
      const next = !prev;
      writeOpenState(storageKey, next);
      return next;
    });
  }, [storageKey]);

  return [isOpen, toggle];
}

export interface CollapsibleSectionProps {
  /** Unique key used to persist open/closed state in localStorage */
  storageKey: string;
  /** Short label shown on the compact toggle bar */
  title: string;
  /** Optional Lucide icon displayed next to the title */
  icon?: LucideIcon;
  /** Optional Tailwind color class for the icon */
  iconClassName?: string;
  /** Defaults to false so cards, stats, and charts stay hidden until opted in */
  defaultOpen?: boolean;
  /** Optional controlled open state (use with useCollapsibleState to gate parent queries) */
  isOpen?: boolean;
  /** Optional controlled toggle handler */
  onToggle?: () => void;
  /** Optional compact badge displayed next to the title */
  badge?: React.ReactNode;
  /** Optional extra controls rendered alongside the toggle button when open */
  headerExtras?: React.ReactNode;
  /** Outer container className */
  className?: string;
  /** Expanded content container className */
  contentClassName?: string;
  /** Content is only mounted while expanded (avoids unnecessary RPCs & chart renders) */
  children: React.ReactNode;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  storageKey,
  title,
  icon: Icon = BarChart3,
  iconClassName = 'text-blue-600 dark:text-blue-400',
  defaultOpen = false,
  isOpen: controlledOpen,
  onToggle: controlledToggle,
  badge,
  headerExtras,
  className,
  contentClassName,
  children,
}) => {
  const [internalOpen, internalToggle] = useCollapsibleState(storageKey, defaultOpen);
  const isOpen = controlledOpen ?? internalOpen;
  const toggle = controlledToggle ?? internalToggle;

  return (
    <section
      data-collapsible-section={storageKey}
      data-collapsible-open={isOpen ? 'true' : 'false'}
      className={cn('min-w-0', className)}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          className={cn(
            'group flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-right transition-all duration-150',
            isOpen
              ? 'border-blue-500/30 bg-blue-50/40 text-[var(--app-text)] dark:border-blue-400/30 dark:bg-blue-950/20'
              : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:border-blue-400/40 hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)]'
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Icon size={13} className={cn('shrink-0', iconClassName)} />
            <span className="truncate text-[11px] font-bold md:text-xs">{title}</span>
            {badge !== undefined && badge !== null ? (
              <span className="shrink-0">{badge}</span>
            ) : null}
          </span>

          <span className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-[var(--app-text-muted)] group-hover:text-[var(--app-text-secondary)] md:text-[11px]">
            <span>{isOpen ? 'إخفاء' : 'إظهار'}</span>
            <ChevronDown
              size={13}
              className={cn('transition-transform duration-150', isOpen && 'rotate-180')}
            />
          </span>
        </button>

        {isOpen && headerExtras ? (
          <div className="shrink-0">{headerExtras}</div>
        ) : null}
      </div>

      {isOpen ? (
        <div
          data-collapsible-content=""
          className={cn('mt-1.5 md:mt-2', contentClassName)}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
};

export default CollapsibleSection;
