/** 会话重命名对话框。 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "../api/client";
import { renameConversation } from "../api/conversations";
import { Modal } from "../components/Modal";

export interface ConversationTarget {
  id: string;
  title: string;
}

interface RenameDialogProps {
  target: ConversationTarget | null;
  onClose: () => void;
  onSaved: (title: string) => void;
}

/**
 * 重命名只改标题、不动消息，属于低风险编辑：
 * 用普通弹窗承载表单，按钮写明「保存标题」。
 */
export function RenameDialog({ target, onClose, onSaved }: RenameDialogProps) {
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = target !== null;

  useEffect(() => {
    if (!target) {
      return;
    }
    setTitle(target.title);
    setError(null);
    setPending(false);
    // 打开时直接选中原标题，改名通常就是整句替换。
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [target]);

  if (!target) {
    return null;
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next = title.trim();
    if (!next || pending) {
      return;
    }
    setPending(true);
    setError(null);
    renameConversation(target.id, next)
      .then(() => {
        onSaved(next);
      })
      .catch((err: unknown) => {
        setError(errorMessage(err));
      })
      .finally(() => {
        setPending(false);
      });
  };

  return (
    <Modal open={open} onClose={onClose} labelledBy="rename-conversation-title">
      <h2
        id="rename-conversation-title"
        className="font-display text-lg font-semibold tracking-tight text-ink"
      >
        重命名对话
      </h2>
      <p className="mt-1 text-xs text-ink-soft">只改标题，不影响已保存的消息。</p>
      <form onSubmit={handleSubmit} className="mt-4">
        <label htmlFor="rename-conversation-input" className="sr-only">
          对话标题
        </label>
        <input
          id="rename-conversation-input"
          ref={inputRef}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={120}
          className="field w-full"
          placeholder="给这段对话起个名字"
        />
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
            type="submit"
            className="btn btn-primary"
            disabled={pending || title.trim().length === 0}
          >
            {pending ? "保存中…" : "保存标题"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
