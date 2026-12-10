/** 回答状态提示条（失败、无依据）。 */

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { subscribeAnswerFinished, type AnswerFinishedDetail } from "../app/chatStreams";

const AUTO_DISMISS_MS = 6000;

/**
 * 后台回答结束的提醒：挂在布局层，和当前停在哪个页面无关。
 * 用户正看着对应会话时不打扰——答案已经在眼前了。
 */
export function AnswerToast() {
  const [detail, setDetail] = useState<AnswerFinishedDetail | null>(null);

  useEffect(
    () =>
      subscribeAnswerFinished((next) => {
        if (window.location.pathname === `/conversations/${next.conversationId}`) {
          return;
        }
        setDetail(next);
      }),
    [],
  );

  useEffect(() => {
    if (!detail) {
      return;
    }
    const timer = window.setTimeout(() => setDetail(null), AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [detail]);

  if (!detail) {
    return null;
  }

  const finished = detail.status === "done";

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 left-1/2 z-[65] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 animate-rise"
    >
      <div className="surface flex items-start gap-3 p-3 shadow-lift">
        <span
          aria-hidden="true"
          className={`mt-1.5 size-2 shrink-0 rounded-full ${finished ? "bg-jade" : "bg-vermilion"}`}
        />
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-sm font-semibold ${finished ? "text-ink" : "text-vermilion"}`}
          >
            「{detail.title}」{finished ? "回答已完成" : "回答失败"}
          </p>
          <Link
            to={`/conversations/${detail.conversationId}`}
            onClick={() => setDetail(null)}
            className="link-quiet mt-1 inline-block text-xs"
          >
            查看回答 ↗
          </Link>
        </div>
        <button
          type="button"
          aria-label="关闭提醒"
          onClick={() => setDetail(null)}
          className="row-action -mr-1 -mt-1 size-7 justify-center p-0"
        >
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            className="h-3 w-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M5 5l10 10M15 5 5 15" />
          </svg>
        </button>
      </div>
    </div>
  );
}
