/** 资料集详情页顶栏：面包屑、索引总览与操作。 */

import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Database,
  FileText,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
} from "lucide-react";
import type { CollectionOut } from "../api/types";

interface Props {
  collection: CollectionOut;
  documentCount: number;
  reindexing: boolean;
  onReindex: (anchor: HTMLElement) => void;
  onRename: () => void;
  /** 已就绪（可检索）的文件数；没有该数据时只显示文件总数。 */
  readyCount?: number;
  /** 新建会话入口；未传入时不渲染主按钮。 */
  onCreateConversation?: () => void;
}

export function CollectionHeader({
  collection,
  documentCount,
  reindexing,
  onReindex,
  onRename,
  readyCount,
  onCreateConversation,
}: Props) {
  return (
    <header className="collection-hero glass-panel px-6 py-6 sm:px-7">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 font-mono text-ui-xs font-semibold uppercase tracking-[0.12em] text-ink-mute transition hover:text-accent"
          >
            <ArrowLeft strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
            返回资料集列表
          </Link>
          <p className="eyebrow mt-4 text-accent">Collection workspace</p>
          <h1 className="display-title mt-2 truncate text-3xl sm:text-4xl">
            {collection.name}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {/* 中文用无衬线，数字才用等宽：混排时等宽中文会显得松散、重点不清。 */}
            <span className="inline-flex items-center gap-1.5 rounded-md border border-ink-line bg-paper-sunken/80 px-2 py-1 text-ui-xs leading-none text-ink-soft">
              <FileText
                strokeWidth={1.7}
                aria-hidden="true"
                className="h-3 w-3 text-accent"
              />
              <span className="font-mono font-semibold tabular-nums text-ink">
                {documentCount}
              </span>{" "}
              <span>份文件</span>
              {readyCount !== undefined ? (
                <>
                  <span className="text-ink-line" aria-hidden="true">
                    {" · "}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {readyCount}
                  </span>{" "}
                  <span>已就绪</span>
                </>
              ) : null}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-ink-line bg-paper-sunken/80 px-2 py-1 text-ui-xs leading-none text-ink-soft">
              <Database strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
              <span>索引 </span>
              <span className="font-mono font-semibold tabular-nums text-ink">
                v{collection.index_version}
              </span>
            </span>
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-ink-line bg-paper-sunken/80 px-2 py-1 text-ui-xs leading-none text-ink-soft">
              <span className="truncate font-mono font-medium text-ink">
                {collection.embedding_model
                  ? `${collection.embedding_model}${collection.embedding_dimension ? ` / ${collection.embedding_dimension}D` : ""}`
                  : "等待建立首个索引"}
              </span>
            </span>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRename}
            className="btn-ghost h-10 gap-1.5 px-3 text-sm"
          >
            <Pencil strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
            重命名
          </button>
          {documentCount > 0 && (
            <button
              type="button"
              onClick={(event) => onReindex(event.currentTarget)}
              disabled={reindexing}
              aria-busy={reindexing}
              className="btn-ghost h-10 gap-1.5 px-3 text-sm"
            >
              <RefreshCw
                strokeWidth={1.7}
                aria-hidden="true"
                className={`h-3 w-3 ${reindexing ? "animate-spin" : ""}`}
              />
              {reindexing ? "重建中…" : "重建索引"}
            </button>
          )}
          {onCreateConversation && (
            <button
              type="button"
              onClick={onCreateConversation}
              className="btn-primary h-10 gap-1.5 px-4 text-sm"
            >
              <MessageSquarePlus
                strokeWidth={1.7}
                aria-hidden="true"
                className="h-4 w-4"
              />
              新建对话提问
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
