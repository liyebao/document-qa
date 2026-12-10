import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  badgeTone?: "success" | "muted" | "accent";
}

interface SelectProps {
  id?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  compact?: boolean;
  align?: "left" | "right";
}

const BADGE_TONES = {
  success: "bg-jade-wash text-jade",
  muted: "bg-paper-deep text-ink-mute",
  accent: "bg-accent-wash text-accent",
};

/** 触发按钮与面板之间的间距，以及面板离视口边缘的最小留白。 */
const GAP = 8;
const MARGIN = 8;
/** 面板最高 18rem，再高就挡掉太多下面的内容。 */
const MAX_HEIGHT = 288;
/** 下方连这么多空间都不够时，才考虑向上展开。 */
const MIN_HEIGHT = 160;

interface Placement {
  left: number;
  width: number;
  maxHeight: number;
  /** 向下展开用 top，向上展开用 bottom，避免面板高度变化时贴着按钮漂移。 */
  top?: number;
  bottom?: number;
}

export function Select({
  id,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = "请选择",
  ariaLabel,
  compact = false,
  align = "left",
}: SelectProps) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const selected = options.find((option) => option.value === value);

  // 面板挂在 body 上：外层卡片的毛玻璃会建立层叠上下文，
  // 留在原地会被后面的卡片整块盖住。
  useEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const width = align === "right" ? Math.max(rect.width, 160) : rect.width;
    const left = Math.min(
      Math.max(MARGIN, align === "right" ? rect.right - width : rect.left),
      Math.max(MARGIN, window.innerWidth - width - MARGIN),
    );
    const below = window.innerHeight - rect.bottom - GAP - MARGIN;
    const above = rect.top - GAP - MARGIN;
    const openUp = below < MIN_HEIGHT && above > below;
    setPlacement({
      left,
      width,
      maxHeight: Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, openUp ? above : below)),
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + GAP }
        : { top: rect.bottom + GAP }),
    });
  }, [open, align]);

  // 面板要等定位算完才渲染，所以聚焦也要跟着 placement 走。
  useEffect(() => {
    if (!open || !placement) {
      return;
    }
    const selectedOption = listRef.current?.querySelector<HTMLButtonElement>(
      '[aria-selected="true"]',
    );
    (
      selectedOption ?? listRef.current?.querySelector<HTMLButtonElement>("button")
    )?.focus({
      preventScroll: true,
    });
  }, [open, placement]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    // 页面滚动或窗口缩放后触发按钮已经不在原处，直接收起比跟着漂移更稳；
    // 面板自身的滚动不算，否则选项一多就没法滚。
    const handleViewportChange = (event: Event) => {
      const target = event.target as Node | null;
      if (target && listRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [open]);

  function choose(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [],
    );
    if (items.length === 0) {
      return;
    }
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      items[(index + delta + items.length) % items.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className={`relative ${compact ? "" : "mt-2"}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleTriggerKeyDown}
        className={`flex w-full items-center gap-3 border bg-paper-card px-3 text-left text-sm outline-none transition duration-200 ease-out disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? "min-h-9 rounded-lg py-1.5 text-xs" : "min-h-11 rounded-xl py-2"
        } ${
          open
            ? "border-accent/60 ring-4 ring-accent/10"
            : "border-ink-line hover:border-ink-mute/50 focus-visible:border-accent/60 focus-visible:ring-4 focus-visible:ring-accent/10"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate ${selected ? "font-medium text-ink" : "text-ink-mute"}`}
          >
            {selected?.label ?? placeholder}
          </span>
          {selected?.description ? (
            <span className="mt-0.5 block truncate text-ui-xs text-ink-mute">
              {selected.description}
            </span>
          ) : null}
        </span>
        {selected?.badge ? (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-ui-2xs font-medium ${BADGE_TONES[selected.badgeTone ?? "muted"]}`}
          >
            {selected.badge}
          </span>
        ) : null}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-ink-mute transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && placement
        ? createPortal(
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              onKeyDown={handleListKeyDown}
              style={{
                left: placement.left,
                width: placement.width,
                maxHeight: placement.maxHeight,
                top: placement.top,
                bottom: placement.bottom,
              }}
              className="fixed z-[63] overflow-y-auto overscroll-y-contain rounded-xl border border-ink-line bg-paper-card p-1.5 shadow-lift"
            >
              {options.map((option) => {
                const active = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={active}
                    tabIndex={-1}
                    onClick={() => choose(option.value)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left outline-none transition duration-150 focus-visible:bg-accent-wash ${
                      active ? "bg-accent-wash" : "hover:bg-paper"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-ui-sm ${active ? "font-semibold text-accent" : "text-ink"}`}
                      >
                        {option.label}
                      </span>
                      {option.description ? (
                        <span className="mt-0.5 block truncate text-ui-xs text-ink-mute">
                          {option.description}
                        </span>
                      ) : null}
                    </span>
                    {option.badge ? (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-ui-2xs font-medium ${BADGE_TONES[option.badgeTone ?? "muted"]}`}
                      >
                        {option.badge}
                      </span>
                    ) : null}
                    {active ? (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-accent"
                      >
                        <path d="m5 12 4 4L19 6" />
                      </svg>
                    ) : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
