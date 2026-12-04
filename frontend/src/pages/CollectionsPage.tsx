/** 资料库列表页：筛选、搜索、排序与卡片网格。 */

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { createCollection, deleteCollection, listCollections } from "../api/collections";
import { errorMessage } from "../api/client";
import type { CollectionSummary } from "../api/types";
import { notifyConversationsChanged } from "../app/recent";
import { useFocusTrap } from "../app/useFocusTrap";
import { selectionForVisible } from "../lib/collectionSelection";
import { formatDate, formatDateTime } from "../lib/dateTime";
import { useScrollBoundary } from "../lib/useScrollBoundary";
import { Select } from "../components/Select";

type TabKey = "all" | "filled" | "empty" | "recent";
type SortKey = "recent" | "name" | "files";

const TABS: { key: TabKey; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "filled", label: "已上传文件" },
  { key: "empty", label: "空资料库" },
  { key: "recent", label: "最近创建" },
];

const SORTS: { key: SortKey; label: string }[] = [
  { key: "recent", label: "最近更新" },
  { key: "name", label: "按名称" },
  { key: "files", label: "按文件数" },
];

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4 4" />
    </svg>
  );
}

/** 标题右侧的三横：进入多选后逐项勾选并批量删除。 */
function SelectIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h3.9l1.7 2H18.5A1.5 1.5 0 0 1 20 9.5v8A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z" />
    </svg>
  );
}

