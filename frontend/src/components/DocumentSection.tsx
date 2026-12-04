/** 资料集下的文件列表与上传入口。 */

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { documentFileUrl } from "../api/documents";
import type { DocumentItem } from "../api/types";
import { usePreview } from "../lib/previewContext";
import { useScrollBoundary } from "../lib/useScrollBoundary";
import { FileStatus } from "./FileStatus";
import { ProgressMeter } from "./ProgressMeter";
import { SourceImport } from "./SourceImport";

// 与后端 storage._EXTENSION_FORMATS 保持一致，否则用户选不中能被解析的格式。
const ACCEPTED_FILE_TYPES =
  ".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.csv,.md,.markdown,.txt,.html,.htm,.epub," +
  ".png,.jpg,.jpeg,.webp,.gif,.tiff,.bmp";

interface Props {
  documents: DocumentItem[];
  uploading: boolean;
  importing: boolean;
  /** 重建索引期间把所有就绪文件临时展示为「处理中」。 */
  reindexing: boolean;
  selectedIds: string[];
  onToggleSelect: (document: DocumentItem) => void;
  onToggleAll: () => void;
  onClearSelection: () => void;
  onReindexSelected: () => void;
  onReindexOne: (document: DocumentItem) => void;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  onCreateText: (title: string, content: string) => Promise<void>;
  onImportUrl: (url: string) => Promise<void>;
  onReplace: (document: DocumentItem, event: ChangeEvent<HTMLInputElement>) => void;
  onToggle: (document: DocumentItem) => void;
  onRetry: (document: DocumentItem) => void;
  onDelete: (document: DocumentItem) => void;
}

