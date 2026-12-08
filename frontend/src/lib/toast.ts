/** 全局轻量提示（Toast）：操作结果反馈与「撤销」入口。 */

export type ToastTone = "success" | "error" | "info";

export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
  /** 动作成功后回显的短提示；失败提示由提示条统一处理。 */
  doneMessage?: string;
}

export interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
  description?: string;
  action?: ToastAction;
}

/** 默认展示时长：足够读完一句话并点到「撤销」，又不至于长期占屏。 */
export const TOAST_DURATION_MS = 6500;

const listeners = new Set<() => void>();
let items: ToastItem[] = [];
let seq = 0;
const timers = new Map<number, number>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToasts(): ToastItem[] {
  return items;
}

export function dismissToast(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timers.delete(id);
  }
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) {
    return;
  }
  items = next;
  emit();
}

/** 最多同时展示 3 条：新的挤掉最旧的一条，避免提示条盖住页面内容。 */
const MAX_TOASTS = 3;

export function showToast(input: {
  message: string;
  description?: string;
  tone?: ToastTone;
  action?: ToastAction;
  duration?: number;
}): number {
  const id = ++seq;
  const item: ToastItem = {
    id,
    tone: input.tone ?? "success",
    message: input.message,
    description: input.description,
    action: input.action,
  };
  const overflow = items.length + 1 - MAX_TOASTS;
  items = [...items.slice(Math.max(0, overflow)), item];
  emit();

  timers.set(
    id,
    window.setTimeout(() => dismissToast(id), input.duration ?? TOAST_DURATION_MS),
  );
  return id;
}

/**
 * 可撤销操作的统一反馈：先执行操作，再给一条带「撤销」的提示。
 * 撤销结果（成功/失败）由 ToastHost 统一回显，调用方只负责发请求。
 */
export function showUndoToast(input: {
  message: string;
  description?: string;
  undo: () => void | Promise<void>;
}): void {
  showToast({
    message: input.message,
    description: input.description,
    tone: "info",
    action: {
      label: "撤销",
      run: input.undo,
      doneMessage: "已撤销",
    },
  });
}

/** 测试或退出登录时清空所有提示，避免跨用例残留。 */
export function clearToasts(): void {
  for (const timer of timers.values()) {
    window.clearTimeout(timer);
  }
  timers.clear();
  items = [];
  emit();
}
