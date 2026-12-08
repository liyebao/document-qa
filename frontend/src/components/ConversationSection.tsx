/** 资料集下的会话列表。 */

import { Link } from "react-router-dom";
import { ArrowRight, MessageSquarePlus, MessagesSquare, Trash } from "lucide-react";
import type { ConversationSummary } from "../api/types";
import { formatDateTime } from "../lib/dateTime";

interface Props {
  conversations: ConversationSummary[];
  onCreate: () => void;
  onDelete: (conversation: ConversationSummary, anchor: HTMLElement) => void;
}

export function ConversationSection({ conversations, onCreate, onDelete }: Props) {
  return (
    <section className="surface collection-section flex max-h-[min(72dvh,46rem)] min-h-0 flex-col p-6 sm:p-7">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-ink-line/70 pb-4">
        <div className="min-w-0">
          <p className="eyebrow">Conversations</p>
          <h2 className="mt-1.5 flex items-center gap-2 font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            问答会话
            <span className="font-mono text-xs font-medium tabular-nums text-ink-mute">
              {conversations.length}
            </span>
          </h2>
        </div>
        <button
          type="button"
          onClick={onCreate}
          className="btn-primary h-9 gap-1.5 px-3 text-xs"
        >
          <MessageSquarePlus
            strokeWidth={1.7}
            aria-hidden="true"
            className="h-3 w-3"
          />
          新建会话
          <ArrowRight strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
        </button>
      </div>

      {conversations.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-ink-line bg-paper/60 px-5 py-10 text-center">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-accent"
            aria-hidden="true"
          >
            <MessagesSquare strokeWidth={1.7} className="h-5 w-5" />
          </div>
          <p className="mt-4 text-sm font-semibold text-ink">开始第一次提问</p>
          <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-ink-soft">
            围绕当前资料创建会话，答案会附上可核对的原文引用。
          </p>
        </div>
      ) : (
        <div className="conversation-list mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
          <ul className="space-y-2">
            {conversations.map((conversation) => (
              <li
                key={conversation.id}
                className="group flex items-center gap-3 rounded-xl border border-ink-line/70 bg-paper-card/60 px-3 py-3 transition duration-200 hover:border-accent/40 hover:bg-paper-card/90 hover:shadow-card"
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"
                  aria-hidden="true"
                >
                  <MessagesSquare strokeWidth={1.7} className="h-4 w-4" />
                </span>
                <Link
                  to={`/conversations/${conversation.id}`}
                  className="min-w-0 flex-1"
                  title={conversation.title}
                >
                  <span className="block truncate text-sm font-medium text-ink transition group-hover:text-accent">
                    {conversation.title}
                  </span>
                  <span className="mt-0.5 block font-mono text-ui-xs tabular-nums text-ink-mute">
                    {formatDateTime(conversation.created_at)}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={(event) => onDelete(conversation, event.currentTarget)}
                  className="row-action shrink-0 whitespace-nowrap gap-1.5 hover:text-vermilion"
                >
                  <Trash strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
                  删除
                </button>
                <Link
                  to={`/conversations/${conversation.id}`}
                  aria-label="打开会话"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-paper-deep/60 text-ink-mute transition duration-200 group-hover:translate-x-0.5 group-hover:bg-accent-wash group-hover:text-accent"
                >
                  <ArrowRight strokeWidth={1.7} aria-hidden="true" className="h-4 w-4" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