export function CollectionsPage() {
  const [items, setItems] = useState<CollectionSummary[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const listRef = useRef<HTMLUListElement>(null);
  useScrollBoundary(listRef, !loading);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("all");
  const [sort, setSort] = useState<SortKey>("recent");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  // 多选只作用于资料库列表；后端没有批量删除接口，删除时并行调用单条删除再汇总。
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useFocusTrap(dialogRef, createOpen);

  async function load() {
    setLoading(true);
    try {
      setItems(await listCollections());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // 有资料集在入库或重建时轮询列表，卡片上的状态标记才会自己更新。
  const hasActiveJobs = items.some(
    (item) => item.reindex_status === "running" || (item.processing_count ?? 0) > 0,
  );

  useEffect(() => {
    if (!hasActiveJobs) {
      return;
    }
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const next = await listCollections();
        if (!cancelled) {
          setItems(next);
        }
      } catch {
        // 轮询失败不打断，下一轮再试。
      }
    }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasActiveJobs]);

  useEffect(() => {
    if (!createOpen) {
      return;
    }
    const timer = window.setTimeout(() => nameRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCreateOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [createOpen]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      return;
    }
    setBusy(true);
    try {
      await createCollection(name.trim());
      setName("");
      setCreateOpen(false);
      await load();
      notifyConversationsChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(item: CollectionSummary) {
    if (!window.confirm(`确认把资料集“${item.name}”及其文件与会话移到回收站吗？`)) {
      return;
    }
    try {
      await deleteCollection(item.id);
      await load();
      notifyConversationsChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function enterSelectMode() {
    setSelectedIds([]);
    setSelectMode(true);
  }

  function exitSelectMode() {
    setSelectedIds([]);
    setSelectMode(false);
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  async function handleBatchDelete() {
    const targets = visible.filter((item) => selectedIds.includes(item.id));
    if (targets.length === 0 || deleting) {
      return;
    }
    const names = targets.map((item) => `“${item.name}”`).join("、");
    if (
      !window.confirm(`确认把选中的 ${targets.length} 个资料集移到回收站吗？\n${names}`)
    ) {
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((item) => deleteCollection(item.id)),
      );
      const failedIds = targets
        .filter((_, index) => results[index].status === "rejected")
        .map((item) => item.id);
      await load();
      notifyConversationsChanged();
      if (failedIds.length > 0) {
        const reasons = results
          .map((result) =>
            result.status === "rejected" ? errorMessage(result.reason) : null,
          )
          .filter((reason): reason is string => reason !== null);
        setSelectedIds(failedIds);
        setError(
          `${failedIds.length} 个资料集删除失败，可再试一次：${reasons.join("；")}`,
        );
      } else {
        exitSelectMode();
      }
    } finally {
      setDeleting(false);
    }
  }

  const counts = useMemo(
    () => ({
      all: items.length,
      filled: items.filter((item) => item.document_count > 0).length,
      empty: items.filter((item) => item.document_count === 0).length,
      recent: items.filter(
        (item) => Date.now() - new Date(item.created_at).getTime() <= RECENT_WINDOW_MS,
      ).length,
    }),
    [items],
  );

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (tab === "filled" && item.document_count === 0) {
        return false;
      }
      if (tab === "empty" && item.document_count > 0) {
        return false;
      }
      if (
        tab === "recent" &&
        Date.now() - new Date(item.created_at).getTime() > RECENT_WINDOW_MS
      ) {
        return false;
      }
      return !keyword || item.name.toLowerCase().includes(keyword);
    });
    return filtered.sort((left, right) => {
      if (sort === "name") {
        return left.name.localeCompare(right.name, "zh-CN");
      }
      if (sort === "files") {
        return right.document_count - left.document_count;
      }
      // 有新上传文件的资料集按最近上传时间优先；没有文件时回退到创建时间。
      const activity = (item: (typeof items)[number]) =>
        Date.parse(item.last_uploaded_at ?? item.created_at);
      return activity(right) - activity(left);
    });
  }, [items, tab, sort, query]);

  const totalDocuments = useMemo(
    () => items.reduce((total, item) => total + item.document_count, 0),
    [items],
  );

  const { selectedIds: visibleSelectedIds, allSelected } = selectionForVisible(
    visible,
    selectedIds,
    (item) => item.id,
  );

  useEffect(() => {
    setSelectedIds((current) => {
      const next = selectionForVisible(visible, current, (item) => item.id).selectedIds;
      return next.length === current.length && next.every((id) => current.includes(id))
        ? current
        : next;
    });
  }, [visible]);

  return (
    <div className="mx-auto w-full max-w-7xl animate-rise">
      <section className="hero-panel grid gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(240px,0.65fr)] lg:items-center lg:px-10">
        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <span className="h-px w-7 bg-accent" aria-hidden="true" />
            <p className="eyebrow text-accent">Personal knowledge base</p>
          </div>
          <h1 className="display-title mt-4 max-w-2xl text-[2.35rem] leading-[1.1] sm:text-5xl">
            让知识，<span className="text-accent">触手可及。</span>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-ink-soft">
            把散落的文件收进一个工作空间。随时提问、快速定位，
            <span className="text-ink">每一个答案都能回到原文。</span>
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-primary h-10 px-4.5"
            >
              <PlusIcon />
              新建资料库
            </button>
            <span className="font-mono text-[0.625rem] uppercase tracking-[0.12em] text-ink-mute">
              Local first · Private by design
            </span>
          </div>
        </div>

        <div
          className="relative hidden min-h-[170px] items-center justify-center lg:flex"
          aria-hidden="true"
        >
          <div className="archive-stack">
            <div className="archive-stack__sheet" />
            <div className="archive-stack__sheet" />
            <div className="archive-stack__sheet">
              <div className="space-y-3">
                <div className="archive-stack__line archive-stack__line--accent" />
                <div className="archive-stack__line w-full" />
                <div className="archive-stack__line w-4/5" />
              </div>
              <div className="flex items-end justify-between">
                <div className="space-y-2">
                  <div className="archive-stack__line w-20" />
                  <div className="archive-stack__line w-14" />
                </div>
                <span className="font-mono text-2xl font-semibold tracking-tight text-ink">
                  {String(items.length).padStart(2, "0")}
                </span>
              </div>
            </div>
            <div className="archive-stack__seal">
              <svg viewBox="0 0 32 32" fill="none" className="h-8 w-8">
                <path
                  d="m9 16 5 5 9-10"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-ink-line border-t border-ink-line pt-4 lg:col-span-2 lg:pt-5">
          <div className="pr-4">
            <p className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
              {items.length}
            </p>
            <p className="mt-0.5 text-[0.6875rem] text-ink-mute">资料集</p>
          </div>
          <div className="px-4 sm:px-6">
            <p className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
              {totalDocuments}
            </p>
            <p className="mt-0.5 text-[0.6875rem] text-ink-mute">已收录文件</p>
          </div>
          <div className="pl-4 sm:pl-6">
            <p className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
              {counts.filled}
            </p>
            <p className="mt-0.5 text-[0.6875rem] text-ink-mute">可检索资料集</p>
          </div>
        </div>
      </section>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-vermilion/20 bg-vermilion-wash px-4 py-3 text-sm leading-relaxed text-vermilion"
        >
          {error}
        </p>
      )}

      <div className="mt-9 flex flex-wrap items-center justify-between gap-4 border-b border-ink-line pb-3">
        <div
          role="tablist"
          aria-label="资料库筛选"
          className="flex flex-wrap items-center gap-1"
        >
          {TABS.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.key)}
                className={`relative inline-flex h-10 items-center gap-2 px-3 text-sm font-medium transition after:absolute after:inset-x-2 after:-bottom-3 after:h-0.5 after:bg-accent after:transition-transform ${
                  active
                    ? "text-accent after:scale-x-100"
                    : "text-ink-mute after:scale-x-0 hover:text-ink"
                }`}
              >
                {item.label}
                <span className="text-xs tabular-nums opacity-70">
                  {counts[item.key]}
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-72">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute">
            <SearchIcon />
          </span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索资料库"
            aria-label="搜索资料库"
            className="field h-9 pl-9 text-sm"
          />
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <h2 className="display-title flex items-center gap-3 text-xl">
          我的资料集
          <span className="text-xs font-normal text-ink-mute">
            {visible.length}
            {visible.length !== items.length ? ` / ${items.length}` : ""}
          </span>
        </h2>
        <div className="flex items-center gap-2">
          <div className="w-32 sm:w-36">
            <Select
              value={sort}
              onChange={(value) => setSort(value as SortKey)}
              ariaLabel="排序方式"
              compact
              align="right"
              options={SORTS.map((option) => ({
                value: option.key,
                label: option.label,
              }))}
            />
          </div>
          {selectMode ? (
            <>
              <span className="text-sm tabular-nums text-ink-mute" aria-live="polite">
                已选 {visibleSelectedIds.length}
              </span>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(allSelected ? [] : visible.map((item) => item.id))
                }
                className="row-action"
              >
                {allSelected ? "取消全选" : "全选"}
              </button>
              <button type="button" onClick={exitSelectMode} className="row-action">
                完成
              </button>
            </>
          ) : items.length > 0 ? (
            <button
              type="button"
              onClick={enterSelectMode}
              aria-label="多选资料集"
              title="多选资料集"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-mute transition hover:bg-accent-wash hover:text-accent"
            >
              <SelectIcon />
            </button>
          ) : null}
        </div>
      </div>

      {selectMode && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-line bg-paper-sunken px-4 py-2.5 text-sm leading-6 text-ink-soft">
          <span className="min-w-0 flex-1">
            删除资料集会一并把其中的文件与会话移到回收站，可在回收站恢复。
          </span>
          <button
            type="button"
            onClick={() => void handleBatchDelete()}
            disabled={visibleSelectedIds.length === 0 || deleting}
            className="btn-danger min-h-10 shrink-0 px-4 text-xs disabled:bg-paper-deep disabled:text-ink-mute disabled:shadow-none"
          >
            {deleting ? "删除中…" : `删除选中（${visibleSelectedIds.length}）`}
          </button>
        </div>
      )}

      {loading ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-[208px] animate-pulse rounded-xl border border-ink-line bg-paper-card"
            />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="surface mt-4 px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-accent/15 bg-accent-wash text-accent">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
              className="h-6 w-6"
            >
              <path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h4l2 2h7A1.5 1.5 0 0 1 20 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
              <path d="M12 10v6M9 13h6" />
            </svg>
          </div>
          <h3 className="display-title mt-5 text-2xl">
            {items.length === 0 ? "建立你的第一个资料库" : "没有匹配的资料库"}
          </h3>
          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-ink-soft">
            {items.length === 0
              ? "上传 PDF、Word、Markdown 等资料，把零散信息变成可检索、可追溯的知识。"
              : "换个关键词，或切换到「全部」看看其它资料库。"}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-primary mt-6"
            >
              <PlusIcon />
              新建资料库
            </button>
          )}
        </div>
      ) : (
        <ul
          ref={listRef}
          className="collection-list mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {visible.map((item, index) => {
            const checked = visibleSelectedIds.includes(item.id);
            const cardClass = `collection-card group relative flex min-h-[208px] flex-col overflow-hidden rounded-xl border bg-paper-card p-5 shadow-card ${
              selectMode
                ? checked
                  ? "cursor-pointer border-accent bg-accent-wash/50"
                  : "cursor-pointer border-ink-line hover:border-accent/40"
                : "border-ink-line"
            }`;

            const body = (
              <>
                <div className="flex items-start justify-between gap-4">
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-accent/10 bg-accent-wash text-accent"
                    aria-hidden="true"
                  >
                    <FolderIcon />
                  </span>
                  <div className="flex items-center gap-3">
                    {item.reindex_status === "running" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-wash px-2 py-0.5 text-[0.625rem] font-medium text-accent">
                        <span
                          className="size-1.5 animate-blink rounded-full bg-accent"
                          aria-hidden="true"
                        />
                        重建中 {Math.round(item.reindex_progress)}%
                      </span>
                    ) : (item.processing_count ?? 0) > 0 ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-ochre-wash px-2 py-0.5 text-[0.625rem] font-medium text-ochre">
                        <span
                          className="size-1.5 animate-blink rounded-full bg-ochre"
                          aria-hidden="true"
                        />
                        {item.processing_count} 份入库中
                      </span>
                    ) : null}
                    <span className="font-mono text-[0.625rem] tracking-[0.14em] text-ink-mute">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {selectMode ? (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelected(item.id)}
                        aria-label={`选择资料集 ${item.name}`}
                        className="checkbox h-4 w-4 shrink-0"
                      />
                    ) : null}
                  </div>
                </div>

                <div className="mt-5 min-w-0">
                  <p className="font-mono text-[0.5625rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">
                    Collection
                  </p>
                  <h3 className="mt-2 truncate font-display text-xl font-bold tracking-[-0.025em] text-ink transition group-hover:text-accent">
                    {item.name}
                  </h3>
                  <p className="mt-2 line-clamp-1 text-xs leading-5 text-ink-mute">
                    {item.embedding_model
                      ? `${item.embedding_model}${item.embedding_dimension ? ` · ${item.embedding_dimension} 维` : ""}`
                      : "添加资料后自动建立检索索引"}
                  </p>
                </div>

                <div className="mt-auto flex items-center justify-between gap-3 border-t border-ink-line pt-4">
                  <div className="flex min-w-0 items-center gap-2 overflow-hidden text-xs text-ink-mute">
                    <span className="shrink-0 font-medium text-ink-soft">
                      {item.document_count} 份文件
                    </span>
                    <time
                      className="truncate"
                      dateTime={item.created_at}
                      title={`创建于 ${formatDateTime(item.created_at)}`}
                    >
                      创建 {formatDate(item.created_at)}
                    </time>
                    {item.last_uploaded_at ? (
                      <time
                        className="truncate"
                        dateTime={item.last_uploaded_at}
                        title={`最近上传于 ${formatDateTime(item.last_uploaded_at)}`}
                      >
                        更新 {formatDate(item.last_uploaded_at)}
                      </time>
                    ) : null}
                  </div>
                  {selectMode ? (
                    <span className="text-xs font-medium text-accent">
                      {checked ? "已选择" : "选择"}
                    </span>
                  ) : (
                    <div className="relative z-10 flex items-center gap-1">
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-accent transition group-hover:bg-accent-wash"
                        aria-hidden="true"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="h-4 w-4"
                        >
                          <path d="M5 12h14M13 6l6 6-6 6" />
                        </svg>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        aria-label={`删除资料集 ${item.name}`}
                        title="移到回收站"
                        className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-lg text-ink-mute transition hover:bg-vermilion-wash hover:text-vermilion"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.7"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        >
                          <path d="M4 7h16" />
                          <path d="M6.5 7 7.4 19a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7" />
                          <path d="M10 4h4a1 1 0 0 1 1 1v2H9V5a1 1 0 0 1 1-1z" />
                        </svg>
                      </button>
                    </div>
                  )}
                </div>
              </>
            );

            if (selectMode) {
              return (
                <li key={item.id}>
                  <label className={cardClass}>{body}</label>
                </li>
              );
            }
            return (
              <li key={item.id} className={cardClass}>
                <Link
                  to={`/collections/${item.id}`}
                  aria-label={`打开资料集 ${item.name}`}
                  className="absolute inset-0 z-0 rounded-xl"
                />
                <div className="pointer-events-none relative z-[1] flex h-full flex-col">
                  {body}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {createOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-transparent px-4"
          onClick={() => setCreateOpen(false)}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-collection-title"
            onClick={(event) => event.stopPropagation()}
            className="surface w-full max-w-md p-5"
          >
            <h2 id="new-collection-title" className="text-base font-semibold text-ink">
              新建资料库
            </h2>
            <p className="mt-1 text-xs leading-5 text-ink-mute">
              资料库是文件与问答的容器，创建后即可上传资料并建立索引。
            </p>
            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <input
                ref={nameRef}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={100}
                placeholder="例如：毕业设计调研"
                aria-label="新资料库名称"
                className="field"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="btn-ghost px-4 text-sm"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy || !name.trim()}
                  className="btn-primary px-4 text-sm"
                >
                  {busy ? "正在创建…" : "创建"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
