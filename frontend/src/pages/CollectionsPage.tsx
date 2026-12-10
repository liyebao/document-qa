/** 资料库列表页：筛选、搜索、排序与卡片网格。 */

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Folder,
  FolderPlus,
  ListChecks,
  Plus,
  Search,
  Trash,
} from "lucide-react";
import { createCollection, deleteCollection, listCollections } from "../api/collections";
import { errorMessage } from "../api/client";
import { restoreTrashItem } from "../api/trash";
import type { CollectionSummary } from "../api/types";
import { notifyConversationsChanged } from "../app/recent";
import { selectionForVisible } from "../lib/collectionSelection";
import { formatDate, formatDateTime } from "../lib/dateTime";
import { showToast, showUndoToast } from "../lib/toast";
import { isPlainLeftClick, startContainerTransition } from "../lib/viewTransition";
import { Modal } from "../components/Modal";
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
/** 新建资料库的草稿：弹窗被关掉后，下次打开仍能看到上次填写的名字。 */
const CREATE_DRAFT_KEY = "kb:draft:new-collection";

function readCreateDraft(): string {
  try {
    return window.localStorage.getItem(CREATE_DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveCreateDraft(value: string): void {
  try {
    if (value) {
      window.localStorage.setItem(CREATE_DRAFT_KEY, value);
    } else {
      window.localStorage.removeItem(CREATE_DRAFT_KEY);
    }
  } catch {
    // 隐私模式下存不下草稿，只影响下次打开时的默认值。
  }
}

export function CollectionsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<CollectionSummary[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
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
  const nameRef = useRef<HTMLInputElement>(null);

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

  // 打开弹窗时恢复上次未提交的草稿；关闭不会清空，只有创建成功才丢弃。
  useEffect(() => {
    if (!createOpen) {
      return;
    }
    setName((current) => current || readCreateDraft());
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
      saveCreateDraft("");
      setCreateOpen(false);
      await load();
      notifyConversationsChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /** 删除资料库：移到回收站可撤销，因此只做就近确认 + 撤销提示。 */
  async function runDelete(targets: CollectionSummary[]) {
    if (targets.length === 0 || deleting) {
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((item) => deleteCollection(item.id)),
      );
      const removed = targets.filter((_, index) => results[index].status === "fulfilled");
      const failedIds = targets
        .filter((_, index) => results[index].status === "rejected")
        .map((item) => item.id);

      await load();
      notifyConversationsChanged();

      if (removed.length > 0) {
        const removedIds = new Set(removed.map((item) => item.id));
        setSelectedIds((current) => current.filter((id) => !removedIds.has(id)));
        showUndoToast({
          message:
            removed.length === 1
              ? `已将「${removed[0].name}」移到回收站`
              : `已将 ${removed.length} 个资料库移到回收站`,
          description: "可立即撤销，也可稍后在回收站恢复",
          undo: async () => {
            await Promise.all(
              removed.map((item) => restoreTrashItem("collection", item.id)),
            );
            await load();
            notifyConversationsChanged();
          },
        });
      }

      if (failedIds.length > 0) {
        const reasons = results
          .map((result) =>
            result.status === "rejected" ? errorMessage(result.reason) : null,
          )
          .filter((reason): reason is string => reason !== null);
        // 只保留失败项继续勾选，方便直接重试。
        setSelectedIds(failedIds);
        showToast({
          tone: "error",
          message: `有 ${failedIds.length} 个资料库未能删除`,
          description: reasons.join("；"),
        });
      } else if (removed.length > 0) {
        setSelectedIds([]);
        setSelectMode(false);
      }
    } finally {
      setDeleting(false);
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
              data-elastic
              className="btn-primary h-10 gap-1.5 px-4"
            >
              <Plus strokeWidth={1.7} aria-hidden="true" className="h-4 w-4" />
              新建资料库
            </button>
            <span className="font-mono text-ui-2xs uppercase tracking-[0.12em] text-ink-mute">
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
                <span className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-ink">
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
      </section>

      {/* 紧凑统计带：只用列表接口已有的数据，缺失的指标不显示。 */}
      <div
        className="mt-4 flex flex-wrap items-center gap-2"
        role="group"
        aria-label="资料库统计"
      >
        <span className="lab-badge gap-2 px-2 py-1">
          <Folder strokeWidth={1.7} aria-hidden="true" className="h-3 w-3 text-accent" />
          <span className="font-sans text-ink-mute">资料库</span>
          <span className="font-mono font-semibold tabular-nums text-ink">
            {items.length}
          </span>
        </span>
        <span className="lab-badge gap-2 px-2 py-1">
          <ListChecks
            strokeWidth={1.7}
            aria-hidden="true"
            className="h-3 w-3 text-jade"
          />
          <span className="font-sans text-ink-mute">已收录文件</span>
          <span className="font-mono font-semibold tabular-nums text-ink">
            {totalDocuments}
          </span>
        </span>
        <span className="lab-badge gap-2 px-2 py-1">
          <FolderPlus
            strokeWidth={1.7}
            aria-hidden="true"
            className="h-3 w-3 text-ochre"
          />
          <span className="font-sans text-ink-mute">空资料库</span>
          <span className="font-mono font-semibold tabular-nums text-ink">
            {counts.empty}
          </span>
        </span>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-vermilion/20 bg-vermilion-wash px-4 py-3 text-sm leading-relaxed text-vermilion"
        >
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="资料库筛选"
          className="flex flex-wrap items-center gap-1 rounded-xl border border-ink-line/70 bg-paper-sunken/70 p-1"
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
                className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-sm font-medium transition duration-200 ease-out ${
                  active
                    ? "bg-paper-card text-accent shadow-sm ring-1 ring-inset ring-accent/20"
                    : "text-ink-mute hover:bg-paper-card/60 hover:text-ink"
                }`}
              >
                {item.label}
                <span
                  className={`font-mono text-ui-xs tabular-nums ${
                    active ? "text-accent/80" : "text-ink-mute"
                  }`}
                >
                  {counts[item.key]}
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-72">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute">
            <Search strokeWidth={1.7} aria-hidden="true" className="h-4 w-4" />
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
          <span className="font-mono text-xs font-normal tabular-nums text-ink-mute">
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
              <ListChecks strokeWidth={1.7} aria-hidden="true" className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {selectMode && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-line/70 bg-paper-sunken px-4 py-2 text-sm leading-6 text-ink-soft">
          <span className="min-w-0 flex-1">
            删除资料集会一并把其中的文件与会话移到回收站，可在回收站恢复。
          </span>
          <button
            type="button"
            onClick={() =>
              void runDelete(visible.filter((item) => selectedIds.includes(item.id)))
            }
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
              className="h-[208px] animate-pulse rounded-2xl border border-ink-line/70 bg-paper-card/60"
            />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="surface mt-4 px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-accent/15 bg-accent-wash text-accent">
            <FolderPlus strokeWidth={1.7} aria-hidden="true" className="h-6 w-6" />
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
              data-elastic
              className="btn-primary mt-6 gap-1.5"
            >
              <Plus strokeWidth={1.7} aria-hidden="true" className="h-4 w-4" />
              新建资料库
            </button>
          )}
        </div>
      ) : (
        <ul className="collection-list mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item, index) => {
            const checked = visibleSelectedIds.includes(item.id);
            const cardClass = `collection-card group relative flex min-h-[208px] flex-col overflow-hidden rounded-2xl border p-5 ${
              selectMode
                ? checked
                  ? "cursor-pointer border-accent bg-paper-card/90 shadow-lift"
                  : "cursor-pointer border-ink-line/70 bg-paper-card/60 shadow-card hover:border-accent/40"
                : "glass-card border-ink-line/70"
            }`;
            // 状态点只做视觉提示，状态文案仍由右上角的胶囊标记给出。
            const statusDot =
              item.reindex_status === "running"
                ? "bg-accent"
                : (item.processing_count ?? 0) > 0
                  ? "bg-ochre"
                  : item.document_count > 0
                    ? "bg-jade"
                    : "bg-ink-mute/60";

            const body = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"
                      aria-hidden="true"
                    >
                      <Folder strokeWidth={1.7} className="h-4 w-4" />
                    </span>
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${statusDot}`}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    {item.reindex_status === "running" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-accent/10 px-2 py-0.5 font-mono text-ui-2xs font-medium tabular-nums text-accent">
                        <span
                          className="size-1.5 animate-blink rounded-full bg-accent"
                          aria-hidden="true"
                        />
                        重建中 {Math.round(item.reindex_progress)}%
                      </span>
                    ) : (item.processing_count ?? 0) > 0 ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-ochre/10 px-2 py-0.5 font-mono text-ui-2xs font-medium tabular-nums text-ochre">
                        <span
                          className="size-1.5 animate-blink rounded-full bg-ochre"
                          aria-hidden="true"
                        />
                        {item.processing_count} 份入库中
                      </span>
                    ) : null}
                    <span className="font-mono text-ui-2xs tabular-nums tracking-[0.14em] text-ink-mute">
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

                <div className="mt-4 min-w-0">
                  <p className="eyebrow">Collection</p>
                  <h3 className="mt-2 truncate font-display text-lg font-bold tracking-[-0.025em] text-ink transition group-hover:text-accent">
                    {item.name}
                  </h3>
                  <p className="mt-1.5 line-clamp-1 text-xs leading-5 text-ink-mute">
                    {item.embedding_model
                      ? `${item.embedding_model}${item.embedding_dimension ? ` · ${item.embedding_dimension} 维` : ""}`
                      : "添加资料后自动建立检索索引"}
                  </p>
                </div>

                <div className="mt-auto flex items-center justify-between gap-3 border-t border-ink-line/70 pt-3">
                  <div className="flex min-w-0 items-center gap-3 overflow-hidden font-mono text-ui-xs tabular-nums text-ink-mute">
                    <span className="shrink-0 font-sans font-medium text-ink-soft">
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
                    <span className="shrink-0 text-xs font-medium text-accent">
                      {checked ? "已选择" : "选择"}
                    </span>
                  ) : (
                    <div className="relative z-10 flex shrink-0 items-center gap-1">
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-accent transition group-hover:bg-accent-wash"
                        aria-hidden="true"
                      >
                        <ArrowRight strokeWidth={1.7} className="h-4 w-4" />
                      </span>
                      <button
                        type="button"
                        onClick={() => void runDelete([item])}
                        aria-label={`删除资料集 ${item.name}`}
                        title="移到回收站"
                        className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg text-ink-mute transition hover:bg-vermilion-wash hover:text-vermilion"
                      >
                        <Trash strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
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
                  className="absolute inset-0 z-0 rounded-2xl"
                  onClick={(event) => {
                    // 修饰键点击要保留浏览器「新标签页打开」的原生行为。
                    if (!isPlainLeftClick(event.nativeEvent)) {
                      return;
                    }
                    event.preventDefault();
                    const card = event.currentTarget.closest("li");
                    startContainerTransition({
                      to: `/collections/${item.id}`,
                      navigate,
                      mark: () => card?.classList.add("collection-hero"),
                    });
                  }}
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
        <Modal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          labelledBy="new-collection-title"
          initialFocusRef={nameRef}
          width="md"
        >
          <p className="eyebrow text-accent">New collection</p>
          <h2
            id="new-collection-title"
            className="mt-2 font-display text-lg font-semibold text-ink"
          >
            新建资料库
          </h2>
          <p className="mt-1 text-xs leading-5 text-ink-mute">
            资料库是文件与问答的容器，创建后即可上传资料并建立索引。
          </p>
          <form onSubmit={handleCreate} className="mt-4 space-y-4">
            <input
              ref={nameRef}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                // 边打字边存草稿：误关弹窗后重新打开不会白填。
                saveCreateDraft(event.target.value);
              }}
              maxLength={100}
              placeholder="例如：毕业设计调研"
              aria-label="新资料库名称"
              className="field"
            />
            <p className="text-xs leading-5 text-ink-mute">
              草稿会自动保存在本机浏览器；创建成功后自动清除。
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                data-elastic
                className="btn-ghost px-4 text-sm"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busy || !name.trim()}
                data-elastic
                className="btn-primary px-4 text-sm"
              >
                {busy ? "正在创建…" : "创建资料库"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
