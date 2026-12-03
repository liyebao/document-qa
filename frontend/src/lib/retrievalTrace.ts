/** 检索过程的一句话摘要。 */

import type { RetrievalTraceData } from "../api/types";

/** 检索过程的一句话摘要，用于回答上方的折叠入口。 */
export function traceSummary(trace: RetrievalTraceData): string {
  const documents = trace.documents ?? [];
  // 旧消息只有 cross_doc_chunks，新消息写 reference_chunks。
  const filled = trace.reference_chunks ?? trace.cross_doc_chunks ?? 0;
  const parts = [`${trace.searches ?? 0} 次检索`];
  if ((trace.expanded ?? 0) > 0) {
    parts.push(`${trace.expanded} 次扩展`);
  }
  if ((trace.full_scan_chunks ?? 0) > 0) {
    parts.push(`已通读 ${trace.full_scan_chunks} 处原文`);
  }
  if (filled > 0) {
    parts.push(`按编号补证 ${filled} 处`);
  }
  parts.push(`${documents.length} 处依据`);
  return parts.join(" · ");
}
