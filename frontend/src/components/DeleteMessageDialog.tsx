/** 删除消息或会话的确认弹窗。 */

import { useEffect, useState } from "react";
import { errorMessage } from "../api/client";
import { deleteMessage } from "../api/conversations";
import type { Message } from "../api/types";
import { ConfirmDialog } from "./ConfirmDialog";

interface Props {
  conversationId: string;
  target: Message | null;
  /** 确认框里预览的问题原文；删回答时传它配对的问题。 */
  preview: string;
  onClose: () => void;
  onDeleted: (messageIds: string[]) => void;
}

/**
 * 删除一问一答不进回收站、无法恢复，属于不可逆操作：
 * 用 Modal 拦截，并明确写出要删的是「这条问答」。
 */
export function DeleteMessageDialog({
  conversationId,
  target,
  preview,
  onClose,
  onDeleted,
}: Props) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = target !== null;

  useEffect(() => {
    if (target) {
      setPending(false);
      setError(null);
    }
  }, [target]);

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

  return (
    <ConfirmDialog
      open={open}
      title="删除这条问答？"
      description="问题与对应回答会一起删除，且不会进入回收站，删除后无法恢复。"
      details={<p className="line-clamp-2 leading-5 text-ink-soft">{preview}</p>}
      confirmLabel="删除这条问答"
      pendingLabel="删除中…"
      pending={pending}
      error={error}
      onConfirm={handleDelete}
      onClose={onClose}
    />
  );
}
