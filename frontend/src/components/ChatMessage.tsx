/** 消息卡片：回答正文、检索过程与引用列表。 */

import { memo } from "react";
import { Check, Copy, Sparkles, Trash2 } from "lucide-react";
import type { Message } from "../api/types";
import { useCopyState } from "../lib/clipboard";
import { formatMessageTime } from "../lib/dateTime";
import { CitationList } from "./CitationList";
import { MarkdownAnswer } from "./MarkdownAnswer";
import { RetrievalTrace } from "./RetrievalTrace";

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
        {copyState === "done" ? (
          <Check aria-hidden="true" strokeWidth={1.9} className="size-4" />
        ) : (
          <Copy aria-hidden="true" strokeWidth={1.7} className="size-4" />
        )}
      </button>
      {onDelete ? (
        <button
          type="button"
          onClick={() => onDelete(message)}
          aria-label="删除"
          data-tip="删除"
          className={ACTION_BUTTON}
        >
          <Trash2 aria-hidden="true" strokeWidth={1.7} className="size-4" />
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
        <div className="max-w-[88%] rounded-2xl rounded-br-md border border-bubble-border/70 bg-bubble/90 px-4 py-3 text-sm leading-7 text-bubble-text shadow-[0_18px_36px_-28px_rgb(var(--bubble-border))] selection:bg-bubble-text selection:text-bubble sm:max-w-[76%]">
          <p className="whitespace-pre-wrap break-words text-pretty">{message.content}</p>
        </div>
        {!streaming && (
          <div className="flex items-center gap-1 text-xs text-ink-mute opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 max-sm:opacity-100">
            <time className="mr-1 font-mono tabular-nums" dateTime={message.created_at}>
              {formatMessageTime(message.created_at)}
            </time>
            {actions}
          </div>
        )}
      </div>
    );
  }

  return (
    <article className="group relative animate-rise pl-3 text-pretty sm:pl-4">
      {/* 左侧渐变引导线：把回答框成一段「可溯源的报告」，流式输出时带流光。 */}
      <span
        aria-hidden="true"
        className={`assistant-guide pointer-events-none absolute bottom-1 left-0 top-1 w-[2px] overflow-hidden rounded-full ${
          streaming ? "assistant-guide-live" : ""
        }`}
      />

      <header className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="flex size-7 items-center justify-center rounded-lg bg-accent text-white shadow-[0_10px_22px_-16px_rgb(var(--accent)/0.9)] ring-1 ring-inset ring-white/20"
        >
          <Sparkles strokeWidth={1.7} className="size-4" />
        </span>
        <span className="text-sm font-semibold text-ink">知识助手</span>
        <span className="lab-badge hidden uppercase tracking-[0.12em] sm:inline-flex">
          Grounded
        </span>
        <time
          dateTime={message.created_at}
          className="font-mono text-ui-xs tabular-nums text-ink-mute"
        >
          {formatMessageTime(message.created_at)}
        </time>
      </header>

      <div className="mt-2 space-y-3">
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
          <p className="flex items-start gap-2 rounded-lg border border-ochre/30 bg-ochre-wash px-3 py-2 text-sm leading-relaxed text-ochre">
            <span
              aria-hidden="true"
              className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ochre"
            />
            本次回答未找到足够的资料依据。
          </p>
        )}

        {message.status === "failed" && (
          <p className="flex items-start gap-2 rounded-lg border border-vermilion/30 bg-vermilion-wash px-3 py-2 text-sm leading-relaxed text-vermilion">
            <span
              aria-hidden="true"
              className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-vermilion"
            />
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
