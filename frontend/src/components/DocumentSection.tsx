import type { ChangeEvent } from "react";
import { documentFileUrl } from "../api/documents";
import type { DocumentItem } from "../api/types";
import { usePreview } from "../lib/previewContext";
import { FileStatus } from "./FileStatus";
import { SourceImport } from "./SourceImport";

// 与后端 storage._EXTENSION_FORMATS 保持一致，否则用户选不中能被解析的格式。
const ACCEPTED_FILE_TYPES =
  ".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.csv,.md,.markdown,.txt,.html,.htm,.epub," +
  ".png,.jpg,.jpeg,.webp,.gif,.tiff,.bmp";

interface Props {
  documents: DocumentItem[];
  uploading: boolean;
  importing: boolean;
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
  onUpload,
  onCreateText,
  onImportUrl,
  onReplace,
  onToggle,
  onRetry,
  onDelete,
}: Props) {
  const { openPreview } = usePreview();

  return (
    <section className="surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-line pb-4">
        <div className="min-w-0">
          <p className="eyebrow">Source files</p>
          <h2 className="display-title mt-2 flex items-center gap-2.5 text-xl">
            资料文件
            <span className="font-mono text-xs font-medium tracking-normal text-ink-mute">
              {documents.length}
            </span>
          </h2>
        </div>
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
      ) : (
        <ul className="mt-3 space-y-2">
          {documents.map((document) => (
            <li
              key={document.id}
              className="group flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-lg border border-ink-line bg-paper/30 p-3.5 transition duration-200 hover:border-accent/30 hover:bg-paper/70"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ink-line bg-paper font-mono text-[0.625rem] font-bold uppercase text-accent"
                  aria-hidden="true"
                >
                  {document.format}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {document.filename}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink-mute">
                    <FileStatus
                      status={document.status}
                      failureReason={document.failure_reason}
                    />
                    <span>版本 {document.version}</span>
                    {!document.is_enabled && <span>已停用</span>}
                    {document.status === "failed" && document.failure_reason && (
                      <span className="text-vermilion">{document.failure_reason}</span>
                    )}
                  </div>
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
          ))}
        </ul>
      )}
    </section>
  );
}
