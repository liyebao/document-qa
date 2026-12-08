/** 检索过程摘要与明细：以「检索管线」的形式展示改写词、召回片段与原文位置。 */

import { ChevronDown, FileText, ScanSearch } from "lucide-react";
import type { RetrievalTraceData } from "../api/types";
import { traceSummary } from "../lib/retrievalTrace";

/** 管线节点的序号标记：与下方内容对齐，形成一条向下的时间轴。 */
function NodeMarker({ index }: { index: number }) {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-accent/25 bg-accent/10 font-mono text-ui-2xs font-semibold text-accent"
    >
      {index}
    </span>
  );
}

/** 检索过程的正文：实际查了什么、看了哪些资料的哪一段。 */
function RetrievalTraceBody({ trace }: { trace: RetrievalTraceData }) {
  // 老会话的消息只有空的 retrieval_trace 对象，字段可能整体缺失。
  const queries = trace.queries ?? [];
  const documents = trace.documents ?? [];

  return (
    <div className="space-y-3">
      {queries.length > 0 && (
        <div className="flex items-start gap-2">
          <NodeMarker index={1} />
          <div className="min-w-0 flex-1">
            <p className="eyebrow">检索词</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {queries.map((query) => (
                <li
                  key={query}
                  className="rounded-md border border-accent/20 bg-accent/10 px-2 py-0.5 font-mono text-ui-xs text-accent"
                >
                  {query}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {documents.length > 0 && (
        <div className="flex items-start gap-2">
          <NodeMarker index={queries.length > 0 ? 2 : 1} />
          <div className="min-w-0 flex-1">
            <p className="eyebrow">召回片段</p>
            <ul className="mt-1.5 space-y-1">
              {documents.map((document) => (
                <li
                  key={`${document.name}-${document.marker}`}
                  className="flex items-start gap-2 rounded-lg border border-ink-line/60 bg-paper-sunken/50 px-2 py-1.5"
                >
                  <span className="mt-px shrink-0 rounded bg-accent/10 px-1 font-mono text-ui-xs font-semibold text-accent">
                    [{document.marker}]
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-ink-soft">
                      <FileText
                        aria-hidden="true"
                        strokeWidth={1.7}
                        className="h-3 w-3 shrink-0 text-ink-mute"
                      />
                      <span className="truncate">{document.name}</span>
                    </span>
                    {document.location ? (
                      <span className="mt-0.5 block font-mono text-ui-xs text-ink-mute">
                        {document.location}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/** 回答上方折叠展示的检索过程；不占侧栏，展开后直接跟在回答上方。 */
export function RetrievalTrace({ trace }: { trace: RetrievalTraceData }) {
  const queries = trace.queries ?? [];
  const documents = trace.documents ?? [];
  if (queries.length === 0 && documents.length === 0) {
    return null;
  }

  return (
    <details className="group/trace overflow-hidden rounded-xl border border-ink-line/70 bg-paper-sunken/40 text-xs backdrop-blur-sm">
      <summary className="flex w-full cursor-pointer list-none items-center gap-2 px-3 py-2 text-ink-mute transition hover:text-accent [&::-webkit-details-marker]:hidden">
        <ScanSearch
          aria-hidden="true"
          strokeWidth={1.7}
          className="h-3 w-3 shrink-0 text-accent"
        />
        <span className="font-semibold text-ink-soft">检索过程</span>
        <span className="hidden font-mono text-ui-xs tabular-nums text-ink-mute sm:inline">
          {queries.length} 词 · {documents.length} 段
        </span>
        <span className="min-w-0 flex-1 truncate text-ui-xs text-ink-mute">
          · {traceSummary(trace)}
        </span>
        <ChevronDown
          aria-hidden="true"
          strokeWidth={1.8}
          className="h-3 w-3 shrink-0 transition-transform duration-200 group-open/trace:rotate-180"
        />
      </summary>
      <div className="border-t border-ink-line/60 px-3 py-3">
        <RetrievalTraceBody trace={trace} />
      </div>
    </details>
  );
}
