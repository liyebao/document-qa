import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useScrollBoundary } from "../lib/useScrollBoundary";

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
  const selected = options.find((option) => option.value === value);
  useScrollBoundary(listRef, open);

  useEffect(() => {
    if (!open) {
      return;
    }
    const selectedOption = listRef.current?.querySelector<HTMLButtonElement>(
      '[aria-selected="true"]',
    );
    (selectedOption ?? listRef.current?.querySelector<HTMLButtonElement>("button"))?.focus({
      preventScroll: true,
    });

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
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
        className={`flex w-full items-center gap-3 border bg-paper-card px-3.5 text-left text-sm outline-none transition duration-200 ease-out disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? "min-h-9 rounded-lg py-1.5 text-xs" : "min-h-11 rounded-xl py-2.5"
        } ${
          open
            ? "border-accent/60 ring-4 ring-accent/10"
            : "border-ink-line hover:border-ink-mute/50 focus-visible:border-accent/60 focus-visible:ring-4 focus-visible:ring-accent/10"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${selected ? "font-medium text-ink" : "text-ink-mute"}`}>
            {selected?.label ?? placeholder}
          </span>
          {selected?.description ? (
            <span className="mt-0.5 block truncate text-[11px] text-ink-mute">
              {selected.description}
            </span>
          ) : null}
        </span>
        {selected?.badge ? (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${BADGE_TONES[selected.badgeTone ?? "muted"]}`}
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

      {open ? (
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          onKeyDown={handleListKeyDown}
          className={`absolute z-50 mt-2 max-h-72 origin-top overflow-y-auto overscroll-y-contain rounded-xl border border-ink-line bg-paper-card p-1.5 shadow-lift ${
            align === "right" ? "right-0 min-w-[10rem]" : "left-0 right-0"
          }`}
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
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition duration-150 focus-visible:bg-accent-wash ${
                  active ? "bg-accent-wash" : "hover:bg-paper"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[13px] ${active ? "font-semibold text-accent" : "text-ink"}`}>
                    {option.label}
                  </span>
                  {option.description ? (
                    <span className="mt-0.5 block truncate text-[11px] text-ink-mute">
                      {option.description}
                    </span>
                  ) : null}
                </span>
                {option.badge ? (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${BADGE_TONES[option.badgeTone ?? "muted"]}`}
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
        </div>
      ) : null}
    </div>
  );
}
