/** 后台索引重建提醒：挂在布局层，离开资料集页后仍能收到完成结果。 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { listCollections } from "../api/collections";
import { subscribeReindexStarted, type ReindexFinishedDetail } from "../app/reindexWatch";

const AUTO_DISMISS_MS = 8000;
const POLL_MS = 3000;

/**
 * 只跟踪 reindex_status=running 的资料集：
 * - 页面刷新/应用重开时，首次扫描能把正在跑的任务接上；
 * - 资料集页发起时通过 kb:reindex-started 事件立即开始跟踪；
 * - 完成后如果用户不在该资料集页，弹出提醒。
 */
export function ReindexToast() {
  const [watching, setWatching] = useState<Record<string, string>>({});
  const [detail, setDetail] = useState<ReindexFinishedDetail | null>(null);
  const watchingRef = useRef<Record<string, string>>({});
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    try {
      const items = await listCollections();
      const current = watchingRef.current;
      const next = { ...current };
      let finished: ReindexFinishedDetail | null = null;

      for (const [id, name] of Object.entries(current)) {
        const item = items.find((candidate) => candidate.id === id);
        if (!item || item.reindex_status === "running") {
          if (!item) {
            delete next[id];
          }
          continue;
        }
        delete next[id];
        if (item.reindex_status === "succeeded" || item.reindex_status === "failed") {
          finished = {
            collectionId: id,
            collectionName: item.name || name,
            status: item.reindex_status,
            chunkCount: item.reindex_chunk_count,
            indexVersion: item.index_version,
            error: item.reindex_error,
          };
        }
      }

      // 另一个标签页或刷新后启动的任务：扫描到 running 也纳入跟踪。
      for (const item of items) {
        if (item.reindex_status === "running" && !next[item.id]) {
          next[item.id] = item.name;
        }
      }

      if (JSON.stringify(next) !== JSON.stringify(current)) {
        watchingRef.current = next;
        setWatching(next);
      }
      if (
        finished &&
        window.location.pathname !== `/collections/${finished.collectionId}`
      ) {
        setDetail(finished);
      }
    } catch {
      // 后台提醒失败不影响主流程，下一轮继续。
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsubscribe = subscribeReindexStarted(({ collectionId, collectionName }) => {
      const next = { ...watchingRef.current, [collectionId]: collectionName };
      watchingRef.current = next;
      setWatching(next);
      void refresh();
    });
    const onFocus = () => void refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  useEffect(() => {
    if (Object.keys(watching).length === 0) {
      return;
    }
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [watching, refresh]);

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

  const finished = detail.status === "succeeded";

  return (
    <div
      role={finished ? "status" : "alert"}
      aria-live="polite"
      className="fixed bottom-40 left-1/2 z-[66] w-[min(24rem,calc(100vw-1.5rem))] -translate-x-1/2 animate-rise"
    >
      <div className="surface flex items-start gap-3 p-3 shadow-lift">
        <span
          aria-hidden="true"
          className={`mt-1.5 size-2 shrink-0 rounded-full ${finished ? "bg-jade" : "bg-vermilion"}`}
        />
        <div className="min-w-0 flex-1">
          <p
            className={`text-sm font-semibold ${finished ? "text-ink" : "text-vermilion"}`}
          >
            「{detail.collectionName}」索引重建
            {finished ? "完成" : "失败"}
          </p>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-ink-mute">
            {finished
              ? `${detail.chunkCount ?? 0} 个片段 · 索引 v${detail.indexVersion}`
              : detail.error || "可以回到资料集页面重试。"}
          </p>
          <Link
            to={`/collections/${detail.collectionId}`}
            onClick={() => setDetail(null)}
            className="link-quiet mt-1 inline-block text-xs"
          >
            查看资料集 ↗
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
