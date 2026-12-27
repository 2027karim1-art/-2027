interface SidebarWidthOptions {
  breakpoint: string;
  isIPad: boolean;
  isTabletLandscape: boolean;
}

interface MainLayoutOffsetOptions extends SidebarWidthOptions {
  dir: 'rtl' | 'ltr';
  isCollapsed: boolean;
}

const isWideDesktop = (breakpoint: string) =>
  breakpoint === '3xl' || breakpoint === '4xl' || breakpoint === '5xl';

/**
 * هل يجب أن تكون القائمة الجانبية موسعة بشكل دائم؟
 * على الشاشات الكبيرة (1920px+)، القائمة تكون موسعة افتراضياً.
 */
export const shouldPersistExpandedSidebar = (breakpoint: string): boolean => {
  return isWideDesktop(breakpoint);
};

export const getTabletSidebarBehavior = ({
  isIPad,
  isTabletLandscape,
}: {
  isIPad: boolean;
  isTabletLandscape: boolean;
}): 'visible' | 'icons-only' => {
  // iPad in landscape → keep icons-only (user can toggle)
  if (isIPad && isTabletLandscape) return 'icons-only';
  // iPad in portrait → icons-only (screen too narrow)
  if (isIPad) return 'icons-only';
  return 'visible';
};

export const getCollapsedSidebarWidth = (
  _options: SidebarWidthOptions
): 'w-20' => 'w-20';

export const getExpandedSidebarWidth = ({
  breakpoint,
}: SidebarWidthOptions): 'w-64' | 'w-72' => {
  if (breakpoint === '4xl' || breakpoint === '5xl') return 'w-72';
  return 'w-64';
};

export const getMainLayoutOffsetClasses = ({
  breakpoint,
  dir,
  isCollapsed,
  isIPad,
  isTabletLandscape,
}: MainLayoutOffsetOptions) => {
  const collapsedOffsets = {
    'w-20': dir === 'rtl' ? 'md:mr-20' : 'md:ml-20',
  } as const;

  const expandedOffsets = {
    'w-64': dir === 'rtl' ? 'md:mr-64' : 'md:ml-64',
    'w-72': dir === 'rtl' ? 'md:mr-72' : 'md:ml-72',
  } as const;

  const sharedOptions = { breakpoint, isIPad, isTabletLandscape };

  if (isCollapsed) {
    return collapsedOffsets[getCollapsedSidebarWidth(sharedOptions)];
  }

  return expandedOffsets[getExpandedSidebarWidth(sharedOptions)];
};
