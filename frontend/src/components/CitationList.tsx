/** 引用来源分组列表，点击打开原文预览。 */

import { useMemo } from "react";
import { ChevronDown, FileText } from "lucide-react";
import type { Citation } from "../api/types";
import { citationPage } from "../lib/citationLink";
import { formatFromFilename, usePreview } from "../lib/previewContext";

interface FileGroup {
  key: string;
  documentName: string;
  format: string;
  citations: Citation[];
}

/** 同一份文件的多个引用合并成一组，避免来源列表里重复出现同一条文件名。 */
function groupByDocument(citations: Citation[]): FileGroup[] {
  const groups = new Map<string, FileGroup>();
  for (const citation of citations) {
    const key = citation.document_id ?? `name:${citation.document_name}`;
    const existing = groups.get(key);
    if (existing) {
      existing.citations.push(citation);
      continue;
    }
    groups.set(key, {
      key,
      documentName: citation.document_name,
      format: formatFromFilename(citation.document_name),
      citations: [citation],
    });
  }
  for (const group of groups.values()) {
    group.citations.sort((left, right) => left.marker_index - right.marker_index);
  }
  return [...groups.values()];
}

export function CitationList({ citations }: { citations: Citation[] }) {
  const { openPreview } = usePreview();
  const groups = useMemo(() => groupByDocument(citations), [citations]);

  if (citations.length === 0) {
    return null;
  }

  function openSource(citation: Citation) {
    if (!citation.document_id) {
      return;
    }
    openPreview({
      documentId: citation.document_id,
      filename: citation.document_name,
      format: formatFromFilename(citation.document_name),
      page: citationPage(citation.source_location),
      chunkId: citation.chunk_id,
      highlightText: citation.quote_snapshot,
      location: citation.source_location,
    });
  }

  return (
    <details className="group mt-5">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded-xl border border-ink-line/70 bg-paper-card/70 px-3 py-2 text-xs text-ink-mute transition hover:border-accent/35 hover:text-accent [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className="flex size-5 items-center justify-center rounded-md border border-accent/20 bg-accent/10 text-accent"
        >
          <FileText strokeWidth={1.7} className="h-3 w-3" />
        </span>
        <span className="font-semibold text-ink-soft">引用来源</span>
        <span className="font-mono text-ui-xs tabular-nums">
          {groups.length} 个文件 · {citations.length} 条引用
        </span>
        <ChevronDown
          aria-hidden="true"
          strokeWidth={1.8}
          className="h-3 w-3 transition-transform duration-200 group-open:rotate-180"
        />
      </summary>

      <div className="mt-2 space-y-1 rounded-xl border border-ink-line/70 bg-paper-sunken/40 p-2 backdrop-blur-sm">
        {groups.map((group) => (
          <div
            key={group.key}
            className="border-t border-ink-line/60 py-2 first:border-t-0"
          >
            <p className="flex items-center gap-1.5 truncate text-xs font-medium text-ink">
              <span className="lab-badge shrink-0 uppercase">{group.format}</span>
              <span className="truncate">{group.documentName}</span>
            </p>
            <ul className="mt-1.5 space-y-1">
              {group.citations.map((citation) => (
                <li key={citation.id}>
                  <button
                    type="button"
                    onClick={() => openSource(citation)}
                    title="打开原文并定位到这一段"
                    className="flex w-full items-baseline gap-2 rounded-md px-1 py-1 text-left text-xs text-ink-soft transition hover:bg-accent/5 hover:text-accent"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-accent/20 bg-accent/10 font-mono text-ui-xs font-semibold tabular-nums text-accent">
                      {citation.marker_index}
                    </span>
                    <span
                      className="min-w-0 max-w-[58%] shrink truncate font-mono text-ui-xs text-ink-mute"
                      title={citation.source_location}
                    >
                      {citation.source_location}
                    </span>
                    <span className="min-w-0 line-clamp-1 text-ink-mute">
                      {citation.quote_snapshot}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}
