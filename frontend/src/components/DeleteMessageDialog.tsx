import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "../api/client";
import { deleteMessage } from "../api/conversations";
import type { Message } from "../api/types";
import { useFocusTrap } from "../app/useFocusTrap";

interface Props {
  conversationId: string;
  target: Message | null;
  /** 确认框里预览的问题原文；删回答时传它配对的问题。 */
  preview: string;
  onClose: () => void;
  onDeleted: (messageIds: string[]) => void;
}

function Overlay({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        aria-hidden="true"
      />
      <div className="relative w-full max-w-sm">{children}</div>
    </div>
  );
}

/** 删除一问一答前的确认框；问题正文只做两行预览，避免长提问撑爆弹窗。 */
export function DeleteMessageDialog({
  conversationId,
  target,
  preview,
  onClose,
  onDeleted,
}: Props) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const open = target !== null;

  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (target) {
      setPending(false);
      setError(null);
    }
  }, [target]);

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

  if (!target) {
    return null;
  }

  const handleDelete = () => {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    deleteMessage(conversationId, target.id)
      .then((result) => {
        onDeleted(result.deleted_message_ids);
      })
      .catch((err: unknown) => {
        setError(errorMessage(err));
      })
      .finally(() => {
        setPending(false);
      });
  };

  return createPortal(
    <Overlay>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="删除问答"
        className="surface relative w-full rounded-2xl p-5 animate-rise"
      >
        <h2 className="font-serif text-lg text-ink">删除这条问答？</h2>
        <p className="mt-2 text-sm leading-6 text-ink-soft">
          问题和对应的回答会一起删除，删除后不可恢复，也不会进入回收站。
        </p>
        <p className="mt-3 line-clamp-2 rounded-xl bg-paper-deep px-3 py-2 text-xs leading-5 text-ink-soft">
          {preview}
        </p>
        {error ? (
          <p role="alert" className="mt-2 text-xs text-vermilion">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={pending}
            className="btn bg-vermilion text-paper hover:bg-vermilion-dark"
          >
            {pending ? "删除中…" : "删除"}
          </button>
        </div>
      </div>
    </Overlay>,
    document.body,
  );
}
