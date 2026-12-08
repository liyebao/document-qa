/** 就近轻量确认：贴着触发按钮弹出，不打断列表浏览。 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

interface PopconfirmProps {
  open: boolean;
  anchor: HTMLElement | null;
  title: string;
  description?: ReactNode;
  /** 确认按钮的具体动作名，例如「移到回收站」。 */
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  pending?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

const WIDTH = 288;
const MARGIN = 8;
/** 估算高度只用于判断上方还是下方更放得下，取一个偏大的值避免被裁。 */
const ESTIMATED_HEIGHT = 176;

export function Popconfirm({
  open,
  anchor,
  title,
  description,
  confirmLabel,
  cancelLabel = "取消",
  tone = "danger",
  pending = false,
  error = null,
  onConfirm,
  onClose,
}: PopconfirmProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  // 父组件每次渲染都会给出新的 onClose，用 ref 存住，监听只跟 open/anchor 绑定。
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const measure = useCallback(() => {
    if (!anchor || !anchor.isConnected) {
      return null;
    }
    const rect = anchor.getBoundingClientRect();
    const left = Math.min(
      Math.max(MARGIN, rect.right - WIDTH),
      Math.max(MARGIN, window.innerWidth - WIDTH - MARGIN),
    );
    const below = rect.bottom + 6;
    const above = rect.top - ESTIMATED_HEIGHT - 6;
    const top =
      below + ESTIMATED_HEIGHT > window.innerHeight && above > MARGIN ? above : below;
    return { top, left };
  }, [anchor]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    setPosition(measure());
  }, [open, measure]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchor?.contains(target)) {
        return;
      }
      onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    // 滚动/缩放后跟着锚点重新定位；锚点已经不在页面上才收起。
    const onViewportChange = () => {
      const next = measure();
      if (!next) {
        onCloseRef.current();
        return;
      }
      setPosition(next);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, anchor, measure]);

  if (!open || !position) {
    return null;
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-labelledby={titleId}
      style={{ top: position.top, left: position.left, width: WIDTH }}
      className="fixed z-[62] animate-rise rounded-xl border border-ink-line/80 bg-paper-card/95 p-3 shadow-glass backdrop-blur-xl"
    >
      <p id={titleId} className="text-sm font-semibold leading-5 text-ink">
        {title}
      </p>
      {description ? (
        <p className="mt-1 text-xs leading-5 text-ink-mute">{description}</p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-md bg-vermilion-wash px-2 py-1.5 text-xs leading-5 text-vermilion"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          ref={cancelRef}
          onClick={onClose}
          disabled={pending}
          className="rounded-lg px-2 py-1.5 text-xs font-medium text-ink-soft transition hover:bg-paper-deep hover:text-ink disabled:opacity-60"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
            tone === "danger"
              ? "bg-vermilion text-white hover:bg-vermilion-dark"
              : "bg-accent text-white hover:bg-accent-dark"
          }`}
        >
          {pending ? "处理中…" : confirmLabel}
        </button>
      </div>
    </div>,
    document.body,
  );
}
