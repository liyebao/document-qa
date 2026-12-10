/** 回收站页面：恢复与彻底删除。 */

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ListChecks, RotateCcw, Trash2 } from "lucide-react";
import { errorMessage } from "../api/client";
import {
  listTrash,
  purgeTrashItem,
  restoreTrashItem,
  type TrashItem,
  type TrashKind,
} from "../api/trash";
import { notifyConversationsChanged } from "../app/recent";
import { createRequestSequence } from "../lib/requestSequence";
import { showToast } from "../lib/toast";
import { ConfirmDialog } from "../components/ConfirmDialog";

const KIND_LABEL: Record<TrashKind, string> = {
  collection: "资料集",
  document: "文件",
  conversation: "会话",
};

const SECTION_ORDER: TrashKind[] = ["collection", "document", "conversation"];

/** 三种内容共用一页，仅靠 id 区分会撞车，选择状态用「类型:id」做键。 */
function itemKey(item: TrashItem): string {
  return `${item.kind}:${item.id}`;
}

function formatDeletedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString("zh-CN", { hour12: false });
}

export function TrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  // 彻底删除不可恢复：用 Modal 拦截，按钮写明具体动作。
  const [purgeAsk, setPurgeAsk] = useState<TrashItem[] | null>(null);
  const [purgePending, setPurgePending] = useState(false);
  const operationBusy = useRef(false);
  const loadSequence = useRef(createRequestSequence());

  async function load() {
    const request = loadSequence.current.begin();
    setLoading(true);
    try {
      const data = await listTrash();
      if (!loadSequence.current.isCurrent(request)) {
        return [];
      }
      setItems(data.items);
      setSelectedKeys((current) =>
        current.filter((key) => data.items.some((item) => itemKey(item) === key)),
      );
      setError(null);
      return data.items;
    } catch (err) {
      if (loadSequence.current.isCurrent(request)) {
        setError(errorMessage(err));
      }
      return [];
    } finally {
      if (loadSequence.current.isCurrent(request)) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const sequence = loadSequence.current;
    void load();
    return () => sequence.invalidate();
  }, []);

  function exitSelectMode() {
    setSelectMode(false);
    setSelectedKeys([]);
  }

  function toggleSelected(item: TrashItem) {
    const key = itemKey(item);
    setSelectedKeys((current) =>
      current.includes(key)
        ? current.filter((value) => value !== key)
        : [...current, key],
    );
  }

  async function handleRestore(item: TrashItem) {
    if (operationBusy.current) {
      return;
    }
    operationBusy.current = true;
    setBusyId(itemKey(item));
    try {
      await restoreTrashItem(item.kind, item.id);
      await load();
      notifyConversationsChanged();
      showToast({
        tone: "success",
        message: `已恢复「${item.name}」`,
        description: "已回到原来的资料集，可直接继续使用。",
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      operationBusy.current = false;
      setBusyId(null);
    }
  }

  function handlePurge(item: TrashItem) {
    if (operationBusy.current) {
      return;
    }
    setPurgeAsk([item]);
  }

  /** 彻底删除：单个与批量共用，执行前由 Modal 拦截。 */
  async function runPurge(targets: TrashItem[]) {
    if (targets.length === 0 || operationBusy.current) {
      return;
    }
    operationBusy.current = true;
    setPurgePending(true);
    const single = targets.length === 1;
    if (single) {
      setBusyId(itemKey(targets[0]));
    } else {
      setBatchBusy(true);
    }
    const failures: string[] = [];
    for (const item of targets) {
      try {
        await purgeTrashItem(item.kind, item.id);
      } catch (err) {
        failures.push(`${item.name}：${errorMessage(err)}`);
      }
    }
    await load();
    notifyConversationsChanged();
    if (!single) {
      setSelectedKeys([]);
    }
    operationBusy.current = false;
    setPurgePending(false);
    setBusyId(null);
    setBatchBusy(false);
    setPurgeAsk(null);
    if (failures.length > 0) {
      setError(failures.join("；"));
    } else {
      showToast({
        tone: "success",
        message: single
          ? `已彻底删除「${targets[0].name}」`
          : `已彻底删除 ${targets.length} 项`,
        description: "相关内容与索引片段已清理，无法恢复。",
      });
    }
  }

  async function runBatch(targets: TrashItem[]) {
    if (targets.length === 0 || operationBusy.current) {
      return;
    }
    operationBusy.current = true;
    setBatchBusy(true);
    const failures: string[] = [];
    for (const item of targets) {
      try {
        await restoreTrashItem(item.kind, item.id);
      } catch (err) {
        failures.push(`${item.name}：${errorMessage(err)}`);
      }
    }
    const remaining = await load();
    notifyConversationsChanged();
    operationBusy.current = false;
    setBatchBusy(false);
    setSelectedKeys([]);
    if (remaining.length === 0) {
      setSelectMode(false);
    }
    if (failures.length > 0) {
      setError(failures.join("；"));
    }
  }

  const selected = items.filter((item) => selectedKeys.includes(itemKey(item)));
  const allSelected = items.length > 0 && selected.length === items.length;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div className="surface relative overflow-hidden p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 size-64 rounded-full border border-accent/10 shadow-[0_0_0_48px_rgb(var(--accent)/0.025)]"
        />
        <Link
          to="/"
          className="relative inline-flex items-center gap-1.5 text-ui-2xs font-medium text-ink-mute transition hover:text-accent"
        >
          <ArrowLeft className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
          全部资料集
        </Link>
        <div className="relative mt-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow text-accent">Recovery space</p>
            <h1 className="display-title mt-3 text-4xl">回收站</h1>
            <p className="mt-2 max-w-xl text-ui-sm leading-6 text-ink-mute">
              删除的资料集、文件与会话会先放在这里，原文与消息都还在；恢复后立即可用，
              彻底删除才会清理文件与片段。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 rounded-xl border border-accent/25 bg-accent/10 px-2 py-1.5">
            {selectMode ? (
              <>
                <span
                  className="font-mono text-ui-2xs tabular-nums text-accent"
                  aria-live="polite"
                >
                  已选 {selected.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedKeys(allSelected ? [] : items.map((item) => itemKey(item)))
                  }
                  className="row-action"
                  disabled={batchBusy}
                >
                  {allSelected ? "取消全选" : "全选"}
                </button>
                <button
                  type="button"
                  onClick={exitSelectMode}
                  className="row-action"
                  disabled={batchBusy}
                >
                  完成
                </button>
              </>
            ) : items.length > 0 ? (
              <button
                type="button"
                onClick={() => setSelectMode(true)}
                aria-label="多选回收站内容"
                title="多选回收站内容"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-accent/40 bg-accent/10 text-accent shadow-sm transition duration-200 hover:border-accent hover:bg-accent hover:text-white"
              >
                <ListChecks className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-vermilion/30 bg-vermilion-wash px-4 py-3 text-ui-sm leading-relaxed text-vermilion"
        >
          {error}
        </p>
      ) : null}

      {selectMode ? (
        <div className="surface sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 border-accent/30 bg-accent/5 px-4 py-3 shadow-card ring-1 ring-accent/10">
          <p className="text-ui-2xs leading-6 text-ink-soft">
            恢复选中的内容，或彻底删除后清理文件与片段（不可恢复）。
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runBatch(selected)}
              disabled={selected.length === 0 || batchBusy}
              className="btn-ghost min-h-9 px-3 text-ui-2xs"
            >
              {batchBusy ? "处理中…" : `恢复选中（${selected.length}）`}
            </button>
            <button
              type="button"
              onClick={() => setPurgeAsk(selected)}
              disabled={selected.length === 0 || batchBusy}
              className="btn min-h-9 border border-vermilion/45 bg-vermilion-wash px-3 text-ui-2xs text-vermilion shadow-none hover:-translate-y-px hover:border-vermilion/70 hover:bg-vermilion/10 disabled:border-ink-line disabled:bg-paper-deep disabled:text-ink-mute"
            >
              {batchBusy ? "处理中…" : `彻底删除（${selected.length}）`}
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="animate-pulse px-1 text-ui-sm text-ink-mute">加载中…</p>
      ) : items.length === 0 ? (
        <div className="surface flex flex-col items-center px-6 py-14 text-center">
          <span
            aria-hidden="true"
            className="grid h-12 w-12 place-items-center rounded-2xl border border-accent/25 bg-accent/10 text-accent shadow-card"
          >
            <Trash2 className="h-5 w-5" strokeWidth={1.7} />
          </span>
          <p className="mt-4 font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            回收站是空的
          </p>
          <p className="mt-2 max-w-sm text-ui-sm leading-6 text-ink-mute">
            在资料集、文件或会话上删除的内容会先收进这里，恢复后原文与消息立即可用。
          </p>
          <Link to="/" className="btn-ghost mt-5 min-h-10 px-4 text-ui-sm">
            返回全部资料集
          </Link>
        </div>
      ) : (
        <div className="surface overflow-hidden">
          {SECTION_ORDER.map((kind) => {
            const group = items.filter((item) => item.kind === kind);
            if (group.length === 0) {
              return null;
            }
            return (
              <section key={kind} className="border-t border-ink-line first:border-t-0">
                <div className="flex items-baseline gap-2 px-5 pb-1 pt-4 sm:px-6">
                  <h2 className="eyebrow">{KIND_LABEL[kind]}</h2>
                  <span className="font-mono text-ui-2xs tabular-nums text-ink-mute">
                    {String(group.length).padStart(2, "0")}
                  </span>
                </div>
                <ul className="divide-y divide-ink-line/70 pb-2">
                  {group.map((item) => {
                    const checked = selectedKeys.includes(itemKey(item));
                    return (
                      <li
                        key={itemKey(item)}
                        onClick={selectMode ? () => toggleSelected(item) : undefined}
                        className={`flex flex-wrap items-center gap-3 px-5 py-3 transition duration-150 sm:px-6 ${
                          selectMode
                            ? `cursor-pointer ${
                                checked ? "bg-accent-wash/60" : "hover:bg-paper-deep/40"
                              }`
                            : "hover:bg-paper-sunken/60"
                        }`}
                      >
                        {selectMode ? (
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelected(item)}
                            onClick={(event) => event.stopPropagation()}
                            aria-label={`选择 ${item.name}`}
                            className="checkbox h-4 w-4 shrink-0"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-ui-sm font-medium text-ink">
                            {item.name}
                          </p>
                          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-ui-2xs text-ink-mute">
                            <span className="truncate">{item.detail}</span>
                            {item.deleted_at ? (
                              <span className="shrink-0 font-mono tabular-nums">
                                · 删除于 {formatDeletedAt(item.deleted_at)}
                              </span>
                            ) : null}
                          </p>
                        </div>
                        {selectMode ? null : (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleRestore(item)}
                              disabled={busyId !== null || batchBusy}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-ink-line px-2 py-1.5 text-ui-2xs font-medium text-ink-soft transition duration-200 ease-out hover:border-accent/40 hover:bg-accent-wash hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <RotateCcw
                                className="h-3 w-3"
                                strokeWidth={1.7}
                                aria-hidden="true"
                              />
                              恢复
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePurge(item)}
                              disabled={busyId !== null || batchBusy}
                              className="rounded-lg px-2 py-1.5 text-ui-2xs font-medium text-vermilion transition duration-200 ease-out hover:bg-vermilion/10 disabled:cursor-not-allowed disabled:text-ink-mute"
                            >
                              彻底删除
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={purgeAsk !== null}
        title={
          purgeAsk && purgeAsk.length > 1
            ? `彻底删除这 ${purgeAsk.length} 项？`
            : `彻底删除「${purgeAsk?.[0]?.name ?? ""}」？`
        }
        description={
          purgeAsk && purgeAsk.length > 1
            ? "其中的文件、索引片段与消息都会被清理，且无法恢复。"
            : `该${purgeAsk?.[0] ? KIND_LABEL[purgeAsk[0].kind] : "项目"}及其内容会被清理，且无法恢复。`
        }
        details={
          purgeAsk && purgeAsk.length > 1 ? (
            <ul className="space-y-0.5">
              {purgeAsk.slice(0, 4).map((item) => (
                <li key={itemKey(item)} className="truncate">
                  · {item.name}
                </li>
              ))}
              {purgeAsk.length > 4 ? <li>…等共 {purgeAsk.length} 项</li> : null}
            </ul>
          ) : undefined
        }
        confirmLabel={
          purgeAsk && purgeAsk.length > 1
            ? `彻底删除这 ${purgeAsk.length} 项`
            : "彻底删除"
        }
        pendingLabel="删除中…"
        pending={purgePending}
        onConfirm={() => void runPurge(purgeAsk ?? [])}
        onClose={() => setPurgeAsk(null)}
      />
    </div>
  );
}
