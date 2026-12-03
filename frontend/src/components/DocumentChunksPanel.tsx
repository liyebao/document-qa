/** 文件切片抽屉：按 ordinal 浏览、搜索并检查相邻切片的边界。 */

import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "../api/client";
import { getDocumentPreview } from "../api/documents";
import type { DocumentPreviewBlock, DocumentPreviewResult } from "../api/types";
import { useFocusTrap } from "../app/useFocusTrap";
import type { PreviewRequest } from "../lib/previewContext";

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 767px)").matches,
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return isMobile;
}

function blockLabel(block: DocumentPreviewBlock): string {
  return block.source_location || `第 ${block.ordinal + 1} 段`;
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      className="size-4 shrink-0 text-ink-mute"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4 4" />
    </svg>
  );
}

interface Props {
  request: PreviewRequest;
  onClose: () => void;
}

export function DocumentChunksPanel({ request, onClose }: Props) {
  const panelRef = useRef<HTMLElement | null>(null);
  const [data, setData] = useState<DocumentPreviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const isMobile = useIsMobile();

  useFocusTrap(panelRef, isMobile);

  useEffect(() => {
    if (isMobile) {
      panelRef.current?.focus();
    }
  }, [isMobile]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    setActiveId(null);
    getDocumentPreview(request.documentId)
      .then((payload) => {
        if (cancelled) {
          return;
        }
        setData(payload);
        setActiveId(payload.blocks[0]?.chunk_id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [request.documentId, reloadKey]);

  const blocks = useMemo(
    () => (data ? [...data.blocks].sort((left, right) => left.ordinal - right.ordinal) : []),
    [data],
  );
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalizedQuery) {
      return blocks;
    }
    return blocks.filter((block) =>
      [block.text, block.source_location, String(block.ordinal)].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      ),
    );
  }, [blocks, normalizedQuery]);

  const activeIndex = filtered.findIndex((block) => block.chunk_id === activeId);
  const activeBlock = activeIndex >= 0 ? filtered[activeIndex] : null;
  const countLabel = data?.truncated
    ? `已加载前 ${blocks.length} 段，文档切片更多`
    : `共 ${blocks.length} 段`;

  // 搜索把当前片段过滤掉时，自动锁定第一个匹配项，底部上一段/下一段仍然可用。
  useEffect(() => {
    if (!normalizedQuery || filtered.length === 0) {
      return;
    }
    if (!filtered.some((block) => block.chunk_id === activeId)) {
      setActiveId(filtered[0].chunk_id);
    }
  }, [activeId, filtered, normalizedQuery]);

  function selectBlock(block: DocumentPreviewBlock, scroll = false) {
    setActiveId(block.chunk_id);
    if (!scroll) {
      return;
    }
    window.requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLElement>(`[data-chunk-id="${block.chunk_id}"]`)
        ?.scrollIntoView({ block: "center" });
    });
  }

  function move(delta: number) {
    if (filtered.length === 0) {
      return;
    }
    const nextIndex =
      activeIndex < 0
        ? delta > 0
          ? 0
          : filtered.length - 1
        : Math.min(Math.max(activeIndex + delta, 0), filtered.length - 1);
    selectBlock(filtered[nextIndex], true);
  }

  return (
    <>
      {isMobile ? (
        <button
          type="button"
          aria-label="关闭切片面板"
          onClick={onClose}
          className="fixed inset-0 z-40 cursor-default bg-ink/25 md:hidden"
        />
      ) : null}
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal={isMobile ? true : undefined}
        tabIndex={isMobile ? -1 : undefined}
        aria-label={`${request.filename} 切片`}
        className="fixed inset-0 z-50 flex w-full flex-col bg-paper-card md:static md:z-auto md:w-[var(--preview-width)] md:min-w-[320px] md:max-w-[72%] md:shrink-0 md:rounded-2xl md:border md:border-ink-line md:shadow-card"
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-ink-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-accent">切片浏览</p>
            <p className="mt-0.5 truncate text-sm font-semibold text-ink">
              {request.filename}
            </p>
            <p className="mt-0.5 text-xs text-ink-mute" aria-live="polite">
              {loading ? "正在读取切片…" : error ? "读取失败" : countLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 text-xs font-medium text-ink-mute transition hover:text-ink"
          >
            关闭
          </button>
        </header>

        <div className="shrink-0 border-b border-ink-line px-4 py-3">
          <div className="flow-field flex items-center gap-2 rounded-lg border border-ink-line bg-paper px-3 focus-within:border-accent/40">
            <SearchIcon />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="搜索切片内容"
              placeholder="搜索正文、页码或 ordinal"
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-mute"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="shrink-0 rounded px-1 text-xs text-ink-mute transition hover:text-ink"
              >
                清除
              </button>
            ) : null}
          </div>
          {!loading && !error ? (
            <p className="mt-2 text-xs text-ink-mute" aria-live="polite">
              {normalizedQuery
                ? `找到 ${filtered.length} 段匹配`
                : "按 ordinal 升序排列，点击任意一段可锁定当前片段。"}
            </p>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="space-y-3 px-4 py-4">
              {[0, 1, 2].map((item) => (
                <div
                  key={item}
                  className="h-28 animate-pulse rounded-xl bg-paper-deep"
                />
              ))}
            </div>
          ) : error ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <p role="alert" className="text-sm leading-6 text-vermilion">
                {error}
              </p>
              <button
                type="button"
                onClick={() => setReloadKey((current) => current + 1)}
                className="rounded-lg border border-ink-line bg-paper-card px-3 py-2 text-xs font-medium text-accent transition hover:border-accent"
              >
                重新读取
              </button>
            </div>
          ) : blocks.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <p className="text-sm font-semibold text-ink">还没有可查看的切片</p>
              <p className="mt-2 max-w-xs text-xs leading-6 text-ink-mute">
                文件可能仍在处理中，或解析后没有产生文本片段。处理完成后重新打开即可。
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <p className="text-sm font-semibold text-ink">没有匹配的切片</p>
              <p className="mt-2 max-w-xs text-xs leading-6 text-ink-mute">
                当前关键词：{query.trim()}
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-3 rounded-lg border border-ink-line bg-paper-card px-3 py-2 text-xs font-medium text-accent transition hover:border-accent"
              >
                清空搜索
              </button>
            </div>
          ) : (
            <ol className="divide-y divide-ink-line">
              {filtered.map((block) => {
                const active = block.chunk_id === activeId;
                return (
                  <li key={block.chunk_id} data-chunk-id={block.chunk_id}>
                    <button
                      type="button"
                      onClick={() => selectBlock(block)}
                      aria-pressed={active}
                      className={`w-full px-4 py-3 text-left transition duration-150 ease-out ${
                        active
                          ? "bg-accent-wash/45"
                          : "hover:bg-paper-deep/60"
                      }`}
                    >
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="rounded bg-paper-deep px-1.5 py-0.5 font-mono font-semibold tabular-nums text-ink-soft">
                          #{block.ordinal}
                        </span>
                        <span className="min-w-0 truncate text-ink-mute">
                          {blockLabel(block)}
                        </span>
                        <span className="ml-auto shrink-0 tabular-nums text-ink-mute">
                          {block.text.length} 字
                        </span>
                      </span>
                      <span className="mt-2 block whitespace-pre-wrap break-words text-sm leading-6 text-ink-soft">
                        {block.text}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {activeBlock ? (
          <footer className="shrink-0 border-t border-ink-line px-4 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-xs text-ink-mute">
                当前 #{activeBlock.ordinal} · {blockLabel(activeBlock)}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => move(-1)}
                  disabled={activeIndex <= 0}
                  className="row-action disabled:cursor-not-allowed disabled:opacity-40"
                >
                  上一段
                </button>
                <button
                  type="button"
                  onClick={() => move(1)}
                  disabled={activeIndex >= filtered.length - 1}
                  className="row-action disabled:cursor-not-allowed disabled:opacity-40"
                >
                  下一段
                </button>
              </div>
            </div>
          </footer>
        ) : null}
      </aside>
    </>
  );
}
