/** 侧边栏宽度与折叠状态的本地存储。 */

export const SIDEBAR_WIDTH_STORAGE_KEY = "kb:sidebar-width";
export const DEFAULT_SIDEBAR_WIDTH = 272;
export const MIN_SIDEBAR_WIDTH = 232;
export const MAX_SIDEBAR_WIDTH = 420;
const MAIN_CONTENT_MIN_WIDTH = 480;

export function getSidebarMaxWidth(viewportWidth: number): number {
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_SIDEBAR_WIDTH, viewportWidth - MAIN_CONTENT_MIN_WIDTH),
  );
}

export function clampSidebarWidth(width: number, viewportWidth: number): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_SIDEBAR_WIDTH;
  }
  return Math.round(
    Math.min(getSidebarMaxWidth(viewportWidth), Math.max(MIN_SIDEBAR_WIDTH, width)),
  );
}

export function readSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    return raw
      ? clampSidebarWidth(Number(raw), window.innerWidth)
      : DEFAULT_SIDEBAR_WIDTH;
  } catch {
    return DEFAULT_SIDEBAR_WIDTH;
  }
}

export function saveSidebarWidth(width: number): void {
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
  } catch {
    // 隐私模式下无法持久化，本次拖动仍然有效。
  }
}
