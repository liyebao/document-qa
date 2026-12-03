/** 消息卡片：回答正文、检索过程与引用列表。 */

import { memo } from "react";
import type { Message } from "../api/types";
import { useCopyState } from "../lib/clipboard";
import { CitationList } from "./CitationList";
import { MarkdownAnswer } from "./MarkdownAnswer";
import { RetrievalTrace } from "./RetrievalTrace";

function formatMessageTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const time = date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}

function CopyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="size-4"
    >
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="size-4"
    >
      <path d="m5 12.5 4.2 4.2L19 6.8" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="size-4"
    >
      <path d="M4 7h16" />
      <path d="M10 4h4a1 1 0 0 1 1 1v2H9V5a1 1 0 0 1 1-1z" />
      <path d="M6.5 7 7.4 19a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7" />
      <path d="M10.2 11v5.4M13.8 11v5.4" />
    </svg>
  );
}

const ACTION_BUTTON =
  "icon-tip inline-flex size-7 items-center justify-center rounded-md text-ink-mute transition hover:bg-paper-deep hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";

function ChatMessageBase({
  message,
  streaming = false,
  onDelete,
}: {
  message: Message;
  streaming?: boolean;
  onDelete?: (message: Message) => void;
}) {
  const isUser = message.role === "user";
  const { copyState, copy } = useCopyState();
  const copyTip =
    copyState === "done" ? "已复制" : copyState === "error" ? "复制失败" : "复制";

  const actions = (
    <>
      <button
        type="button"
        onClick={() => void copy(message.content)}
        aria-label={copyTip}
        data-tip={copyTip}
        className={`${ACTION_BUTTON} ${
          copyState === "done"
            ? "text-jade"
            : copyState === "error"
              ? "text-vermilion"
              : ""
        }`}
      >
        {copyState === "done" ? <CheckIcon /> : <CopyIcon />}
      </button>
      {onDelete ? (
        <button
          type="button"
          onClick={() => onDelete(message)}
          aria-label="删除"
          data-tip="删除"
          className={ACTION_BUTTON}
        >
          <TrashIcon />
        </button>
      ) : null}
      <span className="sr-only" aria-live="polite">
        {copyTip}
      </span>
    </>
  );

  if (isUser) {
    return (
      <div className="group flex animate-rise flex-col items-end gap-1.5">
        <div className="max-w-[88%] rounded-2xl rounded-br-md border border-bubble-border/70 bg-bubble px-4 py-3 text-sm leading-7 text-bubble-text shadow-[0_14px_30px_-24px_rgb(var(--bubble-border))] selection:bg-bubble-text selection:text-bubble sm:max-w-[76%]">
          <p className="whitespace-pre-wrap break-words text-pretty">{message.content}</p>
        </div>
        {!streaming && (
          <div className="flex items-center gap-1 text-xs text-ink-mute opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 max-sm:opacity-100">
            <time className="mr-1" dateTime={message.created_at}>
              {formatMessageTime(message.created_at)}
            </time>
            {actions}
          </div>
        )}
      </div>
    );
  }

  return (
    <article className="group animate-rise text-pretty">
      <header className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="flex size-7 items-center justify-center rounded-lg bg-accent text-white"
        >
          <svg viewBox="0 0 24 24" fill="none" className="size-4">
            <path
              d="m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="text-sm font-semibold text-ink">知识助手</span>
        <span className="hidden rounded-md border border-ink-line px-1.5 py-0.5 font-mono text-[0.5625rem] uppercase tracking-wider text-ink-mute sm:inline">
          Grounded
        </span>
        <time dateTime={message.created_at} className="text-xs text-ink-mute">
          {formatMessageTime(message.created_at)}
        </time>
      </header>

      <div className="mt-2.5 space-y-3">
        {message.retrieval_trace ? (
          <RetrievalTrace trace={message.retrieval_trace} />
        ) : null}
        {streaming ? (
          // 流式阶段只渲染纯文本：既避免半截 Markdown 标记裸露，也避免每个 delta 全量重解析。
          <p className="whitespace-pre-wrap break-words text-sm leading-7 text-ink sm:text-ui-base">
            {message.content}
          </p>
        ) : (
          <div className="break-words text-sm leading-7 text-ink sm:text-ui-base">
            <MarkdownAnswer content={message.content} citations={message.citations} />
          </div>
        )}

        {message.status === "insufficient" && (
          <p className="border-l-2 border-ochre bg-ochre-wash px-3.5 py-2.5 text-sm leading-relaxed text-ochre">
            本次回答未找到足够的资料依据。
          </p>
        )}

        {message.status === "failed" && (
          <p className="border-l-2 border-vermilion bg-vermilion-wash px-3.5 py-2.5 text-sm leading-relaxed text-vermilion">
            本次回答生成失败，可以稍后重新提问。
          </p>
        )}

        <CitationList citations={message.citations} />
      </div>

      {!streaming && (
        <div className="mt-1 flex justify-end gap-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 max-sm:opacity-100">
          {actions}
        </div>
      )}
    </article>
  );
}

// 历史消息的 message 引用稳定，memo 可避免每个流式 delta 触发整段历史重渲染。
export const ChatMessage = memo(ChatMessageBase);
