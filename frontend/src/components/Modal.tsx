/** 弹窗外壳：portal、焦点锁定、Esc 关闭，且不响应蒙层点击。 */

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "../app/useFocusTrap";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  role?: "dialog" | "alertdialog";
  /** 标题/描述元素的 id，供读屏关联。 */
  labelledBy?: string;
  describedBy?: string;
  /** 打开后要聚焦的元素；危险操作请指向「取消」。 */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** 关闭后把焦点还回的元素（通常是触发按钮）。 */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  width?: "sm" | "md";
  children: ReactNode;
}

const WIDTH: Record<NonNullable<ModalProps["width"]>, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
};

/**
 * 统一弹窗行为：
 * - 蒙层只是视觉遮罩，点击不会关闭（避免误触丢掉正在填的内容）；
 * - 关闭只走显式的「取消 / 关闭」按钮或 Esc；
 * - 打开期间焦点锁在面板内。
 */
export function Modal({
  open,
  onClose,
  role = "dialog",
  labelledBy,
  describedBy,
  initialFocusRef,
  restoreFocusRef,
  width = "sm",
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useFocusTrap(panelRef, open, restoreFocusRef);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => initialFocusRef?.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, initialFocusRef]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center">
      {/* 不绑定点击事件：弹窗不因点到蒙层而关闭。 */}
      <div
        aria-hidden="true"
        className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[2px]"
      />
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={`glass-panel relative w-full ${WIDTH[width]} animate-rise p-5`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
