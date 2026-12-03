/** 悬停或聚焦时才显示内容的包装组件。 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const SHOW_DELAY_MS = 1000;
const GAP = 6;
const EDGE = 8;

interface Props {
  /** 悬停满 1 秒后展示的完整文本（通常是被截断的文件名）。 */
  label: string;
  children: ReactNode;
  className?: string;
}

interface Placement {
  left: number;
  maxWidth: number;
  below: number | null;
  above: number | null;
}

/**
 * 截断文本的完整内容提示：悬停 1 秒后出现在元素下方。
 * 用 fixed + portal 而不是 absolute，是因为调用点常位于 overflow-auto 的下拉面板里，
 * 绝对定位的提示会被面板裁掉。
 */
export function HoverReveal({ label, children, className }: Props) {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const hide = () => {
    clearTimer();
    setPlacement(null);
  };

  const show = () => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) {
        return;
      }
      const maxWidth = Math.min(360, window.innerWidth - EDGE * 2);
      const left = Math.min(
        Math.max(rect.left, EDGE),
        window.innerWidth - maxWidth - EDGE,
      );
      const roomBelow = window.innerHeight - rect.bottom;
      const below = roomBelow >= 48;
      setPlacement({
        left,
        maxWidth,
        below: below ? rect.bottom + GAP : null,
        above: below ? null : window.innerHeight - rect.top + GAP,
      });
    }, SHOW_DELAY_MS);
  };

  useEffect(() => clearTimer, []);

  return (
    <span
      ref={anchorRef}
      className={className}
      onMouseEnter={show}
      onMouseLeave={hide}
    >
      {children}
      {placement &&
        createPortal(
          <span
            role="tooltip"
            className="pointer-events-none fixed z-[65] whitespace-normal break-all rounded-lg bg-ink px-2.5 py-1.5 text-xs leading-5 text-paper shadow-lift"
            style={{
              left: placement.left,
              top: placement.below ?? undefined,
              bottom: placement.above ?? undefined,
              maxWidth: placement.maxWidth,
            }}
          >
            {label}
          </span>,
          document.body,
        )}
    </span>
  );
}
