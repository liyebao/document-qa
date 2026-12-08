/** 检索范围（按文件筛选）选择器。 */

import { useEffect, useRef, useState } from "react";
import type { DocumentItem } from "../api/types";
import { HoverReveal } from "./HoverReveal";

interface Props {
  documents: DocumentItem[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

function ScopeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-3 w-3 shrink-0"
    >
      <path d="m12 4 8 4-8 4-8-4 8-4Z" />
      <path d="m4 12 8 4 8-4" />
      <path d="m4 16 8 4 8-4" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
        open ? "rotate-180" : ""
      }`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * 输入框旁的检索范围选择：不选表示整个资料集，选中后只检索这些文件。
 * 弹层向上展开，避免贴底输入区把面板挤出可视范围。
 */
export function ScopePicker({ documents, selectedIds, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const label = selectedIds.length === 0 ? "整个资料集" : `已选 ${selectedIds.length} 份`;

  function toggle(id: string, checked: boolean) {
    onChange(checked ? [...selectedIds, id] : selectedIds.filter((item) => item !== id));
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`检索范围：${label}`}
        title={`检索范围：${label}`}
        className={`inline-flex h-8 max-w-[9rem] items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition duration-200 ease-out sm:max-w-[12rem] ${
          open
            ? "border-accent/25 bg-accent/10 text-accent"
            : "border-ink-line/70 bg-paper-card/60 text-ink-soft hover:border-accent/30 hover:text-ink"
        }`}
      >
        <ScopeIcon />
        <span className="truncate">{label}</span>
        <ChevronIcon open={open} />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="检索范围"
          className="absolute bottom-full left-0 z-30 mb-2 w-[min(19rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-ink-line/80 bg-paper-card/95 p-1.5 shadow-glass backdrop-blur-xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-ink-line px-3 py-2">
            <div>
              <p className="text-sm font-semibold text-ink">检索范围</p>
              <p className="mt-0.5 text-ui-xs text-ink-mute">
                共 {documents.length} 份可检索文件
              </p>
            </div>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="shrink-0 text-xs font-medium text-accent transition hover:text-accent-dark"
              >
                恢复整个资料集
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {documents.length === 0 ? (
              <p className="px-3 py-5 text-center text-sm text-ink-mute">
                当前资料集还没有可检索的文件。
              </p>
            ) : (
              documents.map((document) => (
                <label
                  key={document.id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-ink-soft transition hover:bg-paper hover:text-ink"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(document.id)}
                    onChange={(event) => toggle(document.id, event.target.checked)}
                    className="checkbox"
                  />
                  <HoverReveal label={document.filename} className="truncate">
                    {document.filename}
                  </HoverReveal>
                  <span className="ml-auto shrink-0 text-ui-xs text-ink-mute">
                    {document.format}
                  </span>
                </label>
              ))
            )}
          </div>

          <p className="border-t border-ink-line px-3 py-2 text-ui-xs text-ink-mute">
            不勾选时检索整个资料集
          </p>
        </div>
      ) : null}
    </div>
  );
}
