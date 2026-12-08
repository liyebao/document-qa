/** 全局提示条容器：操作结果反馈与撤销动作。 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Check, Info, X } from "lucide-react";
import { errorMessage } from "../api/client";
import {
  dismissToast,
  getToasts,
  showToast,
  subscribeToasts,
  type ToastItem,
  type ToastTone,
} from "../lib/toast";

const TONE_STYLE: Record<
  ToastTone,
  { icon: typeof Check; ring: string; iconClass: string }
> = {
  success: { icon: Check, ring: "bg-jade/15", iconClass: "text-jade" },
  error: {
    icon: AlertTriangle,
    ring: "bg-vermilion/15",
    iconClass: "text-vermilion",
  },
  info: { icon: Info, ring: "bg-accent/15", iconClass: "text-accent" },
};

/**
 * 挂在应用外壳上，不随路由卸载。
 * 提示条只做结果反馈，不拦截操作；需要拦截的破坏性操作走 Modal / Popconfirm。
 */
export function ToastHost() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const [busyId, setBusyId] = useState<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (items.length === 0) {
    return null;
  }

  async function runAction(item: ToastItem) {
    const action = item.action;
    if (!action || busyId !== null) {
      return;
    }
    setBusyId(item.id);
    try {
      await action.run();
      dismissToast(item.id);
      if (mountedRef.current && action.doneMessage) {
        showToast({ message: action.doneMessage, tone: "success", duration: 3000 });
      }
    } catch (err) {
      if (mountedRef.current) {
        showToast({
          message: "操作失败",
          description: errorMessage(err),
          tone: "error",
        });
      }
    } finally {
      if (mountedRef.current) {
        setBusyId(null);
      }
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-[68] flex flex-col items-center gap-2 px-3"
    >
      {items.map((item) => {
        const tone = TONE_STYLE[item.tone];
        const Icon = tone.icon;
        const busy = busyId === item.id;
        return (
          <div
            key={item.id}
            className="pointer-events-auto flex w-[min(26rem,calc(100vw-1.5rem))] animate-rise items-start gap-3 rounded-xl border border-ink-line/80 bg-paper-card/95 p-3 shadow-glass backdrop-blur-xl"
          >
            <span
              aria-hidden="true"
              className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg ${tone.ring}`}
            >
              <Icon className={`h-3 w-3 ${tone.iconClass}`} strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{item.message}</p>
              {item.description ? (
                <p className="mt-1 text-xs leading-5 text-ink-soft">{item.description}</p>
              ) : null}
            </div>
            {item.action ? (
              <button
                type="button"
                onClick={() => void runAction(item)}
                disabled={busy}
                className="shrink-0 rounded-lg border border-accent/25 bg-accent/10 px-2 py-1 text-xs font-semibold text-accent transition hover:border-accent/50 hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? "处理中…" : item.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => dismissToast(item.id)}
              className="-mr-1 -mt-1 flex size-7 shrink-0 items-center justify-center rounded-md text-ink-mute transition hover:bg-paper-deep hover:text-ink"
            >
              <X className="h-3 w-3" strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
