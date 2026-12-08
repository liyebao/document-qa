/** 破坏性操作的确认弹窗：不可逆动作才用，按钮文案必须写清具体动作。 */

import { useId, useRef, type ReactNode, type RefObject } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { Modal } from "./Modal";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  /** 确认按钮的具体动作名，例如「彻底删除这 2 项」。不要写「确定 / 是」。 */
  confirmLabel: string;
  pendingLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  pending?: boolean;
  error?: string | null;
  /** 额外说明：受影响的条目列表、影响范围等。 */
  details?: ReactNode;
  onConfirm: () => void;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = "取消",
  tone = "danger",
  pending = false,
  error = null,
  details,
  onConfirm,
  onClose,
  restoreFocusRef,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const Icon = tone === "danger" ? Trash2 : AlertTriangle;
  const iconClass =
    tone === "danger" ? "bg-vermilion-wash text-vermilion" : "bg-ochre-wash text-ochre";
  const errorClass =
    tone === "danger" ? "bg-vermilion-wash text-vermilion" : "bg-ochre-wash text-ochre";

  return (
    <Modal
      open={open}
      // 请求还在跑时不响应 Esc/取消，避免弹窗关了结果却写进列表。
      onClose={pending ? () => undefined : onClose}
      role="alertdialog"
      labelledBy={titleId}
      describedBy={descriptionId}
      // 危险操作默认聚焦「取消」，回车不会顺手执行删除。
      initialFocusRef={cancelRef}
      restoreFocusRef={restoreFocusRef}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconClass}`}
        >
          <Icon className="h-5 w-5" strokeWidth={1.7} />
        </span>
        <div className="min-w-0">
          <h2
            id={titleId}
            className="font-display text-lg font-semibold tracking-tight text-ink"
          >
            {title}
          </h2>
          <p id={descriptionId} className="mt-1.5 text-sm leading-6 text-ink-soft">
            {description}
          </p>
        </div>
      </div>

      {details ? (
        <div className="mt-4 rounded-xl border border-ink-line/70 bg-paper-sunken/70 px-3 py-2 text-xs leading-5 text-ink-soft">
          {details}
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className={`mt-3 rounded-lg px-3 py-2 text-xs leading-5 ${errorClass}`}
        >
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          ref={cancelRef}
          className="btn btn-ghost"
          onClick={onClose}
          disabled={pending}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          className={
            tone === "danger"
              ? "btn-danger disabled:bg-paper-deep disabled:text-ink-mute disabled:shadow-none"
              : "btn-primary"
          }
        >
          {pending ? (pendingLabel ?? "处理中…") : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
