import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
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

/** 「所有资料集」页同款三横：进入多选后逐项勾选并批量操作。 */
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

export function TrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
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
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      operationBusy.current = false;
      setBusyId(null);
    }
  }

  async function handlePurge(item: TrashItem) {
    if (operationBusy.current) {
      return;
    }
    const label = KIND_LABEL[item.kind];
    if (!window.confirm(`彻底删除「${item.name}」？该${label}及其内容将无法恢复。`)) {
      return;
    }
    operationBusy.current = true;
    setBusyId(itemKey(item));
    try {
      await purgeTrashItem(item.kind, item.id);
      await load();
      notifyConversationsChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      operationBusy.current = false;
      setBusyId(null);
    }
  }

  async function runBatch(action: "restore" | "purge", targets: TrashItem[]) {
    if (targets.length === 0 || operationBusy.current) {
      return;
    }
    if (
      action === "purge" &&
      !window.confirm(
        `彻底删除选中的 ${targets.length} 项？其中的文件、片段与消息都会被清理，无法恢复。`,
      )
    ) {
      return;
    }
    operationBusy.current = true;
    setBatchBusy(true);
    const failures: string[] = [];
    for (const item of targets) {
      try {
        if (action === "restore") {
          await restoreTrashItem(item.kind, item.id);
        } else {
          await purgeTrashItem(item.kind, item.id);
        }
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
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <div className="surface p-5 sm:p-6">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-ink-mute transition hover:text-accent"
        >
          ← 全部资料集
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow text-accent">Recovery space</p>
            <h1 className="display-title mt-3 text-4xl">回收站</h1>
            <p className="mt-2 text-sm leading-6 text-ink-mute">
              删除的资料集、文件与会话会先放在这里，原文与消息都还在；恢复后立即可用，
              彻底删除才会清理文件与片段。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {selectMode ? (
              <>
                <span className="text-sm tabular-nums text-ink-mute" aria-live="polite">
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
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-mute transition hover:bg-accent-wash hover:text-accent"
              >
                <SelectIcon />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-vermilion/30 bg-vermilion-wash px-4 py-3 text-sm leading-relaxed text-vermilion"
        >
          {error}
        </p>
      ) : null}

      {selectMode ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-line bg-paper-card px-4 py-2.5 text-sm leading-6 text-ink-soft">
          <span>恢复选中的内容，或彻底删除后清理文件与片段（不可恢复）。</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runBatch("restore", selected)}
              disabled={selected.length === 0 || batchBusy}
              className="btn-ghost min-h-9 px-3 text-xs"
            >
              {batchBusy ? "处理中…" : `恢复选中（${selected.length}）`}
            </button>
            <button
              type="button"
              onClick={() => void runBatch("purge", selected)}
              disabled={selected.length === 0 || batchBusy}
              className="btn min-h-9 bg-vermilion px-3 text-xs text-paper hover:bg-vermilion-dark disabled:bg-paper-deep disabled:text-ink-mute"
            >
              {batchBusy ? "处理中…" : `彻底删除（${selected.length}）`}
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-ink-mute">加载中…</p>
      ) : items.length === 0 ? (
        <p className="surface px-5 py-8 text-center text-sm text-ink-mute">
          回收站是空的
        </p>
      ) : (
        SECTION_ORDER.map((kind) => {
          const group = items.filter((item) => item.kind === kind);
          if (group.length === 0) {
            return null;
          }
          return (
            <section key={kind} className="surface p-5 sm:p-6">
              <h2 className="text-sm font-semibold text-ink-soft">
                {KIND_LABEL[kind]}
                <span className="ml-2 text-xs font-normal text-ink-mute">
                  {group.length}
                </span>
              </h2>
              <ul className="mt-3 divide-y divide-ink-line">
                {group.map((item) => {
                  const checked = selectedKeys.includes(itemKey(item));
                  return (
                    <li
                      key={itemKey(item)}
                      onClick={selectMode ? () => toggleSelected(item) : undefined}
                      className={`flex flex-wrap items-center gap-3 py-3 ${
                        selectMode
                          ? `cursor-pointer rounded-lg px-2 ${
                              checked ? "bg-accent-wash/50" : "hover:bg-paper"
                            }`
                          : ""
                      }`}
                    >
                      {selectMode ? (
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelected(item)}
                          onClick={(event) => event.stopPropagation()}
                          aria-label={`选择 ${item.name}`}
                          className="h-4 w-4 shrink-0 accent-accent"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">
                          {item.name}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-ink-mute">
                          {item.detail}
                          {item.deleted_at
                            ? ` · 删除于 ${formatDeletedAt(item.deleted_at)}`
                            : ""}
                        </p>
                      </div>
                      {selectMode ? null : (
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleRestore(item)}
                            disabled={busyId !== null || batchBusy}
                            className="btn-ghost min-h-9 px-3 text-xs"
                          >
                            恢复
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePurge(item)}
                            disabled={busyId !== null || batchBusy}
                            className="rounded-lg px-3 py-2 text-xs font-medium text-vermilion transition hover:bg-vermilion/10 disabled:text-ink-mute"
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
        })
      )}
    </div>
  );
}