export function DocumentSection({
  documents,
  uploading,
  importing,
  reindexing,
  selectedIds,
  onToggleSelect,
  onToggleAll,
  onClearSelection,
  onReindexSelected,
  onReindexOne,
  onUpload,
  onCreateText,
  onImportUrl,
  onReplace,
  onToggle,
  onRetry,
  onDelete,
}: Props) {
  const { openPreview } = usePreview();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectionMode, setSelectionMode] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileListRef = useRef<HTMLUListElement>(null);
  useScrollBoundary(fileListRef);

  const keyword = query.trim().toLowerCase();
  const visibleDocuments = keyword
    ? documents.filter((document) => document.filename.toLowerCase().includes(keyword))
    : documents;
  const readyDocumentCount = documents.filter(
    (document) => document.status === "ready" && document.is_current,
  ).length;
  const readyVisibleDocuments = visibleDocuments.filter(
    (document) => document.status === "ready" && document.is_current,
  );
  const allSelected =
    readyVisibleDocuments.length > 0 &&
    readyVisibleDocuments.every((document) => selectedIds.includes(document.id));

  useEffect(() => {
    if (reindexing) {
      setSelectionMode(false);
    }
  }, [reindexing]);

  function toggleSelectionMode() {
    if (selectionMode) {
      onClearSelection();
    }
    setSelectionMode((previous) => !previous);
  }

  // 展开后聚焦输入框，让用户可以直接开始输入。
  useEffect(() => {
    if (searchOpen) {
      searchRef.current?.focus();
    }
  }, [searchOpen]);

  function closeSearch() {
    setSearchOpen(false);
    setQuery("");
  }

  return (
    <section className="surface collection-section flex max-h-[min(72dvh,46rem)] min-h-0 flex-col self-stretch p-6 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-line pb-4">
        <div className="min-w-0">
          <p className="eyebrow">Source files</p>
          <h2 className="display-title mt-2 flex items-center gap-2.5 text-xl">
            资料文件
            <span className="font-mono text-xs font-medium tracking-normal text-ink-mute">
              {visibleDocuments.length}
              {keyword ? ` / ${documents.length}` : ""}
            </span>
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            aria-expanded={searchOpen}
            aria-controls="file-search"
            title={searchOpen ? "收起搜索" : "搜索文件"}
            className="btn-ghost h-9 gap-1.5 px-3 text-xs"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" />
            </svg>
            <span className="hidden sm:inline">搜索</span>
          </button>
          <label className="btn-primary h-9 cursor-pointer px-3 text-xs">
            {uploading ? "上传中…" : "＋ 添加文件"}
            <input
              type="file"
              multiple
              accept={ACCEPTED_FILE_TYPES}
              onChange={onUpload}
              disabled={uploading}
              className="hidden"
            />
          </label>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={toggleSelectionMode}
            disabled={reindexing || readyDocumentCount === 0}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
              selectionMode
                ? "border-accent bg-accent text-white shadow-sm"
                : "border-accent/35 bg-accent-wash text-accent hover:border-accent hover:bg-accent/10"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
              aria-hidden="true"
            >
              <rect x="4" y="4" width="16" height="16" rx="3" />
              <path d="m8 12 2.6 2.6L16.5 9" />
            </svg>
            {selectionMode ? "退出选择" : "选择文件重建"}
          </button>
          {selectionMode && (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={onToggleAll}
                disabled={reindexing || readyVisibleDocuments.length === 0}
                className="size-4 rounded border-ink-line accent-accent disabled:cursor-not-allowed disabled:opacity-40"
              />
              全选就绪文件（{readyDocumentCount}）
            </label>
          )}
        </div>
        {selectionMode && selectedIds.length > 0 && (
          <div className="flex items-center gap-3 rounded-lg border border-accent/20 bg-accent-wash px-3 py-1.5 text-xs text-accent">
            <span className="font-semibold">已选 {selectedIds.length} 份</span>
            <button
              type="button"
              onClick={onReindexSelected}
              disabled={reindexing}
              className="font-semibold hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              重建选中
            </button>
            <button
              type="button"
              onClick={onClearSelection}
              disabled={reindexing}
              className="text-ink-mute hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              取消
            </button>
          </div>
        )}
      </div>

      {searchOpen ? (
        <div className="search-reveal mt-4">
          <div className="relative">
            <input
              ref={searchRef}
              id="file-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  closeSearch();
                }
              }}
              placeholder="按文件名搜索，Esc 收起"
              className="field pr-9"
            />
            <button
              type="button"
              onClick={closeSearch}
              aria-label="收起搜索"
              className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-mute transition hover:bg-paper-deep hover:text-ink"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                className="h-3.5 w-3.5"
                aria-hidden="true"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        </div>
      ) : null}

      <p className="mt-2 text-xs leading-5 text-ink-mute">
        支持 PDF、Word（DOCX/DOC）、PowerPoint（PPTX/PPT）、Excel（XLSX/XLS/CSV）、
        Markdown、TXT、HTML、EPUB 与图片（无 OCR，仅记录尺寸等信息），单份不超过 100
        MB；内容重复的文件会被拒绝。
      </p>

      <SourceImport
        busy={importing}
        onCreateText={onCreateText}
        onImportUrl={onImportUrl}
      />

      {documents.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-ink-line bg-paper/60 px-5 py-12 text-center">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-accent/15 bg-accent-wash text-accent"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M12 16V4M7 9l5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" />
            </svg>
          </div>
          <p className="mt-4 text-sm font-semibold text-ink">把第一份资料放进来</p>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-ink-soft">
            上传后系统会自动解析、切片并建立检索索引。
          </p>
        </div>
      ) : visibleDocuments.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-ink-line bg-paper/60 px-5 py-8 text-center">
          <p className="text-sm font-semibold text-ink">没有匹配的文件</p>
          <p className="mt-2 text-sm text-ink-soft">
            换一个关键词，或点击搜索框右侧的关闭按钮退出搜索。
          </p>
        </div>
      ) : (
        <ul
          ref={fileListRef}
          className="file-list mt-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1"
          aria-busy={reindexing}
        >
          {visibleDocuments.map((document) => {
            // 只有真正在排队或处理中的文件才显示「处理中」；已重建完的文件立刻回到「就绪」。
            const reindexState = reindexing ? document.reindex_status : null;
            const reindexActive =
              reindexState === "queued" ||
              reindexState === "running" ||
              reindexState === "processing";
            const status =
              reindexActive && document.status === "ready"
                ? "processing"
                : document.status;
            const progress = Math.max(0, Math.min(100, document.progress ?? 0));
            const showProgress = document.status === "processing";
            const reindexProgress = Math.max(
              0,
              Math.min(100, document.reindex_progress ?? 0),
            );
            const showReindexProgress =
              document.status === "ready" &&
              (reindexActive || reindexState === "failed");
            return (
            <li
              key={document.id}
              className="group flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-lg border border-ink-line bg-paper/30 p-4 transition duration-200 hover:border-accent/30 hover:bg-paper/70"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {selectionMode && (
                  <input
                    type="checkbox"
                    aria-label={`选择 ${document.filename} 用于重建索引`}
                    checked={selectedIds.includes(document.id)}
                    onChange={() => onToggleSelect(document)}
                    disabled={
                      reindexing || document.status !== "ready" || !document.is_current
                    }
                    className="size-4 shrink-0 cursor-pointer rounded border-ink-line accent-accent disabled:cursor-not-allowed disabled:opacity-40"
                  />
                )}
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ink-line bg-paper font-mono text-[0.625rem] font-bold uppercase text-accent"
                  aria-hidden="true"
                >
                  {document.format}
                </span>
                <div className="min-w-0">
                  <p
                    className="truncate text-sm font-semibold text-ink"
                    title={document.filename}
                  >
                    {document.filename}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink-mute">
                    <FileStatus
                      status={status}
                      failureReason={document.failure_reason}
                    />
                    {reindexState === "succeeded" ? (
                      <span className="rounded-md bg-jade-wash px-1.5 py-0.5 text-[0.6875rem] font-medium text-jade">
                        已更新
                      </span>
                    ) : null}
                    <span>版本 {document.version}</span>
                    {!document.is_enabled && <span>已停用</span>}
                    {document.status === "failed" && document.failure_reason && (
                      <span className="text-vermilion">{document.failure_reason}</span>
                    )}
                  </div>
                  {showProgress && (
                    <ProgressMeter
                      value={progress}
                      stage={document.progress_stage}
                      label={`${document.filename} 处理进度`}
                      className="mt-6 max-w-[20rem]"
                    />
                  )}
                  {showReindexProgress && (
                    <ProgressMeter
                      value={reindexProgress}
                      stage={document.reindex_progress_stage ?? "重建索引中"}
                      label={`${document.filename} 重建索引进度`}
                      className="mt-6 max-w-[20rem]"
                    />
                  )}
                  {showReindexProgress &&
                    document.reindex_status === "failed" &&
                    document.reindex_error && (
                      <p className="mt-1 max-w-[20rem] text-[0.6875rem] leading-4 text-vermilion">
                        {document.reindex_error}
                      </p>
                    )}
                </div>
              </div>

              <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-ink-line pt-2 sm:w-auto sm:justify-end sm:border-0 sm:pt-0">
                {document.status === "failed" && (
                  <button
                    type="button"
                    onClick={() => onRetry(document)}
                    className="row-action hover:text-ochre"
                  >
                    重试
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    openPreview({
                      documentId: document.id,
                      filename: document.filename,
                      format: document.format,
                    })
                  }
                  className="row-action"
                  title="在右侧预览，无需下载"
                >
                  查看
                </button>
                {document.status === "ready" ? (
                  <button
                    type="button"
                    onClick={() =>
                      openPreview({
                        documentId: document.id,
                        filename: document.filename,
                        format: document.format,
                        view: "chunks",
                      })
                    }
                    className="row-action"
                    title="查看解析后的切片与 ordinal"
                  >
                    切片
                  </button>
                ) : null}
                {document.status === "ready" && !reindexing && (
                  <button
                    type="button"
                    onClick={() => onReindexOne(document)}
                    className="row-action"
                    title="只重建这份文件的向量索引"
                  >
                    重建
                  </button>
                )}
                <a
                  href={documentFileUrl(document.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="row-action"
                  title="下载原文件"
                >
                  下载
                </a>
                <button
                  type="button"
                  onClick={() => onToggle(document)}
                  className="row-action"
                >
                  {document.is_enabled ? "停用" : "启用"}
                </button>
                <label className="cursor-pointer text-xs text-ink-mute transition hover:text-vermilion">
                  替换
                  <input
                    type="file"
                    accept={ACCEPTED_FILE_TYPES}
                    onChange={(event) => onReplace(document, event)}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => onDelete(document)}
                  className="row-action hover:text-vermilion"
                >
                  删除
                </button>
              </div>
            </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
