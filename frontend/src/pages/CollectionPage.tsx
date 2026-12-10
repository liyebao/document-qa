/** 资料集详情页：文件、会话与索引操作。 */

import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, RefreshCw } from "lucide-react";
import {
  cancelReindex,
  createConversation,
  getCollection,
  listConversations,
  reindexCollection,
  renameCollection,
} from "../api/collections";
import { ApiError, errorMessage } from "../api/client";
import { deleteConversation } from "../api/conversations";
import {
  createTextDocument,
  deleteDocument,
  importUrlDocument,
  listDocuments,
  replaceDocument,
  retryDocument,
  setDocumentEnabled,
  uploadDocument,
} from "../api/documents";
import type { CollectionOut, ConversationSummary, DocumentItem } from "../api/types";
import { restoreTrashItem } from "../api/trash";
import { notifyConversationsChanged } from "../app/recent";
import { notifyReindexStarted } from "../app/reindexWatch";
import { createRequestSequence } from "../lib/requestSequence";
import { showToast, showUndoToast } from "../lib/toast";
import { CollectionHeader } from "../components/CollectionHeader";
import { ConversationSection } from "../components/ConversationSection";
import { DocumentSection } from "../components/DocumentSection";
import { Modal } from "../components/Modal";
import { Popconfirm } from "../components/Popconfirm";
import { ProgressMeter } from "../components/ProgressMeter";

/** 轮询返回的文件数组只有状态变化时才更新 React 状态，减少文件区整页重绘。 */
function sameDocumentList(previous: DocumentItem[], next: DocumentItem[]): boolean {
  if (previous.length !== next.length) {
    return false;
  }
  return previous.every((document, index) => {
    const other = next[index];
    return (
      document.id === other.id &&
      document.filename === other.filename &&
      document.status === other.status &&
      document.progress === other.progress &&
      document.progress_stage === other.progress_stage &&
      document.reindex_status === other.reindex_status &&
      document.reindex_progress === other.reindex_progress &&
      document.reindex_progress_stage === other.reindex_progress_stage &&
      document.reindex_error === other.reindex_error &&
      document.is_enabled === other.is_enabled &&
      document.is_current === other.is_current &&
      document.version === other.version &&
      document.failure_reason === other.failure_reason
    );
  });
}

