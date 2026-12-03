/** 资料集详情页头部：元信息与操作。 */

import { Link } from "react-router-dom";
import type { CollectionOut } from "../api/types";

interface Props {
  collection: CollectionOut;
  documentCount: number;
  reindexing: boolean;
  onReindex: () => void;
  onRename: () => void;
}

export function CollectionHeader({
  collection,
  documentCount,
  reindexing,
  onReindex,
  onRename,
}: Props) {
  return (
    <header className="border-b border-ink-line pb-7">
      <Link
        to="/"
        className="inline-flex items-center gap-2 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ink-mute transition hover:text-accent"
      >
        <span aria-hidden="true">←</span>
        返回资料集列表
      </Link>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          <p className="eyebrow text-accent">Collection workspace</p>
          <h1 className="display-title mt-3 truncate text-4xl sm:text-5xl">
            {collection.name}
          </h1>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-mute">
            <span className="inline-flex items-center gap-2 font-medium text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
              {documentCount} 份文件
            </span>
            <span className="font-mono text-[0.6875rem]">
              {collection.embedding_model
                ? `${collection.embedding_model}${collection.embedding_dimension ? ` / ${collection.embedding_dimension}D` : ""}`
                : "等待建立首个索引"}
            </span>
            <span className="rounded-md border border-ink-line bg-paper-card px-2 py-1 font-mono text-[0.625rem] font-semibold uppercase tracking-wider">
              索引 v{collection.index_version}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onRename}
            className="btn-ghost h-10 px-3.5 text-sm"
          >
            重命名
          </button>
          {documentCount > 0 && (
            <button
              type="button"
              onClick={onReindex}
              disabled={reindexing}
              aria-busy={reindexing}
              className="btn-ghost h-10 px-3.5 text-sm"
            >
              {reindexing ? (
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-3.5 animate-spin rounded-full border-2 border-ink-line border-t-accent"
                  />
                  重建中…
                </span>
              ) : (
                "重建索引"
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
