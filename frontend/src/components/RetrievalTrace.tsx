/** 检索过程摘要与明细。 */

import type { RetrievalTraceData } from "../api/types";
import { traceSummary } from "../lib/retrievalTrace";

/** 检索过程的正文：实际查了什么、看了哪些资料的哪一段。 */
function RetrievalTraceBody({ trace }: { trace: RetrievalTraceData }) {
  // 老会话的消息只有空的 retrieval_trace 对象，字段可能整体缺失。
  const queries = trace.queries ?? [];
  const documents = trace.documents ?? [];

  return (
    <>
      {queries.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="shrink-0 text-ink-mute">已检索</span>
          {queries.map((query) => (
            <span
              key={query}
              className="rounded-md bg-accent-wash px-2 py-0.5 text-accent"
            >
              {query}
            </span>
          ))}
        </div>
      )}
      {documents.length > 0 && (
        <div className="space-y-1">
          <span className="text-ink-mute">已浏览</span>
          <ul className="space-y-0.5">
            {documents.map((document) => (
              <li key={`${document.name}-${document.marker}`} className="text-ink-soft">
                <span className="mr-1 text-accent">[{document.marker}]</span>
                {document.name}
                {document.location ? (
                  <span className="text-ink-mute"> · {document.location}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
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
    <details className="group/trace text-xs">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 py-1 text-ink-mute transition hover:text-accent [&::-webkit-details-marker]:hidden">
        <span>检索过程</span>
        <span className="font-normal">· {traceSummary(trace)}</span>
        <span
          aria-hidden="true"
          className="transition-transform duration-150 group-open/trace:rotate-180"
        >
          ▾
        </span>
      </summary>
      <div className="mt-2 space-y-2 border-l border-ink-line pl-3">
        <RetrievalTraceBody trace={trace} />
      </div>
    </details>
  );
}