export function CollectionPage() {
  const params = useParams<{ collectionId: string }>();
  const collectionId = params.collectionId ?? "";
  const navigate = useNavigate();

  const [collection, setCollection] = useState<CollectionOut | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [reindexPending, setReindexPending] = useState(false);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 就近确认：删除文件 / 删除会话 / 重建索引都贴着触发按钮弹出，不打断列表。
  const [docDeleteAsk, setDocDeleteAsk] = useState<{
    anchor: HTMLElement;
    documents: DocumentItem[];
  } | null>(null);
  const [conversationAsk, setConversationAsk] = useState<{
    anchor: HTMLElement;
    conversation: ConversationSummary;
  } | null>(null);
  const [reindexAsk, setReindexAsk] = useState<{
    anchor: HTMLElement;
    documentIds?: string[];
  } | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [deletePending, setDeletePending] = useState(false);
  const collectionIdRef = useRef(collectionId);
  const loadSequence = useRef(createRequestSequence());
  const documentSequence = useRef(createRequestSequence());
  collectionIdRef.current = collectionId;

  const loadAll = useCallback(async () => {
    if (!collectionId) {
      return;
    }
    const request = loadSequence.current.begin();
    const isCurrent = () =>
      loadSequence.current.isCurrent(request) && collectionIdRef.current === collectionId;
    setLoading(true);
    try {
      const [collectionData, documentData, conversationData] = await Promise.all([
        getCollection(collectionId),
        listDocuments(collectionId),
        listConversations(collectionId),
      ]);
      if (!isCurrent()) {
        return;
      }
      setCollection(collectionData);
      setDocuments(documentData);
      setConversations(conversationData);
      setError(null);
    } catch (err) {
      if (isCurrent()) {
        setError(errorMessage(err));
      }
    } finally {
      if (isCurrent()) {
        setLoading(false);
      }
    }
  }, [collectionId]);

  const refreshDocuments = useCallback(async () => {
    if (!collectionId) {
      return;
    }
    const request = documentSequence.current.begin();
    try {
      const items = await listDocuments(collectionId);
      if (
        documentSequence.current.isCurrent(request) &&
        collectionIdRef.current === collectionId
      ) {
        // 轮询期间状态大部分没变；避免每秒替换整个数组，导致文件区整页重绘。
        setDocuments((previous) =>
          sameDocumentList(previous, items) ? previous : items,
        );
      }
    } catch (err) {
      if (
        documentSequence.current.isCurrent(request) &&
        collectionIdRef.current === collectionId
      ) {
        setError(errorMessage(err));
      }
    }
  }, [collectionId]);

  useEffect(() => {
    const sequence = loadSequence.current;
    const documentsSequence = documentSequence.current;
    setCollection(null);
    setDocuments([]);
    setConversations([]);
    setError(null);
    setNotice(null);
    setLoading(Boolean(collectionId));
    void loadAll();
    return () => {
      sequence.invalidate();
      documentsSequence.invalidate();
    };
  }, [collectionId, loadAll]);

  const reindexing =
    reindexPending ||
    collection?.reindex_status === "running" ||
    collection?.reindex_status === "canceling";

  // 文件被删除或转为处理中后，不再保留在重建选择里。
  useEffect(() => {
    setSelectedDocumentIds((previous) => {
      const next = previous.filter((id) =>
        documents.some(
          (document) =>
            document.id === id && document.status === "ready" && document.is_current,
        ),
      );
      return next.length === previous.length ? previous : next;
    });
  }, [documents]);

  const hasPending = documents.some(
    (item) => item.status === "processing" || item.status === "uploading",
  );

  const readyCount = documents.filter(
    (document) => document.status === "ready" && document.is_current,
  ).length;

  useEffect(() => {
    if (!hasPending || !collectionId) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshDocuments();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [hasPending, collectionId, refreshDocuments]);

  // 重建索引在后台跑：轮询状态，离开再回来也能接上。组件卸载只停轮询，不会取消任务。
  useEffect(() => {
    if (
      !collectionId ||
      (collection?.reindex_status !== "running" &&
        collection?.reindex_status !== "canceling")
    ) {
      return;
    }
    let cancelled = false;
    let inFlight = false;

    const poll = async () => {
      if (inFlight) {
        return;
      }
      inFlight = true;
      try {
        const next = await getCollection(collectionId);
        if (cancelled) {
          return;
        }
        setCollection(next);
        if (next.reindex_status === "running" || next.reindex_status === "canceling") {
          // 文件状态也在变（排队 → 处理中 → 已完成），与进度一起刷新，
          // 否则做完的文件会一直停在「处理中」。
          void refreshDocuments();
          return;
        }
        // 先落地完成提示，再刷新文件状态：setCollection 会触发 effect 清理，
        // 放到 await 之后再 setNotice 会被 cancelled 提前拦掉。
        if (next.reindex_status === "succeeded") {
          setNotice(
            `索引已重建：${next.reindex_chunk_count ?? 0} 个片段，当前版本 v${next.index_version}；文件已恢复为可检索。`,
          );
          setError(null);
        } else if (next.reindex_status === "failed") {
          setError(next.reindex_error ?? "重建索引失败，请稍后重试。");
        } else if (next.reindex_status === "canceled") {
          setNotice("重建已停止：已完成文件保留新索引，未处理的文件保持不变。");
          setError(null);
        }
        void refreshDocuments();
      } catch {
        // 状态请求偶发失败不打断轮询，下一轮继续。
      } finally {
        inFlight = false;
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [collection?.reindex_status, collectionId, refreshDocuments]);

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }
    setUploading(true);
    setError(null);
    setNotice(null);
    const queue = Array.from(files);
    // 保存失败原因：只显示文件名的话，415/409/超时 在界面上完全看不出来。
    const failures: Array<{ file: File; reason: string }> = [];
    // 内容重复不是失败：资料集里已经有同一份文件，跳过即可，不该报成红色错误。
    const skipped: string[] = [];
    // 限并发 2 个：既比串行快，又避免多份大文件同时占用上传/入库资源。
    const worker = async () => {
      while (queue.length > 0) {
        const file = queue.shift();
        if (!file) {
          return;
        }
        try {
          await uploadDocument(collectionId, file);
        } catch (err) {
          if (err instanceof ApiError && err.code === "DUPLICATE_FILE") {
            skipped.push(file.name);
          } else {
            failures.push({ file, reason: errorMessage(err) });
          }
        }
      }
    };
    try {
      await Promise.all(
        Array.from({ length: Math.min(2, queue.length) }, () => worker()),
      );
      await refreshDocuments();
      if (failures.length > 0) {
        setError(
          `${failures.length} 个文件上传失败：${failures
            .map((item) => `${item.file.name}（${item.reason}）`)
            .join("、")}`,
        );
      }
      if (skipped.length > 0) {
        setNotice(
          `已跳过 ${skipped.length} 份内容重复的文件：${skipped.join("、")}（资料集中已有相同内容）`,
        );
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function handleCreateText(title: string, content: string) {
    setImporting(true);
    setError(null);
    try {
      await createTextDocument(collectionId, title, content);
      await refreshDocuments();
    } catch (err) {
      setError(errorMessage(err));
      throw err;
    } finally {
      setImporting(false);
    }
  }

  async function handleImportUrl(url: string) {
    setImporting(true);
    setError(null);
    try {
      await importUrlDocument(collectionId, url);
      await refreshDocuments();
    } catch (err) {
      setError(errorMessage(err));
      throw err;
    } finally {
      setImporting(false);
    }
  }

  async function handleReplace(
    document: DocumentItem,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    try {
      await replaceDocument(document.id, file);
      await refreshDocuments();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleToggle(document: DocumentItem) {
    try {
      await setDocumentEnabled(document.id, !document.is_enabled);
      await refreshDocuments();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleRetry(document: DocumentItem) {
    try {
      await retryDocument(document.id);
      await refreshDocuments();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  /** 删除文件：只移到回收站，可撤销，因此做就近确认 + 撤销提示。 */
  async function removeDocuments(targets: DocumentItem[]) {
    if (targets.length === 0 || deletePending) {
      return;
    }
    setDeletePending(true);
    try {
      const results = await Promise.allSettled(
        targets.map((document) => deleteDocument(document.id)),
      );
      const removed = targets.filter((_, index) => results[index].status === "fulfilled");
      await refreshDocuments();
      setDocDeleteAsk(null);
      if (removed.length > 0) {
        showUndoToast({
          message:
            removed.length === 1
              ? `已将「${removed[0].filename}」移到回收站`
              : `已将 ${removed.length} 份文件移到回收站`,
          description: "可立即撤销，也可稍后在回收站恢复",
          undo: async () => {
            await Promise.all(
              removed.map((document) => restoreTrashItem("document", document.id)),
            );
            await refreshDocuments();
          },
        });
      }
      if (removed.length < targets.length) {
        showToast({
          tone: "error",
          message: `有 ${targets.length - removed.length} 份文件未能删除`,
        });
      }
    } finally {
      setDeletePending(false);
    }
  }

  async function handleCreateConversation() {
    try {
      const conversation = await createConversation(collectionId);
      notifyConversationsChanged();
      navigate(`/conversations/${conversation.id}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function openRename() {
    if (!collection) {
      return;
    }
    setRenameValue(collection.name);
    setRenameOpen(true);
  }

  async function submitRename() {
    if (!collection) {
      return;
    }
    const next = renameValue.trim();
    if (!next || next === collection.name) {
      setRenameOpen(false);
      return;
    }
    try {
      await renameCollection(collection.id, next);
      setRenameOpen(false);
      await loadAll();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleCancelReindex() {
    if (!collection) {
      return;
    }
    try {
      const next = await cancelReindex(collection.id);
      setCollection(next);
      setNotice("已请求停止：当前文件处理完即停止，已完成的文件保留新索引。");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  /** 重建索引会重新调用 Embedding 服务，先就近确认再执行。 */
  async function runReindex(documentIds?: string[]) {
    setReindexAsk(null);
    setReindexPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await reindexCollection(collectionId, undefined, documentIds);
      setCollection(result);
      setSelectedDocumentIds([]);
      // 立即拉一次文件，避免轮询间隔内文件行短暂没有各自的排队进度。
      await refreshDocuments();
      notifyReindexStarted({
        collectionId: result.id,
        collectionName: result.name,
      });
    } catch (err) {
      setNotice(null);
      if (err instanceof ApiError && err.code === "REINDEX_IN_PROGRESS") {
        setError("该资料集正在重建索引，请等待当前任务完成后再试。");
      } else {
        setError(errorMessage(err));
      }
      // 409 可能来自另一个标签页/刷新前遗留的任务，拉一次状态让页面接上。
      try {
        setCollection(await getCollection(collectionId));
      } catch {
        // 原错误信息更重要，状态同步失败不覆盖它。
      }
    } finally {
      setReindexPending(false);
    }
  }

  function toggleDocumentSelection(document: DocumentItem) {
    if (reindexing || document.status !== "ready" || !document.is_current) {
      return;
    }
    setSelectedDocumentIds((previous) =>
      previous.includes(document.id)
        ? previous.filter((id) => id !== document.id)
        : [...previous, document.id],
    );
  }

  function toggleAllReadyDocuments() {
    if (reindexing) {
      return;
    }
    const readyIds = documents
      .filter((document) => document.status === "ready" && document.is_current)
      .map((document) => document.id);
    const allSelected =
      readyIds.length > 0 && readyIds.every((id) => selectedDocumentIds.includes(id));
    setSelectedDocumentIds(allSelected ? [] : readyIds);
  }

  /** 删除会话：移到回收站可恢复，执行后给「撤销」提示。 */
  async function removeConversation(conversation: ConversationSummary) {
    try {
      await deleteConversation(conversation.id);
      setConversations(await listConversations(collectionId));
      notifyConversationsChanged();
      setConversationAsk(null);
      showUndoToast({
        message: `已将「${conversation.title}」移到回收站`,
        description: "可立即撤销，也可稍后在回收站恢复",
        undo: async () => {
          await restoreTrashItem("conversation", conversation.id);
          setConversations(await listConversations(collectionId));
          notifyConversationsChanged();
        },
      });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (loading) {
    // 加载态保留与真实顶栏同尺寸、同名的容器：从资料库卡片进来时，
    // 容器转换才有目标可变形，不会先长成一行文字再跳成顶栏。
    return (
      <div className="collection-canvas mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5">
        <header
          aria-busy="true"
          className="collection-hero glass-panel px-6 py-6 sm:px-7"
        >
          <div className="flex items-center gap-1.5 font-mono text-ui-xs font-semibold uppercase tracking-[0.12em] text-ink-mute">
            <ArrowLeft strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
            返回资料集列表
          </div>
          <p className="mt-4 text-ui-xs text-ink-mute">读取资料集…</p>
          <div className="mt-2 h-9 w-56 max-w-full animate-pulse rounded-lg bg-paper-deep" />
          <div className="mt-4 flex gap-2">
            <div className="h-6 w-28 animate-pulse rounded-md bg-paper-deep" />
            <div className="h-6 w-20 animate-pulse rounded-md bg-paper-deep" />
          </div>
        </header>
      </div>
    );
  }

  if (!collection) {
    return (
      <div className="space-y-4">
        <p className="border-l-2 border-vermilion bg-vermilion-wash px-3 py-2 text-xs text-vermilion">
          {error ?? "资料集不存在"}
        </p>
        <Link to="/" className="link-quiet text-ui-sm">
          ← 返回资料集列表
        </Link>
      </div>
    );
  }

  return (
    <div className="collection-canvas mx-auto flex w-full max-w-7xl flex-1 animate-rise flex-col gap-5">
      <CollectionHeader
        collection={collection}
        documentCount={documents.length}
        readyCount={readyCount}
        reindexing={reindexing}
        onReindex={(anchor) => setReindexAsk({ anchor })}
        onRename={openRename}
        onCreateConversation={() => void handleCreateConversation()}
      />

      {reindexing && (
        <div
          role="status"
          aria-live="polite"
          className="glass-panel border-accent/25 bg-accent-wash/50 px-4 py-3 text-sm leading-relaxed text-accent"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <RefreshCw
                strokeWidth={1.7}
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 animate-spin"
              />
              <p>
                {collection?.reindex_status === "canceling"
                  ? "正在停止重建：当前文件处理完即停止，已完成的文件保留新索引。"
                  : "正在重建索引：文件暂时显示为「处理中」，离开页面不会中断，完成后会提醒。"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCancelReindex()}
              disabled={collection?.reindex_status === "canceling"}
              className="btn-ghost h-8 shrink-0 px-3 text-xs"
            >
              {collection?.reindex_status === "canceling" ? "正在停止…" : "停止重建"}
            </button>
          </div>
          {collection?.reindex_progress_file ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-accent/90">
              <span className="shrink-0 font-medium">当前文件</span>
              <span className="truncate rounded-md bg-paper-card/60 px-1.5 py-0.5 font-mono text-ui-xs">
                {collection.reindex_progress_file}
              </span>
            </p>
          ) : null}
          <ProgressMeter
            value={collection?.reindex_progress ?? 0}
            stage={collection?.reindex_progress_stage ?? "等待重建"}
            label="资料集重建索引进度"
            className="mt-4 max-w-[24rem]"
          />
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-vermilion/20 bg-vermilion-wash px-4 py-3 text-sm leading-relaxed text-vermilion"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-jade/20 bg-jade-wash px-4 py-3 text-sm leading-relaxed text-jade"
        >
          {notice}
        </p>
      )}

      <div className="collection-grid min-h-0 min-w-0 flex-1">
        <DocumentSection
          documents={documents}
          uploading={uploading}
          importing={importing}
          reindexing={reindexing}
          selectedIds={selectedDocumentIds}
          onToggleSelect={toggleDocumentSelection}
          onToggleAll={toggleAllReadyDocuments}
          onClearSelection={() => setSelectedDocumentIds([])}
          onReindexSelected={(anchor) =>
            setReindexAsk({ anchor, documentIds: selectedDocumentIds })
          }
          onReindexOne={(document, anchor) =>
            setReindexAsk({ anchor, documentIds: [document.id] })
          }
          onUpload={handleUpload}
          onCreateText={handleCreateText}
          onImportUrl={handleImportUrl}
          onReplace={handleReplace}
          onToggle={handleToggle}
          onRetry={handleRetry}
          onDelete={(document, anchor) =>
            setDocDeleteAsk({ anchor, documents: [document] })
          }
        />

        <div className="min-w-0 self-start">
          <ConversationSection
            conversations={conversations}
            onCreate={handleCreateConversation}
            onDelete={(conversation, anchor) =>
              setConversationAsk({ anchor, conversation })
            }
          />
        </div>
      </div>

      <Popconfirm
        open={docDeleteAsk !== null}
        anchor={docDeleteAsk?.anchor ?? null}
        title={
          docDeleteAsk && docDeleteAsk.documents.length > 1
            ? `把选中的 ${docDeleteAsk.documents.length} 份文件移到回收站？`
            : `把「${docDeleteAsk?.documents[0]?.filename ?? ""}」移到回收站？`
        }
        description="文件与已建索引会一起移入回收站，可随时恢复。"
        confirmLabel="移到回收站"
        pending={deletePending}
        onConfirm={() => void removeDocuments(docDeleteAsk?.documents ?? [])}
        onClose={() => setDocDeleteAsk(null)}
      />

      <Popconfirm
        open={conversationAsk !== null}
        anchor={conversationAsk?.anchor ?? null}
        title={`把「${conversationAsk?.conversation.title ?? ""}」移到回收站？`}
        description="会话与消息都会保留，可随时恢复。"
        confirmLabel="移到回收站"
        onConfirm={() =>
          conversationAsk
            ? void removeConversation(conversationAsk.conversation)
            : undefined
        }
        onClose={() => setConversationAsk(null)}
      />

      <Popconfirm
        open={reindexAsk !== null}
        anchor={reindexAsk?.anchor ?? null}
        title={
          reindexAsk?.documentIds?.length
            ? `重建选中的 ${reindexAsk.documentIds.length} 份文件索引？`
            : "重建整个资料集的索引？"
        }
        description="会重新调用 Embedding 服务，可能产生费用，耗时取决于片段数量。"
        confirmLabel="开始重建"
        tone="default"
        pending={reindexPending}
        onConfirm={() => void runReindex(reindexAsk?.documentIds)}
        onClose={() => setReindexAsk(null)}
      />

      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        labelledBy="rename-collection-title"
      >
        <h2
          id="rename-collection-title"
          className="font-display text-lg font-semibold tracking-tight text-ink"
        >
          重命名资料集
        </h2>
        <p className="mt-1 text-xs leading-5 text-ink-soft">
          名称会同步到侧边栏会话分组与搜索结果。
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submitRename();
          }}
          className="mt-4"
        >
          <input
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            maxLength={100}
            aria-label="资料集名称"
            className="field"
            autoFocus
          />
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setRenameOpen(false)}
            >
              取消
            </button>
            <button type="submit" className="btn-primary" disabled={!renameValue.trim()}>
              保存名称
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
