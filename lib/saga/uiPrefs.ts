import { Locale } from './i18n';

export const SHARED_LOCALE_STORAGE_KEY = 'seata_saga_locale';
export const SHARED_DARK_MODE_STORAGE_KEY = 'seata_saga_dark_mode';
export const CANVAS_LOCKED_STORAGE_KEY = 'seata_saga_canvas_locked';

export type DesignerLaunchView = 'canvas' | 'split' | 'json' | 'simulate' | 'project-simulate';

const VALID_LAUNCH_VIEWS: ReadonlySet<string> = new Set([
  'canvas',
  'split',
  'json',
  'simulate',
  'project-simulate',
]);

export function readStoredLocale(): Locale | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SHARED_LOCALE_STORAGE_KEY);
    if (raw === 'zh-TW' || raw === 'en') return raw;
    return null;
  } catch {
    return null;
  }
}

export function writeStoredLocale(locale: Locale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHARED_LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage failures in restricted sandboxes
  }
}

export function readStoredDarkMode(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SHARED_DARK_MODE_STORAGE_KEY);
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export function writeStoredDarkMode(darkMode: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      SHARED_DARK_MODE_STORAGE_KEY,
      darkMode ? '1' : '0'
    );
  } catch {
    // Ignore storage failures in restricted sandboxes
  }
}

export function parseCanvasLockedValue(raw: string | null): boolean | null {
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return null;
}

export function readStoredCanvasLocked(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseCanvasLockedValue(
      window.localStorage.getItem(CANVAS_LOCKED_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export function writeStoredCanvasLocked(locked: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CANVAS_LOCKED_STORAGE_KEY,
      locked ? '1' : '0'
    );
  } catch {
    // Ignore storage failures in restricted sandboxes
  }
}

export interface DesignerLaunchParams {
  templateId?: string;
  view?: DesignerLaunchView;
}

/**
 * Parses safe `?template=...&view=...` query parameters so `/docs` "Try in Designer"
 * buttons can launch specific templates and workspace views cleanly.
 */
export function parseDesignerLaunchParams(
  search: string,
  allowedTemplateIds: ReadonlySet<string>
): DesignerLaunchParams {
  if (!search) return {};
  try {
    const params = new URLSearchParams(search);
    const rawTemplate = params.get('template')?.trim() ?? '';
    const rawView = params.get('view')?.trim() ?? '';

    const result: DesignerLaunchParams = {};
    if (rawTemplate && allowedTemplateIds.has(rawTemplate)) {
      result.templateId = rawTemplate;
    }
    if (rawView && VALID_LAUNCH_VIEWS.has(rawView)) {
      result.view = rawView as DesignerLaunchView;
    }
    return result;
  } catch {
    return {};
  }
}
